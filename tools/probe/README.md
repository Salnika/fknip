# The probe: knip as an oracle for one layer

`install.cjs` copies the real knip to `node_modules/knip-probe` (next to the pristine `knip`)
and adds logging to it. `run.cjs DIR [--kinds a,b] [-- knip flags]` runs that copy in a project
directory and prints what it logged, one JSON object per line. Use it to get the expected result
of a single layer of fknip (the configuration a JS config file evaluates to, the inputs a
plugin returns, what a file imports and exports...) instead of only the final report.

```sh
node tools/probe/install.cjs                                   # once
node tools/probe/run.cjs fixtures/plugins/vite --kinds load,plugin
node tools/probe/run.cjs fixtures/exports/basic --kinds file -- --production
```

## Events

Every line has `t`, the kind of event. Paths are absolute.

| `t` | When | Fields |
|---|---|---|
| `options` | start of a run | `options`: the resolved options (knip's `MainOptions`) |
| `workspaces` | after the workspaces are known | `workspaces` (name, pkgName, dir, ancestors, config, manifestPath, configKey...), `available`, `selected`, `config` (normalized root configuration), `ignoredWorkspacePatterns` |
| `glob`, `syncGlob`, `dirGlob` | every glob call | the options of the call (`cwd`, `dir`, `patterns`, `gitignore`, `label`) and `result` |
| `scripts` | every shell script analysis | `scripts`, `options` (cwd, rootCwd, containingFilePath, knownBinsOnly...), `manifest`, `inputs` |
| `enabled` | per workspace | `workspace`, `dir`, `plugins`: enabled plugin names, in order |
| `load` | every configuration file knip loads | `file`, `value` (what the file evaluates to), or `error` |
| `plugin` | every run of a plugin in a workspace | `workspace`, `dir`, `plugin`, `patterns`, `configFilePaths`, `isResolvedConfigFiles`, `inputs` |
| `inputs` | per workspace, after all plugins | `workspace`, `dir`, `inputs`: everything the plugins and the manifest scripts returned |
| `resolveSync` | every call of the underlying resolver (oxc-resolver) | `fn` (`module`: file resolution with knip's extensions and aliases, `declaration`: the `.d.ts` resolver, `dir`: resolution from a directory, `packageFile`: a file of a package, no `exports`), `specifier`, `from` or `baseDir`, `extensions` and `tsConfigFile` when not the defaults, `result` |
| `resolve` | every module resolution (first time per directory and specifier) | `specifier`, `from`, `tsConfigFile`, `compilerExtensions`, `result` (`resolvedFileName`, `isExternalLibraryImport`, `packageName`) or nothing when unresolved |
| `file` | every analysed source file | `file`, `options`, `ignoreExportsUsedInFile`, `skipExportsForFile`, `text` (only for non-JS/TS files: the compiler output), `node` (knip's `FileNode`: imports, exports, duplicates, scripts, importGlobs) |
| `build` | after the module graph is built | `entryPaths`, `analyzedFiles`, `unreferencedFiles`, `enabledPlugins` |
| `graph` | after the module graph is built, before the analysis | `graph`: every `FileNode` with `importedBy` filled in |
| `state` | same moment | what the analysis starts from besides the graph: `deputy` (knip's DependencyDeputy: manifests, referenced dependencies, host dependencies, installed binaries, ignores), `counselor` (catalogs), `collected` (issues and counters already added while building), `unusedIgnorePatterns` |
| `issues` | end of a run | `collected`: issues, counters, hints |
| `report` | before the reporters run | `reporter` (names), `outputFiles`, `options`: knip's `ReporterOptions` (issues after suppressions and preprocessors, `counters`, `report`: which issue types are included, `configurationHints`, `tagHints`, `cwd`, `maxShowIssues`...) |

## Values JSON cannot express

`{"$undefined":true}` (an undefined array element; undefined properties are left out),
`{"$function":"name"}`, `{"$regexp":"source","flags":"g"}`, `{"$map":[[key,value],...]}`,
`{"$set":[...]}`, `{"$bigint":"1"}`, `{"$symbol":"description"}`, `{"$date":"ISO"}`,
`{"$url":"href"}`, `{"$error":"message"}`, `{"$bytes":length}`, `{"$number":"NaN"}`,
`{"$circular":true}`.
