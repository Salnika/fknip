#!/usr/bin/env node
// Measures the real knip and fknip on the projects tools/bench/prepare.cjs put in place and
// prints a table. The two take turns, so that whatever else the machine does weighs on both;
// the best run of each counts.
//
//   node tools/bench/table.cjs                       # every project, 3 rounds
//   node tools/bench/table.cjs --rounds 5 mocha astro
//   node tools/bench/table.cjs --save                # also writes docs/benchmark/results.json,
//                                                    # which tools/bench/chart.cjs draws
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const reference = require("../reference.cjs");

const REAL = process.env.REAL_DIR ? path.resolve(process.env.REAL_DIR) : reference.REAL;
const KNIP = reference.KNIP_BIN;
const FKNIP = path.join(__dirname, "../../build/fknip");

const args = process.argv.slice(2);
const at = args.indexOf("--rounds");
const rounds = at < 0 ? 3 : Number(args.splice(at, 2)[1]);
const isSaved = args.includes("--save");
if (isSaved) args.splice(args.indexOf("--save"), 1);
const names = args.length ? args : fs.readdirSync(REAL).filter(n => n.endsWith(".baseline")).map(n => n.slice(0, -9)).sort();

const field = (text, key) => text.match(new RegExp(`^${key}=(.*)$`, "m"))?.[1] ?? "";

/** Milliseconds `command` takes in the directory `cwd`. */
const wall = (command, commandArgs, cwd) => {
  const start = process.hrtime.bigint();
  const run = spawnSync(command, commandArgs, { cwd, env: { ...process.env, CI: "1", NO_COLOR: "1" }, stdio: "ignore" });
  if (run.error || run.status !== 0) throw new Error(`${path.basename(command)}: ${run.error ?? `status ${run.status}`}`);
  return Number(process.hrtime.bigint() - start) / 1e6;
};
const shown = ms => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(2)} s`);

const results = [];
console.log("| Project | Source files | knip | fknip | |\n|---|--:|--:|--:|--:|");
for (const name of names) {
  const dir = path.join(REAL, `${name}.baseline`);
  const command = fs.readFileSync(path.join(dir, "command.txt"), "utf8");
  const cwd = path.join(REAL, field(command, "clone"), field(command, "cwd"));
  const flags = [...field(command, "flags").split(" ").filter(Boolean), "--reporter", "json", "--no-exit-code"];
  let knip = Infinity;
  let fknip = Infinity;
  try {
    for (let i = 0; i < rounds; i++) {
      knip = Math.min(knip, wall(process.execPath, [KNIP, ...flags], cwd));
      fknip = Math.min(fknip, wall(FKNIP, flags, cwd));
    }
  } catch (error) {
    console.error(`${name}: left out (${error.message})`);
    continue;
  }
  const files = field(fs.readFileSync(path.join(dir, "files.txt"), "utf8"), "files");
  results.push({ name, files: Number(files), knip: Math.round(knip), fknip: Math.round(fknip) });
  console.log(`| ${name} | ${files} | ${shown(knip)} | ${shown(fknip)} | ${(knip / fknip).toFixed(1)}× |`);
}
if (isSaved) {
  const lines = results.map(r => `  ${JSON.stringify(r)}`).join(",\n");
  fs.writeFileSync(path.join(__dirname, "../../docs/benchmark/results.json"), `[\n${lines}\n]\n`);
}
