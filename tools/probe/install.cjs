#!/usr/bin/env node
// Dev tool: builds an instrumented copy of the real knip, used as an oracle for single layers.
//
//   node tools/probe/install.cjs            (creates node_modules/knip-probe next to knip)
//
// The copy behaves like knip. When the environment variable FKNIP_PROBE names a file, it also
// appends one JSON line per event to that file (see README.md in this folder for the events).
// FKNIP_PROBE_KINDS=load,file,... keeps only the named kinds of events.
const fs = require("fs");
const path = require("path");
const reference = require("../reference.cjs");

const MODULES = reference.MODULES;
const SRC = path.join(MODULES, "knip");
const DST = path.join(MODULES, "knip-probe");

fs.rmSync(DST, { recursive: true, force: true });
fs.cpSync(SRC, DST, { recursive: true });

const PROBE = String.raw`import { appendFileSync } from 'node:fs';
const file = process.env.FKNIP_PROBE;
const kinds = process.env.FKNIP_PROBE_KINDS ? new Set(process.env.FKNIP_PROBE_KINDS.split(',')) : undefined;
// JSON with markers for what JSON cannot say: {"$undefined":true} (array holes and undefined
// elements; undefined properties are dropped), {"$function":name}, {"$regexp":source,"flags":f},
// {"$map":[[k,v]...]}, {"$set":[...]}, {"$bigint":"1"}, {"$symbol":d}, {"$date":iso},
// {"$url":href}, {"$error":message}, {"$circular":true}, {"$bytes":length}, {"$number":"NaN"}.
const ser = (value, stack, depth) => {
  if (value === undefined) return { $undefined: true };
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : { $number: String(value) };
  if (typeof value === 'bigint') return { $bigint: String(value) };
  if (typeof value === 'symbol') return { $symbol: value.description ?? '' };
  if (typeof value === 'function') return { $function: value.name ?? '' };
  if (stack.includes(value) || depth > 60) return { $circular: true };
  stack.push(value);
  try {
    if (Array.isArray(value)) {
      const out = [];
      for (let i = 0; i < value.length; i++) out.push(ser(value[i], stack, depth + 1));
      return out;
    }
    if (value instanceof RegExp) return { $regexp: value.source, flags: value.flags };
    if (value instanceof Map) return { $map: [...value].map(([k, v]) => [ser(k, stack, depth + 1), ser(v, stack, depth + 1)]) };
    if (value instanceof Set) return { $set: [...value].map(v => ser(v, stack, depth + 1)) };
    if (value instanceof Date) return { $date: Number.isNaN(value.getTime()) ? 'Invalid Date' : value.toISOString() };
    if (value instanceof URL) return { $url: value.href };
    if (value instanceof Error) return { $error: String(value.message) };
    if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return { $bytes: value.byteLength };
    const out = {};
    let keys = [];
    try {
      keys = Object.keys(value);
    } catch {}
    for (const key of keys) {
      let v;
      try {
        v = value[key];
      } catch (error) {
        v = error;
      }
      if (v !== undefined) out[key] = ser(v, stack, depth + 1);
    }
    return out;
  } finally {
    stack.pop();
  }
};
export const on = !!file;
export const log = (t, record) => {
  if (!file || (kinds && !kinds.has(t))) return;
  let line;
  try {
    line = JSON.stringify({ t, ...ser(record, [], 0) });
  } catch (error) {
    line = JSON.stringify({ t, $failed: String(error?.message ?? error) });
  }
  appendFileSync(file, line + '\n');
};
export const wrap = (t, fn, pick) => {
  if (!file || (kinds && !kinds.has(t))) return fn;
  return (...args) => {
    let result;
    try {
      result = fn(...args);
    } catch (error) {
      log(t, { ...pick(args, undefined), error: String(error?.cause?.message ?? error?.message ?? error) });
      throw error;
    }
    if (result && typeof result.then === 'function') {
      return result.then(
        value => {
          log(t, pick(args, value));
          return value;
        },
        error => {
          log(t, { ...pick(args, undefined), error: String(error?.cause?.message ?? error?.message ?? error) });
          throw error;
        }
      );
    }
    log(t, pick(args, result));
    return result;
  };
};
`;
fs.writeFileSync(path.join(DST, "dist/__probe.js"), PROBE);

/** Applies `[find, replace]` pairs to a dist file; every `find` must occur exactly once. */
const patch = (rel, edits) => {
  const file = path.join(DST, "dist", rel);
  let text = fs.readFileSync(file, "utf8");
  const depth = rel.split("/").length - 1;
  text = `import * as __probe from '${depth ? "../".repeat(depth) : "./"}__probe.js';\n${text}`;
  for (const [find, replace] of edits) {
    const count = text.split(find).length - 1;
    if (count !== 1) throw new Error(`${rel}: expected one occurrence of ${JSON.stringify(find)}, found ${count}`);
    text = text.replace(find, () => replace);
  }
  fs.writeFileSync(file, text);
};

// load: every configuration file knip loads (JSON, YAML, TOML, or JavaScript run through jiti).
patch("util/loader.js", [
  [
    "export const _load = timerify(load);",
    "export const _load = __probe.wrap('load', timerify(load), ([file], value) => ({ file, value }));",
  ],
]);

// file: the facts knip extracts from one source file. `text` is given for non-JS/TS files,
// where it is the output of the compiler for that extension.
patch("typescript/get-imports-and-exports.js", [
  [
    "export const _getImportsAndExports = timerify(getImportsAndExports);",
    `const __js = new Set(['.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.mts', '.cts']);
export const _getImportsAndExports = __probe.wrap('file', timerify(getImportsAndExports), (args, node) => {
  const [file, text, , options, ignoreExportsUsedInFile, skipExportsForFile] = args;
  const ext = file.slice(file.lastIndexOf('.'));
  return { file, options, ignoreExportsUsedInFile, skipExportsForFile, text: __js.has(ext) ? undefined : text, node };
});`,
  ],
]);

// resolve: every module resolution that was not answered from knip's per-directory cache.
patch("typescript/resolve-module-names.js", [
  [
    "const result = resolveModuleNameUncached(name, containingFile);",
    "const result = resolveModuleNameUncached(name, containingFile);\n        __probe.log('resolve', { specifier: name, from: containingFile, tsConfigFile, compilerExtensions: customCompilerExtensions, result });",
  ],
]);

// resolveSync: the calls of the resolver knip builds on (oxc-resolver), below knip's own
// handling of path mappings, workspaces and source mapping. `fn` says which resolver.
patch("util/resolve.js", [
  [
    "export const _resolveModuleSync = timerify(resolveModuleSync, 'resolveModuleSync');",
    "export const _resolveModuleSync = __probe.wrap('resolveSync', timerify(resolveModuleSync, 'resolveModuleSync'), ([specifier, from], result) => ({ fn: 'module', specifier, from, result }));",
  ],
  [
    "export const _resolveDeclarationSync = timerify(resolveDeclarationSync, 'resolveDeclarationSync');",
    "export const _resolveDeclarationSync = __probe.wrap('resolveSync', timerify(resolveDeclarationSync, 'resolveDeclarationSync'), ([specifier, from], result) => ({ fn: 'declaration', specifier, from, result }));",
  ],
  [
    "export const _createSyncModuleResolver = (extensions, tsConfigFile) => timerify(createSyncModuleResolver(extensions, tsConfigFile), 'resolveModuleSync');",
    "export const _createSyncModuleResolver = (extensions, tsConfigFile) => __probe.wrap('resolveSync', timerify(createSyncModuleResolver(extensions, tsConfigFile), 'resolveModuleSync'), ([specifier, from], result) => ({ fn: 'module', extensions, tsConfigFile, specifier, from, result }));",
  ],
  [
    "export const _resolveSync = timerify(resolveSync);",
    "export const _resolveSync = __probe.wrap('resolveSync', timerify(resolveSync), ([specifier, baseDir], result) => ({ fn: 'dir', specifier, baseDir, result }));",
  ],
  [
    "export const resolvePackageFilePath = (specifier, baseDir) => {",
    "export const resolvePackageFilePath = (specifier, baseDir) => {\n    const result = __resolvePackageFilePath(specifier, baseDir);\n    __probe.log('resolveSync', { fn: 'packageFile', specifier, baseDir, result });\n    return result;\n};\nconst __resolvePackageFilePath = (specifier, baseDir) => {",
  ],
]);

// glob / syncGlob / dirGlob: every glob call with its options and its result.
patch("util/glob.js", [
  ["export const _glob = timerify(defaultGlob);", "export const _glob = __probe.wrap('glob', timerify(defaultGlob), ([o], result) => ({ ...o, result }));"],
  ["export const _syncGlob = timerify(syncGlob);", "export const _syncGlob = __probe.wrap('syncGlob', timerify(syncGlob), ([o], result) => ({ ...o, result }));"],
  ["export const _dirGlob = timerify(dirGlob);", "export const _dirGlob = __probe.wrap('dirGlob', timerify(dirGlob), ([o], result) => ({ ...o, result }));"],
]);

// scripts: every call of the shell script analysis (package.json scripts, CI files, hooks...).
patch("binaries/index.js", [
  [
    "export const _getInputsFromScripts = timerify(getInputsFromScripts);",
    `export const _getInputsFromScripts = __probe.wrap('scripts', timerify(getInputsFromScripts), ([scripts, options], inputs) => ({
  scripts: typeof scripts === 'string' ? [scripts] : Array.from(scripts),
  options: { ...options, manifest: undefined, rootManifest: undefined },
  manifest: options.manifest,
  inputs,
}));`,
  ],
]);

// enabled / plugin / inputs: per workspace, the enabled plugins, what each plugin run returned
// and the complete list of inputs.
patch("WorkspaceWorker.js", [
  [
    "            return inputs;\n        };\n        const enabledPluginTitles",
    "            __probe.log('plugin', { workspace: wsName, dir: cwd, plugin: pluginName, patterns, isResolvedConfigFiles, configFilePaths: [...configFilePaths], inputs });\n            return inputs;\n        };\n        const enabledPluginTitles",
  ],
  [
    "debugLogObject(this.name, 'Enabled plugins', enabledPluginTitles);",
    "debugLogObject(this.name, 'Enabled plugins', enabledPluginTitles);\n        __probe.log('enabled', { workspace: this.name, dir: this.dir, plugins: this.enabledPlugins });",
  ],
  [
    "debugLogArray(wsName, 'Plugin dependencies', () => compact(inputs.map(input => toDebugString(input, rootCwd))));",
    "debugLogArray(wsName, 'Plugin dependencies', () => compact(inputs.map(input => toDebugString(input, rootCwd))));\n        __probe.log('inputs', { workspace: wsName, dir: cwd, inputs });",
  ],
]);

// options / workspaces / build / graph / state / issues: the stages of one run.
patch("run.js", [
  ["export const run = async (options) => {", "export const run = async (options) => {\n    __probe.log('options', { options });"],
  [
    "const workspaces = await chief.getWorkspaces();",
    "const workspaces = await chief.getWorkspaces();\n    __probe.log('workspaces', { workspaces, available: chief.availableWorkspaceNames, selected: chief.selectedWorkspaces, config: chief.config, ignoredWorkspacePatterns: chief.ignoredWorkspacePatterns });",
  ],
  [
    "const reAnalyze = await analyze({",
    "__probe.log('build', { entryPaths, analyzedFiles, unreferencedFiles, enabledPlugins: enabledPluginsStore });\n    __probe.log('graph', { graph });\n    __probe.log('state', { deputy, counselor, collected: collector.getIssues(), unusedIgnorePatterns: collector.getUnusedIgnorePatterns() });\n    const reAnalyze = await analyze({",
  ],
  ["const collected = collector.getIssues();", "const collected = collector.getIssues();\n    __probe.log('issues', { collected });"],
]);

// report: what the reporters are given (issues, counters, hints, the options they read).
patch("util/reporter.js", [
  [
    "export const runReporters = async (reporter, outputFiles, options) => {",
    "export const runReporters = async (reporter, outputFiles, options) => {\n    __probe.log('report', { reporter, outputFiles, options });",
  ],
]);

console.log(`installed ${DST}`);
