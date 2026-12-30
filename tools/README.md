# Developer scripts

fknip itself is pure Blood. These scripts need Node and run the real knip, or the libraries it
is built on, to know what the right answer is. The paths of the reference material are in
[CLAUDE.md](../CLAUDE.md).

| Folder | What for |
|---|---|
| `iso.sh`, `plugins-iso.sh` | check, test and build one package, or a few plugins, on a private copy |
| `parity/` | whole runs: every case of knip's own tests, run by knip and by fknip |
| `probe/` | the real knip with logging, to see what it computed at each stage |
| `layers/NAME/` | one layer of fknip against the part of knip, or the library, it stands for |
| `generate/` | write the generated Blood files: tables, plugin data, the plugin registry, tests |
| `bench/` | speed on real projects and on synthetic ones |
| `release/` | build the programs, make the npm packages, try and publish them: `docs/releasing.md` |

Every script starts with a comment that says what it compares and how to call it.

## Comparing one layer

`node tools/layers/NAME/diff.cjs` runs the developer binary `build/fknip-NAME`, built with
`tools/iso.sh build apps/fknip-NAME -o build/fknip-NAME` (`fknip-sh` for `shell`,
`fknip-ast` for `syntax`). Most accept `--only SUBSTR` and `--show N`.

What they print today, where it is not "all identical":

- `syntax` needs files or directories to parse as arguments.
- `eval`: one configuration of knip's fixtures gives another value.
- `extract`: 48 of 5759 files differ. This layer does not know the plugins, so what their
  visitors add (scripts, import globs, registered components) is missing;
  `layers/plugins/files-diff.cjs` compares that part.
- `graph`: the order of one set, which no report shows.
- `plugins` (use `--eval`): eslint and varlock inputs that the whole tool resolves later, and
  the unhandled rejections, which only the whole tool reports.

## Generated files

Run the script again after a change of its input; do not edit what it writes.

| Script | Writes |
|---|---|
| `generate/plugin-registry.cjs` | `pkg/plugins/registry.blood`, after adding or removing a hook |
| `generate/plugin-meta.cjs` | `pkg/plugins/NAME/meta.blood` |
| `generate/plugin-names.cjs` | `pkg/config/plugin_names.blood` |
| `generate/eval-names.cjs` | `pkg/eval/names.blood` |
| `generate/eval-tests.cjs` | the tests of `pkg/eval` that compare configurations with Node |
| `generate/script-tests.cjs` | `pkg/eval/script_tests.blood`: what programs print |
| `generate/syntax-kinds.cjs` | `pkg/syntax/kinds.blood` |
| `generate/collate-table.cjs` | `pkg/text/collate_table.blood` |
| `generate/path-tests.cjs` | `pkg/vfs/path_oracle_tests.blood` |
| `generate/picomatch-table.cjs` | `pkg/glob/testdata/picomatch.txt` |
