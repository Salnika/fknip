#!/usr/bin/env node
// Dev tool: runs the instrumented knip on every parity case and keeps the events.
//
//   node tools/probe/all.cjs [--jobs N] [--only SUBSTR] [--force] [--kinds a,b]
//
// Writes `build/parity/probe/<id>.jsonl` for each case of `tools/parity/cases.cjs`
// (the events described in README.md). Cases that already have a file are skipped.
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { loadCases, KNIP } = require("../parity/cases.cjs");
const reference = require("../reference.cjs");

const MODULES = reference.MODULES;
const BIN = path.join(MODULES, "knip-probe/bin/knip.js");
const OUT = path.resolve(__dirname, "../../build/parity/probe");

const args = process.argv.slice(2);
const opt = name => {
  const i = args.indexOf(name);
  return i < 0 ? undefined : args[i + 1];
};
const jobs = Number(opt("--jobs") ?? 4);
const only = opt("--only");
const kinds = opt("--kinds");
const force = args.includes("--force");

fs.mkdirSync(OUT, { recursive: true });
const selected = loadCases().cases.filter(c => !only || c.id.includes(only));
const todo = selected.filter(c => force || !fs.existsSync(path.join(OUT, `${c.id}.jsonl`)));

const runCase = c =>
  new Promise(done => {
    const target = path.join(OUT, `${c.id}.jsonl`);
    const partial = `${target}.tmp`;
    fs.rmSync(partial, { force: true });
    fs.writeFileSync(partial, "");
    const env = { ...process.env, FKNIP_PROBE: partial, NO_COLOR: "1", CI: "" };
    if (kinds) env.FKNIP_PROBE_KINDS = kinds;
    const child = spawn(process.execPath, [BIN, "--reporter", "json", ...c.flags], {
      cwd: path.join(KNIP, c.cwd),
      env,
      stdio: "ignore",
    });
    const timer = setTimeout(() => child.kill("SIGKILL"), 120000);
    child.on("close", () => {
      clearTimeout(timer);
      fs.renameSync(partial, target);
      done();
    });
  });

(async () => {
  let next = 0;
  let finished = 0;
  const worker = async () => {
    while (next < todo.length) {
      await runCase(todo[next++]);
      if (++finished % 100 === 0) console.error(`${finished}/${todo.length}`);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, jobs) }, worker));
  console.error(`done: ${finished} cases run, ${selected.length - todo.length} already present, output in ${OUT}`);
})();
