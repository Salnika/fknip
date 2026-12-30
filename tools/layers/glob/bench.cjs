#!/usr/bin/env node
// Dev tool: nanoseconds per `matches` call, fknip.glob next to picomatch, over the paths
// of knip's fixtures.
//
//   tools/iso.sh build apps/fknip-glob -o build/fknip-glob
//   node tools/layers/glob/bench.cjs [GLOB...]
'use strict';
const reference = require("../../reference.cjs");
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '../../..');
const REF = reference.REF;
const picomatch = require(`${REF}/knip-bin/node_modules/picomatch`);
const FIXTURES = `${REF}/knip-src/packages/knip/fixtures`;

const paths = [];
const walk = (dir, rel) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) walk(`${dir}/${e.name}`, p);
    else paths.push(p);
  }
};
walk(FIXTURES, '');

const EXT = '{js,mjs,cjs,jsx,ts,tsx,mts,cts}';
const globs = process.argv.length > 2
  ? process.argv.slice(2)
  : [
      '**/*.ts', `**/*.${EXT}`, '*.{js,ts}', 'src/**', 'plugins/**', 'plugins/vite/**/*.ts', 'src/index.ts', 'plugins/vite/package.json',
      '**/index.{js,ts}', '**/{index,main,cli}.{js,ts}', `{index,cli,main}.${EXT}`, `src/{index,cli,main}.${EXT}`, '**/node_modules/**',
      '**/package.json', '**/*', '**', '*', '*/*/package.json', '**/*.{test,spec}.{js,ts}', '**/__tests__/**/*.[jt]s?(x)',
      '**/*.d.ts', '!**/*.d.ts', '**/.*', '**/src/**/*.ts', '*.config.{js,ts,mjs,cjs}', '**/*.@(js|ts)', '**/!(*.d).ts', '**/[a-c]*.ts',
    ];

fs.mkdirSync(`${ROOT}/build/glob-diff`, { recursive: true });
const file = `${ROOT}/build/glob-diff/bench-paths.txt`;
fs.writeFileSync(file, paths.join('\n') + '\n');

console.log(`${paths.length} paths; nanoseconds per call`);
console.log(`${'glob'.padEnd(52)} ${'opts'.padEnd(5)} ${'picomatch'.padStart(9)} ${'fknip'.padStart(8)}  matches`);
for (const [letters, options] of [['-', {}], ['d', { dot: true }]]) {
  const ours = new Map(
    execFileSync(`${ROOT}/build/fknip-glob`, ['--bench', file, letters, ...globs], { encoding: 'utf8' })
      .split('\n').filter(Boolean).map(line => line.split('\t')).map(([glob, ns, hits]) => [glob, { ns, hits }])
  );
  for (const glob of globs) {
    const isMatch = picomatch(glob, options);
    let hits = 0;
    for (let i = 0; i < 20; i++) for (const p of paths) isMatch(p);
    const rounds = 200;
    const started = process.hrtime.bigint();
    for (let i = 0; i < rounds; i++) for (const p of paths) if (isMatch(p)) hits++;
    const ns = Number(process.hrtime.bigint() - started) / (rounds * paths.length);
    const mine = ours.get(glob) ?? { ns: '?', hits: '?' };
    const same = Number(mine.hits) === hits / rounds ? '' : `  DIFFERENT: fknip ${mine.hits}`;
    console.log(`${glob.padEnd(52)} ${letters.padEnd(5)} ${ns.toFixed(1).padStart(9)} ${String(mine.ns).padStart(8)}  ${hits / rounds}${same}`);
  }
}
