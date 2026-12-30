#!/usr/bin/env node
// Dev tool: compares what the plugin visitors and compilers of fknip do to source files
// with what the real knip recorded (`file` events of build/parity/probe/<case>.jsonl).
//
//   node tools/layers/plugins/files-diff.cjs                 # both parts
//   node tools/layers/plugins/files-diff.cjs --only vite     # cases whose id contains the text
//   node tools/layers/plugins/files-diff.cjs --show 3        # print differences in full
//   node tools/layers/plugins/files-diff.cjs --bin PATH      # another fknip-plugins binary
//
// Part 1, visitors: runs tools/layers/extract/diff.cjs (every `file` event: imports, exports,
// scripts...) with `build/fknip-plugins --files` as the analyser: the same analysis as
// build/fknip-extract, plus the visitors of the plugins that are on in the fixture the
// file belongs to. Compare its totals with `node tools/layers/extract/diff.cjs` (no plugins).
//
// Part 2, compilers: for every `file` event that carries the text a compiler made
// (`text`), asks fknip-plugins for what its plugin compiler of that extension makes of
// the file, and compares the two texts. Files no plugin compiles (the built-in
// compilers: tools/layers/extract/compilers-diff.cjs covers them) are counted apart.
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync, execFileSync } = require("node:child_process");
const { loadCases, KNIP } = require("../../parity/cases.cjs");

const ROOT = path.join(__dirname, "../../..");
const args = process.argv.slice(2);
const value = name => {
  const at = args.indexOf(name);
  return at < 0 ? undefined : args[at + 1];
};
const bin = value("--bin") || path.join(ROOT, "build/fknip-plugins");
const only = value("--only") || "";
const show = Number(value("--show") || 0);
const PROBE = path.join(ROOT, "build/parity/probe");
const OUT = path.join(ROOT, "build");

// The directories of the fixtures: the project a file belongs to.
const roots = [...new Set(loadCases().cases.map(c => path.join(KNIP, c.cwd)))].sort();
const rootsFile = path.join(OUT, `plugins-files-roots-${process.pid}.txt`);
fs.writeFileSync(rootsFile, roots.join("\n") + "\n");
const wrapper = path.join(OUT, `plugins-files-${process.pid}.sh`);
fs.writeFileSync(wrapper, `#!/bin/sh\nexec "${bin}" --files "$1" --roots "${rootsFile}"\n`, { mode: 0o755 });

try {
  console.log("== visitors: tools/layers/extract/diff.cjs with the plugins");
  const pass = ["--bin", wrapper];
  if (only) pass.push("--only", only);
  if (show) pass.push("--show", String(show));
  else pass.push("--files");
  const r = spawnSync("node", [path.join(__dirname, "../extract/diff.cjs"), ...pass], { encoding: "utf8", maxBuffer: 1 << 30 });
  process.stdout.write(r.stdout);
  process.stderr.write(r.stderr);

  console.log("\n== compilers: the text a plugin compiler makes of a file");
  const jobs = [];
  const seen = new Set();
  for (const name of fs.readdirSync(PROBE).sort()) {
    if (!name.endsWith(".jsonl") || (only && !name.includes(only))) continue;
    for (const line of fs.readFileSync(path.join(PROBE, name), "utf8").split("\n")) {
      if (!line.startsWith('{"t":"file"') || !line.includes('"text":')) continue;
      const e = JSON.parse(line);
      if (typeof e.text !== "string") continue;
      const key = `${e.file}\u0001${e.text}`;
      if (seen.has(key)) continue;
      seen.add(key);
      jobs.push({ file: e.file, text: e.text, from: name });
    }
  }
  const jobFile = path.join(OUT, `plugins-files-jobs-${process.pid}.jsonl`);
  fs.writeFileSync(jobFile, jobs.map(j => JSON.stringify({ op: "plugin-compile", file: j.file })).join("\n") + "\n");
  let lines = [];
  try {
    lines = execFileSync(bin, ["--files", jobFile, "--roots", rootsFile], { encoding: "utf8", maxBuffer: 1 << 30 }).split("\n");
  } finally {
    fs.rmSync(jobFile, { force: true });
  }
  const byExt = new Map();
  const row = ext => {
    if (!byExt.has(ext)) byExt.set(ext, { same: 0, different: 0, none: 0 });
    return byExt.get(ext);
  };
  const shown = [];
  jobs.forEach((job, i) => {
    const stats = row(path.extname(job.file));
    let got;
    try {
      got = JSON.parse(lines[i]);
    } catch {
      got = { text: `(no output: ${String(lines[i]).slice(0, 80)})` };
    }
    if (got.text === undefined) stats.none++;
    else if (got.text === job.text) stats.same++;
    else {
      stats.different++;
      shown.push({ job, got: got.text });
    }
  });
  console.log("extension   identical different  no plugin compiler");
  let same = 0;
  let different = 0;
  for (const [ext, s] of [...byExt].sort()) {
    same += s.same;
    different += s.different;
    console.log(`${ext.padEnd(11)} ${String(s.same).padStart(9)} ${String(s.different).padStart(9)} ${String(s.none).padStart(9)}`);
  }
  console.log(`compiled files: ${jobs.length} distinct; plugin compilers: ${same} identical, ${different} different`);
  for (const { job, got } of shown.slice(0, show || 0)) {
    console.log(`--- ${job.file} [${job.from}]\n  knip : ${JSON.stringify(job.text).slice(0, 1500)}\n  fknip: ${JSON.stringify(got).slice(0, 1500)}`);
  }
  if (!show && shown.length) console.log(`different: ${shown.map(s => path.relative(KNIP, s.job.file)).slice(0, 40).join(" ")}`);
} finally {
  fs.rmSync(rootsFile, { force: true });
  fs.rmSync(wrapper, { force: true });
}
