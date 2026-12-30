#!/usr/bin/env node
// Dev tool: runs the instrumented knip (see install.cjs) in a directory and prints its events.
//
//   node tools/probe/run.cjs DIR [--kinds load,plugin,...] [-- knip flags]
//
// DIR is a project directory (absolute, or relative to knip's package directory, for example
// "fixtures/plugins/vite"). Prints one JSON object per line: the events described in README.md.
// knip's own output is discarded; its exit status is printed to stderr.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const reference = require("../reference.cjs");

const KNIP = reference.KNIP;
const MODULES = reference.MODULES;
const BIN = path.join(MODULES, "knip-probe/bin/knip.js");

const argv = process.argv.slice(2);
const split = argv.indexOf("--");
const own = split < 0 ? argv : argv.slice(0, split);
const flags = split < 0 ? [] : argv.slice(split + 1);
const kindsAt = own.indexOf("--kinds");
const kinds = kindsAt < 0 ? undefined : own[kindsAt + 1];
const dirArg = own.find((a, i) => !a.startsWith("--") && (kindsAt < 0 || i !== kindsAt + 1));
if (!dirArg) {
  console.error("usage: node tools/probe/run.cjs DIR [--kinds a,b] [-- knip flags]");
  process.exit(2);
}
if (!fs.existsSync(BIN)) {
  console.error(`missing ${BIN}: run node tools/probe/install.cjs first`);
  process.exit(2);
}
const dir = path.isAbsolute(dirArg) ? dirArg : path.join(KNIP, dirArg);
const log = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "fknip-probe-")), "events.jsonl");
const env = { ...process.env, FKNIP_PROBE: log, NO_COLOR: "1", CI: "" };
if (kinds) env.FKNIP_PROBE_KINDS = kinds;
const result = spawnSync(process.execPath, [BIN, "--reporter", "json", ...flags], { cwd: dir, env, encoding: "utf8", maxBuffer: 1 << 30 });
if (fs.existsSync(log)) process.stdout.write(fs.readFileSync(log));
fs.rmSync(path.dirname(log), { recursive: true, force: true });
console.error(`knip exit status ${result.status}${result.stderr ? `\n${result.stderr.trim()}` : ""}`);
