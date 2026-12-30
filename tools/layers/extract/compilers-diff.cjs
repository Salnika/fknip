#!/usr/bin/env node
// Compares the compilers and the light path of pkg/extract with knip's own functions.
//
//   node tools/layers/extract/compilers-diff.cjs [DIR...]     # default: knip's fixtures
//   node tools/layers/extract/compilers-diff.cjs --show 5
//
// Every file under DIR whose extension a compiler handles is given to knip's compiler
// (loaded from the knip source checkout) and to `build/fknip-extract` (`op: compile`);
// every JS/TS file goes through knip's `extractSpecifiers` rule (restated here on
// oxc-parser) and `op: specifiers`. A few hand-written texts with the odd cases are added.
// Prints one line per compiler with the number of identical outputs.
const reference = require("../../reference.cjs");
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const REF = reference.REF;
const KNIP_SRC = `${REF}/knip-src/packages/knip/src`;
const { parseSync, Visitor } = require(`${REF}/knip-bin/node_modules/oxc-parser`);
const args = process.argv.slice(2);
const SHOW = args.includes('--show') ? Number(args[args.indexOf('--show') + 1]) : 0;
const dirs = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--show');
if (dirs.length === 0) dirs.push(`${REF}/knip-src/packages/knip/fixtures`);
const BIN = path.join(__dirname, '../../..', 'build', 'fknip-extract');
const SCRATCH = process.env.FKNIP_SCRATCH || require('node:os').tmpdir();

const walk = (dir, out) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.git') continue;
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p, out);
    else if (entry.isFile()) out.push(p);
  }
  return out;
};

const stripQuotes = s => (s.length >= 2 && s[0] === s[s.length - 1] && '\'"`'.includes(s[0]) ? s.slice(1, -1) : s);
const isString = n => (n?.type === 'Literal' && typeof n.value === 'string') || (n?.type === 'TemplateLiteral' && n.quasis.length === 1 && n.expressions.length === 0);
const stringOf = n => (n.type === 'Literal' ? n.value : (n.quasis[0].value.cooked ?? n.quasis[0].value.raw));
const langOf = file => (/\.(js|mjs|cjs|jsx|ts|tsx|mts|cts)$/.test(file) ? file : `${file}.ts`);
const specifiersOf = (file, text) => {
  const result = parseSync(langOf(file), text, { sourceType: 'unambiguous' });
  const out = [];
  for (const si of result.module.staticImports) out.push(si.moduleRequest.value);
  for (const se of result.module.staticExports) for (const e of se.entries) if (e.moduleRequest) out.push(e.moduleRequest.value);
  for (const di of result.module.dynamicImports) {
    const cleaned = stripQuotes(text.slice(di.moduleRequest.start, di.moduleRequest.end));
    if (cleaned && !cleaned.includes('$') && !cleaned.includes('+')) out.push(cleaned);
  }
  if (!file.includes('/node_modules/')) {
    new Visitor({
      CallExpression(node) {
        const c = node.callee;
        const isRequire = c?.type === 'Identifier' && c.name === 'require';
        const isResolve = c?.type === 'MemberExpression' && !c.computed && c.object?.type === 'Identifier' && c.object.name === 'require' && c.property?.name === 'resolve';
        if ((isRequire || isResolve) && isString(node.arguments?.[0])) out.push(stringOf(node.arguments[0]));
      },
      TSImportEqualsDeclaration(node) {
        if (node.moduleReference?.type === 'TSExternalModuleReference' && isString(node.moduleReference.expression)) out.push(stringOf(node.moduleReference.expression));
      },
    }).visit(result.program);
  }
  for (const comment of result.comments) {
    if (comment.type !== 'Block') continue;
    for (const m of comment.value.matchAll(/import\(\s*['"]([^'"]+)['"]\s*\)/g)) out.push(m[1]);
  }
  return out;
};

const EXTRA = {
  scss: ['@use "sass:math";\n@use \'./a\', "b" ;\n@import "x", \'y.css\', "~pkg/z", "@scope/p";\n@forward "pkg:lib";\n.a { background: url(img.png?x#y) url("#frag") url(/abs.png) url(@s/p/i.svg) }\n// @use "no";\n/* @import "no2" */\n@include meta.load-css("theme");\n@import "a" + "b";\n@import "#{$x}/y";\n$s: "unterminated\n@use "_partial";'],
  less: ['@import (reference) "a";\n@import url(b.less);\n@import "~pkg/c";\n@import \'@s/p\';\n// @import "no";\n@import "https://x/y.css"; @import "d.css";'],
  stylus: ['@import "a"\n@require \'b.styl\'\n@import "c/*"\n@require "~pkg"\n// @import "no"\n@import "@/alias/x"'],
  mdx: ['---\ntitle: x\n---\nimport A from "./a"\n\n```js\nimport B from "./b"\n```\n\n`import C from "c"`\n\nexport { default, x as y } from "./d"\nexport const q = 1\n~~~\nimport E from "e"\n'],
  tsrx: ['import a from "a";\nconst b = import("b", { with: {} });\nx.import("no"); import.meta.url; import  c, { d } from \'c\''],
  html: ['<!doctype html><html><head><link rel="stylesheet" href="style.css?v=1"><link href=/abs/x.scss><link href="https://x/y.css"><link href="%E4%BD%A0.css"><link href="%zz.css"><!-- <script src="no.js"></script> --><script type="module" src="./main.ts"></script><script type=module>import "./inline.js"</script><script src="classic.js"></script><script vite-ignore src="ig.js"></script><SCRIPT TYPE="module" SRC="a&amp;b&#46;js"></SCRIPT><title><script src="in-title.js"></script></title><script src="//cdn/x.js"></script><script type="module" src=\'q"uote.js\'>'],
  scripts: ['<script setup lang="ts" generic="T extends F<X>">\nimport a from "a"\n</script>\n<template><script src="x"/></template>\n<script>\n// import no from "no"\n/* import("no2") */ import b from "b"; const c = import("c")\n</script>'],
  styles: ['<style lang="scss">@use "a";</style><style lang=\'less\'>@import "b";</style><style lang="stylus">@require "c"</style><style>@import "plain";</style><style lang="SASS">@import "d"</style>'],
  'svelte-template': ['<script>import x from "x"</script>{#await import("./A.svelte") then m}{/await}<!-- {import("no")} -->{"import(\'no2\')"}{ /* c */ import /* d */ ( `./b` ) }<style>.a{}</style>{x.import("no3")}'],
};

(async () => {
  const load = f => import(`${KNIP_SRC}/compilers/${f}`);
  const shared = await load('compilers.ts');
  const knip = {
    mdx: (await load('mdx.ts')).default.compiler,
    scss: (await load('scss.ts')).default.compiler,
    less: (await load('less.ts')).default.compiler,
    stylus: (await load('stylus.ts')).default.compiler,
    tsrx: (await load('tsrx.ts')).default.compiler,
    html: (await load('html.ts')).default,
    scripts: shared.scriptBodies,
    'script-imports': shared.importsWithinScripts,
    styles: (await load('style-preprocessors.ts')).stylePreprocessorImports,
    'svelte-template': (await load('svelte.ts')).dynamicImportsWithinTemplate,
  };
  EXTRA['script-imports'] = EXTRA.scripts;
  const byExt = {
    '.mdx': ['mdx'], '.scss': ['scss'], '.sass': ['scss'], '.less': ['less'], '.styl': ['stylus'], '.stylus': ['stylus'], '.tsrx': ['tsrx'], '.html': ['html'],
    '.vue': ['scripts', 'script-imports', 'styles'], '.svelte': ['scripts', 'script-imports', 'styles', 'svelte-template'], '.astro': ['script-imports', 'styles'],
    '.md': ['mdx'], '.css': ['scss', 'less'],
  };
  const jobs = [];
  const expected = [];
  const add = (kind, file, text) => {
    let want;
    try {
      want = kind === 'specifiers' ? specifiersOf(file, text) : knip[kind](text, file);
    } catch (error) {
      return;
    }
    const job = kind === 'specifiers' ? { op: 'specifiers', file, text } : { op: 'compile', compiler: kind, file, text };
    jobs.push(JSON.stringify(job));
    expected.push({ kind, file, want });
  };
  for (const [kind, texts] of Object.entries(EXTRA)) texts.forEach((t, i) => add(kind, `/extra/${kind}-${i}`, t));
  for (const dir of dirs) {
    for (const file of walk(dir, [])) {
      const ext = path.extname(file);
      const kinds = byExt[ext] || (/\.(js|mjs|cjs|jsx|ts|tsx|mts|cts)$/.test(file) ? ['specifiers'] : []);
      if (kinds.length === 0) continue;
      let text;
      try {
        text = fs.readFileSync(file, 'utf8');
      } catch {
        continue;
      }
      if (text.length > 4e6) continue;
      for (const kind of kinds) add(kind, file, text);
    }
  }
  const jobFile = path.join(SCRATCH, `compile-jobs-${process.pid}.jsonl`);
  fs.writeFileSync(jobFile, jobs.join('\n') + '\n');
  let output = '';
  try {
    output = execFileSync(BIN, [jobFile], { maxBuffer: 1 << 30, encoding: 'utf8' });
  } catch (error) {
    console.error(`fknip-extract failed: ${error.status ?? error.signal}`);
    output = (error.stdout || '').toString();
  } finally {
    fs.rmSync(jobFile, { force: true });
  }
  const lines = output.split('\n');
  const tally = new Map();
  let shown = 0;
  let bad = 0;
  expected.forEach((e, i) => {
    let got;
    try {
      const answer = JSON.parse(lines[i]);
      got = e.kind === 'specifiers' ? answer.specifiers : answer.text;
    } catch {
      got = `(no output: ${String(lines[i]).slice(0, 80)})`;
    }
    const same = JSON.stringify(got) === JSON.stringify(e.want);
    const t = tally.get(e.kind) || { total: 0, same: 0 };
    t.total++;
    if (same) t.same++;
    else {
      bad++;
      if (shown++ < SHOW) console.log(`DIFF ${e.kind} ${e.file}\n  knip : ${JSON.stringify(e.want)}\n  fknip: ${JSON.stringify(got)}`);
    }
    tally.set(e.kind, t);
  });
  for (const [kind, t] of tally) console.log(`${t.same === t.total ? 'ok  ' : 'DIFF'} ${kind}: ${t.same}/${t.total}`);
  process.exit(bad === 0 ? 0 : 1);
})();
