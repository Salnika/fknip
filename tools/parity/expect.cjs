#!/usr/bin/env node
// Dev tool: runs the real knip on every parity case and stores what it prints.
//
//   node tools/parity/expect.cjs [--jobs N] [--only SUBSTR] [--force]
//
// For each case of `cases.cjs` the directory `build/parity/expected/<id>/` receives:
//   symbols.out   stdout (the default reporter; for a "cli" case, whatever the command prints)
//   stderr        what knip wrote to stderr
//   json.out      output of `--reporter json` (absent for "cli" cases and when knip stopped
//                 with an error)
//   code          the exit status
// A case that already has its `code` file is skipped unless `--force` is given.
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { loadCases, KNIP } = require("./cases.cjs");
const reference = require("../reference.cjs");

const KNIP_BIN = reference.KNIP_BIN;
const OUT = path.resolve(__dirname, "../../build/parity/expected");

const args = process.argv.slice(2);
const opt = name => {
  const i = args.indexOf(name);
  return i < 0 ? undefined : args[i + 1];
};
const jobs = Number(opt("--jobs") ?? 4);
const only = opt("--only");
const force = args.includes("--force");

const { cases } = loadCases();
const selected = cases.filter(c => !only || c.id.includes(only));
const todo = selected.filter(c => force || !fs.existsSync(path.join(OUT, c.id, "code")));

const runCase = c =>
  new Promise(done => {
    const dir = path.join(OUT, c.id);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    const jsonFile = path.join(dir, "json.out");
    const reporters = c.kind === "cli" ? [] : ["--reporter", "symbols", "--reporter", "json", "--output-file", `json=${jsonFile}`];
    const child = spawn(
      process.execPath,
      [KNIP_BIN, ...reporters, ...c.flags],
      { cwd: path.join(KNIP, c.cwd), env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0", CI: "" } }
    );
    const out = [];
    const err = [];
    child.stdout.on("data", d => out.push(d));
    child.stderr.on("data", d => err.push(d));
    const timer = setTimeout(() => child.kill("SIGKILL"), 120000);
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      fs.writeFileSync(path.join(dir, "symbols.out"), Buffer.concat(out));
      fs.writeFileSync(path.join(dir, "stderr"), Buffer.concat(err));
      fs.writeFileSync(path.join(dir, "code"), String(signal ? `signal ${signal}` : code));
      done();
    });
  });

(async () => {
  let next = 0;
  let finished = 0;
  const worker = async () => {
    while (next < todo.length) {
      const c = todo[next++];
      await runCase(c);
      finished++;
      if (finished % 50 === 0) console.error(`${finished}/${todo.length}`);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, jobs) }, worker));
  console.error(`done: ${finished} cases run, ${selected.length - todo.length} already present, output in ${OUT}`);
})();
