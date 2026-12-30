// Turns the probe events of one parity case into queries for build/fknip-resolve, each
// with the answer line knip's recording implies. Used by tools/layers/resolve/diff.cjs.
'use strict';

/** The queries of one case. `which` is `sync`, `resolve` or `all`. */
function queriesOfCase(id, events, which) {
  const out = [];
  if (which === 'sync' || which === 'all') {
    for (const e of events) {
      if (e.t !== 'resolveSync') continue;
      const query = { op: 'sync', fn: e.fn, from: e.from ?? e.baseDir, specifier: e.specifier };
      if (e.extensions) query.extensions = e.extensions;
      if (e.tsConfigFile) query.tsConfigFile = e.tsConfigFile;
      let expect = '';
      if (e.fn === 'declaration') {
        if (e.result) expect = `${e.result.path}\t${e.result.packageJsonPath ?? ''}`;
      } else if (typeof e.result === 'string') expect = e.result;
      out.push({ id, kind: `resolveSync ${e.fn}`, query, expect });
    }
  }
  if (which === 'resolve' || which === 'all') resolveQueries(id, events, out);
  return out;
}

const path = require('node:path');

// The output directories two plugins declare (knip: `resolveOutDirs`), which the probe
// does not record: @sveltejs/package reads them from the scripts, ember has fixed ones.
function pluginOutDirs(plugins, dir, manifest) {
  const pairs = [];
  for (const name of plugins) {
    if (name === 'sveltejs-package') {
      const seen = new Set();
      const ios = [];
      for (const script of Object.values(manifest?.scripts ?? {})) {
        if (typeof script !== 'string' || !script.includes('svelte-package')) continue;
        for (const command of script.split(/&&|\|\||;/)) {
          const words = command.trim().split(/\s+/);
          if (!words.includes('svelte-package')) continue;
          const value = (...flags) => {
            for (let i = 0; i < words.length; i++) {
              for (const flag of flags) {
                if (words[i] === flag) return words[i + 1];
                if (words[i].startsWith(`${flag}=`)) return words[i].slice(flag.length + 1);
              }
            }
          };
          ios.push({ input: value('-i', '--input') ?? 'src/lib', output: value('-o', '--output') ?? 'dist' });
        }
      }
      for (const { input, output } of ios.length ? ios : [{ input: 'src/lib', output: 'dist' }]) {
        const key = `${input}→${output}`;
        if (seen.has(key)) continue;
        seen.add(key);
        pairs.push({ srcDir: path.posix.join(dir, input), outDir: path.posix.join(dir, output) });
      }
    }
    if (name === 'ember') {
      const deps = { ...manifest?.dependencies, ...manifest?.devDependencies, ...manifest?.peerDependencies, ...manifest?.optionalDependencies };
      if ('@embroider/addon-dev' in deps) pairs.push({ srcDir: path.posix.join(dir, 'src'), outDir: path.posix.join(dir, 'dist') });
    }
  }
  return pairs;
}

// One `setup` line per combination of compiler extensions and tsconfig file a case
// resolves with, followed by its `resolve` lines.
function resolveQueries(id, events, out) {
  const ws = events.find(e => e.t === 'workspaces');
  const options = events.find(e => e.t === 'options')?.options ?? {};
  const resolves = events.filter(e => e.t === 'resolve');
  if (!ws || resolves.length === 0) return;
  const cwd = options.cwd;
  const enabled = new Map();
  const aliasInputs = new Map();
  for (const e of events) {
    if (e.t === 'enabled') enabled.set(e.workspace, e.plugins ?? []);
    if (e.t === 'inputs') aliasInputs.set(e.workspace, (e.inputs ?? []).filter(i => i.type === 'alias'));
  }
  const included = new Map(ws.workspaces.map(w => [w.name, w]));
  const aliasNames = new Set();
  const workspaces = [];
  const add = (name, w) => {
    const dir = w?.dir ?? path.posix.join(cwd, name);
    let manifest = null;
    try {
      manifest = JSON.parse(w?.manifestStr ?? require('node:fs').readFileSync(path.join(dir, 'package.json'), 'utf8'));
    } catch {}
    const aliases = w?.aliases?.$map ?? [];
    for (const [alias] of aliases) aliasNames.add(alias);
    workspaces.push({
      name,
      dir,
      pkgName: w?.pkgName ?? manifest?.name ?? '',
      included: Boolean(w),
      manifest,
      aliases,
      tsconfig: path.posix.join(dir, options.tsConfigFile ?? 'tsconfig.json'),
      pluginMaps: w ? pluginOutDirs(enabled.get(name) ?? [], dir, manifest) : [],
      paths: w?.config?.paths ?? {},
      aliasInputs: (aliasInputs.get(name) ?? []).map(i => ({ specifier: i.specifier, prefixes: i.prefixes, dir: i.dir })),
    });
  };
  for (const w of ws.workspaces) add(w.name, w);
  for (const name of ws.available ?? []) if (!included.has(name)) add(name, undefined);
  const groups = new Map();
  for (const e of resolves) {
    const key = JSON.stringify([e.compilerExtensions ?? [], e.tsConfigFile ?? '']);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(e);
  }
  for (const [key, list] of groups) {
    const [compilerExtensions, tsConfigFile] = JSON.parse(key);
    out.push({ id, kind: 'setup', query: { op: 'setup', compilerExtensions, tsConfigFile, aliasNames: [...aliasNames], workspaces } });
    for (const e of list) {
      const r = e.result;
      const expect = r ? `${r.resolvedFileName}\t${r.isExternalLibraryImport ? 1 : 0}\t${r.packageName ?? ''}\t${r.isDeclarationOnly ? 1 : 0}` : '';
      out.push({ id, kind: 'resolve', query: { op: 'resolve', specifier: e.specifier, from: e.from }, expect });
    }
  }
}

module.exports = { queriesOfCase };
