#!/usr/bin/env node
// Dev tool: compares the graph build and the analysis of fknip (`build/fknip-graph`) with
// what the real knip computed, stage by stage, for every recorded parity case.
//
//   node tools/layers/graph/diff.cjs                       # every case of build/parity/probe
//   node tools/layers/graph/diff.cjs --only exports        # cases whose id contains the text
//   node tools/layers/graph/diff.cjs --show 3              # print the first 3 differing cases in full
//   node tools/layers/graph/diff.cjs --stage graph         # with --show: only differences at this stage
//   node tools/layers/graph/diff.cjs --list                # list every differing case, with its first stage
//   node tools/layers/graph/diff.cjs --all-groups          # name every fixture group that differs
//   node tools/layers/graph/diff.cjs --only ID --dump DIR  # also write, per case, the replay file, the
//                                                   # command line and both sides of each stage
//                                                   # (indented JSON) into DIR
//   node tools/layers/graph/diff.cjs --jobs 8 --bin build/fknip-graph
//   node tools/layers/graph/diff.cjs --real DIR --recording FILE [-- knip flags]
//                                                   # one run outside the parity cases: FILE is
//                                                   # what `tools/layers/graph/probe.cjs run DIR FILE`
//                                                   # recorded
//
// The stages are the events `build`, `graph`, `state` and `issues` of tools/probe, in the
// order a run produces them; a case counts at a stage when the event is identical: same
// values, same order of elements, same order of keys. The plugin layer is not part of the
// comparison: fknip-graph is given what knip's plugins returned (the `enabled` and `inputs`
// events, and the events of tools/layers/graph/probe.cjs, which must have been recorded:
// `node tools/layers/graph/probe.cjs install && node tools/layers/graph/probe.cjs record`). The facts of a
// file come from the recording (its `file` event) only where fknip cannot compute them
// without the plugins: files read by a compiler of a plugin or of the configuration, and
// the files in tools/layers/graph/plugin-files.txt, whose facts a plugin's visitor changes
// (the files `node tools/layers/extract/diff.cjs --files` prints). The inputs of the
// scripts found in source files are taken from the recording too (`scriptInputs`), as the
// plugins say how their binaries read arguments; with --own-scripts fknip reads the
// scripts itself, without plugins.
//
// What is not compared, because nothing reads it:
// - the order of the properties of one issue and of one hint (knip's depends on the code
//   path that made it); the order of files and of issues in a file is compared;
// - an empty `jsDocTags` set of an import (knip has either none or an empty one);
// - `unusedIgnorePatterns` is compared as the list of its hints, without the matchers.
const fs = require("fs");
const os = require("os");
const reference = require("../../reference.cjs");
const path = require("path");
const { spawn } = require("child_process");
const { loadCases, KNIP } = require("../../parity/cases.cjs");

const ROOT = path.resolve(__dirname, "../../..");
const args = process.argv.slice(2);
const split = args.indexOf("--");
const own = split < 0 ? args : args.slice(0, split);
const extraFlags = split < 0 ? [] : args.slice(split + 1);
const opt = name => {
  const i = own.indexOf(name);
  return i < 0 ? undefined : own[i + 1];
};
const flag = name => own.includes(name);
const PROBE = path.join(ROOT, "build/parity/probe");
const EXTRA = path.join(ROOT, "build/parity/graph-probe");
const BIN = path.resolve(opt("--bin") ?? path.join(ROOT, "build/fknip-graph"));
const PLUGIN_FILES = opt("--plugin-files") ?? path.join(__dirname, "plugin-files.txt");
const only = opt("--only");
const show = Number(opt("--show") ?? 0);
const showStage = opt("--stage");
const jobs = Number(opt("--jobs") ?? Math.max(2, os.cpus().length - 2));
const ownScripts = flag("--own-scripts");
const dump = opt("--dump") ? path.resolve(opt("--dump")) : undefined;
const groupsShown = flag("--all-groups") ? Infinity : 24;
const STAGES = ["build", "graph", "state", "issues"];
const JS_CONFIG = /\.(js|mjs|cjs|ts|mts|cts)$/;
const JS_EXTENSIONS = new Set([".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx", ".mts", ".cts"]);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fknip-graph-diff-"));

// The files whose facts need a plugin visitor: one per line, relative to knip's fixtures.
const pluginFiles = new Set();
if (fs.existsSync(PLUGIN_FILES)) {
  for (const line of fs.readFileSync(PLUGIN_FILES, "utf8").split("\n")) {
    if (line) pluginFiles.add(path.join(reference.KNIP, "fixtures", line));
  }
}

const readLines = file => (fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean) : []);
const kindOf = line => /^\{"t":"([A-Za-z]+)"/.exec(line)?.[1];

// ---- normalisation ----------------------------------------------------------------

const sortKeys = o => Object.fromEntries(Object.keys(o).sort().map(k => [k, o[k]]));
const normImport = i => {
  if (i && i.jsDocTags && i.jsDocTags.$set && i.jsDocTags.$set.length === 0) {
    const { jsDocTags, ...rest } = i;
    return rest;
  }
  return i;
};
const normGlob = g => {
  if (g.filter && typeof g.filter === "object" && "$regexp" in g.filter) {
    return { ...g, filter: g.filter.flags ? `/${g.filter.$regexp}/${g.filter.flags}` : g.filter.$regexp };
  }
  return g;
};
const normNode = node => {
  const imports = { ...node.imports };
  for (const k of ["external", "unresolved", "imports"]) {
    if (imports[k]?.$set) imports[k] = { $set: imports[k].$set.map(normImport) };
  }
  return { ...node, imports, importGlobs: (node.importGlobs ?? []).map(normGlob) };
};
const normCollected = c => {
  const issues = {};
  for (const [type, files] of Object.entries(c.issues)) {
    issues[type] = {};
    for (const [file, byKey] of Object.entries(files)) {
      issues[type][file] = {};
      for (const [k, issue] of Object.entries(byKey)) issues[type][file][k] = sortKeys(issue);
    }
  }
  return { ...c, issues, configurationHints: c.configurationHints.map(sortKeys), tagHints: { $set: (c.tagHints.$set ?? c.tagHints).map(sortKeys) } };
};
const normalize = event => {
  if (!event) return event;
  if (event.t === "graph") return { t: "graph", graph: { $map: event.graph.$map.map(([file, node]) => [file, normNode(node)]) } };
  if (event.t === "issues") return { t: "issues", collected: normCollected(event.collected) };
  if (event.t === "state") {
    const unused = (event.unusedIgnorePatterns ?? []).flatMap(u => (u.hints ? u.hints : [u])).map(sortKeys);
    return { ...event, collected: normCollected(event.collected), unusedIgnorePatterns: unused };
  }
  return event;
};

// ---- comparison -------------------------------------------------------------------

const brief = v => {
  const s = JSON.stringify(v);
  return s === undefined ? "undefined" : s.length > 300 ? `${s.slice(0, 300)}…` : s;
};
// The first difference between what knip has (`want`) and what fknip has (`got`).
const firstDiff = (want, got, at = "") => {
  if (want === got) return undefined;
  if (typeof want !== typeof got || want === null || got === null || typeof want !== "object") {
    return `${at}: knip ${brief(want)}, fknip ${brief(got)}`;
  }
  if (Array.isArray(want) !== Array.isArray(got)) return `${at}: knip ${brief(want)}, fknip ${brief(got)}`;
  if (Array.isArray(want)) {
    const n = Math.min(want.length, got.length);
    for (let i = 0; i < n; i++) {
      // A `[key, value]` pair of a map is named by its key.
      const named = Array.isArray(want[i]) && want[i].length === 2 && typeof want[i][0] === "string" && Array.isArray(got[i]) && got[i][0] === want[i][0];
      const d = named ? firstDiff(want[i][1], got[i][1], `${at}[${want[i][0].replace(KNIP, "")}]`) : firstDiff(want[i], got[i], `${at}[${i}]`);
      if (d) return d;
    }
    if (want.length !== got.length) {
      const more = want.length > got.length ? want : got;
      return `${at}: knip has ${want.length} items, fknip ${got.length}; first extra of ${want.length > got.length ? "knip" : "fknip"}: ${brief(more[n])}`;
    }
    return undefined;
  }
  const wk = Object.keys(want);
  const gk = Object.keys(got);
  for (const k of wk) {
    if (!(k in got)) return `${at}.${k}: missing in fknip (knip ${brief(want[k])})`;
    const d = firstDiff(want[k], got[k], `${at}.${k}`);
    if (d) return d;
  }
  for (const k of gk) if (!(k in want)) return `${at}.${k}: only in fknip (${brief(got[k])})`;
  if (wk.join("\u0000") !== gk.join("\u0000")) return `${at}: key order: knip ${wk.join(",")}; fknip ${gk.join(",")}`;
  return undefined;
};

// ---- one run ----------------------------------------------------------------------

// The replay file of a run: the plugin layer's events, and the `file` events fknip takes
// its facts from.
const replayLines = (recorded, extra) => {
  const out = [];
  const pluginExtensions = new Set();
  for (const line of extra) {
    const extraKind = kindOf(line);
    if (extraKind === "scriptInputs" && ownScripts) continue;
    if (extraKind === "compiled") continue;
    out.push(line);
    if (extraKind === "compilers") {
      const e = JSON.parse(line);
      const included = new Set(e.included);
      for (const ext of e.all) if (!included.has(ext)) pluginExtensions.add(ext);
      for (const ext of e.custom) pluginExtensions.add(ext);
      for (const ext of e.entry) pluginExtensions.add(ext);
    }
  }
  for (const line of extra) {
    if (kindOf(line) !== "compiled") continue;
    const e = JSON.parse(line);
    if (pluginExtensions.has(path.extname(e.file))) out.push(line);
  }
  const seen = new Set();
  for (const line of recorded) {
    const kind = kindOf(line);
    if (kind === "enabled" || kind === "inputs") out.push(line);
    else if (kind === "file") {
      const file = /^\{"t":"file","file":("(?:[^"\\]|\\.)*")/.exec(line);
      if (!file) continue;
      const filePath = JSON.parse(file[1]);
      const ext = path.extname(filePath);
      if (seen.has(filePath)) continue;
      if (pluginFiles.has(filePath) || (!JS_EXTENSIONS.has(ext) && pluginExtensions.has(ext))) {
        seen.add(filePath);
        const e = JSON.parse(line);
        out.push(JSON.stringify({ t: "file", file: e.file, node: e.node }));
      }
    }
  }
  return out;
};

const runBin = argv =>
  new Promise(done => {
    const child = spawn(BIN, argv, { stdio: ["ignore", "pipe", "pipe"] });
    const chunks = [];
    const errs = [];
    child.stdout.on("data", c => chunks.push(c));
    child.stderr.on("data", c => errs.push(c));
    const timer = setTimeout(() => child.kill("SIGKILL"), 120000);
    child.on("close", (status, signal) => {
      clearTimeout(timer);
      done({ status, signal, stdout: Buffer.concat(chunks).toString("utf8"), stderr: Buffer.concat(errs).toString("utf8") });
    });
  });

// Compares one run. Returns { stage: undefined (identical) | text (first difference) }.
const compareRun = async (id, dir, flags, recorded, extra) => {
  const want = {};
  let configFile;
  let load;
  for (const line of recorded) {
    const kind = kindOf(line);
    if (STAGES.includes(kind)) want[kind] ??= normalize(JSON.parse(line));
    else if (kind === "options" && configFile === undefined) configFile = JSON.parse(line).options.configFilePath ?? "";
  }
  if (!configFile) {
    const at = flags.findIndex(f => f === "-c" || f === "--config");
    const named = at >= 0 ? flags[at + 1] : flags.find(f => f.startsWith("--config="))?.slice(9);
    if (named) configFile = path.resolve(dir, named);
  }
  const argv = [dir];
  const base = path.join(tmp, id.replace(/[^A-Za-z0-9_.@-]/g, "_").slice(0, 150) + "-" + process.hrtime.bigint());
  const replay = `${base}.replay.jsonl`;
  fs.writeFileSync(replay, replayLines(recorded, extra).join("\n") + "\n");
  argv.push("--replay", replay);
  if (configFile && JS_CONFIG.test(configFile)) {
    for (const line of recorded) {
      if (kindOf(line) !== "load") continue;
      const e = JSON.parse(line);
      if (e.file === configFile && "value" in e) {
        load = e;
        break;
      }
    }
    if (load) {
      fs.writeFileSync(`${base}.evaluated.json`, JSON.stringify(load.value));
      argv.push("--evaluated", `${base}.evaluated.json`);
    }
  }
  argv.push("--", "--reporter", "json", ...flags);
  const result = await runBin(argv);
  if (dump) {
    fs.mkdirSync(dump, { recursive: true });
    const name = id.replace(/[^A-Za-z0-9_.@-]/g, "_").slice(0, 150);
    const kept = argv.map(a => (a === replay ? path.join(dump, `${name}.replay.jsonl`) : a === `${base}.evaluated.json` ? path.join(dump, `${name}.evaluated.json`) : a));
    fs.copyFileSync(replay, path.join(dump, `${name}.replay.jsonl`));
    if (load) fs.copyFileSync(`${base}.evaluated.json`, path.join(dump, `${name}.evaluated.json`));
    fs.writeFileSync(path.join(dump, `${name}.command.txt`), `${[BIN, ...kept].map(a => (/^[A-Za-z0-9_.\/=@:-]+$/.test(a) ? a : `'${a}'`)).join(" ")}\n`);
    fs.writeFileSync(path.join(dump, `${name}.stderr.txt`), result.stderr);
  }
  fs.rmSync(replay, { force: true });
  fs.rmSync(`${base}.evaluated.json`, { force: true });
  const got = {};
  for (const line of result.stdout.split("\n")) {
    const kind = kindOf(line);
    if (STAGES.includes(kind)) {
      try {
        got[kind] ??= normalize(JSON.parse(line));
      } catch {
        got[kind] ??= { t: kind, $unparsable: line.slice(0, 200) };
      }
    }
  }
  if (dump) {
    const name = id.replace(/[^A-Za-z0-9_.@-]/g, "_").slice(0, 150);
    for (const stage of STAGES) {
      if (want[stage]) fs.writeFileSync(path.join(dump, `${name}.${stage}.knip.json`), JSON.stringify(want[stage], null, 1) + "\n");
      if (got[stage]) fs.writeFileSync(path.join(dump, `${name}.${stage}.fknip.json`), JSON.stringify(got[stage], null, 1) + "\n");
    }
  }
  const diffs = {};
  const crashed = result.signal || (result.status !== 0 && Object.keys(got).length === 0 && Object.keys(want).length > 0);
  for (const stage of STAGES) {
    if (!want[stage] && !got[stage]) diffs[stage] = undefined;
    else if (!got[stage]) diffs[stage] = crashed ? `fknip-graph failed (${result.signal ?? `status ${result.status}`}): ${result.stderr.trim().slice(0, 300)}` : "no event from fknip";
    else if (!want[stage]) diffs[stage] = "no event from knip";
    else diffs[stage] = firstDiff(want[stage], got[stage], stage);
  }
  return diffs;
};

// ---- main -------------------------------------------------------------------------

const groupOf = cwd => {
  const rest = cwd.replace(/^fixtures\//, "").split("/");
  return rest[0] === "plugins" ? `plugins/${rest[1]}` : rest[0];
};

const main = async () => {
  if (!fs.existsSync(BIN)) {
    console.error(`missing ${BIN}: run tools/iso.sh build apps/fknip-graph -o ${BIN}`);
    process.exit(2);
  }
  const real = opt("--real");
  if (real) {
    const recording = readLines(path.resolve(opt("--recording")));
    const extraKinds = new Set(["compilers", "sourceMaps", "handle", "loadError", "patterns", "scriptInputs", "compiled"]);
    const diffs = await compareRun("real", path.resolve(real), extraFlags, recording.filter(l => !extraKinds.has(kindOf(l))), recording.filter(l => extraKinds.has(kindOf(l))));
    let failed = false;
    for (const stage of STAGES) {
      console.log(`${stage}: ${diffs[stage] === undefined ? "identical" : `different\n    ${diffs[stage]}`}`);
      if (diffs[stage] !== undefined) failed = true;
    }
    fs.rmSync(tmp, { recursive: true, force: true });
    process.exit(failed ? 1 : 0);
  }
  const cases = loadCases().cases.filter(c => (!only || c.id.includes(only)) && fs.existsSync(path.join(PROBE, `${c.id}.jsonl`)));
  const results = new Array(cases.length);
  let next = 0;
  const worker = async () => {
    while (next < cases.length) {
      const i = next++;
      const c = cases[i];
      results[i] = await compareRun(c.id, path.join(KNIP, c.cwd), c.flags, readLines(path.join(PROBE, `${c.id}.jsonl`)), readLines(path.join(EXTRA, `${c.id}.jsonl`)));
    }
  };
  await Promise.all(Array.from({ length: jobs }, worker));
  fs.rmSync(tmp, { recursive: true, force: true });

  const totals = Object.fromEntries(STAGES.map(s => [s, { same: 0, total: 0, groups: new Map() }]));
  let allSame = 0;
  let shown = 0;
  const listed = [];
  cases.forEach((c, i) => {
    const diffs = results[i];
    const group = groupOf(c.cwd);
    let first;
    for (const stage of STAGES) {
      const t = totals[stage];
      t.total++;
      const g = t.groups.get(group) ?? { same: 0, total: 0 };
      t.groups.set(group, g);
      g.total++;
      if (diffs[stage] === undefined) {
        t.same++;
        g.same++;
      } else first ??= stage;
    }
    if (!first) allSame++;
    else {
      listed.push(`${first.padEnd(6)} ${c.id}`);
      if (shown < show && (!showStage || first === showStage)) {
        shown++;
        console.log(`--- ${c.id}  (${c.cwd} ${c.flags.join(" ")})`);
        for (const stage of STAGES) if (diffs[stage] !== undefined) console.log(`    ${diffs[stage]}`);
      }
    }
  });
  if (flag("--list")) for (const line of listed) console.log(line);
  for (const stage of STAGES) {
    const t = totals[stage];
    console.log(`${stage}: ${t.same}/${t.total} identical`);
    const differing = [...t.groups].filter(([, g]) => g.same !== g.total);
    if (differing.length) {
      const names = differing.map(([name, g]) => `${name} ${g.total - g.same}/${g.total}`);
      console.log(`  different (${differing.length} groups): ${names.slice(0, groupsShown).join(", ")}${names.length > groupsShown ? ", …" : ""}`);
    }
  }
  console.log(`cases identical at every stage: ${allSame}/${cases.length}`);
  process.exit(allSame === cases.length ? 0 : 1);
};

main();
