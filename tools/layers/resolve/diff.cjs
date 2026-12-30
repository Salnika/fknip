#!/usr/bin/env node
// Compares fknip's module resolution (build/fknip-resolve) with what the real knip computed,
// as recorded by the probe in build/parity/probe/<case>.jsonl.
//
//   node tools/layers/resolve/diff.cjs [--only SUBSTR] [--case ID] [--show N] [--events sync|resolve|all] [--keep]
//   node tools/layers/resolve/diff.cjs --case ID --bench ROUNDS     throughput on the queries of one case
//
// `resolveSync` events are the calls of oxc-resolver below knip; `resolve` events are the
// answers of knip's own module resolver (with path mappings, workspaces, source mapping).
// Every event becomes one query; the binary answers all the queries of a run in one process.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '../../..');
const PROBE_DIR = path.join(ROOT, 'build/parity/probe');
const OUT_DIR = path.join(ROOT, 'build/parity/resolve');
const BIN = path.join(ROOT, 'build/fknip-resolve');

const args = process.argv.slice(2);
const opt = { only: '', exact: '', show: 10, events: 'all', keep: false, bench: 0 };
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--only') opt.only = args[++i];
  else if (args[i] === '--show') opt.show = Number(args[++i]);
  else if (args[i] === '--events') opt.events = args[++i];
  else if (args[i] === '--keep') opt.keep = true;
  else if (args[i] === '--case') opt.exact = args[++i];
  else if (args[i] === '--bench') opt.bench = Number(args[++i]);
}

const { queriesOfCase } = require('./queries.cjs');

fs.mkdirSync(OUT_DIR, { recursive: true });
const files = fs.readdirSync(PROBE_DIR).filter(f => f.endsWith('.jsonl') && f.includes(opt.only) && (!opt.exact || f === `${opt.exact}.jsonl`)).sort();
const queries = [];
const expected = [];
for (const file of files) {
  const id = file.slice(0, -6);
  const events = [];
  for (const line of fs.readFileSync(path.join(PROBE_DIR, file), 'utf8').split('\n')) {
    if (!line) continue;
    // Only the events this tool reads are parsed: the others can be very large.
    if (!/^\{"t":"(resolveSync|resolve|workspaces|options|plugin|inputs|enabled)"/.test(line)) continue;
    events.push(JSON.parse(line));
  }
  for (const item of queriesOfCase(id, events, opt.events)) {
    queries.push(JSON.stringify(item.query));
    expected.push(item);
  }
}
const queryFile = path.join(OUT_DIR, 'queries.jsonl');
fs.writeFileSync(queryFile, queries.join('\n') + '\n');
if (opt.bench) {
  process.stdout.write(execFileSync(BIN, ['--bench', String(opt.bench), queryFile], { encoding: 'utf8' }));
  fs.rmSync(queryFile, { force: true });
  process.exit(0);
}
const started = process.hrtime.bigint();
const stdout = execFileSync(BIN, [queryFile], { encoding: 'utf8', maxBuffer: 1 << 30 });
const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
const answers = stdout.split('\n');

const totals = {};
const failures = [];
for (let i = 0; i < expected.length; i++) {
  const item = expected[i];
  if (item.expect === undefined) continue; // set-up line, no answer to compare
  const kind = item.kind;
  totals[kind] ??= { total: 0, same: 0 };
  totals[kind].total++;
  if (answers[i] === item.expect) totals[kind].same++;
  else failures.push({ ...item, got: answers[i] });
}
for (const [kind, t] of Object.entries(totals)) {
  console.log(`${kind.padEnd(24)} ${t.same}/${t.total}${t.same === t.total ? '' : `  (${t.total - t.same} differ)`}`);
}
console.log(`${files.length} cases, ${expected.length} queries, ${elapsedMs.toFixed(0)} ms in fknip-resolve`);
const byCase = new Map();
for (const f of failures) byCase.set(f.id, (byCase.get(f.id) ?? 0) + 1);
if (failures.length) {
  console.log(`\ncases with differences: ${byCase.size}`);
  for (const [id, n] of [...byCase].slice(0, 40)) console.log(`  ${id}: ${n}`);
  for (const f of failures.slice(0, opt.show)) {
    console.log(`\n[${f.id}] ${f.kind} ${JSON.stringify(f.query)}\n  expected: ${JSON.stringify(f.expect)}\n  got:      ${JSON.stringify(f.got)}`);
  }
}
if (!opt.keep && !failures.length) fs.rmSync(queryFile, { force: true });
process.exit(failures.length ? 1 : 0);
