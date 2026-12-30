#!/usr/bin/env node
// Compares fknip.resolve (through build/fknip-resolve) with the libraries knip uses, on
// projects outside the probe recordings.
//
//   node tools/layers/resolve/libraries-diff.cjs tsconfig [DIR...]   knip's loadTSConfig for every tsconfig*.json
//                                                     and jsconfig.json below DIR (default: knip's fixtures)
//   node tools/layers/resolve/libraries-diff.cjs resolver DIR...     oxc-resolver with knip's options, for the
//                                                     queries listed in DIR/queries.json
//                                                     (see tools/layers/resolve/synthetic.cjs)
// Options: --show N (differences to print, default 10)
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const reference = require("../../reference.cjs");

const ROOT = path.resolve(__dirname, '../../..');
const BIN = path.join(ROOT, 'build/fknip-resolve');
const KNIP_BIN = reference.MODULES;
const FIXTURES = `${reference.KNIP}/fixtures`;
const OUT_DIR = path.join(ROOT, 'build/parity/resolve');

const argv = process.argv.slice(2);
const mode = argv.shift();
let show = 10;
const dirs = [];
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--show') show = Number(argv[++i]);
  else dirs.push(path.resolve(argv[i]));
}

function ask(queries) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const file = path.join(OUT_DIR, `oracle-${process.pid}.jsonl`);
  fs.writeFileSync(file, queries.map(q => JSON.stringify(q)).join('\n') + '\n');
  try {
    return execFileSync(BIN, [file], { encoding: 'utf8', maxBuffer: 1 << 30 }).split('\n');
  } finally {
    fs.rmSync(file, { force: true });
  }
}

function walk(dir, visit) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, visit);
    else visit(full, entry.name);
  }
}

const sortKeys = value => {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(k => [k, sortKeys(value[k])]));
  return value;
};

function report(name, total, failures) {
  console.log(`${name}: ${total - failures.length}/${total} identical`);
  for (const f of failures.slice(0, show)) console.log(`\n${f.what}\n  expected: ${f.expected}\n  got:      ${f.got}`);
  process.exit(failures.length ? 1 : 0);
}

async function tsconfig() {
  const { loadTSConfig } = await import(pathToFileURL(path.join(KNIP_BIN, 'knip/dist/util/load-tsconfig.js')).href);
  const files = [];
  for (const dir of dirs.length ? dirs : [FIXTURES]) {
    walk(dir, (full, name) => {
      if (/^(tsconfig.*|jsconfig)\.json$/.test(name)) files.push(full);
    });
  }
  files.sort();
  files.push(path.join(FIXTURES, 'no-such-directory/tsconfig.json'));
  const answers = ask(files.map(file => ({ op: 'tsconfig', path: file })));
  const failures = [];
  for (let i = 0; i < files.length; i++) {
    const knip = await loadTSConfig(files[i]);
    let mine;
    try {
      mine = JSON.parse(answers[i]);
    } catch {
      failures.push({ what: files[i], expected: 'JSON', got: answers[i] });
      continue;
    }
    const expected = JSON.stringify(sortKeys({
      isFile: knip.isFile,
      compilerOptions: knip.compilerOptions,
      // The order of globbed files is the glob walker's business (fknip.glob), not compared here.
      fileNames: [...knip.fileNames].sort(),
      include: knip.include,
      exclude: knip.exclude,
      sourceMapPairs: knip.sourceMapPairs,
      paths: knip.paths ?? {},
    }));
    const got = JSON.stringify(sortKeys({
      isFile: mine.isFile,
      compilerOptions: mine.compilerOptions,
      fileNames: [...(mine.fileNames ?? [])].sort(),
      include: mine.include,
      exclude: mine.exclude,
      sourceMapPairs: mine.sourceMapPairs,
      paths: mine.paths,
    }));
    if (expected !== got) failures.push({ what: files[i], expected, got });
  }
  report('loadTSConfig', files.length, failures);
}

function resolver() {
  const { ResolverFactory } = require(path.join(KNIP_BIN, 'oxc-resolver'));
  const DEFAULT_EXTENSIONS = ['.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.mts', '.cts'];
  const DTS_EXTENSIONS = ['.d.ts', '.d.mts', '.d.cts'];
  const extensionAlias = { '.js': ['.js', '.ts', '.tsx', '.d.ts'], '.jsx': ['.jsx', '.tsx'], '.mjs': ['.mjs', '.mts', '.d.mts'], '.cjs': ['.cjs', '.cts', '.d.cts'] };
  const moduleExtensions = [...DEFAULT_EXTENSIONS, ...DTS_EXTENSIONS, '.json', '.jsonc'];
  const queries = [];
  const expected = [];
  for (const dir of dirs) {
    const real = fs.realpathSync(dir);
    const list = JSON.parse(fs.readFileSync(path.join(real, 'queries.json'), 'utf8'));
    // New resolvers per project: nothing learned from another project carries over.
    const base = { extensions: moduleExtensions, extensionAlias, conditionNames: ['require', 'import', 'node', 'default'], nodePath: false };
    const auto = new ResolverFactory({ tsconfig: 'auto', ...base });
    const fallback = new ResolverFactory({ ...base, conditionNames: ['require', 'import', 'browser', 'default'] });
    const manual = new Map();
    const declaration = new ResolverFactory({
      extensions: [...DTS_EXTENSIONS, ...DEFAULT_EXTENSIONS],
      extensionAlias: { '.ts': ['.d.ts', '.ts'], '.mts': ['.d.mts', '.mts'], '.cts': ['.d.cts', '.cts'], '.js': ['.d.ts', '.js'], '.mjs': ['.d.mts', '.mjs'], '.cjs': ['.d.cts', '.cjs'] },
      conditionNames: ['types', 'import', 'require', 'node', 'default'],
      nodePath: false,
    });
    const packageFile = new ResolverFactory({ extensions: ['.json'], exportsFields: [], nodePath: false });
    const directory = new ResolverFactory({ extensions: [...DEFAULT_EXTENSIONS, '.json', '.jsonc'], conditionNames: ['require', 'import', 'node', 'default'], nodePath: false });
    for (const q of list) {
      const from = path.join(real, q.from);
      const query = { op: 'sync', fn: q.fn, from, specifier: q.specifier };
      let expect = '';
      if (q.fn === 'module') {
        let primary = auto;
        if (q.tsConfigFile) {
          query.tsConfigFile = path.join(real, q.tsConfigFile);
          if (!manual.has(query.tsConfigFile)) manual.set(query.tsConfigFile, new ResolverFactory({ tsconfig: { configFile: query.tsConfigFile, references: 'auto' }, ...base }));
          primary = manual.get(query.tsConfigFile);
        }
        const r = primary.resolveFileSync(from, q.specifier);
        if (r.path) expect = r.path;
        else if (r.error) expect = fallback.resolveFileSync(from, q.specifier).path ?? '';
      } else if (q.fn === 'declaration') {
        const r = declaration.resolveFileSync(from, q.specifier);
        if (r.path) expect = `${r.path}\t${r.packageJsonPath ?? ''}`;
      } else if (q.fn === 'packageFile') {
        expect = packageFile.sync(from, q.specifier).path ?? '';
      } else if (q.fn === 'dir') {
        expect = directory.sync(from, q.specifier).path ?? '';
      } else if (q.fn === 'tsconfigOf') {
        query.op = 'tsconfigOf';
        try {
          const found = auto.findTsconfigSync(from);
          expect = found?.tsconfigFilePaths?.[0] ?? '';
        } catch {
          expect = '';
        }
      }
      queries.push(query);
      expected.push(expect);
    }
  }
  const answers = ask(queries);
  const failures = [];
  for (let i = 0; i < queries.length; i++) {
    if (answers[i] !== expected[i]) failures.push({ what: JSON.stringify(queries[i]), expected: JSON.stringify(expected[i]), got: JSON.stringify(answers[i]) });
  }
  report('oxc-resolver', queries.length, failures);
}

if (mode === 'tsconfig') tsconfig();
else if (mode === 'resolver') resolver();
else {
  console.error('usage: libraries-diff.cjs tsconfig [DIR...] | resolver DIR... [--show N]');
  process.exit(2);
}
