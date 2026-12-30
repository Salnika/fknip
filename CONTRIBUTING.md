# Contributing

Bug reports, missing cases and pull requests are welcome.

## The rule

The behaviour of [knip](https://knip.dev) 6.59.0 is the specification, quirks included. When
fknip and knip print different results for a project, fknip is wrong until proven otherwise,
unless the difference is listed in [docs/differences.md](docs/differences.md).

A change of what the tool should report belongs in knip first.

## Reporting a difference

The most useful report is a small project on which the two tools disagree: its files, the
command line, and what each tool prints. Please use the "Different result" issue form.

## Setting up

You need the [Blood](https://blood-lang.org) toolchain 0.0.26, with `clang` and `lld`.

```sh
curl -fsSL https://blood-lang.org/install.sh | sh -s -- --version 0.0.26
export PATH="$HOME/.blood/bin:$PATH"

blood check                              # type-check everything
blood test pkg/glob                      # the tests of one package
blood build apps/fknip -o build/fknip
```

[docs/architecture.md](docs/architecture.md) explains the layers and the rules for files.
[pkg/plugins/PORTING.md](pkg/plugins/PORTING.md) explains how a plugin is made.

## Comparing with knip

This part needs Node 24, git and npm. `tools/setup.sh` puts the source of knip and an
installation of it in `../fknip-ref`.

```sh
tools/setup.sh
node tools/parity/expect.cjs             # once: records what knip prints, a few minutes
node tools/parity/compare.cjs --show 5   # runs fknip on the same 1199 cases and compares
```

[tools/README.md](tools/README.md) describes the scripts that compare a single layer, which is
where to look when a case fails.

## Pull requests

- Keep a pull request to one subject, with a test next to the code (`NAME_tests.blood`).
- `blood check`, the tests of the packages you touched and `compare.cjs` must pass. The two
  cases that name the tool, `--help` and `--version`, are expected to differ.
- When you change something for speed, measure before and after on several projects with
  `node tools/bench/table.cjs`, and give the figures.
- Do not edit generated files: `tools/README.md` lists them with the script that writes each.
