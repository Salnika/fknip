# Architecture

fknip is a pipeline of layers, one package each. This page says what each layer holds, how a
run goes through them, and the rules the files follow.

## Layers

One package per layer, in `pkg/`; a package may only use the ones above it in this list
(the compiler enforces `deps` in each `package.blood`).

| Package | Namespace | What it holds |
|---|---|---|
| `pkg/text` | `fknip.text` | UTF-16 positions and line index, `Intl.Collator` ordering, JavaScript regular expressions and string functions |
| `pkg/data` | `fknip.data` | `Doc`, a dynamic value tree; JSON/JSONC/JSON5, YAML and TOML readers; JSON writer |
| `pkg/vfs` | `fknip.vfs` | paths, file reading, cached directory listings |
| `pkg/glob` | `fknip.glob` | picomatch-compatible glob matching, brace expansion, gitignore rules, glob walking |
| `pkg/syntax` | `fknip.syntax` | JS/TS/JSX lexer and parser, the flat `Ast` |
| `pkg/model` | `fknip.model` | types shared by the layers below: issues, inputs, file facts, run options, probe events |
| `pkg/resolve` | `fknip.resolve` | module resolution: tsconfig, package exports/imports, extensions, workspaces |
| `pkg/eval` | `fknip.eval` | static evaluation of JS/TS config modules into a `Doc` (fknip never runs JavaScript) |
| `pkg/extract` | `fknip.extract` | per-file analysis (imports, exports, references) and the non-JS "compilers" |
| `pkg/shell` | `fknip.shell` | shell script parsing; what the commands of a script use (binaries, files, packages) |
| `pkg/config` | `fknip.config` | command line, knip configuration, workspaces, manifests |
| `pkg/report` | `fknip.report` | issue collector, reporters, `--fix`, suppressions |
| `pkg/plugins` | `fknip.plugins` | plugin framework, one folder per plugin, the generated registry |
| `pkg/graph` | `fknip.graph` | module graph build and analysis, dependency bookkeeping, trace |
| `apps/fknip` | `fknip.cli` | `main`: wires the layers together |

A lower layer that needs something from a higher one declares a trait and takes it as a
generic parameter; the higher layer implements it. `fknip.extract` does not know the
plugins: it calls `Host.visit(...)` and `Host.compile(...)`, and takes module resolution as
a closure (a trait method cannot declare `needs`, so it could not read the disk); `fknip.shell` asks a
`PluginArgs` implementation how a plugin's binary reads its arguments. (Trait-bound generics
work inside worker closures; stored function pointers do not.)

## How a run goes

`apps/fknip/run.blood`, `analyse.blood` and `conclude.blood`: read the options,
list the directories, set up each workspace with its plugins, walk the module graph, turn it
into issues, report.

What keeps it fast:

- `fknip.glob.list_ahead` lists the directories of the project on every core before the first
  glob; `fknip.vfs.Tree` keeps the listings. `fknip.glob.RunIgnores` holds the gitignore rules
  of the run: use it (`Ctx.glob_not_ignored`, `Ctx.is_git_ignored` in plugins), do not read
  `.gitignore` files elsewhere.
- `pkg/graph/read_ahead.blood` reads, parses and resolves files on every core ahead of the
  walk, which stays sequential and in knip's order. What a worker found is dropped when the
  role of the file changed since: the result never depends on the order of the workers.
- `fknip.eval` evaluates a package only when its value is used, and gives an unknown value to
  what it cannot compute. A condition on an unknown value is unknown (`condition.blood`):
  both branches may run, and what they throw is not certain either.
- A function of a package can be computed in Blood when evaluating it is slow
  (`native_package.blood`: `yaml.parse`), or a file replaced (`unknown_package.blood`).
- The process ends without freeing the analysis (`main.blood`).
- Giving each worker a copy of the listings of `Tree` was tried: it doubled the time on
  projects with many directories. Measure with `tools/bench/table.cjs` on several projects.

## Rules for files

- A folder is a namespace: files in `pkg/syntax/` say `namespace fknip.syntax`, files in
  `pkg/plugins/eslint/` say `namespace fknip.plugins.eslint`. One concept per file,
  `snake_case.blood`; tests go beside the code in `NAME_tests.blood`.
- No `util`, `misc`, `helpers`, `common` folders or files. Name a file after what it holds.
- Every item is marked `pub` or `priv`. `pub` is for what other namespaces call.
- Doc comments (`///`) say what an item is for and what its inputs mean, in plain words.
