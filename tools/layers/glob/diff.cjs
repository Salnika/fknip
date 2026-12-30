#!/usr/bin/env node
// Dev tool: compares the glob walker and the gitignore engine of `fknip.glob` (through the
// `build/fknip-glob` binary) with globster, the library knip uses.
//
//   tools/iso.sh build apps/fknip-glob -o build/fknip-glob
//   node tools/layers/glob/diff.cjs                 # prints pass/fail counts per family of cases
//   node tools/layers/glob/diff.cjs --show 5        # also prints the first 5 differences
//   node tools/layers/glob/diff.cjs --only probe    # one family: probe, sweep, edge, rules, big
//   node tools/layers/glob/diff.cjs --time          # walker timings next to globster's
//   node tools/layers/glob/diff.cjs --write-oracle  # rewrites pkg/glob/testdata/globster.txt: the
//                                            # first generated trees with what globster
//                                            # answers, for the Blood test that rebuilds
//                                            # them in memory (`globster_tests.blood`)
//
// Families of cases:
// Results are compared as ordered lists.
//   probe  every distinct glob call knip made on its own test fixtures (from the probe
//          recordings in build/parity/probe, when they exist), run with and without the
//          gitignore engine
//   sweep  knip's default patterns and option sets on every fixture directory
//   edge   unusual patterns (absolute, climbing, braces with slashes, extglobs, ...)
//   rules  generated trees with generated .gitignore files: every path is asked about,
//          and the trees are walked
//   big    whole-repository walks
//
// Trees and the batch file are written to build/glob-diff/.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const reference = require("../../reference.cjs");

const ROOT = path.resolve(__dirname, '../../..');
const REF = reference.REF;
const GLOBSTER = `${REF}/knip-bin/node_modules/globster/dist/index.js`;
const FIXTURES = `${REF}/knip-src/packages/knip/fixtures`;
const GLOBSTER_FIXTURES = `${REF}/knip-src/packages/globster/test/fixtures`;
const BINARY = `${ROOT}/build/fknip-glob`;
const WORK = `${ROOT}/build/glob-diff`;
const PROBE = `${ROOT}/build/parity/probe`;

const args = process.argv.slice(2);
const flag = name => args.includes(name);
const value = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const show = Number(value('--show', 0));
const only = value('--only', '');

const excludeNodeModules = (_dir, name) => name === 'node_modules';
const excludeNodeModulesAndGit = (_dir, name) => name === 'node_modules' || name === '.git';
const namesGit = pattern => pattern.split('/').includes('.git');
const byteOrder = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b));

const cases = [];
const recordings = [];
const add = (family, c) => {
  if (only && family !== only) return;
  const texts = c.kind === 'glob' ? [c.cwd, c.scope ?? '', ...c.patterns] : c.kind === 'ignored' ? [c.scope, c.path] : [c.dir];
  if (texts.some(t => /[\t\n\r]/.test(t))) return;
  cases.push({ family, ...c });
};
/** flags: d dot, a absolute, o only directories, n/N exclude, g/G gitignore of `scope`. */
const glob = (family, cwd, flags, patterns, scope) => add(family, { kind: 'glob', cwd, flags, patterns, scope });

// --- probe ------------------------------------------------------------------------------

const probeCases = () => {
  if (!fs.existsSync(PROBE)) return;
  const seen = new Set();
  for (const file of fs.readdirSync(PROBE)) {
    if (!file.endsWith('.jsonl')) continue;
    for (const line of fs.readFileSync(`${PROBE}/${file}`, 'utf8').split('\n')) {
      if (!line.startsWith('{"t":"glob"') && !line.startsWith('{"t":"syncGlob"') && !line.startsWith('{"t":"dirGlob"')) continue;
      let event;
      try {
        event = JSON.parse(line);
      } catch {
        continue;
      }
      const patterns = (typeof event.patterns === 'string' ? [event.patterns] : event.patterns) ?? [];
      const cwd = event.cwd;
      const dir = event.dir ?? cwd;
      if (!cwd || !fs.existsSync(dir)) continue;
      const key = JSON.stringify([event.t, cwd, dir, patterns]);
      if (seen.has(key)) continue;
      seen.add(key);
      const recorded = Array.isArray(event.result?.$set) ? event.result.$set : Array.isArray(event.result) ? event.result : undefined;
      const first = cases.length;
      if (event.t === 'glob') {
        const input = patterns.map(p => p.replace(/!$/, ''));
        glob('probe', dir, 'daG', input, cwd);
        glob('probe', dir, input.some(namesGit) ? 'dan' : 'daN', input);
      } else if (event.t === 'syncGlob') {
        glob('probe', cwd, 'aG', patterns, cwd);
        glob('probe', cwd, 'a', patterns);
      } else glob('probe', cwd, 'on', patterns);
      // What knip itself got, in its order: compared below when the live globster still gives it.
      if (recorded && cases.length > first) recordings.push({ first, last: cases.length, recorded });
    }
  }
};

// --- sweep ------------------------------------------------------------------------------

const EXT = '{js,mjs,cjs,jsx,ts,tsx,mts,cts}';
const sweepLists = [
  [`{index,cli,main}.${EXT}`, `src/{index,cli,main}.${EXT}`],
  [`**/*.${EXT}`],
  [`**/*.${EXT}`, '!**/*.d.ts', '!dist/**', '!**/node_modules/**'],
  ['**/*.{test,spec}.{js,ts}', '**/__tests__/**/*.{js,ts}', 'test/**/*.ts'],
  ['*.config.{js,ts,mjs,cjs}', '.*rc', '.*rc.{js,json,yml}', '.config/*.{js,ts}'],
  ['package.json', 'tsconfig.json', 'src/index.ts', 'index.js'],
  ['**/package.json', '!**/node_modules/**'],
  ['src/**', 'lib/**/*.js', 'components/**/*.{vue,svelte,astro,tsx}'],
  ['**/*', '!node_modules/**'],
  ['{src,lib,app}/**/{index,main}.{js,ts}', 'pages/**/*.{js,jsx,ts,tsx}'],
  ['**/.*', '**/.*/**'],
  ['.storybook/{main,manager,preview}.{js,ts}', '.github/workflows/*.{yml,yaml}', '.husky/*'],
];
const dirLists = [['packages/*'], ['packages/*', 'apps/*', '!packages/ignored'], ['**'], ['*', '.'], ['packages/**', '!**/node_modules/**'], ['.', 'packages/*/', 'libs/*/*']];

const directoriesWith = (root, marker, depth) => {
  const out = [];
  const walk = (dir, level) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    if (entries.some(e => e.name === marker)) out.push(dir);
    if (level >= depth) return;
    for (const e of entries) if (e.isDirectory() && e.name !== 'node_modules' && e.name !== '.git') walk(`${dir}/${e.name}`, level + 1);
  };
  walk(root, 0);
  return out;
};

const sweepCases = () => {
  const dirs = [...directoriesWith(FIXTURES, 'package.json', 3)];
  if (fs.existsSync(GLOBSTER_FIXTURES)) for (const name of fs.readdirSync(GLOBSTER_FIXTURES)) dirs.push(`${GLOBSTER_FIXTURES}/${name}`);
  for (const dir of dirs) {
    if (!fs.statSync(dir).isDirectory()) continue;
    for (const list of sweepLists) {
      glob('sweep', dir, 'daG', list, dir);
      glob('sweep', dir, 'daN', list);
      glob('sweep', dir, 'aG', list, dir);
      glob('sweep', dir, '-', list);
    }
    for (const list of dirLists) {
      glob('sweep', dir, 'on', list);
      glob('sweep', dir, 'oda', list);
    }
  }
};

// --- edge -------------------------------------------------------------------------------

const edgeLists = cwd => [
  ['.'],
  ['./'],
  ['..'],
  ['../*'],
  ['../*/package.json'],
  ['../../*/*.json', '!../../**/tsconfig.json'],
  [`${cwd}/**/*.ts`],
  [`${cwd}/package.json`, `${path.dirname(cwd)}/*/package.json`],
  ['./src/../*.json'],
  ['src//index.ts', './/package.json'],
  ['{src,lib}/**/*.ts'],
  ['{src/index,lib/main}.ts'],
  ['{src/**,lib}/*.ts'],
  ['src/{a,b/c}/**/*.ts'],
  ['@(src|lib)/**/*.ts'],
  ['+(src|lib)/*.ts'],
  ['!(node_modules)/**/*.ts'],
  ['!(node_modules|dist)/*.{js,ts}'],
  ['*(src)/**'],
  ['src/**/!(*.d).ts'],
  ['**/*.@(js|ts)'],
  ['**/?(index).ts'],
  ['**/[a-c]*.ts'],
  ['**/[[:upper:]]*'],
  ['**/*.[jt]s?(x)'],
  ['**/{index,main}.{js,ts}'],
  ['**/index.{js,ts}'],
  ['src/index.{js,ts}', 'src/main.{js,ts}'],
  ['**/src/**/*.ts'],
  ['**/src/*.ts'],
  ['*/**/*.ts'],
  ['*/*/*.ts', '*/*.ts'],
  ['**'],
  ['**/*'],
  ['**/'],
  ['*'],
  ['*/'],
  ['**/*/'],
  ['src/'],
  ['src'],
  ['src/**'],
  ['src/**/'],
  ['src/**/*'],
  ['package.json'],
  ['./package.json', 'missing.json', 'src/missing/file.ts'],
  ['PACKAGE.JSON'],
  ['pack*.json'],
  ['\\*'],
  ['src/\\*.ts'],
  ['src/index.ts\\'],
  ['[p]ackage.json'],
  ['package.{json}'],
  ['package.{json,}'],
  ['**/*.ts', '!**/*.d.ts'],
  ['**/*.ts', '!src/**'],
  ['**/*.ts', '!src'],
  ['**/*.ts', '!**/src'],
  ['**/*.ts', '!**/index.ts'],
  ['**/*.ts', '!index.ts'],
  ['**/*.ts', '!*'],
  ['**/*.ts', '!**'],
  ['**/*.ts', '!.'],
  ['**/*.ts', '!./src/'],
  ['**/*.ts', `!${cwd}/src/**`],
  ['**/*.ts', '!**/{a,b,index}.ts'],
  ['**/*.ts', '!(src)/**'],
  ['!**/*.ts'],
  ['', '*.json'],
  ['.*'],
  ['.*/**'],
  ['**/.gitignore'],
  ['**/.git/**'],
  ['.git/HEAD', '.git/info/*'],
  ['**/node_modules/*/package.json'],
  ['node_modules/**/*.js'],
  ['node_modules/.bin/*'],
  ['a/b/c/d/e/f/g.ts'],
  ['**/**/**/*.json'],
  ['**/**'],
  ['./**/./*.json'],
  ['src/**/..'],
  ['src/**/../*.json'],
  ['src/*/../*.ts'],
  ['*.{json,ts,js}'],
  ['{package,tsconfig}.json'],
  ['{package,tsconfig}.{json,jsonc}', 'sub/{a,b}.ts'],
  ['src/{index,main}.{js,ts}', 'src/{a,b}/*.ts'],
  ['**/*.{js,ts}{,x}'],
  ['**/*.{1..3}'],
  ['**/+([a-z]).ts'],
  ['**/*(a|b|c).ts'],
  ['(src|lib)/*.ts'],
  ['src/(a|b)/*.ts'],
  ['**/(index|main).ts'],
  ['**/*.ts{,x}', '**/*.vue'],
  ['é*', '**/é*', '**/*😀*'],
];

const edgeCases = () => {
  const dirs = [
    `${FIXTURES}/workspaces`,
    `${FIXTURES}/gitignore`,
    `${FIXTURES}/exports/basic`,
    `${FIXTURES}/plugins/vite`,
    `${FIXTURES}/workspaces-nested`,
    `${GLOBSTER_FIXTURES}/gitignore`,
    `${REF}/knip-src/packages/knip`,
  ].filter(dir => fs.existsSync(dir));
  for (const dir of dirs) {
    for (const list of edgeLists(dir)) {
      for (const flags of ['-', 'd', 'da', 'daN', 'o', 'od', 'oan']) glob('edge', dir, flags, list);
      glob('edge', dir, 'daG', list, dir);
      glob('edge', dir, 'aG', list, dir);
      glob('edge', dir, 'dg', list, dir);
    }
  }
};

// --- rules ------------------------------------------------------------------------------

const ruleLines = [
  '*.log', '!keep.log', '/dist', 'build/', '**/tmp', 'a/**/b', 'foo/**', '**', '*', '!*/', 'doc/*.txt', 'doc/**/*.pdf',
  '[abc].js', '[!a]x.ts', '[^a]x.ts', '[[:digit:]]*.md', '\\!important', '\\#hash', 'trail\\ ', 'name ', 'name   ', '?.c', 'a?c',
  '**/', '/', '//', 'a//b', '*.[ch]', 'src/[a-c]*/', 'foo\\', '[z-a].js', '[a-', 'x[', '[]]x', '[^]]x', 'é*', '**/node_modules',
  '/*', '!/src', '/src/*', '!/src/keep', '.*', '!.gitignore', '*.d.ts', 'deep/**/leaf/', '***', 'a**b', '**a', 'a/**',
  '!a/**/keep.txt', 'sub/', '!sub/x', '/sub/y', ' lead', '\\ lead', '[[:alpha:]-z]1', '[a-[:alpha:]]1', '[[:bogus:]]1',
  '[[:alpha:]1', 'w[/]x', 'a[b/c]d', '# comment', '', '!', '!!x', 'src', 'src/', '/src/', 'src/**', 'src/**/', '**/src',
  '**/keep', '!**/keep', 'keep/', '!keep/', 'deep/*', '!deep/a', 'deep/a/*', '!deep/a/b', 'deep/**', '!deep/**/f', '*/leaf',
  '**/leaf/**', 'leaf', '!leaf', '/a', '!/a/x', '/a/x/*', 'x/y', '**/x/y', 'x/**/b', '**\\/b', '**\\/x/b', 'a\\/x',
  '?', '??', '???*', '*.*', '!*.js', '*.j?', '[a-c][a-c][a-c]', '[!.]*', '.[!.]*', '\\*', '\\?', '\\[', 'a\\*', '😀*', '?.txt',
  '??.txt', '[😀].txt', '*😀.txt', 'node_modules/', '!node_modules/', '.git', 'DIST', 'Dist/', 'f', '!f', 'f/', '*/f', '!*/f',
  'alpha', 'src/alpha', '!src/alpha/f', 'src/*/f', '!src/beta/', 'doc/', '!doc/sub/', 'doc/sub/*', '!doc/sub/b.txt', '\t', 'x\t',
  'a.js ', 'a.js\\ ', 'a.js\\\\ ', '\\a.js', 'a\\.js', '[\\a].js', '[a\\]].js', '[a\\-c].js', '[a-\\c].js', '[--0]x', '[.-a]1',
];

const treeFiles = [
  'a.log', 'keep.log', 'dist/x.js', 'build/out.js', 'src/build/y.js', 'tmp/t', 'src/tmp/t', 'a/b', 'a/x/b', 'a/x/y/b', 'foo/bar',
  'foo/baz/qux', 'doc/a.txt', 'doc/sub/b.txt', 'doc/sub/c.pdf', 'doc/d.pdf', 'a.js', 'b.js', 'd.js', '-.js', 'ax.ts', 'bx.ts',
  '1note.md', 'note.md', '!important', '#hash', 'trail ', 'name', 'x.c', 'ab.c', 'abc', 'adc', 'a.c', 'a.h', 'src/alpha/f',
  'src/beta/f', 'src/delta/f', 'é.txt', 'éa', 'node_modules/p/index.js', 'sub/x', 'sub/y', 'sub/z', 'src/keep/k', 'src/other/o',
  '.hidden', '.cfg/x', 'types.d.ts', 'deep/leaf/f', 'deep/a/leaf/f', 'deep/a/b/leaf/f', 'deep/a/b/f', 'deep/leaf.txt', 'lead',
  ' lead', 'a1', 'z1', '_1', 'x[', ']x', 'w/x', 'a/keep.txt', 'a/q/keep.txt', '😀.txt', 'a😀.txt', 'ab.txt', 'x/y', 'q/x/y',
  'x/m/b', 'DIST/x', 'f', 'src/f', 'leaf', 'keep/in', 'src/src/s', 'a.js ', '*', '?', '[', 'a*', 'x\\', 'foo\\', 'aXb', 'ba', '.-1',
];

const random = seed => () => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
};

const makeTree = (dir, files) => {
  for (const [file, content] of Object.entries(files)) {
    const target = `${dir}/${file}`;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    if (content && typeof content === 'object') {
      try {
        fs.symlinkSync(content.link, target);
      } catch {}
    } else fs.writeFileSync(target, content ?? '');
  }
};

const listTree = (dir, rel = '', out = []) => {
  for (const e of fs.readdirSync(rel ? `${dir}/${rel}` : dir, { withFileTypes: true })) {
    const p = rel ? `${rel}/${e.name}` : e.name;
    out.push({ path: p, isDir: e.isDirectory() });
    if (e.isDirectory() && e.name !== '.git') listTree(dir, p, out);
  }
  return out;
};

const rulesCases = (trees = `${WORK}/trees`, names = treeFiles) => {
  fs.rmSync(trees, { recursive: true, force: true });
  const next = random(20240607);
  const pick = n => Array.from({ length: n }, () => ruleLines[Math.floor(next() * ruleLines.length)]);
  const nestedDirs = ['src', 'a', 'deep/a', 'doc', 'sub', 'doc/sub', 'a/x'];
  const count = Number(value('--trees', 140));
  for (let t = 0; t < count; t++) {
    const dir = `${trees}/t${t}`;
    const files = Object.fromEntries(names.map(f => [f, '']));
    const eol = t % 7 === 3 ? '\r\n' : '\n';
    const bom = t % 11 === 5 ? '\ufeff' : '';
    files['.gitignore'] = bom + pick(2 + Math.floor(next() * 6)).join(eol) + (t % 3 ? eol : '');
    const nested = 1 + Math.floor(next() * 3);
    for (let i = 0; i < nested; i++) {
      const sub = nestedDirs[Math.floor(next() * nestedDirs.length)];
      files[`${sub}/.gitignore`] = pick(1 + Math.floor(next() * 4)).join(eol);
    }
    const layout = t % 5;
    if (layout === 0) files['.git/info/exclude'] = pick(2).join('\n');
    else if (layout === 1) files['.git/HEAD'] = 'ref: refs/heads/main\n';
    else if (layout === 2) {
      // A worktree: `.git` is a file that names the git directory, which names the common one.
      files['.git'] = `gitdir: ../t${t}-git/worktrees/w\n`;
      makeTree(`${trees}/t${t}-git`, { 'worktrees/w/commondir': '../..\n', 'info/exclude': pick(2).join('\n') });
    } else if (layout === 3) files['.git/info/exclude'] = '';
    // layout 4: no `.git` at all, the root is found further up.
    if (t % 9 === 4) {
      files['linked.gitignore'] = pick(3).join('\n');
      files['src/keep/.gitignore'] = { link: '../../linked.gitignore' };
      files['link-to-src'] = { link: 'src' };
      files['link-to-file'] = { link: 'a.js' };
      files['dangling'] = { link: 'nowhere' };
    }
    makeTree(dir, files);
    const scopes = [dir, `${dir}/src`, `${dir}/deep/a`];
    const entries = listTree(dir);
    for (const [i, scope] of scopes.entries()) {
      if (i > 0 && t % 4) continue;
      const g = i === 0 && t % 2 ? 'G' : 'g';
      for (const e of entries) {
        add('rules', { kind: 'ignored', scope, flags: g, path: `${dir}/${e.path}`, isDir: e.isDir });
        if (t % 6 === 0) add('rules', { kind: 'ignored', scope, flags: g, path: `${dir}/${e.path}`, isDir: !e.isDir });
        if (t % 3 === 1) add('rules', { kind: 'ignored', scope, flags: g, path: `${dir}/${e.path}` });
      }
      for (const missing of ['nope', 'src/nope/x.log', 'dist/deeper/still/x', 'build', 'a/b/c/d/e/f/g/h/i'])
        for (const isDir of [false, true]) add('rules', { kind: 'ignored', scope, flags: g, path: `${dir}/${missing}`, isDir });
      glob('rules', scope, `da${g}`, ['**/*'], scope);
      glob('rules', scope, `a${g}`, ['**/*', '!**/*.txt'], scope);
      glob('rules', scope, `o${g}`, ['**', '.'], scope);
      glob('rules', dir, `da${g}`, ['src/**/*', 'deep/a/**', 'doc/sub/*.{txt,pdf}', 'a.js', 'dist/x.js', 'link-to-src/**'], scope);
    }
    add('rules', { kind: 'root', dir });
    add('rules', { kind: 'root', dir: `${dir}/deep/a/b` });
    glob('rules', dir, 'd', ['**/*']);
    glob('rules', dir, 'daN', ['**/*', '!**/*.js']);
    glob('rules', dir, 'on', ['**']);
    glob('rules', dir, '-', ['link-to-src/**', 'link-to-file', 'dangling', '*']);
  }
};

// --- big --------------------------------------------------------------------------------

const bigCases = () => {
  const src = `${REF}/knip-src`;
  const modules = `${REF}/knip-bin/node_modules`;
  glob('big', src, 'daG', [`**/*.${EXT}`], src);
  glob('big', src, 'daN', [`**/*.${EXT}`, '!**/fixtures/**']);
  glob('big', src, 'da', ['**/package.json']);
  glob('big', src, 'aG', ['**/*'], src);
  glob('big', src, 'on', ['packages/*', 'packages/*/fixtures/*/*']);
  glob('big', src, 'd', ['**/*.{md,mdx}', '**/tsconfig*.json', '!**/node_modules/**']);
  glob('big', modules, 'da', ['**/*.js']);
  glob('big', modules, 'd', ['*/package.json', '@*/*/package.json']);
  glob('big', modules, '-', ['**/*.d.ts', '!**/lib/**']);
  glob('big', modules, 'o', ['*', '@*/*']);
};

// --- run --------------------------------------------------------------------------------

const main = async () => {
  if (!fs.existsSync(BINARY)) {
    console.error(`missing ${BINARY}: run tools/iso.sh build apps/fknip-glob -o ${BINARY}`);
    process.exit(2);
  }
  const { GlobWalker, createGitignore, getGitRoot } = await import(GLOBSTER);
  fs.mkdirSync(WORK, { recursive: true });
  if (flag('--time')) return timings(GlobWalker, createGitignore);

  if (flag('--write-oracle')) return writeOracle(GlobWalker, createGitignore, getGitRoot);
  probeCases();
  sweepCases();
  edgeCases();
  rulesCases();
  bigCases();

  const lines = cases.map(c =>
    c.kind === 'glob'
      ? ['glob', c.flags, c.cwd, c.scope ?? '', ...c.patterns].join('\t')
      : c.kind === 'ignored'
        ? ['ignored', c.flags, c.scope, c.path, c.isDir === undefined ? 'u' : c.isDir ? 'd' : 'f'].join('\t')
        : ['root', c.dir].join('\t')
  );
  const batch = `${WORK}/cases.tsv`;
  fs.writeFileSync(batch, lines.join('\n') + '\n');

  const started = process.hrtime.bigint();
  const output = execFileSync(BINARY, ['--batch', batch], { encoding: 'utf8', maxBuffer: 1 << 30 });
  const ours = Number(process.hrtime.bigint() - started) / 1e6;
  const got = [];
  {
    const text = output.split('\n');
    let i = 0;
    while (i < text.length) {
      const m = /^#(\d+) (\d+)$/.exec(text[i]);
      if (!m) break;
      const n = Number(m[2]);
      got[Number(m[1])] = text.slice(i + 1, i + 1 + n);
      i += 1 + n;
    }
  }

  const walker = new GlobWalker();
  const engines = new Map();
  const engine = (scope, letter) => {
    const key = letter + scope;
    let e = engines.get(key);
    if (!e) engines.set(key, (e = createGitignore(scope, letter === 'G' ? { exclude: excludeNodeModulesAndGit } : {})));
    return e;
  };
  const expect = c => {
    if (c.kind === 'root') return [getGitRoot(c.dir)];
    if (c.kind === 'ignored') return [engine(c.scope, c.flags).isIgnored(c.path, c.isDir) ? '1' : '0'];
    const f = c.flags;
    const letter = f.includes('G') ? 'G' : f.includes('g') ? 'g' : '';
    const found = walker.globSync(c.patterns, {
      cwd: c.cwd,
      dot: f.includes('d'),
      absolute: f.includes('a'),
      onlyDirectories: f.includes('o'),
      followSymbolicLinks: false,
      exclude: f.includes('n') ? excludeNodeModules : f.includes('N') ? excludeNodeModulesAndGit : undefined,
      gitignore: letter ? engine(c.scope, letter) : undefined,
    });
    return [...new Set(found)];
  };

  const totals = new Map();
  const wants = [];
  let shown = 0;
  let orderOnly = 0;
  let theirs = 0;
  for (const [i, c] of cases.entries()) {
    let want;
    const t = process.hrtime.bigint();
    try {
      want = expect(c);
    } catch (error) {
      want = [`<globster threw: ${error.message}>`];
    }
    theirs += Number(process.hrtime.bigint() - t) / 1e6;
    const have = got[i] ?? ['<no output>'];
    wants[i] = want;
    // Ordered: the same paths at the same places.
    const ok = have.length === want.length && have.every((v, k) => v === want[k]);
    if (!ok && have.length === want.length && new Set(have).size === new Set([...have, ...want]).size) orderOnly++;
    const total = totals.get(c.family) ?? { pass: 0, fail: 0, results: 0 };
    totals.set(c.family, total);
    total.results += want.length;
    if (ok) total.pass++;
    else {
      total.fail++;
      if (shown++ < show) {
        const wantSet = new Set(want);
        const haveSet = new Set(have);
        console.log(`FAIL ${JSON.stringify(c)}`);
        console.log(`  globster ${want.length}, fknip ${have.length}`);
        for (const v of want.filter(v => !haveSet.has(v)).slice(0, 8)) console.log(`  missing: ${v}`);
        for (const v of have.filter(v => !wantSet.has(v)).slice(0, 8)) console.log(`  extra:   ${v}`);
      }
    }
  }
  // The recordings of knip's own runs: a recording counts when the live globster gives the
  // same list in the same order with one of the option sets tried (else the fixture or the
  // run's settings differ: skipped).
  const same = (a, b) => a.length === b.length && a.every((v, k) => v === b[k]);
  const rec = { pass: 0, fail: 0, skipped: 0, results: 0 };
  for (const r of recordings) {
    let live = -1;
    for (let i = r.first; i < r.last; i++) if (same(wants[i], r.recorded)) live = i;
    if (live === -1) rec.skipped++;
    else if (same(got[live] ?? [], r.recorded)) (rec.pass++, (rec.results += r.recorded.length));
    else rec.fail++;
  }
  let pass = 0;
  let fail = 0;
  for (const [family, total] of totals) {
    console.log(`${family.padEnd(6)} ${String(total.pass).padStart(6)} pass ${String(total.fail).padStart(5)} fail   (${total.results} results compared)`);
    pass += total.pass;
    fail += total.fail;
  }
  if (recordings.length) console.log(`recorded ${String(rec.pass).padStart(4)} pass ${String(rec.fail).padStart(5)} fail   (${rec.results} results in knip's recorded order; ${rec.skipped} recordings skipped: live globster differs)`);
  fail += rec.fail;
  console.log(`order-only differences: ${orderOnly}`);
  console.log(`total  ${String(pass).padStart(6)} pass ${String(fail).padStart(5)} fail   fknip-glob ${ours.toFixed(0)} ms (one process), globster ${theirs.toFixed(0)} ms`);
  process.exit(fail ? 1 : 0);
};

const ORACLE_TREES = 40;

/**
 * The oracle file is tab-separated, `%XX` escapes in every field, paths with the
 * directory of the trees written as `/w`:
 *   F PATH =CONTENT      a file        S PATH TARGET      a symbolic link
 *   G FLAGS CWD SCOPE N PATTERN... M RESULT...            a walk (flags as in the batch file)
 *   I FLAGS SCOPE PATH d|f|u 0|1                          is PATH ignored? (u: kind not given)
 *   R DIR ROOT                                            the git root of DIR
 */
const writeOracle = (GlobWalker, createGitignore, getGitRoot) => {
  // Outside the repository, whose own .gitignore would apply to the trees without `.git`.
  const trees = `${fs.realpathSync(require('node:os').tmpdir())}/fknip-glob-oracle-trees`;
  for (let dir = path.dirname(trees); ; dir = path.dirname(dir)) {
    if (fs.existsSync(`${dir}/.gitignore`) || fs.existsSync(`${dir}/.git`)) throw new Error(`${dir} holds git files: the trees would not stand alone`);
    if (dir === '/') break;
  }
  // Blood's in-memory file system takes no backslash in a name.
  rulesCases(trees, treeFiles.filter(name => !name.includes('\\')));
  const kept = name => /^t(\d+)(-git)?$/.test(name) && Number(/\d+/.exec(name)[0]) < ORACLE_TREES;
  const inKept = p => p.startsWith(trees + '/') && kept(p.slice(trees.length + 1).split('/')[0]);
  const enc = text => text.replace(/[%\t\n\r]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'));
  const virtual = p => (p === trees || p.startsWith(trees + '/') ? '/w' + p.slice(trees.length) : p);
  const lines = [];
  const dump = (dir, rel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => byteOrder(a.name, b.name))) {
      const real = `${dir}/${e.name}`;
      const p = `${rel}/${e.name}`;
      if (e.isSymbolicLink()) lines.push(['S', enc(p), enc(fs.readlinkSync(real))]);
      else if (e.isDirectory()) dump(real, p);
      else lines.push(['F', enc(p), '=' + enc(fs.readFileSync(real, 'utf8'))]);
    }
  };
  for (const name of fs.readdirSync(trees).sort(byteOrder)) if (kept(name)) dump(`${trees}/${name}`, `/w/${name}`);
  const walker = new GlobWalker();
  const engines = new Map();
  const engine = (scope, letter) => {
    const key = letter + scope;
    let e = engines.get(key);
    if (!e) engines.set(key, (e = createGitignore(scope, letter === 'G' ? { exclude: excludeNodeModulesAndGit } : {})));
    return e;
  };
  for (const c of cases) {
    if (c.kind === 'root') {
      const root = getGitRoot(c.dir);
      if (inKept(c.dir) && inKept(root)) lines.push(['R', enc(virtual(c.dir)), enc(virtual(root))]);
    } else if (c.kind === 'ignored') {
      if (!inKept(c.scope)) continue;
      const ignored = engine(c.scope, c.flags).isIgnored(c.path, c.isDir);
      lines.push(['I', c.flags, enc(virtual(c.scope)), enc(virtual(c.path)), c.isDir === undefined ? 'u' : c.isDir ? 'd' : 'f', ignored ? '1' : '0']);
    } else {
      if (!inKept(c.cwd)) continue;
      const f = c.flags;
      const letter = f.includes('G') ? 'G' : f.includes('g') ? 'g' : '';
      const found = walker.globSync(c.patterns, {
        cwd: c.cwd,
        dot: f.includes('d'),
        absolute: f.includes('a'),
        onlyDirectories: f.includes('o'),
        followSymbolicLinks: false,
        exclude: f.includes('n') ? excludeNodeModules : f.includes('N') ? excludeNodeModulesAndGit : undefined,
        gitignore: letter ? engine(c.scope, letter) : undefined,
      });
      const results = [...new Set(found)].map(virtual);
      lines.push(['G', f, enc(virtual(c.cwd)), enc(virtual(c.scope ?? c.cwd)), String(c.patterns.length), ...c.patterns.map(enc), String(results.length), ...results.map(enc)]);
    }
  }
  const file = `${ROOT}/pkg/glob/testdata/globster.txt`;
  fs.writeFileSync(file, lines.map(l => l.join('\t')).join('\n') + '\n');
  const count = kind => lines.filter(l => l[0] === kind).length;
  fs.rmSync(trees, { recursive: true, force: true });
  console.log(`${file}: ${count('F')} files, ${count('S')} links, ${count('G')} walks, ${count('I')} ignore queries, ${count('R')} roots, ${fs.statSync(file).size} bytes`);
};

/** Cold and warm walks of large trees: globster in this process, fknip-glob with `--repeat`. */
const timings = (GlobWalker, createGitignore) => {
  const src = `${REF}/knip-src`;
  const modules = `${REF}/knip-bin/node_modules`;
  const runs = [
    { cwd: src, flags: ['--dot', '--absolute'], patterns: [`**/*.${EXT}`], gitignore: true },
    { cwd: src, flags: ['--dot', '--absolute', '--exclude', 'nm-git'], patterns: [`**/*.${EXT}`] },
    { cwd: src, flags: ['--dot', '--absolute', '--exclude', 'nm-git'], patterns: ['**/*.ts', '!**/fixtures/**', '!**/*.d.ts'] },
    { cwd: modules, flags: ['--dot', '--absolute'], patterns: ['**/*.js'] },
    { cwd: modules, flags: ['--dot', '--absolute'], patterns: ['**/*'] },
    { cwd: modules, flags: [], patterns: ['**/src/**/*.{js,ts}', '**/lib/*.js'] },
    { cwd: modules, flags: ['--dot'], patterns: ['*/package.json', '@*/*/package.json'] },
  ];
  // Larger checkouts, when the machine has them (or name some: --time-dir DIR ...).
  const extra = args.flatMap((a, i) => (a === '--time-dir' ? [args[i + 1]] : []));
  for (const dir of [...extra, `${REF}/real/TypeScript`, `${REF}/real/InvokeAI`, `${REF}/real/astro`]) {
    if (!fs.existsSync(dir)) continue;
    runs.push({ cwd: dir, flags: ['--dot', '--absolute'], patterns: [`**/*.${EXT}`], gitignore: true });
    runs.push({ cwd: dir, flags: ['--dot', '--absolute', '--exclude', 'nm-git'], patterns: [`**/*.${EXT}`, '!**/*.d.ts'] });
    runs.push({ cwd: dir, flags: ['--absolute'], patterns: ['**/*', '!**/node_modules/**'], gitignore: true });
  }
  const ms = t => (Number(process.hrtime.bigint() - t) / 1e6).toFixed(1);
  for (const run of runs) {
    const options = () => ({
      cwd: run.cwd,
      dot: run.flags.includes('--dot'),
      absolute: run.flags.includes('--absolute'),
      followSymbolicLinks: false,
      exclude: run.flags.includes('nm-git') ? excludeNodeModulesAndGit : undefined,
      gitignore: run.gitignore ? createGitignore(run.cwd, { exclude: excludeNodeModulesAndGit }) : undefined,
    });
    const theirs = [];
    let count = 0;
    for (let i = 0; i < 5; i++) {
      const walker = new GlobWalker();
      let t = process.hrtime.bigint();
      count = new Set(walker.globSync(run.patterns, options())).size;
      const cold = ms(t);
      t = process.hrtime.bigint();
      walker.globSync(run.patterns, options());
      theirs.push(`${cold}/${ms(t)}`);
    }
    const flags = [...run.flags, ...(run.gitignore ? ['--gitignore', run.cwd] : [])];
    const out = spawnSync(BINARY, [...flags, '--repeat', '5', run.cwd, ...run.patterns], { encoding: 'utf8', maxBuffer: 1 << 30 });
    const mine = [...out.stderr.matchAll(/(\d+) matches, cold (\d+) us, listed (\d+) us/g)].map(m => `${(m[2] / 1000).toFixed(1)}/${(m[3] / 1000).toFixed(1)}`);
    const matches = /(\d+) matches/.exec(out.stderr)?.[1];
    console.log(`${run.cwd.replace(REF, '')} ${flags.filter(f => f !== run.cwd).join(' ')} ${JSON.stringify(run.patterns)}`);
    console.log(`  globster ${count} matches, ms first walk/second walk: ${theirs.join('  ')}`);
    console.log(`  fknip    ${matches} matches, ms first walk/second walk: ${mine.join('  ')}`);
  }
};

main();
