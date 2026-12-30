#!/usr/bin/env node
// Dev tool: compares `fknip.config` with the real knip on the real projects of
// `../fknip-ref/real` (tools/bench/prepare.cjs).
//
// For every `<name>.baseline/command.txt` runs the instrumented knip (tools/probe) with
// the flags of the baseline, keeping only its `options`, `workspaces` and `load` events,
// then `build/fknip-config` in the same directory, and compares the two events as
// `tools/layers/config/diff.cjs` does. A project whose configuration file is JavaScript or
// TypeScript is given the value knip got from the file (`--evaluated`).
//
//   node tools/layers/config/real-diff.cjs [name...]
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { spawnSync } = require("node:child_process");
const { normalize, firstDiff } = require("./diff.cjs");
const reference = require("../../reference.cjs");

const REAL = reference.REAL;
const MODULES = reference.MODULES;
const PROBE = path.join(MODULES, "knip-probe/bin/knip.js");
const bin = path.join(__dirname, "../../../build/fknip-config");
const names = process.argv.slice(2);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "config-real-"));

const eventsOf = text => {
  const out = { loads: [] };
  for (const line of text.split("\n")) {
    if (!line.startsWith('{"t":"')) continue;
    const e = JSON.parse(line);
    if (e.t === "load") out.loads.push(e);
    else out[e.t] ??= e;
  }
  return out;
};

let same = 0;
let total = 0;
for (const entry of fs.readdirSync(REAL).sort()) {
  if (!entry.endsWith(".baseline")) continue;
  const name = entry.slice(0, -9);
  if (names.length && !names.includes(name)) continue;
  const command = Object.fromEntries(fs.readFileSync(path.join(REAL, entry, "command.txt"), "utf8").split("\n").filter(Boolean).map(line => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]));
  const cwd = path.resolve(REAL, command.clone || name, command.cwd || ".");
  const flags = (command.flags || "").split(" ").filter(Boolean);
  total++;
  const log = path.join(tmp, "events.jsonl");
  fs.rmSync(log, { force: true });
  const env = { ...process.env, FKNIP_PROBE: log, FKNIP_PROBE_KINDS: "options,workspaces,load", NO_COLOR: "1", CI: "1" };
  spawnSync(process.execPath, [PROBE, "--reporter", "json", "--no-exit-code", ...flags], { cwd, env, encoding: "utf8", maxBuffer: 1 << 30 });
  const want = eventsOf(fs.existsSync(log) ? fs.readFileSync(log, "utf8") : "");
  const extra = [];
  const configFile = want.options?.options.configFilePath;
  if (configFile && /\.(js|mjs|cjs|ts|mts|cts)$/.test(configFile)) {
    const load = want.loads.find(e => e.file === configFile && "value" in e);
    if (load) {
      fs.writeFileSync(path.join(tmp, "evaluated.json"), JSON.stringify(load.value));
      extra.push("--evaluated", path.join(tmp, "evaluated.json"));
    }
  }
  const run = spawnSync(bin, [cwd, ...extra, "--", "--reporter", "json", "--no-exit-code", ...flags], { encoding: "utf8", maxBuffer: 1 << 30 });
  const got = eventsOf(run.stdout || "");
  const diffs = [];
  if (!want.options || !want.workspaces) diffs.push("knip recorded no events");
  for (const t of ["options", "workspaces"]) {
    const d = firstDiff(normalize(want[t]), normalize(got[t]), t);
    if (d) diffs.push(d);
  }
  if (diffs.length === 0) same++;
  console.log(`${diffs.length ? "DIFF" : "same"} ${name}  (${want.workspaces?.workspaces.length ?? 0} workspaces${extra.length ? ", configuration value handed over" : ""})`);
  for (const d of diffs) console.log(`    ${d}`);
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`${same}/${total} real projects identical`);
process.exit(same === total ? 0 : 1);
