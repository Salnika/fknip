// Dev tool: prints the job list (the LIST of tools/layers/eval/call-oracle.cjs and build/fknip-eval)
// for the fixture configuration files whose value is a function, or holds functions, with
// the calls knip's plugins make on them (src/plugins/*/index.ts of knip 6.59.0).
//   node tools/layers/eval/call-jobs.cjs > build/eval/calls.txt
//   node tools/layers/eval/call-oracle.cjs build/eval/calls.txt --compare
const fs = require('node:fs');
const path = require('node:path');
const reference = require("../../reference.cjs");

const F = `${reference.KNIP}/fixtures`;
const K = `${reference.KNIP}/src/plugins`;
const standIn = (name, extra) => ({ $module: path.join(__dirname, 'call-standins.mjs'), export: name, ...extra });
const text = file => fs.readFileSync(path.join(F, file), 'utf8');

const jobs = [];
// file: path below the fixtures; cwd: the fixture directory (default: the first two segments)
const job = (file, calls, cwd) => {
  const parts = file.split('/');
  const dir = cwd ?? (parts[0] === 'plugins' || parts[0] === 'compilers' || parts[0] === 'entry' || parts[0] === 'plugin-config' ? parts.slice(0, 2).join('/') : parts[0]);
  jobs.push(`${path.join(F, file)}\t${path.join(F, dir)}\t${JSON.stringify(calls)}`);
};
const call = (args, at = []) => ({ path: at, args });

// webpack: both modes.
const webpack = [false, true].map(production => { const mode = production ? 'production' : 'development'; return call([{ production, mode }, { mode }]); });
job('plugins/nx/libs/b/webpack.config.js', webpack);

// vite and vitest: the four default environments (the ssr variants of a build included).
const viteEnvs = [];
for (const command of ['serve', 'build']) for (const mode of ['development', 'production']) {
  if (command === 'serve') viteEnvs.push(call([{ command, mode }]));
  else for (const isSsrBuild of [undefined, false, true]) viteEnvs.push(call([isSsrBuild === undefined ? { command, mode } : { command, mode, isSsrBuild, ssrBuild: isSsrBuild }]));
}
for (const file of ['plugins/vite/vite.config.ts', 'plugins/vitest/vite.config.ts', 'plugins/vitest3/vite.config.ts', 'plugins/vitest3/vitest.config.ts', 'plugins/vitest-regression/vitest.config.ts', 'plugins/oxlint-runtime-function/vite.config.ts', 'plugins/vite-plus/config/vite.worker.config.ts']) job(file, viteEnvs);

// next (the three configs of plugin-config/floating-rejections are left out: they reject
// promises nobody handles, which ends the Node process of the oracle)
for (const file of ['entry/include-entry-exports-scripts/next.config.js']) {
  job(file, [call(['phase-production-build', { defaultConfig: {} }])]);
}

// babel
for (const file of ['plugins/babel/babel.config.js', 'plugins/babel/babel.config.cts', 'plugins/expo5/babel.config.js']) job(file, [call([standIn('babelApi')])]);

// eleventy: knip's own stand-in class; what the call left on it is part of the result.
const eleventy = { $module: path.join(K, 'eleventy/helpers.ts'), export: 'DummyEleventyConfig', new: true };
for (const file of ['plugins/eleventy/config/docs.config.cjs', 'plugins/eleventy2/eleventy.config.cjs', 'plugins/eleventy3/.eleventy.js', 'plugins/eleventy4/.eleventy.js', 'plugins/eleventy5/eleventy.config.js']) {
  job(file, [{ ...call([eleventy]), after: true }]);
}

// karma
for (const file of ['plugins/karma/karma.conf.js', 'plugins/karma2/karma.conf.js', 'plugins/karma3/karma.conf.js', 'plugins/karma3/config/karma.ci.conf.js', 'plugins/nx/libs/b/karma.conf.js']) {
  job(file, [{ ...call([standIn('KarmaConfig', { new: true })]), after: true }]);
}

// electron-builder, rsbuild, rspress, rstest, mikro-orm, postcss
job('plugins/electron-builder-factory/electron-builder.js', [call([{ packageKey: 'build', configFilename: 'electron-builder', projectDir: path.join(F, 'plugins/electron-builder-factory'), packageMetadata: { value: JSON.parse(text('plugins/electron-builder-factory/package.json')) } }])]);
for (const file of ['plugins/rsbuild-function/rsbuild.config.ts', 'plugins/rspress-function-config/config/docs.config.ts', 'plugins/rstest-config/rstest.config.ts']) {
  job(file, [call([{ env: 'test', command: 'run', envMode: 'test' }]), call([{ env: 'production', command: 'build', envMode: 'production' }])]);
}
job('plugins/mikro-orm-config-paths/config/orm.config.ts', [call(['default'])]);
job('plugins/postcss/postcss.config.js', [call([{ env: 'development' }]), call([{ env: 'production' }])]);

// gatsby-node
for (const file of ['plugins/gatsby/gatsby-node.js', 'plugins/gatsby-config-mjs/gatsby-node.mjs', 'plugins/gatsby-config-mjs/plugins/gatsby-plugin-local/gatsby-node.mjs']) {
  job(file, [{ ...call([standIn('GatsbyRecorder', { new: true })], ['onCreateBabelConfig']), after: true }]);
}

// nano-staged: an entry that is a function gets `{ filenames }`.
job('plugins/nano-staged/.nano-staged.js', [call([{ filenames: ['a.md', 'b.css'] }], ['*.!(js|ts|tsx)'])]);

// preprocessors: the options of a run, cut down to what a preprocessor may read.
const options = { report: { files: true, dependencies: true }, issues: { files: {}, _files: {}, dependencies: {} }, counters: { files: 0, dependencies: 0, total: 0 }, tagHints: [], configurationHints: [], isShowProgress: false, cwd: path.join(F, 'config-preprocessor'), preprocessorOptions: '{"food":"cupcake"}' };
for (const file of ['config-preprocessor/preprocessor.js', 'config-preprocessor-chain/first.js', 'config-preprocessor-chain/second.js', 'config-preprocessor-options/preprocessor.js', 'config-preprocessor-workspaces/packages/reporting/tools/preprocessor.js']) {
  job(file, [call([options])]);
}

// compilers of knip.ts: called with the text and the path of a file of the fixture.
const compile = (file, ext, source) => call([text(source), path.join(F, source)], ['compilers', ext]);
job('compilers/basic/knip.ts', [compile('compilers/basic/knip.ts', 'md', 'compilers/basic/readme.md'), compile('compilers/basic/knip.ts', 'css', 'compilers/basic/styles.css'), compile('compilers/basic/knip.ts', 'css', 'compilers/basic/grid.css'), call(['text'], ['compilers', 'md'])]);
job('compilers/scss/knip.ts', [compile('', 'css', 'compilers/scss/style.css')]);
job('plugins/tailwind2/knip.ts', [compile('', 'html', 'plugins/tailwind2/index.html'), compile('', 'css', 'plugins/tailwind2/styles.css')]);
job('plugins/sveltekit/knip.ts', [call(["@import './a.css';\n@import url(b.css);\nbody { color: red }"], ['compilers', 'css']), call(["<script>\nimport A from './A.svelte';\nimport { b } from '$lib/b';\n</script>\n<A />"], ['compilers', 'svelte'])]);
job('compilers/on-demand/knip.ts', [call(["@import './a';\n", '/x/a.sync'], ['compilers', 'sync']), call(["@import './b';\n", '/x/b.native'], ['compilers', 'native']), call(["@import './c';\n", '/x/c.thenable'], ['compilers', 'thenable']), call(["@import './a';\n", '/x/a.sync'], ['compilers', 'sync']), call(['unused', '/x/u.sync'], ['compilers', 'sync'])]);

process.stdout.write(jobs.join('\n') + '\n');
