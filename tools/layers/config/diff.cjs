#!/usr/bin/env node
// Dev tool: compares what `fknip.config` computes with what the real knip computed.
//
// For every parity case (`tools/parity/cases.cjs`) runs `build/fknip-config DIR -- FLAGS`
// and compares the `options` and the `workspaces` events it prints with the ones the
// instrumented knip recorded in `build/parity/probe/<id>.jsonl`. For a case where knip
// stopped before an event (a configuration error, `--help`), compares standard error and
// the exit status with `build/parity/expected/<id>/{stderr,code}`; for the other cases the
// `WARNING:` lines of standard error are compared, and the configuration hints that come
// from the chief with the ones of the `issues` event, and the ignore lists of each
// workspace with what knip's dependency deputy holds in the `state` event.
//
//   tools/iso.sh build apps/fknip-config -o build/fknip-config
//   node tools/layers/config/diff.cjs                 # summary
//   node tools/layers/config/diff.cjs --show 3        # print the first 3 differences
//   node tools/layers/config/diff.cjs --only SUBSTR   # cases whose id contains SUBSTR
//   node tools/layers/config/diff.cjs --order         # also require the same key order in objects
//
// Cases whose configuration file is JavaScript or TypeScript are counted apart. They are run
// twice: as they are, where fknip evaluates the file, and with `--evaluated`, where the tool
// hands fknip-config the value knip got from it (the `load` event of the recording), which
// tells a mistake of the evaluation from one of what comes after it.
//
// What the comparison leaves out, and why:
//   options.createdFrom         "cli" or "api": how knip was started, not a result.
//   options.isShowProgress      depends on whether stdout is a terminal; knip leaves it
//   options.isFixFiles          undefined (absent) where fknip writes `false`. The three
//   options.isUseTscFiles       keys are compared as booleans, absent meaning false.
//   {"$function": NAME}         a function of a JS configuration: only "is a function"
//                               is compared, not its name.
//   --help, --version           fknip prints its own name and version: for these two
//                               cases only the exit status is compared (the help text has
//                               a unit test).
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { spawnSync } = require("node:child_process");
const { loadCases, KNIP } = require("../../parity/cases.cjs");

const ROOT = path.join(__dirname, "../../..");
const PROBE = path.join(ROOT, "build/parity/probe");
const EXPECTED = path.join(ROOT, "build/parity/expected");
const args = process.argv.slice(2);
const value = name => {
  const at = args.indexOf(name);
  return at < 0 ? undefined : args[at + 1];
};
const bin = value("--bin") || path.join(ROOT, "build/fknip-config");
const show = Number(value("--show") || 0);
const only = value("--only") || "";
const strictOrder = args.includes("--order");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "config-diff-"));

const JS_CONFIG = /\.(js|mjs|cjs|ts|mts|cts)$/;
const LOOSE_BOOLEANS = ["isShowProgress", "isFixFiles", "isUseTscFiles"];

// The same value with object keys sorted (unless --order) and function names dropped.
const canonical = v => {
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === "object") {
    if ("$function" in v) return { $function: "" };
    const keys = Object.keys(v);
    if (!strictOrder) keys.sort();
    const out = {};
    for (const k of keys) out[k] = canonical(v[k]);
    return out;
  }
  return v;
};
const normalize = event => {
  if (!event) return event;
  const e = JSON.parse(JSON.stringify(event));
  if (e.t === "options") {
    delete e.options.createdFrom;
    for (const k of LOOSE_BOOLEANS) e.options[k] = Boolean(e.options[k]);
  }
  const out = canonical(e);
  // The order of the keys of `options` itself says nothing: knip sets some of them late.
  if (out.t === "options") out.options = Object.fromEntries(Object.keys(out.options).sort().map(k => [k, out.options[k]]));
  return out;
};
// The first place two values differ, as a path and the two values.
const firstDiff = (a, b, at = "") => {
  if (JSON.stringify(a) === JSON.stringify(b)) return undefined;
  if (a && b && typeof a === "object" && typeof b === "object" && Array.isArray(a) === Array.isArray(b)) {
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])];
    for (const k of keys) {
      const d = firstDiff(a[k], b[k], `${at}/${k}`);
      if (d) return d;
    }
    return `${at}: key order ${JSON.stringify(Object.keys(a))} vs ${JSON.stringify(Object.keys(b))}`;
  }
  const cut = v => {
    const s = JSON.stringify(v);
    return s === undefined ? "(absent)" : s.length > 300 ? `${s.slice(0, 300)}…` : s;
  };
  return `${at}:\n      knip : ${cut(a)}\n      fknip: ${cut(b)}`;
};
const readEvents = file => {
  const out = [];
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    if (!line) continue;
    const m = /^\{"t":"([a-zA-Z]+)"/.exec(line);
    if (m && (m[1] === "options" || m[1] === "workspaces" || m[1] === "load" || m[1] === "issues" || m[1] === "state")) out.push(JSON.parse(line));
  }
  return out;
};
const run = (c, extra) => {
  const r = spawnSync(bin, [path.join(KNIP, c.cwd), ...extra, "--", "--reporter", "json", ...c.flags], { encoding: "utf8", maxBuffer: 1 << 30 });
  const events = {};
  for (const line of (r.stdout || "").split("\n")) {
    if (!line.startsWith('{"t":"')) continue;
    try {
      const e = JSON.parse(line);
      events[e.t] ??= e;
    } catch {
      events.broken = line;
    }
  }
  return { status: r.status, signal: r.signal, stdout: r.stdout, stderr: r.stderr, events };
};
// The differences between a recording and a run, as text; empty when there is none.
const compare = (c, want, got) => {
  const diffs = [];
  if (got.signal || got.status === null) diffs.push(`fknip-config died: ${got.signal} ${got.stderr.slice(0, 300)}`);
  for (const t of ["options", "workspaces"]) {
    const d = firstDiff(normalize(want[t]), normalize(got.events[t]), t);
    if (d) diffs.push(d);
  }
  // The hints the chief gives (unused `workspaces` keys, unused ignored workspaces,
  // top-level entry and project): in knip they are among the hints of the `issues` event.
  // With `--workspace` knip's collector drops the hints that belong to no selected
  // workspace, these among them: nothing to compare then.
  if (want.issues && want.workspaces && !want.workspaces.selected) {
    const all = want.issues.collected.configurationHints || [];
    const ofType = type => [...new Set(all.filter(h => h.type === type).map(h => h.identifier))];
    const wanted = {
      t: "hints",
      workspaces: ofType("workspaces"),
      ignoreWorkspaces: ofType("ignoreWorkspaces"),
      topLevel: all.filter(h => h.type === "entry-top-level" || h.type === "project-top-level").map(h => ({ type: h.type, identifier: h.identifier })),
    };
    const d = firstDiff(wanted, got.events.hints, "hints");
    if (d) diffs.push(d);
  }
  // The ignore lists of each workspace (`Chief.ignores`): knip's dependency deputy keeps
  // them, with the configuration key of each entry, in the `state` event. The deputy
  // drops a string that ends with `!` outside production mode (and the `!` in it), keeps
  // the first of equal entries and makes regular expressions of strings; done here too.
  if (want.state && got.events.ignores) {
    const manifests = new Map(want.state.deputy._manifests.$map);
    const isProduction = want.options.options.isProduction;
    const regexLike = /[*+\\(|{^$]/;
    const toRegexOrString = id => {
      if (typeof id !== "string" || !regexLike.test(id)) return id;
      try {
        const re = new RegExp(id);
        return { $regexp: re.source, flags: re.flags };
      } catch {
        return id;
      }
    };
    for (const [name, lists] of got.events.ignores.workspaces) {
      const manifest = manifests.get(name);
      if (!manifest) continue;
      for (const list of ["ignoreDependencies", "ignoreBinaries", "ignoreUnresolved"]) {
        const wanted = manifest.ignoreConfigKeys[list].$map.map(([p, key]) => [p, typeof key === "string" ? key : null]);
        const seen = new Set();
        const mine = [];
        for (const [p, key] of lists[list]) {
          let id = p;
          if (typeof id === "string" && list !== "ignoreUnresolved") {
            if (!isProduction && id.endsWith("!")) continue;
            id = id.replace(/!$/, "");
          }
          if (typeof id === "string" && seen.has(id)) continue;
          seen.add(id);
          mine.push([toRegexOrString(id), key]);
        }
        const d = firstDiff(wanted, mine, `ignores/${name}/${list}`);
        if (d) diffs.push(d);
      }
    }
  }
  // What knip warns about on the way (a workspace manifest that is not JSON...).
  const warnings = text => text.split("\n").filter(line => line.startsWith("WARNING: ")).join("\n");
  const expectedStderr = fs.readFileSync(path.join(EXPECTED, c.id, "stderr"), "utf8");
  if (want.workspaces && warnings(expectedStderr) !== warnings(got.stderr)) diffs.push(`warnings:\n      knip : ${JSON.stringify(warnings(expectedStderr))}\n      fknip: ${JSON.stringify(warnings(got.stderr))}`);
  if (!want.options || !want.workspaces) {
    const dir = path.join(EXPECTED, c.id);
    const code = Number(fs.readFileSync(path.join(dir, "code"), "utf8").trim());
    const stderr = fs.readFileSync(path.join(dir, "stderr"), "utf8");
    if (code !== got.status) diffs.push(`exit status: knip ${code}, fknip ${got.status}`);
    const informational = c.flags.includes("--help") || c.flags.includes("--version");
    if (!informational && stderr !== got.stderr) diffs.push(`stderr:\n      knip : ${JSON.stringify(stderr)}\n      fknip: ${JSON.stringify(got.stderr)}`);
  }
  return diffs;
};

const main = () => {
  const groups = {
    data: { title: "cases without a JS/TS configuration file", total: 0, same: 0, failing: [] },
    jsPlain: { title: "JS/TS configuration, evaluated by fknip", total: 0, same: 0, failing: [] },
    jsEvaluated: { title: "JS/TS configuration, value handed over with --evaluated", total: 0, same: 0, failing: [] },
  };
  let shown = 0;
  const record = (group, c, diffs) => {
    const g = groups[group];
    g.total++;
    if (diffs.length === 0) {
      g.same++;
      return;
    }
    g.failing.push(c.id);
    if (shown < show) {
      shown++;
      console.log(`--- ${c.id} [${group}]  (${c.cwd} ${c.flags.join(" ")})`);
      for (const d of diffs) console.log(`    ${d}`);
    }
  };

  for (const c of loadCases().cases) {
    if (only && !c.id.includes(only)) continue;
    const file = path.join(PROBE, `${c.id}.jsonl`);
    if (!fs.existsSync(file)) continue;
    const recorded = readEvents(file);
    const want = {};
    for (const e of recorded) if (e.t !== "load") want[e.t] ??= e;
    // The configuration file of the run: from the options, or (when knip failed while
    // loading it) the --config flag.
    let configFile = want.options?.options.configFilePath;
    if (!configFile) {
      const at = c.flags.findIndex(f => f === "-c" || f === "--config");
      const flag = at >= 0 ? c.flags[at + 1] : c.flags.find(f => f.startsWith("--config="))?.slice(9);
      if (flag) configFile = path.resolve(KNIP, c.cwd, flag);
    }
    if (!configFile || !JS_CONFIG.test(configFile) || !fs.existsSync(configFile)) {
      record("data", c, compare(c, want, run(c, [])));
      continue;
    }
    record("jsPlain", c, compare(c, want, run(c, [])));
    const load = recorded.find(e => e.t === "load" && e.file === configFile);
    if (!load || !("value" in load)) {
      record("jsEvaluated", c, want.options ? ["no load event with a value for the configuration file"] : []);
      continue;
    }
    const handed = path.join(tmp, "evaluated.json");
    fs.writeFileSync(handed, JSON.stringify(load.value));
    record("jsEvaluated", c, compare(c, want, run(c, ["--evaluated", handed])));
  }
  fs.rmSync(tmp, { recursive: true, force: true });

  let failed = false;
  for (const g of Object.values(groups)) {
    console.log(`${g.title}: ${g.same}/${g.total} identical`);
    if (g.failing.length) {
      failed = true;
      console.log(`  differing: ${g.failing.slice(0, 40).join(" ")}${g.failing.length > 40 ? ` … (${g.failing.length})` : ""}`);
    }
  }
  process.exit(failed ? 1 : 0);
};

if (require.main === module) main();
else module.exports = { normalize, firstDiff };
