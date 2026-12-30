#!/usr/bin/env node
// Dev tool: compares what `fknip.plugins` computes with what the real knip computed.
//
// For every parity case (`tools/parity/cases.cjs`) runs
// `build/fknip-plugins DIR --loads build/parity/probe/<id>.jsonl -- FLAGS` and compares the
// events it prints with the ones the instrumented knip recorded in that file:
//
//   enabled   the plugins that are on in each workspace
//   plugin    each run of a plugin: patterns, configuration files found, inputs
//   inputs    everything the scripts and the plugins of a workspace returned, in order
//   errors    the "Error loading ..." lines of standard error
//
// The value of each JavaScript or TypeScript configuration file is taken from the `load`
// events of the recording, so the result does not depend on `fknip.eval`. With `--eval`
// nothing is handed over and fknip evaluates the files itself.
//
//   tools/iso.sh build apps/fknip-plugins -o build/fknip-plugins
//   node tools/layers/plugins/diff.cjs                  # the table, one line per plugin
//   node tools/layers/plugins/diff.cjs --show 3         # print the first 3 differences
//   node tools/layers/plugins/diff.cjs --only SUBSTR    # cases whose id contains SUBSTR
//   node tools/layers/plugins/diff.cjs --plugin NAME    # show differences of this plugin only
//   node tools/layers/plugins/diff.cjs --jobs 8         # cases run at the same time (default 4)
//   node tools/layers/plugins/diff.cjs --ported         # table rows of fully ported plugins only
//   node tools/layers/plugins/diff.cjs --eval           # fknip evaluates the configuration files
//
// A `plugin` event that differs while fknip lacks a function of that plugin is counted
// under "unported", not under "different"; one that lacks configuration files another,
// unported plugin of the workspace hands over is counted under "upstream". The `inputs` and `enabled` events of a
// workspace are counted the same way when one of the plugins in it lacks a function.
const fs = require("node:fs");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");
const { loadCases, KNIP } = require("../../parity/cases.cjs");

const ROOT = path.join(__dirname, "../../..");
const PROBE = path.join(ROOT, "build/parity/probe");
const EXPECTED = path.join(ROOT, "build/parity/expected");
const args = process.argv.slice(2);
const value = name => {
  const at = args.indexOf(name);
  return at < 0 ? undefined : args[at + 1];
};
const bin = value("--bin") || path.join(ROOT, "build/fknip-plugins");
const show = Number(value("--show") || 0);
const only = value("--only") || "";
const onlyPlugin = value("--plugin") || "";
const useEval = args.includes("--eval");
const portedOnly = args.includes("--ported");
const jobs = Math.max(1, Number(value("--jobs") || 4));
const JS_CONFIG = /\.(js|mjs|cjs|ts|mts|cts)$/;

const cleanInput = input => {
  const out = {};
  for (const key of Object.keys(input).sort()) {
    const v = input[key];
    if (v === undefined || v === false || v === "" || v === null) continue;
    out[key] = v;
  }
  return out;
};
const normalPlugin = e => JSON.stringify({ patterns: e.patterns, resolved: Boolean(e.isResolvedConfigFiles), files: e.configFilePaths, inputs: (e.inputs ?? []).map(cleanInput) });
const normalInputs = e => JSON.stringify((e.inputs ?? []).map(cleanInput));
const cut = s => (s.length > 1500 ? `${s.slice(0, 1500)}…` : s);
// Where two lists of inputs first differ.
const inputsDiff = (want, got) => {
  const a = (want ?? []).map(i => JSON.stringify(cleanInput(i)));
  const b = (got ?? []).map(i => JSON.stringify(cleanInput(i)));
  const lines = [];
  const missing = a.filter(x => !b.includes(x));
  const extra = b.filter(x => !a.includes(x));
  for (const x of missing.slice(0, 6)) lines.push(`      knip only : ${cut(x)}`);
  for (const x of extra.slice(0, 6)) lines.push(`      fknip only: ${cut(x)}`);
  if (!missing.length && !extra.length) {
    const at = a.findIndex((x, i) => x !== b[i]);
    lines.push(`      same inputs, ${a.length} vs ${b.length}, order differs from #${at}: knip ${cut(a[at] ?? "(end)")} / fknip ${cut(b[at] ?? "(end)")}`);
  }
  return lines.join("\n");
};

const readRecording = file => {
  const out = [];
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    const m = /^\{"t":"([a-zA-Z]+)"/.exec(line);
    if (m && (m[1] === "options" || m[1] === "enabled" || m[1] === "plugin" || m[1] === "inputs" || m[1] === "load")) out.push(JSON.parse(line));
  }
  return out;
};

const stats = new Map(); // plugin -> { events, same, different, unported, enabledWrong }
const stat = name => {
  if (!stats.has(name)) stats.set(name, { events: 0, same: 0, different: 0, unported: 0, upstream: 0, enabledWrong: 0, cases: new Set() });
  return stats.get(name);
};
const totals = { cases: 0, casesSame: 0, failed: [], enabled: [0, 0, 0], inputs: [0, 0, 0], errors: [0, 0], crashed: 0 };
let shown = 0;
const print = (c, text) => {
  if (shown >= show) return;
  shown++;
  console.log(`--- ${c.id}  (${c.cwd} ${c.flags.join(" ")})\n${text}`);
};

// Runs fknip-plugins on one case; answers nothing for a case without an `enabled` event.
const runCase = async c => {
  const file = path.join(PROBE, `${c.id}.jsonl`);
  if (!fs.existsSync(file)) return undefined;
  const recorded = readRecording(file);
  const want = { enabled: recorded.filter(e => e.t === "enabled"), plugin: recorded.filter(e => e.t === "plugin"), inputs: recorded.filter(e => e.t === "inputs") };
  if (want.enabled.length === 0) return undefined;
  const extra = useEval ? [] : ["--loads", file];
  const options = recorded.find(e => e.t === "options");
  const configFile = options?.options.configFilePath;
  let handed;
  if (configFile && JS_CONFIG.test(configFile)) {
    const load = recorded.find(e => e.t === "load" && e.file === configFile);
    if (load && "value" in load) {
      handed = path.join(ROOT, "build", `plugins-diff-${process.pid}-${c.id}.json`);
      fs.writeFileSync(handed, JSON.stringify(load.value));
      extra.push("--evaluated", handed);
    }
  }
  const r = await new Promise(done => {
    const child = spawn(bin, [path.join(KNIP, c.cwd), ...extra, "--", "--reporter", "json", ...c.flags], { stdio: ["ignore", "pipe", "pipe"] });
    const out = [];
    const err = [];
    child.stdout.on("data", chunk => out.push(chunk));
    child.stderr.on("data", chunk => err.push(chunk));
    child.on("error", error => done({ status: null, stdout: "", stderr: String(error) }));
    child.on("close", (status, signal) => done({ status, signal, stdout: Buffer.concat(out).toString(), stderr: Buffer.concat(err).toString() }));
  });
  if (handed) fs.rmSync(handed, { force: true });
  return { want, r };
};

// The cases run `--jobs` at a time and are compared in their own order, so the output does
// not depend on which one ends first.
const compareAll = async () => {
const cases = loadCases().cases.filter(c => !only || c.id.includes(only));
const pending = new Map();
let next = 0;
const start = () => {
  while (next < cases.length && pending.size < jobs * 4 && running < jobs) {
    const at = next++;
    running++;
    pending.set(at, runCase(cases[at]).finally(() => {
      running--;
      start();
    }));
  }
};
let running = 0;
for (let at = 0; at < cases.length; at++) {
  start();
  const c = cases[at];
  const result = await pending.get(at);
  pending.delete(at);
  start();
  if (!result) continue;
  const { want, r } = result;
  totals.cases++;
  const got = { enabled: [], plugin: [], inputs: [], errors: undefined };
  for (const line of (r.stdout || "").split("\n")) {
    if (!line.startsWith('{"t":"')) continue;
    const e = JSON.parse(line);
    if (e.t === "errors") got.errors = e;
    else got[e.t]?.push(e);
  }
  if (r.status !== 0 || !got.errors) {
    totals.failed.push(c.id);
    print(c, `    fknip-plugins ended with status ${r.status} ${r.signal ?? ""}: ${(r.stderr || "").slice(0, 400)}`);
    continue;
  }
  let caseSame = true;

  // Workspaces where a plugin with a missing function ran: differences there are expected.
  const unportedIn = new Set();
  for (const e of got.plugin) if (e.unported) unportedIn.add(e.workspace);

  // enabled
  const gotEnabled = new Map(got.enabled.map(e => [e.workspace, e.plugins]));
  const unportedEnabled = new Set();
  for (const e of want.enabled) {
    const mine = gotEnabled.get(e.workspace);
    const same = mine && JSON.stringify(mine) === JSON.stringify(e.plugins);
    totals.enabled[same ? 0 : 1]++;
    if (same) continue;
    caseSame = false;
    const wrong = [...e.plugins.filter(p => !(mine ?? []).includes(p)).map(p => `-${p}`), ...(mine ?? []).filter(p => !e.plugins.includes(p)).map(p => `+${p}`)];
    for (const w of wrong) {
      const s = stat(w.slice(1));
      s.enabledWrong++;
      s.cases.add(c.id);
    }
    unportedEnabled.add(e.workspace);
    if (!onlyPlugin || wrong.some(w => w.slice(1) === onlyPlugin)) print(c, `    enabled in ${e.workspace}: ${mine ? wrong.join(" ") : "workspace missing in fknip"}`);
  }

  // plugin runs: the n-th run of a plugin in a workspace against the n-th of the recording
  const runsOf = list => {
    const out = new Map();
    for (const e of list) {
      const key = `${e.workspace}\0${e.plugin}`;
      if (!out.has(key)) out.set(key, []);
      out.get(key).push(e);
    }
    return out;
  };
  const wantRuns = runsOf(want.plugin);
  const gotRuns = runsOf(got.plugin);
  for (const [key, list] of wantRuns) {
    const mine = gotRuns.get(key) ?? [];
    list.forEach((e, i) => {
      const s = stat(e.plugin);
      s.events++;
      const g = mine[i];
      if (g && normalPlugin(g) === normalPlugin(e)) {
        s.same++;
        return;
      }
      caseSame = false;
      s.cases.add(c.id);
      if (g?.unported) {
        s.unported++;
        return;
      }
      // A plugin that lacks a function did not hand its configuration files over: the
      // run of the plugin they are for is missing or has fewer files.
      if (unportedIn.has(e.workspace) && (!g || JSON.stringify(g.patterns) !== JSON.stringify(e.patterns))) {
        s.upstream++;
        return;
      }
      s.different++;
      if (onlyPlugin && onlyPlugin !== e.plugin) return;
      if (!g) return print(c, `    plugin ${e.plugin} in ${e.workspace}: run #${i} missing in fknip (knip: ${cut(normalPlugin(e))})`);
      const lines = [`    plugin ${e.plugin} in ${e.workspace}, run #${i}:`];
      for (const [name, a, b] of [["patterns", e.patterns, g.patterns], ["configFilePaths", e.configFilePaths, g.configFilePaths], ["isResolvedConfigFiles", Boolean(e.isResolvedConfigFiles), Boolean(g.isResolvedConfigFiles)]]) {
        if (JSON.stringify(a) !== JSON.stringify(b)) lines.push(`      ${name}: knip ${JSON.stringify(a)}\n      ${" ".repeat(name.length)}  fknip ${JSON.stringify(b)}`);
      }
      if (normalInputs(e) !== normalInputs(g)) lines.push(inputsDiff(e.inputs, g.inputs));
      print(c, lines.join("\n"));
    });
  }
  for (const [key, list] of gotRuns) {
    const theirs = wantRuns.get(key) ?? [];
    list.slice(theirs.length).forEach(g => {
      const s = stat(g.plugin);
      s.events++;
      caseSame = false;
      s.cases.add(c.id);
      if (g.unported) s.unported++;
      else {
        s.different++;
        if (!onlyPlugin || onlyPlugin === g.plugin) print(c, `    plugin ${g.plugin} in ${g.workspace}: a run knip does not have: ${cut(normalPlugin(g))}`);
      }
    });
  }

  // inputs of each workspace
  const gotInputs = new Map(got.inputs.map(e => [e.workspace, e]));
  for (const e of want.inputs) {
    const g = gotInputs.get(e.workspace);
    if (g && normalInputs(g) === normalInputs(e)) {
      totals.inputs[0]++;
      continue;
    }
    caseSame = false;
    if (unportedIn.has(e.workspace) || unportedEnabled.has(e.workspace)) {
      totals.inputs[2]++;
      continue;
    }
    totals.inputs[1]++;
    if (!onlyPlugin) print(c, `    inputs of ${e.workspace}:\n${g ? inputsDiff(e.inputs, g.inputs) : "      workspace missing in fknip"}`);
  }

  // the configuration files that failed to load
  const stderrFile = path.join(EXPECTED, c.id, "stderr");
  if (fs.existsSync(stderrFile)) {
    const expected = fs.readFileSync(stderrFile, "utf8").split("\n").map(l => l.replace(/^ERROR: /, "")).filter(l => l.startsWith("Error loading ") || l.startsWith("Please fix or visit"));
    const same = JSON.stringify(expected) === JSON.stringify(got.errors.lines);
    totals.errors[same ? 0 : 1]++;
    if (!same) {
      caseSame = false;
      if (!onlyPlugin) print(c, `    load errors:\n      knip : ${JSON.stringify(expected)}\n      fknip: ${JSON.stringify(got.errors.lines)}`);
    }
  }
  if (got.errors.crashed) totals.crashed++;
  if (caseSame) totals.casesSame++;
}
};

const printTable = () => {
// ---- the table ----
const status = spawnSync("node", [path.join(__dirname, "../../generate/plugin-registry.cjs"), "--status"], { encoding: "utf8" }).stdout || "";
const partial = new Set(status.split("\n").filter(l => /^[a-z0-9-]+: /.test(l)).map(l => l.slice(0, l.indexOf(":"))));
const complete = { has: name => !partial.has(name) };
const pad = (v, n) => String(v).padStart(n);
console.log(`${"plugin".padEnd(28)} ${pad("events", 7)} ${pad("identical", 9)} ${pad("different", 9)} ${pad("unported", 8)} ${pad("upstream", 8)} ${pad("enabled≠", 8)}  functions`);
const sum = { events: 0, same: 0, different: 0, unported: 0, upstream: 0, enabledWrong: 0 };
const portedSum = { events: 0, same: 0, different: 0, unported: 0, upstream: 0, enabledWrong: 0 };
for (const name of [...stats.keys()].sort()) {
  const s = stats.get(name);
  for (const k of Object.keys(sum)) sum[k] += s[k];
  if (complete.has(name)) for (const k of Object.keys(sum)) portedSum[k] += s[k];
  if (portedOnly && !complete.has(name)) continue;
  console.log(`${name.padEnd(28)} ${pad(s.events, 7)} ${pad(s.same, 9)} ${pad(s.different, 9)} ${pad(s.unported, 8)} ${pad(s.upstream, 8)} ${pad(s.enabledWrong, 8)}  ${complete.has(name) ? "all" : "partial"}${s.different ? `  e.g. ${[...s.cases][0]}` : ""}`);
}
console.log(`${"(plugins with all functions)".padEnd(28)} ${pad(portedSum.events, 7)} ${pad(portedSum.same, 9)} ${pad(portedSum.different, 9)} ${pad(portedSum.unported, 8)} ${pad(portedSum.upstream, 8)} ${pad(portedSum.enabledWrong, 8)}`);
console.log(`${"(all plugins)".padEnd(28)} ${pad(sum.events, 7)} ${pad(sum.same, 9)} ${pad(sum.different, 9)} ${pad(sum.unported, 8)} ${pad(sum.upstream, 8)} ${pad(sum.enabledWrong, 8)}`);
console.log(`\n${totals.cases} cases: ${totals.casesSame} identical in every event${totals.failed.length ? `, fknip-plugins failed on ${totals.failed.length} (${totals.failed.slice(0, 8).join(" ")})` : ""}`);
console.log(`enabled events: ${totals.enabled[0]} identical, ${totals.enabled[1]} different`);
console.log(`inputs events (whole workspace): ${totals.inputs[0]} identical, ${totals.inputs[1]} different, ${totals.inputs[2]} in a workspace with an unported function`);
console.log(`load error lines: ${totals.errors[0]} cases identical, ${totals.errors[1]} different`);
process.exit(sum.different || totals.inputs[1] || totals.enabled[1] || totals.failed.length ? 1 : 0);
};

compareAll().then(printTable, error => {
  console.error(error);
  process.exit(2);
});
