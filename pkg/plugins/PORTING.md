# Porting a knip plugin

A plugin is the folder `pkg/plugins/<name>/` (`-` of knip's name becomes `_`), namespace
`fknip.plugins.<name>`:

| File | Who writes it | What it holds |
|---|---|---|
| `meta.blood` | `tools/generate/plugin-meta.cjs` | `meta()`: title, enablers, `config`/`entry`/`production`/`project` patterns, `packageJsonPath` text, the flags, `args` as data. Module-level constants (`toCosmiconfig('x')`, `getGitHookPaths('.husky', false)`) are already expanded. Its header lists the functions knip's plugin has. Never edit it (its header may list a function that needs no port because the framework already covers it: `plugin-registry.cjs --status` has the last word). |
| `plugin.blood` (or several files) | you | knip's functions, one `pub fn` per hook, with the fixed names below |
| `plugin_tests.blood` | you | tests |
| `../registry.blood` | `node tools/generate/plugin-registry.cjs` | finds the hooks by name (`^pub fn <hook>(`) and dispatches to them. Run it when a hook is added or removed. |

## Work loop

```sh
tools/plugins-iso.sh check eslint          # type-check; a private copy holding only your folder(s)
tools/plugins-iso.sh diff eslint --show 3  # replay every recorded knip run that uses the plugin
tools/plugins-iso.sh test eslint -k eslint # your tests
node tools/generate/plugin-registry.cjs --status       # which functions of knip each folder still lacks
```

`diff` prints one line per plugin: `events` (runs of the plugin knip recorded), `identical`,
`different` (fix these), `unported` (a hook is missing), `upstream` (a configuration file
that another, unported plugin should have handed over), `enabled≠`. The target is
`different = 0` and `unported = 0`. The expected values are in
`build/parity/probe/<case>.jsonl` (`"t":"plugin"`, `"t":"load"` lines): grep them.
Other people's folders are not in your copy, so only your line of the table means something.
Touch only your folder; when the framework lacks something, say so instead of editing it.

## Hooks

`ctx` is `fknip.plugins.Ctx`, `out` is `fknip.plugins.Inputs`; write the types in full.
Add `needs { std.sys.Fs }` when the body reads files or calls `ctx.call`,
`ctx.inputs_from_scripts`, `ctx.glob`; add `fails { fknip.plugins.LoadFailure }` where
knip's code throws on purpose.

| knip | Blood | Example |
|---|---|---|
| `isEnabled: ({ cwd, manifest, dependencies }) =>` | `pub fn is_enabled(o: fknip.plugins.EnableOptions) -> bool` — `o.has_enabler()`, `o.has_dependency(n)`, `o.is_file(n)`, `o.manifest` | `pnpm/`, `bun/` |
| `config: ({ cwd }) => [...]` | `pub fn config_patterns(cwd: str) -> Vec<str>` | `lefthook/` |
| `packageJsonPath: manifest => ...` | `pub fn package_json_path(mut ctx) -> u32` (a value of the manifest, `ctx.manifest`) | `tsx/` |
| `setup()` | `pub fn setup(mut ctx)` | — |
| `isLoadConfig(options, dependencies)` | `pub fn is_load_config(ctx) -> bool` | `eslint/` |
| `parseConfig: source =>` | `pub fn parse_config(mut ctx, source: str) -> u32` | `swc/`, `git_hooks/` |
| `resolveConfig(config, options)` | `pub fn resolve_config(mut ctx, config: u32, mut out)` | `babel/`, `husky/` |
| `resolve(options)` | `pub fn resolve(mut ctx, mut out)` | `node/`, `git_hooks/` |
| `resolveFromAST(program, options)` returning inputs | `pub fn resolve_from_ast(mut ctx, file: fknip.plugins.ConfigSource, mut out)` | — |
| … returning `{ inputs, isLoadConfig }` | same, `-> bool` (the `isLoadConfig`), or `-> fknip.plugins.AstOutcome` when it returns either | `eslint/` |
| `resolveOutDirs({ cwd, manifest })` | `pub fn resolve_out_dirs(o: fknip.plugins.EnableOptions, mut out: Vec<fknip.resolve.OutDirMap>)` | `sveltejs_package/` |
| `registerCompilers({ registerCompiler, hasDependency })` | `pub fn register_compilers(mut setup: fknip.plugins.CompilerSetup)` (it may add `needs { std.sys.Fs }`) and `pub fn compile(local: u32, data: str, source: str, path: str) -> str` | `svelte/` |
| `registerVisitors({ registerVisitors })` | `pub fn visitor_kinds() -> Vec<fknip.syntax.Kind>` and `pub fn visit(ast: fknip.syntax.Ast, src: str, path: str, n: u32, mut vc: fknip.extract.VisitContext)` | `node/fs_promises_glob.blood` |
| `args.args: args =>` | `pub fn filter_args(args: [str]) -> Vec<str>` | `tsx/` |
| `args.fromArgs` | `pub fn wrapped_command(parsed, args: [str], cwd: str, facts) -> fknip.shell.WrappedCommand` | `c8/`, `dotenv/` |
| `args.positional` (a function) | `pub fn positionals(parsed) -> Vec<fknip.shell.ArgValue>` | `node/` |
| `args.resolveInputs` | `pub fn resolve_inputs(parsed: fknip.shell.ParsedArgs, args: [str], cwd: str, manifest: fknip.model.Manifest, facts: fknip.shell.PathFacts) -> Vec<fknip.model.Input>` | `eslint/`, `bun/` |
| `args.config: [[opt, fn]]` | `pub fn config_path(option: str, value: str) -> str` | `typescript/` |

The other fields of `args` (`string`, `boolean`, `alias`, `nodeImportArgs`, `resolve`,
`config: true`...) are data in `meta.blood`: nothing to port.

Worked example, knip's prettier plugin next to its port:

```ts
const resolveConfig: ResolveConfig<PrettierConfig> = config => {
  if (typeof config === 'string') return [toModule(config), toConfig('prettier', config)];
  ...
      result.add(isInternal(plugin) ? toModule(plugin) : toDependency(plugin));
```

```blood
pub fn resolve_config(mut ctx: fknip.plugins.Ctx, config: u32, mut out: fknip.plugins.Inputs) {
    if ctx.is_str(config) {
        let name = ctx.str(config)
        out.module(name)
        out.config("prettier", name)
        return
    }
    ...
            if fknip.vfs.is_internal(name) { out.module(name) } else { out.dependency(name) }
```

## Configuration values

A configuration is a `u32`: the id of a value in the evaluator's `Doc`. `0` is `undefined`;
every reader accepts any id and answers "nothing" for the wrong kind, like optional chaining.

| JavaScript | Blood |
|---|---|
| `config.a`, `config?.a?.b` | `ctx.get(config, "a")`, `ctx.get_path(config, ["a", "b"])` |
| `typeof v === 'string'`, the string | `ctx.is_str(v)`, `ctx.str(v)` (empty for a non-string), `ctx.str_or(v, "default")` |
| `if (v)`, `v === true`, `v == null` | `ctx.truthy(v)`, `ctx.is_true(v)`, `ctx.is_nullish(v)` |
| `Array.isArray(v)`, `for (const x of v)` | `ctx.is_array(v)`, `for x in ctx.items(v)` |
| `[v].flat()`, `arrayify(v)` | `ctx.one_or_many(v)`; `ctx.strs(v)` for the strings |
| `Object.keys/values/entries(v)` | `ctx.keys(v)`, `ctx.values(v)`; `for key in ctx.keys(v) { let x = ctx.get(v, key) }` |
| `'a' in v` | `ctx.has(v, "a")` |
| `typeof v === 'function'`, `v(arg)` | `ctx.is_func(v)`, `ctx.call(v, [arg])` |
| `String(v)` | `ctx.string_of(v)` |
| `getSpecifiers(list)` (`'a'` or `['a', options]`) | `ctx.specifiers(list)` |
| `findByKeyDeep(v, 'run')` | `ctx.find_by_key_deep(v, "run")` |
| an object passed to a config function | `ctx.js_module("api", "module.exports = {...}")` (JavaScript text), or `ctx.add_object(keys, values)`, `ctx.add_array(items)`, `ctx.add_str(s)`, `ctx.json(text)` |
| `options.cwd`, `rootCwd`, `isProduction`, `configFilePath`, `configFileDir`, `configFileName` | `ctx.cwd`, `ctx.root_cwd`, `ctx.is_production`, `ctx.config_file_path`, `ctx.config_file_dir`, `ctx.config_file_name` |
| `options.manifest.scripts` | `ctx.get(ctx.manifest, "scripts")` |
| `options.config.entry ?? entry` | `ctx.options.entry ?? meta().entry` |
| `options.enabledPlugins.includes('x')` | `ctx.is_enabled("x")` |
| `manifest.getMajor('x')`, `dependencies.has('x')` | `ctx.major("x")`, `ctx.has_dependency("x")` |
| `getInputsFromScripts(scripts, { optionalBinaries: true })` | `ctx.inputs_from_scripts(scripts, fknip.plugins.ScriptRun { optional_binaries: true })` |
| `load(path)`, `_glob({ cwd, patterns })`, `isFile(dir, x)` | `fknip.plugins.load_file(mut ctx, path)?`, `ctx.glob(cwd, patterns)`, `ctx.is_file(path)` |
| `process.env.CI` | `ctx.env_var("CI")` |

## Inputs

`out.dependency(s)`, `out.optional_dependency(s)`, `out.module(s)` (`toModule`, the
`deferResolve` input), `out.entry(s)`, `out.production_entry(s)`, `out.entry_path(s)`
(`toEntryPath`), `out.project(s)`, `out.config(plugin, s)`, `out.binary(s)`, `out.alias(..)`,
`out.ignore(..)`, `out.entries(list)`, `out.append(vec)`. With options, build the input:

```blood
out.push(fknip.model.Input { optional: true, production: ctx.is_production, ..fknip.model.to_dependency("@babel/runtime") })
out.push(fknip.plugins.in_dir(fknip.model.to_module(id), ctx.cwd))     // { dir: cwd }
```

Keep knip's order and its duplicates: a `Set<Input>` in knip holds objects, so it removes
nothing; `compact(list)` removes empty and repeated strings.

## Reading a configuration file as text (`resolve_from_ast`)

`file.ast` is the `fknip.syntax.Ast`, `file.src` its text; a node is a `u32`, `0` means
"no node" and is accepted everywhere. `config_ast.blood` has knip's `ast-helpers.ts`:
`find_property`, `property_key`, `property_values`, `collect_property_values`,
`first_property_value`, `string_value` / `string_or_empty`, `string_values`,
`unwrap_expression`, `resolve_object_arg`, `import_map`, `find_imported_calls`,
`find_imported_call_arg`, `find_call_arg`, `is_imported_as`, `has_import_specifier`,
`static_config`, `static_shape_value`, and for knip's `new Visitor({...}).visit(program)`:

```blood
for node in fknip.plugins.nodes_in_visit_order(file, file.ast.root) {
    if file.ast.kind(node) == .CallExpression { ... }      // one `if` per handler of the visitor
}
```

Node fields: `ast.child(n, .Callee)`, `ast.list(n, .Arguments)`, `ast.name(src, id)`,
`ast.has_flag(n, fknip.syntax.FLAG_COMPUTED)`. Example: `eslint/plugin.blood`.

## Visitors

knip's visitor object becomes two functions: `visitor_kinds()` lists the node kinds of its
handlers, `visit` is called for each such node of every source file.
State that knip keeps in closures per file (`const names = new Set()`, cleared in
`Program()`) goes through `fknip.plugins.note(mut vc, "plugin.key", name)` and
`fknip.plugins.noted(vc, "plugin.key", name)`: the notes are emptied for each file.
`ctx.addImport/addScript/addImportGlob/markExportRegistered` are methods of `vc`
(`fknip.extract.VisitContext`).

| knip | Blood |
|---|---|
| `Program(node)` | list `.Program` in `visitor_kinds()`; `ast.list(n, .Body)` has the statements |
| `if (isShadowed(name, pos)) return;` then requests | `vc.unless_shadowed(name, pos)`: the requests that follow in this visit are dropped when the name is shadowed (`pos` is `ast.start(node)`) |
| adding to a closure's `Set` after that test | `vc.add_note(fknip.plugins.note_text("jest.virtual", name))` instead of `note` |
| `'Program:exit'()` that calls `ctx.addImport` | `vc.add_import_at_end(specifier, pos, modifiers, unless_noted)`: recorded at the end of the file unless the note `unless_noted` exists by then |

## Compilers

`setup.register(".svelte", 0)` in `register_compilers`; the number comes back as `local`
in `compile`, for a plugin with several compilers. What knip's compiler closes over
(paths found while registering) is passed as text: `setup.register_with(ext, local, data)`.
An entry compiler (`registerEntryCompiler`) is `setup.register_entry(ext, local)`.
`compile` cannot read files. knip's shared compiler pieces are in `fknip.extract`:
`imports_within_scripts`, `imports_within_frontmatter`, `script_bodies`,
`dynamic_imports_within_template`, `style_preprocessor_imports`, `compile_mdx`...

## Code shared by plugins

Call another plugin's `pub fn` by its full name
(`fknip.plugins.babel.config_inputs(ctx, options, false, mut out)`); `plugins-iso.sh` copies
the folders your code names. Code of knip's `_xyz/` folders goes in a folder of its own
without `meta.blood`, named after what it holds (`pkg/plugins/vue_auto_import/`).

## Tests

```blood
test "resolve_config: an eslintrc names configurations, plugins and parsers" {
    provide { std.sys.MemFs } {
        fknip.plugins.fixture_put("/p/package.json", "{\"name\":\"p\",\"devDependencies\":{\"eslint\":\"8\"}}")?
        fknip.plugins.fixture_put("/p/.eslintrc.json", "{\"plugins\":[\"import\"]}")?
        let lines = fknip.plugins.fixture_run([])?          // "<plugin> <kind>:<specifier> <options>"
        assert lines.contains("eslint dependency:eslint-plugin-import")
    }
}
```

## Blood traps met while porting

- `for x in list` borrows the items: `out.push(x)` is refused. Write `x.clone()`, or take
  the list apart with `let found = f(); for x in move found { out.push(move x) }`.
- `ctx.str(v)`, `ctx.keys(v)` answer owned values; a value built from `ast.name(src, n)`
  is a view: `.to_owned()` before it is kept. `"$a/$b"` always makes an owned text.
- No `if let`: `if x is .Some(v) { }`, `let .Some(v) = x else { return }`,
  `match try s.find("/") { .Ok(at) => ..., .Err(_) => ... }`.
- `str` has `starts_with`, `ends_with`, `contains`, `find` (fails when absent), `split`,
  `trim`, `lower`, `replace`; no regular expressions here: write the test by hand and
  quote knip's expression in a comment (`fknip.text` has JavaScript regular expressions
  for the hard cases).
- A recursive function over a configuration or a syntax tree counts its depth and stops
  (deep recursion is a crash, not an error).
- Items of the parent namespace are not bare in a plugin folder: `fknip.plugins.Inputs`,
  `fknip.plugins.is_one_of(...)`. Items of your own folder are (`meta()`).
- A struct literal names only what differs from the defaults; `..other` copies the rest:
  `fknip.model.Input { optional: true, ..fknip.model.to_module(id) }`.
- `parsed.get("x")` gives the values of an option, `v.text` is JavaScript's `String(value)`;
  `fknip.plugins.arg_texts(parsed, "x")` is `arrayify(parsed.x)`, `parsed.truthy("x")` is
  `if (parsed.x)`.
- Empty text stands for JavaScript's `undefined` where a function answers a name; check
  `.len() > 0` where knip checks truthiness.
- fknip never runs JavaScript: a hook that needs the result of running the tool's own code
  (a `require` of the tool, a child process) reads the files instead; say what is left
  out in a comment that starts with `// knip:`.
