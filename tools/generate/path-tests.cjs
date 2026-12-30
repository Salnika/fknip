#!/usr/bin/env node
// Writes pkg/vfs/path_oracle_tests.blood: expectations for the path functions of
// `fknip.vfs`, computed by Node's `path.posix` and by knip's own helpers (the same
// definitions as knip's `src/util/path.ts`).
//
//   node tools/generate/path-tests.cjs            # rewrite the test file
//   node tools/generate/path-tests.cjs --check    # exit 1 when the file is out of date
//
// The script changes its working directory to `/`: `fknip.vfs.relative` resolves relative
// arguments against `/`, and Node resolves them against the working directory.

'use strict';

const fs = require('node:fs');
const path = require('node:path');

const out = path.join(__dirname, '../..', 'pkg', 'vfs', 'path_oracle_tests.blood');
process.chdir('/');

const P = path.posix;

// --- knip's util/path.ts, on POSIX ---
const isAbsolute = P.isAbsolute;
const join = P.join;
const relative = (from, to) => {
  if (to.startsWith(from)) {
    const next = to[from.length];
    if (next === '/') return to.substring(from.length + 1);
    if (next === undefined) return '.';
  }
  const result = P.relative(from, to);
  return result || '.';
};
const isSameOrAncestor = (ancestor, p) =>
  p === ancestor || (p.startsWith(ancestor) && (ancestor.endsWith('/') || p[ancestor.length] === '/'));
const isInNodeModules = filePath => filePath.includes('node_modules');
const toAbsolute = (id, base) => (isAbsolute(id) ? id : join(base, id));
const toRelative = (id, base) => (isAbsolute(id) ? relative(base, id) : id);
const isInternal = id => (id.startsWith('.') || isAbsolute(id)) && !isInNodeModules(id);

// --- inputs ---
let seed = 20261229;
const rand = n => {
  seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
  return seed % n;
};
const pick = list => list[rand(list.length)];

const segments = [
  '', '', '.', '.', '..', '..', 'a', 'b', 'c', 'ab', '.a', 'a.', 'a.b', '..a', 'a..', '...', '.a.b', 'a.b.c',
  '.gitignore', 'index.ts', 'x.tar.gz', 'node_modules', 'my_node_modules_x', 'é', 'naïve.tsx', '日本語.js', '😀.md',
  'a b', '.x.', 'src', 'lib', 'file.d.ts', '....', '. ', '-', '@scope',
];
const leads = ['', '', '', '/', '/', '/', '//', './', '../', '///'];
const trails = ['', '', '', '', '/', '//'];

const randomPath = () => {
  const count = rand(5);
  const parts = [];
  for (let i = 0; i < count; i++) parts.push(pick(segments));
  return pick(leads) + parts.join('/') + pick(trails);
};
const absolutePath = () => {
  const p = randomPath();
  return p.startsWith('/') ? p : `/${p}`;
};

const handPaths = [
  '', '.', '..', '/', '//', '///', './', '../', '/.', '/..', '/./', '/../', 'a', 'a/', 'a//', '/a', '/a/', '//a', '//a/',
  '//a/b', 'a/b', 'a/b/', 'a//b', 'a/./b', 'a/../b', 'a/..', 'a/../', 'a/../..', 'a/../../', 'a/b/../..', 'a/b/../../..',
  '../..', '../../a', '../a/..', './a', './a/', './.', './..', '.a', '..a', 'a.', 'a..', '.a.', '...', '....', '.a.b',
  'a.b', 'a.b.', 'a.b.c', '/a.b', '/a/.b', '/a/b.', '/a/b..', '/a/..b', '/.gitignore', '.gitignore', 'x/.gitignore',
  'x/.gitignore/', 'file.tar.gz', 'dir.d/file', 'dir.d/file.', 'dir.d/.', 'dir.d/..', 'dir.d/', '/a/b/c.ts', '/a/b/c.ts/',
  '/a/b/c.ts//', 'a/b/c.d.ts', 'é/日本語.js', '/😀/😀.md', 'a b/c d.e f', '/node_modules/x/index.js',
  '/a/my_node_modules/b', './node_modules', '../node_modules/x', '/../../a/../b/./c//', '/a/b/c/../../../..', 'a/b/c/../../../..',
  '/a/../..', '/..a/..', '..../..', '.../..', '/a/.../b', 'a/..../b/..', '/.', '/..', '/...', '/a/b/..', '/a/b/.', '/a/b/...',
];

const unary = [...handPaths];
while (unary.length < 420) unary.push(randomPath());

const pairs = [
  ['', ''], ['', 'a'], ['a', ''], ['/', ''], ['', '/'], ['/', '/'], ['/a', '/a'], ['/a', '/a/'], ['/a/', '/a'], ['/a', '/a/b'],
  ['/a/', '/a/b'], ['/a', '/ab'], ['/a/b', '/a'], ['/a/b', '/a/c'], ['/a/b/c', '/a'], ['/a', '/'], ['/', '/a'], ['/', '/a/b'],
  ['/a/b', '/'], ['/a', '/a//b'], ['/a', '/a/./b'], ['/a', '/a/../b'], ['/a/b', '/a/b/../c'], ['/a/b/', '/a/b/c/'],
  ['/a/b', '/a/bc'], ['/a/bc', '/a/b'], ['/a/b/c', '/a/b/cd/e'], ['/x/y/z', '/x/y/z/w/v'], ['/x/y/z/w/v', '/x/y/z'],
  ['/x/y/z', '/a/b/c'], ['/é', '/é/日本語.js'], ['/é/日本語.js', '/é'], ['/a', 'b'], ['a', '/b'], ['a', 'b'], ['a/b', 'a/c'],
  ['a', 'a/b'], ['a/b', 'a'], ['.', 'a'], ['a', '.'], ['./a', './a/b'], ['/a/b', '../c'], ['/a/b', './c'], ['/a/b', 'c/..'],
  ['/a/b/', '../'], ['/a/b', '..'], ['/a/b', '../..'], ['/a/b', '../../..'], ['/a', 'node_modules/x'], ['/a/node_modules', 'x'],
  ['/a', './.b'], ['/a', '.b/c'], ['/repo', '/repo/src/index.ts'], ['/repo/packages/a', '/repo/packages/b/src'],
  ['/repo/packages/a/', '/repo/packages/a/src/'], ['/repo', '/repository/x'], ['/repo/', '/repo/'], ['//a', '//a/b'], ['/a//b', '/a/b/c'],
];
while (pairs.length < 330) {
  const kind = rand(10);
  if (kind < 5) pairs.push([absolutePath(), absolutePath()]);
  else if (kind < 7) pairs.push([absolutePath(), randomPath()]);
  else if (kind < 8) pairs.push([randomPath(), absolutePath()]);
  else {
    // A path below (or beside) the first one, to reach knip's shortcut in `relative`.
    const base = absolutePath();
    pairs.push([base, base + pick(['', '/', '/x', '/x/y.ts', 'x', '//x', '/../x', '/.'])]);
  }
}

const triples = [['', '', ''], ['a', '', ''], ['', 'b', ''], ['', '', 'c'], ['/a', 'b', 'c'], ['/a/', '/b/', '/c/'], ['a', '..', '..'], ['/a', '../..', 'c/']];
while (triples.length < 110) triples.push([randomPath(), randomPath(), randomPath()]);

const suffixes = ['', '.ts', '.js', '.d.ts', 'ts', '.marko', 'a', '.', '..', 'b.c', '.tar.gz', 'x.tar.gz', '/', 'é', '.gitignore', 'index.ts'];
const suffixPairs = [['.marko', '.marko'], ['a/.marko', '.marko'], ['a/b.marko', '.marko'], ['a/b.marko/', '.marko'], ['b.marko', 'b.marko'], ['x/b.marko', 'b.marko'], ['ko', '.marko'], ['xxxx/ko', '.marko']];
while (suffixPairs.length < 130) suffixPairs.push([pick(unary), pick(suffixes)]);

// Long paths, added after everything above so that the rows above stay as they are: many
// segments, names longer than 16 bytes (the implementation searches for slashes sixteen
// bytes at a time) and long stretches that need no change, broken by a few that do.
const longNames = [
  'a-rather-long-directory-name', 'components', 'node_modules', 'index.with.many.dots.test.tsx', 'x'.repeat(33),
  'ünïcödé-sëgmënt-ñame-日本語', 'src', '@scope-name', 'packages', '.hidden-directory-name', 'exactly-16-bytes', 'seventeen-bytes-x',
  'fifteen-bytes-x', 'thirty-two-bytes-in-this-segment', 'a', 'bb', 'ccc', 'file.name.d.ts', 'y'.repeat(64), 'ends-with-dot.', '..starts-with-dots',
];
const longPath = () => {
  const count = 6 + rand(9);
  const parts = [];
  for (let i = 0; i < count; i++) parts.push(rand(5) === 0 ? pick(['..', '..', '.', '', '...']) : pick(longNames));
  return pick(['/', '/', '/', '', './', '../', '//']) + parts.join('/') + pick(trails);
};
const longAbsolute = () => {
  const p = longPath();
  return p.startsWith('/') ? p : `/${p}`;
};
for (let i = 0; i < 120; i++) unary.push(longPath());
for (let i = 0; i < 90; i++) {
  const kind = rand(6);
  if (kind < 3) pairs.push([longAbsolute(), longAbsolute()]);
  else if (kind < 4) pairs.push([longAbsolute(), longPath()]);
  else {
    const base = longAbsolute();
    pairs.push([base, base + pick(['', '/', '/x', '/seventeen-bytes-x/y.ts', 'x', '//x', '/../x', '/.'])]);
  }
}
for (let i = 0; i < 30; i++) triples.push([longPath(), longPath(), longPath()]);
for (let i = 0; i < 40; i++) {
  const p = longPath();
  suffixPairs.push([p, pick([...suffixes, P.basename(p), P.basename(p).slice(1), P.extname(p), `${P.basename(p)}/`])]);
}

// --- output ---
const lit = text => {
  let s = '"';
  for (const ch of text) {
    if (ch === '\\') s += '\\\\';
    else if (ch === '"') s += '\\"';
    else if (ch === '$') s += '$$';
    else if (ch === '\n') s += '\\n';
    else s += ch;
  }
  return s + '"';
};

const lines = [
  'namespace fknip.vfs',
  '',
  '// Generated by tools/generate/path-tests.cjs from Node\'s `path.posix` and knip\'s path helpers.',
  '// Do not edit: change the script and run it again.',
];
let total = 0;
const CHUNK = 60;
const section = (title, rows) => {
  for (let at = 0, part = 1; at < rows.length; at += CHUNK, part++) {
    lines.push('', `test "path oracle: ${title} ${part}" {`);
    for (const row of rows.slice(at, at + CHUNK)) lines.push(`    assert ${row}`);
    lines.push('}');
  }
  total += rows.length;
};
const dedupe = rows => [...new Set(rows)];

section('normalize', dedupe(unary.map(p => `normalize(${lit(p)}) == ${lit(P.normalize(p))}`)));
section('dirname', dedupe(unary.map(p => `dirname(${lit(p)}) == ${lit(P.dirname(p))}`)));
section('basename', dedupe(unary.map(p => `basename(${lit(p)}) == ${lit(P.basename(p))}`)));
section('extname', dedupe(unary.map(p => `extname(${lit(p)}) == ${lit(P.extname(p))}`)));
section('is_absolute', dedupe(unary.map(p => `is_absolute(${lit(p)}) == ${isAbsolute(p)}`)));
section('is_in_node_modules', dedupe(unary.map(p => `is_in_node_modules(${lit(p)}) == ${isInNodeModules(p)}`)));
section('is_internal', dedupe(unary.map(p => `is_internal(${lit(p)}) == ${isInternal(p)}`)));
section('basename_without', dedupe(suffixPairs.map(([p, s]) => `basename_without(${lit(p)}, ${lit(s)}) == ${lit(P.basename(p, s))}`)));
section('join', dedupe(pairs.map(([a, b]) => `join(${lit(a)}, ${lit(b)}) == ${lit(P.join(a, b))}`)));
section('join3', dedupe(triples.map(([a, b, c]) => `join3(${lit(a)}, ${lit(b)}, ${lit(c)}) == ${lit(P.join(a, b, c))}`)));
section('join_all', dedupe(triples.map(([a, b, c]) => `join_all([${lit(a)}, ${lit(b)}, ${lit(c)}, ${lit(a)}]) == ${lit(P.join(a, b, c, a))}`)));
// Node needs the working directory when neither part is absolute; fknip.vfs.resolve does not have one.
const resolvable = pairs.filter(([a, b]) => isAbsolute(a) || isAbsolute(b));
section('resolve', dedupe(resolvable.map(([a, b]) => `resolve(${lit(a)}, ${lit(b)}) == ${lit(P.resolve(a, b))}`)));
section('relative', dedupe(pairs.map(([a, b]) => `relative(${lit(a)}, ${lit(b)}) == ${lit(relative(a, b))}`)));
section('to_absolute', dedupe(pairs.map(([base, id]) => `to_absolute(${lit(id)}, ${lit(base)}) == ${lit(toAbsolute(id, base))}`)));
section('to_relative', dedupe(pairs.map(([base, id]) => `to_relative(${lit(id)}, ${lit(base)}) == ${lit(toRelative(id, base))}`)));
section('is_same_or_ancestor', dedupe(pairs.map(([a, b]) => `is_same_or_ancestor(${lit(a)}, ${lit(b)}) == ${isSameOrAncestor(a, b)}`)));

const text = `${lines.join('\n')}\n`;
if (process.argv.includes('--check')) {
  const current = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '';
  if (current !== text) {
    console.error(`${out} is out of date: run node tools/generate/path-tests.cjs`);
    process.exit(1);
  }
  console.log(`${out} is up to date (${total} rows)`);
} else {
  fs.writeFileSync(out, text);
  console.log(`wrote ${out}: ${total} rows`);
}
