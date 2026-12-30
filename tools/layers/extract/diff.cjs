#!/usr/bin/env node
// Dev tool: compares the per-file analysis of fknip (`build/fknip-extract`) with what the
// real knip computed, as recorded by the probe in build/parity/probe/<case>.jsonl.
//
//   node tools/layers/extract/diff.cjs                      # every `file` event of every case
//   node tools/layers/extract/diff.cjs --only exports       # cases whose id contains the text
//   node tools/layers/extract/diff.cjs --show 3             # print the first 3 differences in full
//   node tools/layers/extract/diff.cjs --files              # list every differing file
//   node tools/layers/extract/diff.cjs --dir DIR            # read the recordings from DIR
//
// The compilers and the light path are compared by tools/layers/extract/compilers-diff.cjs.
//
// For each `file` event a job is written: the file, knip's options, and a resolution table
// made of the case's `resolve` events for the file's directory. fknip-extract analyses the
// file with that table and prints its facts; the two are compared field by field (sets as
// sets, maps by key; the order of `exports`, `imports` and `duplicates` must match).
// A resolution fknip asks for that knip never asked is reported as "missing".
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '../../..');
const args = process.argv.slice(2);
const opt = name => {
  const i = args.indexOf(name);
  return i === -1 ? undefined : args[i + 1];
};
const flag = name => args.includes(name);
const PROBE_DIR = opt('--dir') || path.join(ROOT, 'build/parity/probe');
const BIN = opt('--bin') || path.join(ROOT, 'build/fknip-extract');
const ONLY = opt('--only');
const SHOW = Number(opt('--show') || 0);
const SCRATCH = process.env.FKNIP_SCRATCH || path.join(require('os').tmpdir(), 'fknip-extract-diff');
const FIXTURES = '/fixtures/';

fs.mkdirSync(SCRATCH, { recursive: true });

const sorted = list => [...list].sort();
const setOf = v => (v && v.$set ? v.$set : v || []);
const mapOf = v => (v && v.$map ? v.$map : []);

const normImport = i => ({
  specifier: i.specifier,
  filePath: i.filePath ?? '',
  identifier: i.identifier ?? '',
  alias: i.alias ?? '',
  pos: i.pos,
  line: i.line,
  col: i.col,
  isTypeOnly: !!i.isTypeOnly,
  modifiers: i.modifiers ?? 0,
  jsDocTags: sorted(setOf(i.jsDocTags)),
});

const pairsOf = v => {
  const out = [];
  for (const [id, inner] of mapOf(v)) for (const [alias] of mapOf(inner)) out.push(`${id}\u0000${alias}`);
  return sorted(out);
};

// knip's FileNode (with the probe's $map/$set markers) in the shape fknip-extract prints.
const normExpected = node => {
  const internal = {};
  for (const [file, maps] of mapOf(node.imports.internal)) {
    internal[file] = {
      refs: sorted(setOf(maps.refs)),
      enumerated: sorted(setOf(maps.enumerated)),
      import: sorted(mapOf(maps.import).map(e => e[0])),
      importAs: pairsOf(maps.importAs),
      importNs: sorted(mapOf(maps.importNs).map(e => e[0])),
      reExport: sorted(mapOf(maps.reExport).map(e => e[0])),
      reExportAs: pairsOf(maps.reExportAs),
      reExportNs: sorted(mapOf(maps.reExportNs).map(e => e[0])),
    };
  }
  const exports = mapOf(node.exports)
    .filter(([key]) => typeof key === 'string')
    .map(([, e]) => ({
      identifier: e.identifier,
      binding: e.binding,
      type: e.type,
      members: (e.members || []).map(m => ({
        identifier: m.identifier,
        type: m.type,
        pos: m.pos,
        line: m.line,
        col: m.col,
        fix: m.fix ?? null,
        jsDocTags: sorted(setOf(m.jsDocTags)),
        flags: m.flags ?? 0,
        hasRefsInFile: !!m.hasRefsInFile,
      })),
      jsDocTags: sorted(setOf(e.jsDocTags)),
      pos: e.pos,
      line: e.line,
      col: e.col,
      hasRefsInFile: !!e.hasRefsInFile,
      isRegistered: !!e.isRegistered,
      referencedIn: sorted(setOf(e.referencedIn)),
      fixes: e.fixes || [],
      isReExport: !!e.isReExport,
      isBindingReExport: !!e.isBindingReExport,
    }));
  const out = {
    skipExports: !!node.skipExports,
    internal,
    external: setOf(node.imports.external).map(normImport),
    unresolved: setOf(node.imports.unresolved).map(normImport),
    imports: setOf(node.imports.imports).map(normImport),
    programFiles: sorted(setOf(node.imports.programFiles)),
    entryFiles: sorted(setOf(node.imports.entryFiles)),
    exports,
    duplicates: (node.duplicates || []).map(g => g.map(s => ({ symbol: s.symbol, pos: s.pos, line: s.line, col: s.col }))),
    scripts: sorted(setOf(node.scripts)),
    importGlobs: (node.importGlobs || []).map(g => ({
      patterns: g.patterns || [],
      base: g.base ?? '',
      cwd: g.cwd ?? '',
      filter: g.filter ? (g.filter.$regexp ?? String(g.filter)) : '',
    })),
  };
  if (node.imports.subpathImports) {
    out.subpathImports = sorted(mapOf(node.imports.subpathImports).map(([id, target]) => `${id}\u0000${typeof target === 'string' ? target : ''}`));
  }
  return out;
};

const normActual = facts => {
  const internal = {};
  for (const u of facts.internal) {
    internal[u.path] = {
      refs: sorted(u.refs),
      enumerated: sorted(u.enumerated),
      import: sorted(u.import),
      importAs: sorted(u.importAs.map(p => p.join('\u0000'))),
      importNs: sorted(u.importNs),
      reExport: sorted(u.reExport),
      reExportAs: sorted(u.reExportAs.map(p => p.join('\u0000'))),
      reExportNs: sorted(u.reExportNs),
    };
  }
  const imp = i => ({ ...i, jsDocTags: sorted(i.jsDocTags) });
  const out = {
    skipExports: facts.skipExports,
    internal,
    external: facts.external.map(imp),
    unresolved: facts.unresolved.map(imp),
    imports: facts.imports.map(imp),
    programFiles: sorted(facts.programFiles),
    entryFiles: sorted(facts.entryFiles),
    exports: facts.exports.map(e => ({
      ...e,
      members: e.members.map(m => ({ ...m, jsDocTags: sorted(m.jsDocTags) })),
      jsDocTags: sorted(e.jsDocTags),
      referencedIn: sorted(e.referencedIn),
    })),
    duplicates: facts.duplicates,
    scripts: sorted(facts.scripts),
    importGlobs: facts.importGlobs,
  };
  if (facts.subpathImports) out.subpathImports = sorted(facts.subpathImports.map(p => p.join('\u0000')));
  return out;
};

// The first paths at which two normalised values differ.
const differences = (a, b, at, out) => {
  if (out.length >= 8) return;
  if (a === b) return;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') {
    out.push({ at, expected: a, actual: b });
    return;
  }
  if (Array.isArray(a) !== Array.isArray(b)) {
    out.push({ at, expected: a, actual: b });
    return;
  }
  if (Array.isArray(a)) {
    if (a.length !== b.length) {
      out.push({ at: `${at}.length`, expected: a.length, actual: b.length, expectedItems: a.slice(0, 6), actualItems: b.slice(0, 6) });
      return;
    }
    for (let i = 0; i < a.length; i++) differences(a[i], b[i], `${at}[${i}]`, out);
    return;
  }
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (!(key in a) || !(key in b)) {
      out.push({ at: `${at}.${key}`, expected: a[key], actual: b[key] });
      continue;
    }
    differences(a[key], b[key], `${at}.${key}`, out);
  }
};

const groupOf = file => {
  const i = file.indexOf(FIXTURES);
  if (i === -1) return '(other)';
  const rest = file.slice(i + FIXTURES.length).split('/');
  return rest[0] === 'plugins' ? `plugins/${rest[1]}` : rest[0];
};

const cases = fs
  .readdirSync(PROBE_DIR)
  .filter(f => f.endsWith('.jsonl'))
  .filter(f => !ONLY || f.includes(ONLY))
  .sort();

const jobs = [];
const expected = [];
const seen = new Map();
let events = 0;
for (const name of cases) {
  const resolveByDir = new Map();
  const files = [];
  const text = fs.readFileSync(path.join(PROBE_DIR, name), 'utf8');
  for (const line of text.split('\n')) {
    if (line.startsWith('{"t":"resolve"')) {
      const e = JSON.parse(line);
      const dir = path.posix.dirname(e.from);
      let table = resolveByDir.get(dir);
      if (!table) resolveByDir.set(dir, (table = new Map()));
      if (!table.has(e.specifier)) table.set(e.specifier, e.result ?? null);
    } else if (line.startsWith('{"t":"file"')) {
      files.push(JSON.parse(line));
    }
  }
  for (const e of files) {
    events++;
    // knip analyses the declaration files a package publishes a second time, to find the
    // packages their types need: without plugins and with a resolver that finds nothing.
    // The probe does not mark those events; they are recognised by their fixed options.
    const o = e.options || {};
    const isPublishedTypes =
      /\.d\.[cm]?ts$/.test(e.file) && !o.isFixExports && !o.isFixTypes && !o.isReportExports && e.skipExportsForFile === true &&
      e.node.imports.internal.$map.length === 0 && e.node.imports.external.$set.length === 0 && e.node.imports.imports.$set.length === 0;
    const table = isPublishedTypes ? new Map() : resolveByDir.get(path.posix.dirname(e.file)) || new Map();
    const job = {
      file: e.file,
      options: e.options,
      ignoreExportsUsedInFile: e.ignoreExportsUsedInFile,
      skipExportsForFile: e.skipExportsForFile,
      resolve: [...table],
    };
    if (isPublishedTypes) {
      job.plugins = false;
      job.resolveNothing = true;
    }
    if (typeof e.text === 'string') job.text = e.text;
    const line = JSON.stringify(job);
    const node = JSON.stringify(e.node);
    const key = `${line}\u0001${node}`;
    const known = seen.get(key);
    if (known !== undefined) {
      expected[known].cases.push(name);
      continue;
    }
    seen.set(key, jobs.length);
    jobs.push(line);
    expected.push({ file: e.file, node: e.node, cases: [name], compiled: typeof e.text === 'string' });
  }
}

const jobFile = path.join(SCRATCH, `jobs-${process.pid}.jsonl`);
fs.writeFileSync(jobFile, jobs.join('\n') + '\n');
let output;
try {
  output = execFileSync(BIN, [jobFile], { maxBuffer: 1 << 30, encoding: 'utf8' });
} catch (error) {
  console.error(`fknip-extract failed: ${error.status ?? error.signal}`);
  output = (error.stdout || '').toString();
} finally {
  fs.rmSync(jobFile, { force: true });
}
const lines = output.split('\n');

const groups = new Map();
const failures = [];
const missing = [];
for (let i = 0; i < expected.length; i++) {
  const want = normExpected(expected[i].node);
  let got;
  let diffs = [];
  try {
    const facts = JSON.parse(lines[i]);
    got = normActual(facts);
    if (facts.missing.length > 0 && !JSON.parse(jobs[i]).resolveNothing) missing.push({ file: expected[i].file, specifiers: facts.missing, case: expected[i].cases[0] });
    differences(want, got, '', diffs);
  } catch (error) {
    diffs = [{ at: '(output)', expected: 'facts', actual: lines[i] === undefined ? 'no output (crash?)' : String(lines[i]).slice(0, 200) }];
  }
  const group = groupOf(expected[i].file);
  const g = groups.get(group) || { total: 0, same: 0 };
  g.total += expected[i].cases.length;
  if (diffs.length === 0) g.same += expected[i].cases.length;
  else failures.push({ ...expected[i], diffs, group });
  groups.set(group, g);
}

let total = 0;
let same = 0;
let pluginTotal = 0;
let pluginSame = 0;
const rows = [...groups].sort((a, b) => a[0].localeCompare(b[0]));
for (const [group, g] of rows) {
  total += g.total;
  same += g.same;
  if (group.startsWith('plugins/')) {
    pluginTotal += g.total;
    pluginSame += g.same;
  }
  if (g.same !== g.total || flag('--groups')) console.log(`${g.same === g.total ? 'ok  ' : 'DIFF'} ${group}: ${g.same}/${g.total}`);
}
console.log(`file events: ${events} (${jobs.length} distinct jobs) in ${cases.length} cases`);
console.log(`identical: ${same}/${total}; outside fixtures/plugins: ${same - pluginSame}/${total - pluginTotal}; plugin fixtures: ${pluginSame}/${pluginTotal}`);
if (missing.length > 0) {
  console.log(`resolutions asked by fknip but not by knip: ${missing.length} file(s)`);
  for (const m of missing.slice(0, flag('--files') ? missing.length : 10)) console.log(`  ${m.file} [${m.case}]: ${m.specifiers.join(', ')}`);
}
if (flag('--files') || SHOW > 0) {
  let shown = 0;
  for (const f of failures) {
    console.log(`DIFF ${f.file} [${f.cases[0]}${f.cases.length > 1 ? ` +${f.cases.length - 1}` : ''}]${f.compiled ? ' (compiled)' : ''}: ${f.diffs.map(d => d.at).join(' ')}`);
    if (shown < SHOW) {
      shown++;
      for (const d of f.diffs) console.log(`    ${d.at}\n      knip : ${JSON.stringify(d.expectedItems ?? d.expected)}\n      fknip: ${JSON.stringify(d.actualItems ?? d.actual)}`);
    }
  }
}
process.exit(same === total && missing.length === 0 ? 0 : 1);
