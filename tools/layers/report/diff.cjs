#!/usr/bin/env node
// Dev tool: compares the reporters of `fknip.report` with the real knip's, byte for byte.
//
// For every recording that `tools/layers/report/oracle.cjs` has an expectation for, runs
// `build/fknip-report variants RECORDING` (once without and once with `--color`) and compares
// each variant's `out` and `err` with the oracle's. The made-up events of
// `tools/layers/report/cases.cjs` are compared too. A reporter that fails in knip (the
// codeowners reporter without a CODEOWNERS file) must fail in fknip too.
//
//   tools/iso.sh build apps/fknip-report -o build/fknip-report
//   node tools/layers/report/oracle.cjs
//   node tools/layers/report/diff.cjs                   # summary per reporter
//   node tools/layers/report/diff.cjs --show 3          # print the first 3 differences in full
//   node tools/layers/report/diff.cjs --only SUBSTR     # recordings whose name contains SUBSTR
//   node tools/layers/report/diff.cjs --reporter json   # one reporter
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const ROOT = path.join(__dirname, "../../..");
const PROBE = path.join(ROOT, "build/parity/probe");
const SYNTH = path.join(ROOT, "build/parity/report-synth");
const ORACLE = path.join(ROOT, "build/parity/report-oracle");
const CODEOWNERS = path.join(__dirname, "codeowners.txt");
const args = process.argv.slice(2);
const value = name => {
  const at = args.indexOf(name);
  return at < 0 ? undefined : args[at + 1];
};
const bin = value("--bin") || path.join(ROOT, "build/fknip-report");
const show = Number(value("--show") || 0);
const only = value("--only") || "";
const onlyReporter = value("--reporter") || "";

const stats = {};
let shown = 0;
let cases = 0;
const failing = new Set();
for (const file of fs.readdirSync(ORACLE).sort()) {
  const m = /^(.*)\.(plain|color)\.json$/.exec(file);
  if (!m || (only && !file.includes(only))) continue;
  const [, id, mode] = m;
  if (mode === "plain") cases++;
  const expected = JSON.parse(fs.readFileSync(path.join(ORACLE, file), "utf8"));
  const recording = id.startsWith("synth.") ? path.join(SYNTH, `${id}.jsonl`) : path.join(PROBE, `${id}.jsonl`);
  const run = spawnSync(bin, ["variants", recording, "--codeowners", CODEOWNERS, ...(mode === "color" ? ["--color"] : [])], { encoding: "utf8", maxBuffer: 1 << 30 });
  let actual = {};
  try {
    actual = JSON.parse(run.stdout) || {};
  } catch {
    actual = {};
  }
  for (const [variant, want] of Object.entries(expected)) {
    const reporter = variant.split("|")[0];
    if (onlyReporter && reporter !== onlyReporter) continue;
    const s = (stats[reporter] ??= { total: 0, same: 0 });
    s.total++;
    const got = actual[variant] ?? { missing: true, status: run.status, stderr: run.stderr };
    // A table cell cut in the middle of a surrogate pair leaves half a character, which Node
    // writes to a stream as U+FFFD.
    if (want.out) want.out = want.out.toWellFormed();
    if (want.err) want.err = want.err.toWellFormed();
    const same = want.error ? got.error === true : got.out === want.out && got.err === want.err;
    if (same) {
      s.same++;
      continue;
    }
    failing.add(id);
    if (shown < show) {
      shown++;
      console.log(`--- ${id} [${mode}] ${variant}`);
      for (const key of ["out", "err", "error"]) {
        if (JSON.stringify(want[key]) !== JSON.stringify(got[key])) {
          // Only the surroundings of the first difference.
          const a = String(want[key]);
          const b = String(got[key]);
          let at = 0;
          while (at < a.length && at < b.length && a[at] === b[at]) at++;
          const from = Math.max(0, at - 80);
          console.log(`${key} differs at ${at}`);
          console.log(`knip : ${JSON.stringify(a.slice(from, at + 80))}`);
          console.log(`fknip: ${JSON.stringify(b.slice(from, at + 80))}`);
        }
      }
      if (got.missing) console.log(`fknip-report: status ${got.status} ${got.stderr}`);
    }
  }
}
let total = 0;
let same = 0;
for (const [reporter, s] of Object.entries(stats)) {
  console.log(`${reporter.padEnd(15)} ${s.same}/${s.total}`);
  total += s.total;
  same += s.same;
}
console.log(`${cases} recordings, ${same}/${total} reporter runs identical, ${failing.size} recordings with a difference`);
if (failing.size > 0 && failing.size <= 40) console.log([...failing].join("\n"));
process.exit(same === total ? 0 : 1);
