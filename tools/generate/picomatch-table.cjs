#!/usr/bin/env node
// Writes pkg/glob/testdata/picomatch.txt: what the real picomatch (and globster's
// isDynamicPattern/escapePath) answer for a large table of patterns, options and paths.
// pkg/glob/oracle_tests.blood reads the file and asserts every row.
//
//   node tools/generate/picomatch-table.cjs            # regenerate the data file
//   node tools/generate/picomatch-table.cjs --stats    # only print the counts
//
// File format: one record per line, fields separated by TAB. Inside a field `%XX` stands
// for the byte XX (used for `%`, TAB, LF, CR and other control bytes).
//   S name            starts a path set; the `p` lines after it are its paths, in order
//   p path
//   G opts pattern    a single pattern: picomatch(pattern, opts)
//   L opts n m p1..pn i1..im   a list: picomatch([p1..pn], { ...opts, ignore: [i1..im] })
//   R hash flags      FNV-1a 64 of the text picomatch.makeRe(pattern, opts) gives to
//                     `new RegExp` (`$^` when that throws), and the flags
//   X set data        expected matches of the current G/L over a path set: `s:` + matching
//                     indexes (base 36, delta coded, `.` separated) or `h:` + hex bitmap
//   x path 0|1        one more path for the current G/L
//   C pattern prefix start base glob flags          picomatch.scan(pattern)
//   T pattern flags nparts parts.. ntokens tokens.. picomatch.scan(pattern, { tokens: true })
//   K pattern ntokens type value ...                picomatch.parse(pattern).tokens
//   Y pattern 0|1 escaped                           isDynamicPattern, escapePath
// opts is `-` or letters: d dot, i nocase, n nonegate, p posix, b matchBase.

const reference = require("../reference.cjs");
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const REF = reference.REF;
const pm = require(`${REF}/knip-bin/node_modules/picomatch`);
const KNIP = `${REF}/knip-src/packages/knip`;
const OUT = path.join(__dirname, '../..', 'pkg', 'glob', 'testdata', 'picomatch.txt');

// --- deterministic random numbers (mulberry32)
let seed = 0x9e3779b9;
const rnd = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = arr => arr[Math.floor(rnd() * arr.length)];
const int = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));

// --- encoding helpers
const esc = s => {
  const b = Buffer.from(s, 'utf8');
  let out = '';
  let plain = true;
  for (const c of b) if (c === 0x25 || c < 0x20 || c === 0x7f) plain = false;
  if (plain) return s;
  const parts = [];
  for (const c of b) {
    if (c === 0x25 || c < 0x20 || c === 0x7f) parts.push(Buffer.from(`%${c.toString(16).toUpperCase().padStart(2, '0')}`));
    else parts.push(Buffer.from([c]));
  }
  out = Buffer.concat(parts).toString('utf8');
  return out;
};
const isWellFormed = s => s.isWellFormed();
const fnv = s => {
  let h = 0xcbf29ce484222325n;
  for (const c of Buffer.from(s, 'utf8')) {
    h ^= BigInt(c);
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return h.toString(16).padStart(16, '0');
};
const optsOf = letters => {
  const o = {};
  if (letters === '-') return o;
  for (const l of letters) {
    if (l === 'd') o.dot = true;
    else if (l === 'i') o.nocase = true;
    else if (l === 'n') o.nonegate = true;
    else if (l === 'p') o.posix = true;
    else if (l === 'b') o.matchBase = true;
    else throw new Error(`unknown option letter ${l}`);
  }
  return o;
};
const encodeBits = bits => {
  let ones = 0;
  for (const b of bits) if (b) ones++;
  const sparse = [];
  let last = 0;
  for (let i = 0; i < bits.length; i++) {
    if (bits[i]) {
      sparse.push((i - last).toString(36));
      last = i;
    }
  }
  const s = `s:${sparse.join('.')}`;
  let hex = '';
  for (let i = 0; i < bits.length; i += 4) {
    let v = 0;
    for (let j = 0; j < 4; j++) if (bits[i + j]) v |= 1 << j;
    hex += v.toString(16);
  }
  const h = `h:${hex}`;
  return s.length <= h.length ? s : h;
};

// --- patterns
const pluginPatterns = () => {
  const found = new Set();
  const walk = dir => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.ts')) {
        const text = fs.readFileSync(p, 'utf8');
        for (const line of text.split('\n')) {
          for (const m of line.matchAll(/'([^']*[*{][^']*)'/g)) found.add(m[1]);
          for (const m of line.matchAll(/"([^"]*[*{][^"]*)"/g)) found.add(m[1]);
          for (const m of line.matchAll(/`([^`$]*[*{][^`$]*)`/g)) found.add(m[1]);
        }
      }
    }
  };
  walk(`${KNIP}/src/plugins`);
  walk(`${KNIP}/src/util`);
  for (const f of ['constants.ts', 'ConfigurationChief.ts', 'WorkspaceWorker.ts', 'graph/build.ts'])
    for (const line of fs.readFileSync(`${KNIP}/src/${f}`, 'utf8').split('\n'))
      for (const m of line.matchAll(/'([^']*[*{][^']*)'/g)) found.add(m[1]);
  const exts = 'js,mjs,cjs,jsx,ts,tsx,mts,cts';
  for (const p of [
    `{index,cli,main}.{${exts}}`,
    `src/{index,cli,main}.{${exts}}`,
    `**/*.{${exts}}`,
    `**/*.{${exts},vue,svelte,astro,mdx}`,
    `{index,cli,main}.{${exts},vue}`,
  ])
    found.add(p);
  return [...found].filter(p => p.length > 0 && p.length < 200 && isWellFormed(p)).sort();
};

// Patterns written by hand, grouped by the feature they exercise.
const ADVERSARIAL = [
  // literals and separators
  'a', 'a/b', 'a/b/c', 'a/b/', '/a/b', './a', './a/b', '././a', './', '.', '..', '../a', 'a/../b', 'a//b', '//a',
  'a/./b', 'abc', 'a.js', 'a.b.c', '.a', '.a/b', 'a/.b', 'a b', 'a-b', 'a_b', 'a+b', 'a@b', 'a$b', 'a^b', 'a,b',
  'a;b', 'a=b', 'a&b', 'a%b', 'a#b', 'a~b', "a'b", 'a:b', 'a<b>', 'a|b', 'é', 'é.js', 'a/é/b', '日本/語', '😀', '😀/a',
  'a😀b', 'package.json', 'node_modules', 'src/index.ts', '/', '//', 'a/', 'a//', '/a/',
  // single star
  '*', '*/', '/*', '*/*', '*/*/*', 'a/*', '*/a', 'a/*/b', 'a*', '*a', 'a*b', '*a*', 'a*b*c', '*.js', '*.*', '.*', '*.',
  'a.*', '*.j*', '*.js/', 'a/*.js', 'a/*.*', 'a/.*', '*/.*', '.*/*', '*a/b', 'a/b*', 'a/*b', 'a/b*/c', '*/*.js',
  '***', '****', 'a***', '***a', 'a/***/b', '*é', 'é*', '*/é', '*.d.ts', '*.test.*', 'a*/b*/c*', '*_*', '*-*',
  '*/b/*', '*/*/', '/*/', '/*/*', '*//*', 'a/*/', '.*.js', '..*', '*..', '*.*.*', '.a*', 'a.*.b',
  // globstar
  '**', '**/', '/**', '**/*', '**/**', '**/**/**', '**/**/*', '**/*/**', '*/**', '**/a', 'a/**', 'a/**/', 'a/**/b',
  'a/**/*', 'a/**/*.js', '**/*.js', '**/a/*.js', '**/a/**', '**/a/**/b', 'a/**/b/**/c', '**/a/b', 'a/b/**', 'a/b/**/c',
  '**/.*', '**/.a', '**/.a/**', '.a/**', '.a/**/*', '**/*.d.ts', '**a', 'a**', 'a**b', 'a/**b', 'a**/b', '**/a**',
  '**.js', '**/**.js', 'a/**/**/b', 'a/**/**', '/**/a', '/a/**', '/**/*', './**', './**/*', './**/a', './a/**',
  '**/*/', '**/a/', '**/node_modules/**', '**/*.{js,ts}', '**/{a,b}/**', '**/..', '**/.', '../**', '../**/*.js',
  '**/*.*', '**/*.*/**', 'a/**/.b', 'a/**/.b/**', '**/a.js', '**/*a', '**/a*', '**/*a*', '**/?', '**/??', '**/a?',
  '**/[ab]', '**/[ab]*', '**/!(a)', '**/@(a|b)', '**/+(a|b)', 'a/**/@(b|c)/**', '***/a', 'a/***', '**/***',
  '**/***/a', 'src/**/*.ts', 'src/**/*.test.ts', 'src/**/__tests__/**', 'packages/*/src/**', '{a,b}/**',
  '{a,b}/**/*.js', '**/{a,b}', '**/{a,b}.js', '**/*.{a,b}/**', 'a/{b,**}/c', 'a/{**,b}', '{**,a}', '{**/a,b}',
  '**/a/**/*', '**/a/*/b', '**\\/a', '**/\\*', '\\**', '\\*\\*', '\\**/a', '**/*/*', '*/**/*', '*/**/a', 'a/*/**',
  'a/*/**/b', 'a/**/*/b', '**/**/a/**/**', '**/a/**/a', 'a/**/a', 'a/**/a/**', '**/.git/**', '**/.*/**',
  // question mark
  '?', '??', '???', 'a?', '?a', 'a?b', '?.js', '?/?', 'a/?', '?/a', '.?', '?.', '??.js', 'a/?.js', '*?', '?*', '*?*',
  'a?*', '*.?', '*.??', '?(', '?)', 'a/??/b', '\\?', 'a\\?', '?\\?', '?é', 'é?',
  // brackets
  '[a]', '[ab]', '[abc]', '[a-c]', '[a-z]', '[A-Z]', '[0-9]', '[a-zA-Z0-9]', '[!a]', '[^a]', '[!abc]', '[^abc]',
  '[!a-c]', '[^a-c]', '[a]b', 'a[b]', 'a[b]c', '[ab]/[cd]', '[a-c]*', '*[a-c]', '*[!a]', '[!a]*', '[.]', '[.]a',
  '[.a]', '[!.]*', '[^.]*', '[/]', 'a[/]b', '[a/b]', '[!/]', '[]', '[]]', '[]a]', '[!]]', '[^]]', '[a', 'a]', '[a]]',
  '[[a]', '[[]', '[]]]', '[\\]]', '[\\[]', '[\\\\]', '[a\\]b]', '[a\\-c]', '[a-]', '[-a]', '[-]', '[--0]', '[a-a]',
  '[z-a]', '[c-a]', '[*]', '[?]', '[*?]', '[{]', '[}]', '[{}]', '[(]', '[)]', '[()]', '[|]', '[+]', '[!]', '[!!]',
  '[^^]', '[^]', '[!]', '[a^]', '[a!]', '[\\d]', '[\\w]', '[\\s]', '[\\W]', '[\\.]', '[\\*]', '[[:alpha:]]',
  '[[:digit:]]', '[[:alnum:]]', '[[:upper:]]', '[[:lower:]]', '[[:space:]]', '[[:punct:]]', '[[:word:]]',
  '[[:xdigit:]]', '[[:blank:]]', '[[:cntrl:]]', '[[:graph:]]', '[[:print:]]', '[[:ascii:]]', '[[:alpha:][:digit:]]',
  '[![:alpha:]]', '[^[:alpha:]]', '[[:alpha:]]*', '*[[:digit:]]', '[[:alpha:]-]', '[[:foo:]]', '[[:alpha:]', '[:alpha:]',
  '[[:alpha]]', '[a[:digit:]]', '[[:digit:]a]', '[[:upper:][:lower:]]*', 'a[[:digit:]]b', '[abc].js', '[!abc].js',
  '[a-c]/[d-f]', '*.[ch]', '*.[jt]s', '*.[jt]sx', '*.[jt]s?(x)', '*.[cm]js', 'a/[b-d]/e', '[é]', '[a-é]', '[à-ÿ]',
  '[!é]', 'file[0-9].txt', 'file[!0-9].txt', '[a-c]+', '[a-c]?', '[a-c]*d', '[ab][cd]', '[a][b][c]', '[[]]', '[]]a',
  '[id].tsx', '[...slug].tsx', '[[...slug]].tsx', 'pages/[id].tsx', 'pages/[id]/index.tsx', 'app/[lang]/page.tsx',
  'routes/[...catchall].ts', '(group)/page.tsx', 'app/(marketing)/page.tsx', 'app/@modal/page.tsx',
  // braces
  '{a,b}', '{a,b,c}', 'a{b,c}d', '{a,b}/{c,d}', '{a,b}.js', '*.{js,ts}', '*.{js,ts,tsx}', 'a.{b,c}', '{a,b}*', '*{a,b}',
  '{a,b}/*', '*/{a,b}', '{a,b}/**', '{a}', '{}', 'a{}b', '{a,}', '{,a}', '{,}', '{a,,b}', '{a,b', 'a,b}', '{a', 'a}',
  '{{a,b},c}', '{a,{b,c}}', '{a,{b,{c,d}}}', '{a,b}{c,d}', '{a,b}{c,d}{e,f}', 'a{b,{c,d}}e', '{a/b,c}', '{a/b,c/d}',
  '{a,b}/c/{d,e}', '{a/*,b}', '{*,a}', '{*.js,*.ts}', '{**/*.js,a}', '{a,**}', '{a,*}/b', '{.a,b}', '{a,.b}',
  '{a.js,b.ts}', '{1..3}', '{a..c}', '{1..10}', '{01..03}', '{1..3}.js', 'a{1..3}b', '{a..z}', '{A..Z}', '{3..1}',
  '{c..a}', '{1..5..2}', '{a..e..2}', '{-1..1}', '{1..1}', '{a..a}', '{1..}', '{..3}', '{..}', '{a..}', '{1..3,5}',
  '{a,1..3}', '{1..3}{a,b}', '{0..9}{0..9}', 'file{1..3}.txt', '{az..b}', '{10..2}', '{a..Z}', '{1..a}', '\\{a,b\\}',
  '{a\\,b}', '{a,b\\}', '\\{a,b}', '{a\\,b,c}', '{"a,b",c}', '{a,b}\\{c}', '${a}', '${a,b}', '{a,b}?', '{a,b}+',
  '?{a,b}', '{a,b}[cd]', '[cd]{a,b}', '{[ab],c}', '{a,[bc]}', '{!(a),b}', '{a,!(b)}', '{?(a),b}', '{a|b,c}',
  '{(a),b}', '{a,b)}', '({a,b})', '!{a,b}', '{!a,b}', '{a,!b}', '{a,b}/', '/{a,b}', './{a,b}', '{./a,b}',
  '{index,cli,main}.{js,mjs,cjs,jsx,ts,tsx,mts,cts}', 'src/{index,cli,main}.{js,ts}', '**/*.{js,mjs,cjs,jsx,ts,tsx,mts,cts}',
  '{src,lib}/**/*.{js,ts}', '{,src/}index.js', '{.,src}/index.js', '{src/,}*.js', 'a/{b,c}/d/{e,f}/g', '{a,b}.{c,d}.{e,f}',
  '{{a}}', '{{a,b}}', '{a}{b}', '{a}/{b}', 'a{b}c', 'a{,b}c', 'a{b,}c', '{a..c}/{1..3}', '{a,b}{1..2}', '{x,y}/**/{a,b}.js',
  // extglobs
  '?(a)', '?(a|b)', '*(a)', '*(a|b)', '+(a)', '+(a|b)', '@(a)', '@(a|b)', '!(a)', '!(a|b)', 'a?(b)', 'a*(b)', 'a+(b)',
  'a@(b)', 'a!(b)', '?(a)b', '*(a)b', '+(a)b', '@(a)b', '!(a)b', 'a?(b)c', 'a*(b)c', 'a+(b)c', 'a@(b)c', 'a!(b)c',
  '?(a|b).js', '*(a|b).js', '+(a|b).js', '@(a|b).js', '!(a|b).js', '*.?(c|m)js', '*.@(js|ts)', '*.!(js)', '*.!(js|ts)',
  '*.+(js|ts)', '!(*.js)', '!(*.d).ts', '!(*.d).{js,ts}', '!(*.test).js', '!(*)', '!(**)', '!(a)*', '*!(a)', '!(a)/b',
  'a/!(b)', 'a/!(b)/c', 'a/!(b|c)/d', '!(a)/!(b)', '!(a/b)', '!(a/b)/c', '!(a)/**', '**/!(a)/**', '**/!(*.js)',
  '!(.a)', '!(.*)', '!(a).!(b)', '!(!(a))', '!(!(a)).!(!(b))', '@(a|b|c)', '@(a|@(b|c))', '@(a|?(b))', '+(a|+(b))',
  '*(a|*(b))', '+(+(a))', '*(*(a))', '+(a|aa)', '*(a|aa)', '+(a|b|)', '+(|a)', '*(a|*)', '+(*)', '+(?)', '*(?)',
  '+(*(a)|*(b))', '+(*(a))', '*(+(a))', '@(*.js|*.ts)', '@(*)', '@(**)', '@(a/b)', '@(a/b|c)', '+(a/b)', '*(a/b)',
  '?(a/b)', '?(a/)b', 'a/?(b/)c', 'a/@(b|c)/d', 'a/+(b|c)/d', 'a/*(b|c)/d', '@(a|b)/**', '**/@(a|b)',
  '**/*.@(spec|test).?(c|m)[jt]s?(x)', '**/*.@(js|ts)', '**/*.@(mdx|stories.@(mdx|js|jsx|mjs|ts|tsx))',
  '**/__tests__/**/*.?(c|m)[jt]s?(x)', '**/?(*.)+(spec|test).?(c|m)[jt]s?(x)', '**/?(*.)+(spec|test).[jt]s?(x)',
  '(static|tests/js)/**/?(*.)+(spec|test).[jt]s?(x)', 'test?(s)/**', '**/test?(s)/**/{helper,fixture}?(s)/**/*',
  '!(*.d).{js,ts,cjs}', '(@theme|@theme-init|@theme-original)/*', '@(', '?(', '+(', '*(', '!(', '@()', '?()', '+()',
  '*()', '!()', '@(a', '!(a', '+(a', 'a)', '(a', '()', '(a)', '(a|b)', '(a|b)c', 'a(b|c)', 'a(b|c)d', '(a|b)*', '(a|b)+',
  '(a|b)?', '(a)(b)', '((a))', '(a|(b|c))', '(*.js|*.ts)', '(a/b|c)', 'a/(b|c)/d', '(a|b)/**', '**/(a|b)', '(?:a|b)',
  '(?=a)a', '(?!a)*', '(?!a)b', 'a(?=b)', '(?<x>a)', '(?<=a)b', '(?<!a)b', '(?i)a', '(?', '(?a)', '(*)', '(**)', '(?)',
  '(+)', '(a+)', '(a*)', '(a?)', 'a|b', 'a|', '|a', '|', 'a||b', '@(a|b', '!(a|b', 'a@b)', '!(a)!(b)', '!(a)@(b)',
  '@(a)!(b)', '!(a|b)c', 'a!(b|c)d', '!(a*)', '!(*a)', '!(a?)', '!(?)', '!(??)', '!(a/**)', '!(**/a)', '!(a)/**/b',
  '!(a)!', '!!(a)', '!(!a)', '@(!a)', '@(!(a))', '+(!(a))', '?(!(a))', '*(!(a))', '!(@(a))', '!(+(a))', '!(?(a))',
  '!(*(a))', '!(a.js)', '!(a).js', 'a.!(js)', '!(a|b).!(c|d)', '!(foo).!(bar)', '*.!(*a)', 'a*(z)', 'a+(z)',
  '!(node_modules)', '!(node_modules)/**', '!(node_modules|dist)/**/*.js', '@(src|lib)/**/*.@(js|ts)',
  // negation
  '!a', '!a/b', '!*', '!**', '!*.js', '!**/*.js', '!a/**', '!**/a/**', '!!a', '!!!a', '!!!!a', '!', '!!', '!./a', '!/a',
  '! a', 'a!', 'a!b', 'a/!b', '!.a', '!.*', '!**/.*', '!{a,b}', '![ab]', '!?', '!(', '!()', '!)', '!\\!a', '\\!a',
  '\\!(a)', '!\\(a\\)', '!node_modules/**', '!**/node_modules/**', '!**/*.d.ts', '!src/**/*.test.ts', '!a/', '!a/b/',
  // escapes and quotes
  '\\a', '\\*', '\\?', '\\[', '\\]', '\\{', '\\}', '\\(', '\\)', '\\!', '\\+', '\\@', '\\|', '\\.', '\\/', '\\\\',
  'a\\*b', 'a\\?b', 'a\\[b', 'a\\]b', 'a\\{b', 'a\\}b', 'a\\(b', 'a\\)b', 'a\\+b', 'a\\.b', 'a\\/b', 'a\\\\b', 'a\\b',
  'a\\', '\\', '\\\\\\', '\\\\\\\\', 'a\\\\\\b', 'a\\\\\\\\b', '\\*.js', '*\\.js', '\\**', '*\\*', '\\*\\*', 'a/\\*/b',
  'a/\\*\\*/b', '\\[a]', '[a\\]', '\\[a\\]', '\\{a,b\\}', '\\(a|b\\)', '@\\(a\\)', '\\@(a)', '\\!(a)', '\\?(a)',
  '\\+(a)', '\\*(a)', '"a"', '"*"', '"*".js', 'a"*"b', '"a/b"', '"a*b"/c', '"', 'a"', '"a', '""', 'a""b', '"[a]"',
  '"{a,b}"', '"!(a)"', '\\d', '\\w', '\\s', '\\D', '\\W', '\\S', '\\b', '\\B', '\\n', '\\t', '\\r', '\\0', '\\1',
  'a\\d', 'a\\db', '\\d+', '\\w+', '\\w*', '(a)\\1', '\\x41', '\\u0041', '\\cA', '\\é', '\\$', '\\^', '\\,', '\\;',
  '\\ ', '\\-', '\\_', '\\~', '\\#', '\\%', '\\&', '\\=', '\\:', "\\'", '\\`', '\\<', '\\>', 'a\\ b', 'foo/bar \\(1\\)',
  // special characters treated as text or regex
  '$', '^', 'a$', '^a', '$a', 'a^', '$^', '^$', '+', 'a+', '+a', 'a+b', 'a++', '(a)+', '[a]+', '{a,b}+', '@', 'a@', '@a',
  '@a/b', '@scope/pkg', '@scope/*', '@*/*', '@(a)', ',', 'a,b', ',a', 'a,', '.', '..', '...', 'a..b', 'a...b', '.a.',
  '.a.b', '..a', 'a..', './..', '../..', '.../a', 'a/.../b', '-', '--', '-a', 'a-', '~', '~/a', '#', '#a', 'a#', '%',
  '&', '=', ':', ';', "'", '`', '<', '>', 'a<b', 'a>b', ' ', '  ', ' a', 'a ', 'a b/c d', 'a\tb', 'a\nb', '\n', '*\n*',
  '\u0000', 'a\u0000b', '\u0000*', '*\u0000', 'a\rb', 'a\u2028b', '*\u2028*', '\ufeffa', 'a\u00a0b',
  // dotfiles and dot directories
  '.a', '.a/b', 'a/.b', '.a/.b', '*/.a', '.a/*', '.*', '.*/*', '*/.*', '.*/.*', '**/.a', '.a/**', '**/.a/**', '.*.js',
  '.a*', '.a?', '.?', '.??', '.[a]', '.{a,b}', '{.a,.b}', '.@(a|b)', '.!(a)', '.+(a)', '.*(a)', '.?(a)', '?.a', '*.a',
  '[.]a', '{.,a}b', '@(.a)', '@(.a|b)', '!(.a|b)', '?(.)a', '*(.)a', '+(.)a', '.git', '.git/**', '**/.git',
  '.github/**/*.yml', '.github/workflows/*.{yml,yaml}', '.storybook/**/*.{js,ts}', '.*rc', '.*rc.{js,json}',
  '.eslintrc.*', '.env*', '.env.*', '**/.env*', '.config/**', '**/.config/*', 'a/.*/b', 'a/.*', 'a/.*/**',
  // case
  'A', 'a/B', 'A/b', '*.JS', '*.Js', 'README*', 'readme*', '[A-Z]*', '[a-z]*', '{A,b}', '@(A|b)', 'É', 'é', 'Σ', 'σ',
  'ß', 'SS', 'İ', 'i', 'ǅ', 'K', 'k', 'Å', 'å', 'ſ', 's', 'ΐ', 'ά', 'Я', 'я',
  // matchBase-relevant
  'a?b', '*.md', 'a', 'b/a', '*/a',
  // long and repetitive
  'a/b/c/d/e/f/g/h/i/j', '*/*/*/*/*/*', '**/**/**/**/**', 'a*a*a*a*a*a*a*b', '*a*a*a*a*a*a*a*', '?*?*?*?*?*?*',
  '{a,b}{a,b}{a,b}{a,b}{a,b}{a,b}', '*(a)*(a)*(a)*(a)b', '+(a)+(a)+(a)+(a)b', '@(a|b)@(a|b)@(a|b)@(a|b)',
  '**/a/**/a/**/a/**/a/**/b', '*a*b*c*d*e*f*g*h*', '?(a)?(a)?(a)?(a)?(a)?(a)?(a)?(a)aaaaaaaa',
];

const ADV_PATHS = [
  'a', 'b', 'c', 'ab', 'abc', 'aa', 'aaa', 'aaaa', 'aaaaaaaa', 'ba', 'bb', 'abab', 'd', 'x', 'z', 'A', 'B', 'AB', 'aB',
  '1', '2', '3', '5', '10', '01', '0', '11', '123', 'a1', 'a2', 'a3', 'a1b', 'a.js', 'b.js', 'ab.js', 'a.ts', 'a.tsx',
  'a.jsx', 'a.mjs', 'a.cjs', 'a.mts', 'a.cts', 'a.d.ts', 'a.test.js', 'a.test.ts', 'a.spec.ts', 'a.spec.tsx', 'a.md',
  'a.json', 'a.b', 'a.c', 'a.b.c', 'a.a', 'a.', '.a', '.b', '.ab', '.a.js', '.js', '.ts', '.', '..', '...', '.a.b',
  '..a', 'a..b', 'a/b', 'a/c', 'a/d', 'b/a', 'b/c', 'c/d', 'a/a', 'a/b/c', 'a/b/d', 'a/c/d', 'a/b/c/d', 'a/b/c/d/e',
  'a/x/b', 'a/x/y/b', 'a/x/y/z/b', 'x/a', 'x/y/a', 'x/y/z/a', 'x/a/b', 'x/a/y/b', 'a/a/a', 'a/b/a', 'a/b/a/b',
  'a/', 'a/b/', 'a/b/c/', '/a', '/a/b', '/a/b/c', '/', '//', 'a//b', '//a', './a', './a/b', '../a', '../a/b', 'a/../b',
  'a/./b', 'a/.', 'a/..', './', '../', 'a/.b', 'a/.b/c', '.a/b', '.a/b/c', '.a/.b', 'a/b/.c', 'a/.b/.c', '.a/b.js',
  'a/.b.js', 'a/b.js', 'a/c.js', 'a/b.ts', 'a/b/c.js', 'a/b/c.ts', 'a/b/c.d.ts', 'a/b/c/d.js', 'x/y/z.js', 'x.js',
  'src/index.ts', 'src/index.js', 'src/a.ts', 'src/a/b.ts', 'src/a/b/c.ts', 'src/a.test.ts', 'src/a/b.test.ts',
  'src/__tests__/a.ts', 'src/a/__tests__/b.ts', 'src/a/__tests__/c/d.ts', 'lib/a.js', 'lib/a/b.js', 'index.js',
  'index.ts', 'cli.js', 'main.mjs', 'index.vue', 'src/index.vue', 'src/cli.tsx', 'packages/a/src/b.ts',
  'packages/a/src/b/c.ts', 'packages/a/b.ts', 'node_modules/a/index.js', 'a/node_modules/b/index.js',
  'node_modules/.bin/a', 'dist/a.js', 'test/a.js', 'tests/a.js', 'test/helper/a.js', 'tests/helpers/a.js',
  'tests/fixtures/a/b.js', '__tests__/a.js', '__tests__/__helpers__/a.js', 'a.spec.js', 'a.test.mjs', 'a.spec.cjs',
  'a.test.jsx', 'a.spec.mtsx', 'spec.js', 'test.ts', 'a/test.js', 'a/b.spec.ts', 'static/a.spec.js',
  'tests/js/a/b.test.jsx', '.git', '.git/config', '.git/hooks/pre-commit', 'a/.git/config', '.github/workflows/ci.yml',
  '.github/a.yaml', '.storybook/main.ts', '.eslintrc', '.eslintrc.js', '.eslintrc.json', '.env', '.env.local',
  '.config/a.json', 'a/.config/b', '.npmrc', 'README.md', 'readme.md', 'Readme.MD', 'a.JS', 'A.js', 'A/B', 'A/b',
  'a b', 'a b/c d', ' ', ' a', 'a ', 'a-b', 'a_b', 'a+b', 'a++', 'a+', '+', '+a', 'a@b', '@', '@a', '@a/b', '@scope/pkg',
  '@theme/a', '@theme-init/a', 'a$b', '$', 'a$', '$a', 'a^b', '^', '^a', 'a^', 'a,b', ',', 'a;b', 'a=b', 'a&b', 'a%b',
  'a#b', 'a~b', "a'b", 'a:b', 'a<b>', 'a|b', '|', 'a|', '|a', '~', '~/a', '#', '-', '--', '-a', 'a-', '!', '!a', '!a/b',
  '!!a', 'a!', 'a!b', 'a/!b', '!.a', '\\', 'a\\b', '\\a', 'a\\', '*', '**', '***', '*.js', 'a*', '*a', 'a*b', '?', '??',
  'a?', 'a?b', '[', ']', '[a]', '[ab]', '[a', 'a]', '[]', '[!a]', '[a-c]', '[id].tsx', '[...slug].tsx',
  '[[...slug]].tsx', 'pages/[id].tsx', 'pages/[id]/index.tsx', 'pages/a.tsx', 'pages/i.tsx', 'app/[lang]/page.tsx',
  'app/l/page.tsx', 'routes/[...catchall].ts', '(group)/page.tsx', 'group/page.tsx', 'app/(marketing)/page.tsx',
  'app/marketing/page.tsx', 'app/@modal/page.tsx', '{', '}', '{a,b}', '{a}', '{}', 'a{}b', '{a', 'a}', '{a,b', 'a,b}',
  'a{b', 'a{b}c', 'a{,b}c', '{1..3}', '{a..c}', '${a}', '(', ')', '()', '(a)', '(a|b)', '(a', 'a)', '@(a)', '@(a|b)',
  '?(a)', '!(a)', '+(a)', '*(a)', '+(a|aa)', '@(', '!(', 'a(b|c)d', 'abd', 'acd', 'ad', 'abcd', 'abbd', 'az', 'azzz',
  'azz', 'foo.bar', 'foo.baz', 'bar.foo', 'foo', 'bar', 'baz', 'foo/bar', 'foo/bar (1)', 'foo/bar \\(1\\)', 'a.a',
  'a.aa', 'a.xa', 'file1.txt', 'file2.txt', 'file9.txt', 'filea.txt', 'file10.txt', 'file.txt', 'é', 'É', 'é.js',
  'a/é/b', 'aé', 'éa', 'ée', '日本/語', '日本', '語', '😀', '😀/a', 'a😀b', 'a😀', '😀a', 'σ', 'Σ', 'ς', 'ß', 'SS', 'ss',
  'İ', 'i', 'I', 'ı', 'k', 'K', 'K', 'å', 'Å', 'Å', 's', 'S', 'ſ', 'я', 'Я', 'a\tb', 'a\nb', '\n', 'a\n', '\na', 'a\rb',
  'a\u2028b', 'a\u00a0b', '\ufeffa', 'a\u0000b', '\u0000', 'ab\n', 'a/b\n', 'a.js\n', 'x\ny.js',
  'a/b/c/d/e/f/g/h/i/j', 'a/b/c/d/e/f', 'a/b/c/d/e/f/g', 'aaaaaaaab', 'aaaaaaaaaaaaaaaaaaaaaaaa',
  'aaaaaaaaaaaaaaaaaaaaaaaab', 'abcdefgh', 'xaxbxcxdxexfxgxhx', 'a/a/a/a/b', 'x/a/x/a/x/a/x/a/x/b', 'a/a/a/a/a/a/a/a',
  '-1', 'a-1', 'c1', 'a1b2', 'a/1', '1/a', 'a.b.c.d', 'a.b/c.d', 'a.test.spec.ts', 'x.stories.mdx', 'x.stories.tsx',
  'x.mdx', 'x.eval.ts', 'x.eval.mts', 'x.bench.js', 'x.benchmark.cts', 'x.test-d.ts', 'x.spec-d.tsx', 'x.cy.ts',
  'x.e2e.tsx', 'x.11tydata.cjs', 'x.d.vue.ts', 'x.marko', 'x.prisma',
];

// --- random patterns and paths
const ATOMS = [
  'a', 'a', 'b', 'b', 'c', 'ab', 'abc', 'x', '.', '.', '..', '.a', 'a.b', '.js', '.ts', '*', '*', '*', '**', '**', '?',
  '/', '/', '/', '/', '/', '{a,b}', '{a,b,c}', '{a..c}', '{1..3}', '{a,{b,c}}', '{,a}', '{a/b,c}', '{*,a}', '[ab]',
  '[a-c]', '[!a]', '[^a]', '[[:alpha:]]', '[.]', '[!.]', '!(a)', '!(a|b)', '!(*.js)', '!(.a)', '?(a)', '?(a|b)',
  '*(a)', '*(a|b)', '+(a)', '+(a|b)', '@(a|b)', '@(a)', '\\*', '\\?', '\\.', '\\a', '\\/', '\\[', '\\{', '!', '(',
  ')', '|', '[', ']', '{', '}', ',', '+', '@', '$', '^', '"', '-', '_', 'é', ' ', '1', '2', '*.js', '*.{js,ts}',
  '**/', '/**', '.*', 'a*', '*a',
];
const SEGS = [
  'a', 'a', 'b', 'b', 'c', 'ab', 'abc', 'x', '.a', '.b', '.', '..', 'a.js', 'b.js', '.js', 'a.b', 'ab.js', 'x.ts', '1',
  '2', '3', 'é', 'A', 'a b', 'aa', 'ba', 'a-b', '_', '!a', '+', '{a,b}', '[a]', '(a)', '*', 'a.d.ts', 'c.ts',
];
const randomPattern = () => {
  if (rnd() < 0.45) {
    const n = int(1, 5);
    const segs = [];
    for (let i = 0; i < n; i++) {
      const m = int(1, 3);
      let s = '';
      for (let j = 0; j < m; j++) {
        let a = pick(ATOMS);
        while (a.includes('/')) a = pick(ATOMS);
        s += a;
      }
      segs.push(s);
    }
    let p = segs.join('/');
    if (rnd() < 0.1) p = `!${p}`;
    if (rnd() < 0.08) p = `./${p}`;
    if (rnd() < 0.06) p += '/';
    return p;
  }
  const n = int(1, 8);
  let p = '';
  for (let i = 0; i < n; i++) p += pick(ATOMS);
  return p;
};
const randomPath = () => {
  const n = int(1, 4);
  const segs = [];
  for (let i = 0; i < n; i++) segs.push(pick(SEGS));
  let p = segs.join('/');
  const r = rnd();
  if (r < 0.06) p += '/';
  else if (r < 0.1) p = `/${p}`;
  else if (r < 0.13) p = `./${p}`;
  return p;
};

// --- path sets
const fixturePaths = () => {
  const files = new Set();
  const dirs = new Set();
  const root = `${KNIP}/fixtures`;
  const walk = (dir, rel, depth) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (depth > 0) dirs.add(r);
        walk(path.join(dir, e.name), depth === 0 ? '' : r, depth + 1);
      } else if (depth > 0) files.add(r);
    }
  };
  walk(root, '', 0);
  const sample = (set, every, always) => [...set].sort().filter((p, i) => i % every === 0 || always(p));
  const interesting = p => p.split('/').some(s => s.startsWith('.')) || /[\[\]{}()@+ !$]/.test(p);
  const f = sample(files, 3, interesting).filter(isWellFormed);
  const d = sample(dirs, 8, interesting).filter(isWellFormed);
  return [...f, ...d];
};

// picomatch itself can loop forever (a pattern that ends in four backslashes) or backtrack
// for minutes: such a call is cut off and the pattern is left out of the table.
const hung = [];
const guarded = (what, fn) => {
  try {
    return vm.runInNewContext('fn()', { fn }, { timeout: 3000 });
  } catch (error) {
    if (error && error.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT') hung.push(what);
    return undefined;
  }
};

// The text picomatch hands to `new RegExp`. (`RegExp.prototype.source` is not that text:
// V8 escapes `/` and line terminators in it.)
let rawSource = null;
const pico = require(`${REF}/knip-bin/node_modules/picomatch/lib/picomatch`);
const toRegex = pico.toRegex;
pico.toRegex = (source, options) => {
  rawSource = source;
  return toRegex(source, options);
};
const isValidRegex = (source, flags) => {
  try {
    new RegExp(source, flags);
    return true;
  } catch {
    return false;
  }
};

const lines = [];
const stats = { groups: 0, lists: 0, rows: 0, sources: 0, scans: 0, tokens: 0, dynamic: 0 };
const sets = new Map();
const addSet = (name, paths) => {
  sets.set(name, paths);
  lines.push(`S\t${name}`);
  for (const p of paths) lines.push(`p\t${esc(p)}`);
};
const normalizeSource = s => s.replace(/\\([\uD800-\uDBFF])\\([\uDC00-\uDFFF])/g, '\\$1$2');

const group = (pattern, letters, setNames, extra = []) => {
  const opts = optsOf(letters);
  const out = guarded(`G ${letters} ${JSON.stringify(pattern)}`, () => {
    const isMatch = pm(pattern, opts);
    rawSource = null;
    const re = pm.makeRe(pattern, opts);
    const rows = [];
    let count = 0;
    const source = isValidRegex(rawSource, re.flags) ? normalizeSource(rawSource) : '$^';
    if (isWellFormed(source)) rows.push(`R\t${fnv(source)}\t${re.flags || '-'}`);
    for (const name of setNames) {
      const paths = sets.get(name);
      rows.push(`X\t${name}\t${encodeBits(paths.map(p => isMatch(p)))}`);
      count += paths.length;
    }
    for (const p of extra) {
      if (!isWellFormed(p)) continue;
      rows.push(`x\t${esc(p)}\t${isMatch(p) ? 1 : 0}`);
      count++;
    }
    return { rows, count };
  });
  if (!out) return;
  lines.push(`G\t${letters}\t${esc(pattern)}`);
  stats.groups++;
  if (out.rows[0].startsWith('R\t')) stats.sources++;
  for (const row of out.rows) lines.push(row);
  stats.rows += out.count;
};
const list = (patterns, ignore, letters, setNames) => {
  const opts = optsOf(letters);
  if (ignore.length) opts.ignore = ignore;
  const out = guarded(`L ${letters} ${JSON.stringify(patterns)} ${JSON.stringify(ignore)}`, () => {
    const isMatch = pm(patterns, opts);
    const rows = [];
    let count = 0;
    for (const name of setNames) {
      const paths = sets.get(name);
      rows.push(`X\t${name}\t${encodeBits(paths.map(p => isMatch(p)))}`);
      count += paths.length;
    }
    return { rows, count };
  });
  if (!out) return;
  lines.push(`L\t${letters}\t${patterns.length}\t${ignore.length}\t${[...patterns, ...ignore].map(esc).join('\t')}`);
  stats.lists++;
  for (const row of out.rows) lines.push(row);
  stats.rows += out.count;
};
const flagsOf = s =>
  (s.isGlob ? 'g' : '') +
  (s.negated ? 'n' : '') +
  (s.isBrace ? 'b' : '') +
  (s.isBracket ? 'k' : '') +
  (s.isExtglob ? 'e' : '') +
  (s.isGlobstar ? 's' : '') +
  (s.negatedExtglob ? 'x' : '') || '-';
const tokenFlags = t =>
  (t.isGlob ? 'g' : '') +
  (t.negated ? 'n' : '') +
  (t.isBrace ? 'b' : '') +
  (t.isBracket ? 'k' : '') +
  (t.isExtglob ? 'e' : '') +
  (t.isGlobstar ? 's' : '') +
  (t.backslashes ? 'q' : '') +
  (t.isPrefix ? 'p' : '') || '-';
const scans = pattern => {
  const out = guarded(`scan ${JSON.stringify(pattern)}`, () => {
    const s = pm.scan(pattern);
    const rows = [`C\t${esc(pattern)}\t${esc(s.prefix)}\t${s.start}\t${esc(s.base)}\t${esc(s.glob)}\t${flagsOf(s)}`];
    const t = pm.scan(pattern, { tokens: true });
    const fields = [flagsOf(t), t.parts.length, ...t.parts.map(esc), t.tokens.length];
    for (const tok of t.tokens) fields.push(tokenFlags(tok), esc(tok.value));
    rows.push(`T\t${esc(pattern)}\t${fields.join('\t')}`);
    return rows;
  });
  if (out) {
    for (const row of out) lines.push(row);
    stats.scans += 2;
  }
  const parsed = guarded(`parse ${JSON.stringify(pattern)}`, () => {
    let toks;
    try {
      toks = pm.parse(pattern).tokens;
    } catch {
      return undefined;
    }
    const f = [toks.length];
    for (const tok of toks) f.push(tok.type, esc(tok.value));
    return `K\t${esc(pattern)}\t${f.join('\t')}`;
  });
  if (parsed) {
    lines.push(parsed);
    stats.tokens++;
  }
};

const main = async () => {
  const { isDynamicPattern, escapePath } = await import(`${REF}/knip-bin/node_modules/globster/dist/index.js`);

  const plugin = pluginPatterns();
  const adversarial = [...new Set(ADVERSARIAL)].filter(isWellFormed);
  const fuzz = [];
  const seen = new Set([...plugin, ...adversarial]);
  while (fuzz.length < 2500) {
    const p = randomPattern();
    if (p === '' || seen.has(p)) continue;
    seen.add(p);
    fuzz.push(p);
  }
  const fuzzPaths = new Set();
  while (fuzzPaths.size < 260) fuzzPaths.add(randomPath());

  lines.push('# Generated by tools/generate/picomatch-table.cjs from picomatch ' + require(`${REF}/knip-bin/node_modules/picomatch/package.json`).version + '. Do not edit.');
  addSet('fixtures', fixturePaths());
  addSet('adv', [...new Set(ADV_PATHS)].filter(isWellFormed));
  addSet('fuzz', [...fuzzPaths]);

  // README examples
  for (const [pattern, paths] of [
    ['*.js', ['abcd', 'a.js', 'a.md', 'a/b.js']],
    ['*.!(*a)', ['a.a', 'a.b']],
    ['a/*', ['a\\b', 'a/b']],
    ['b.*', ['a.a']],
    ['*.a', ['a.a']],
    ['a*(z)', ['a', 'az', 'azzz']],
    ['a+(z)', ['a', 'az', 'azzz']],
    ['!(foo).!(bar)', ['foo.bar']],
    ['!(!(foo)).!(!(bar))', ['foo.bar']],
    ['+(a|aa)', ['a', 'aa', 'aaa', '+(a|aa)']],
    ['+(+(a))', ['aaa']],
    ['foo/bar \\(1\\)', ['foo/bar (1)']],
    ['a?b', ['/xyz/123/acb', '/xyz/acb/123']],
  ])
    for (const letters of ['-', 'd', 'b']) group(pattern, letters, [], paths);
  list(['b.*', '*.a'], [], '-', ['adv']);
  list(['*'], ['f*'], '-', ['adv']);

  for (const pattern of adversarial) {
    const extra = [pattern, pattern.replace(/\\(.)/g, '$1'), `${pattern}/`, `x/${pattern}`, `./${pattern}`];
    for (const letters of ['-', 'd', 'i', 'n', 'p', 'b', 'pn', 'dpn', 'di', 'db']) group(pattern, letters, ['adv'], extra);
    scans(pattern);
  }
  for (const pattern of plugin) {
    for (const letters of ['-', 'd', 'pn', 'dpn']) group(pattern, letters, ['fixtures'], [pattern]);
    for (const letters of ['-', 'd']) group(pattern, letters, ['adv'], []);
    scans(pattern);
  }
  for (const pattern of fuzz) {
    for (const letters of ['-', 'd', 'dpn']) group(pattern, letters, ['fuzz'], [pattern]);
    if (rnd() < 0.2) for (const letters of ['i', 'b', 'p', 'n']) group(pattern, letters, ['fuzz'], []);
    scans(pattern);
  }

  // lists, with and without `ignore`, the way knip builds them
  const hand = [
    [['*.js', '*.ts'], []],
    [['**/*.js'], ['**/node_modules/**']],
    [['**/*.{js,ts}'], ['**/*.d.ts', '**/*.test.*']],
    [['**'], ['a/**']],
    [['**/*'], ['**/.*', '**/.*/**']],
    [['a/**', '!a/b/**'], []],
    [['!a/**'], []],
    [['!a', '!b'], []],
    [['*', '!a'], []],
    [['a', 'b'], ['a']],
    [['**/*.ts', '!**/*.d.ts'], ['**/__tests__/**']],
    [['src/**'], ['src/**/*.test.ts', '!src/a.test.ts']],
    [['packages/*', 'apps/*'], ['packages/a']],
    [['**/*.js'], ['*.js']],
    [['*.js'], ['a.js', 'b.js']],
    [['**/a', 'a/**'], ['a/b']],
    [['./a', './b/*'], ['./b/a']],
    [['a/'], []],
    [['{a,b}/**', '!(c)/*.js'], ['**/*.ts']],
  ];
  for (const [patterns, ignore] of hand)
    for (const letters of ['-', 'd', 'b', 'db']) list(patterns, ignore, letters, ['adv', 'fixtures']);
  const globby = plugin.filter(p => !p.startsWith('!') && pm.scan(p).isGlob);
  const negatedPlugin = plugin.filter(p => p.startsWith('!'));
  for (let i = 0; i < 300; i++) {
    const patterns = [];
    const ignore = [];
    for (let n = int(1, 5); n > 0; n--) patterns.push(rnd() < 0.15 ? pick(negatedPlugin) : pick(globby));
    for (let n = int(0, 3); n > 0; n--) ignore.push(rnd() < 0.3 ? pick(negatedPlugin).slice(1) : pick(globby));
    list(patterns, ignore, pick(['-', 'd', 'd', 'd']), ['fixtures']);
  }
  for (let i = 0; i < 300; i++) {
    const patterns = [];
    const ignore = [];
    for (let n = int(1, 4); n > 0; n--) patterns.push(rnd() < 0.5 ? pick(adversarial) : pick(fuzz));
    for (let n = int(0, 2); n > 0; n--) ignore.push(rnd() < 0.5 ? pick(adversarial) : pick(fuzz));
    list(patterns, ignore, pick(['-', 'd', 'b', 'i']), ['adv', 'fuzz']);
  }

  // globster helpers
  for (const pattern of [...adversarial, ...plugin, ...fuzz.slice(0, 600)]) {
    const escaped = escapePath(pattern);
    lines.push(`Y\t${esc(pattern)}\t${isDynamicPattern(pattern) ? 1 : 0}\t${esc(escaped)}`);
    stats.dynamic++;
  }

  const text = `${lines.join('\n')}\n`;
  for (const what of hung) console.error(`left out, picomatch does not return: ${what}`);
  console.log(JSON.stringify({ ...stats, hung: hung.length, patterns: { adversarial: adversarial.length, plugin: plugin.length, fuzz: fuzz.length }, paths: Object.fromEntries([...sets].map(([k, v]) => [k, v.length])), bytes: Buffer.byteLength(text) }));
  if (!process.argv.includes('--stats')) {
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, text);
  }
};

main();
