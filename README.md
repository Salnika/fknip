<h1 align="center">fknip</h1>

<p align="center">
  Find unused files, exports and dependencies in JavaScript and TypeScript projects.<br>
  The results of <a href="https://knip.dev">knip</a>, <b>11 to 38 times faster</b>, in a single native binary.
</p>

<p align="center">
  <a href="https://github.com/Salnika/fknip/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/Salnika/fknip/actions/workflows/ci.yml/badge.svg"></a>
  <a href="docs/differences.md"><img alt="Parity with knip 6.59.0: 1197 of 1199 cases" src="https://img.shields.io/badge/parity_with_knip_6.59.0-1197%2F1199-0aac23"></a>
  <a href="https://blood-lang.org"><img alt="Written in Blood" src="https://img.shields.io/badge/written_in-Blood-b01030"></a>
  <a href="LICENSE"><img alt="MIT licence" src="https://img.shields.io/badge/licence-MIT-257de0"></a>
</p>

<p align="center">
  <a href="docs/benchmark.md">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/benchmark/dark.svg">
      <img alt="Bar chart of the time of a whole run. sanity: fknip 0.76 s, knip 9.46 s. query: 0.47 s, 6.01 s. astro: 0.35 s, 4.91 s. rolldown: 0.38 s, 4.27 s. prettier: 0.27 s, 4.16 s. TypeScript: 0.16 s, 2.51 s. mocha: 0.04 s, 1.59 s." src="docs/benchmark/light.svg" width="760">
    </picture>
  </a>
</p>

fknip ("fast knip") reads the configuration of knip, takes the same options and prints the same
reports. It is written from scratch in [Blood](https://blood-lang.org) and does not run on Node.

```console
$ fknip
Unused files (1)
src/legacy.ts
Unused dependencies (1)
lodash  package.json:1:55
Unused exports (1)
perimeter  src/shapes.ts:2:14
```

## Why

- **Fast.** Files are read, parsed and resolved on every core. Most projects take less than half
  a second, short enough for a pre-commit hook. See the [benchmark](docs/benchmark.md).
- **Same results.** All 227 plugins, the built-in reporters, `--fix`, suppressions, `--trace` and
  `--watch`. Of the 1199 cases taken from knip's own tests, 1197 give the same reports, messages
  and exit status; the other two are `--help` and `--version`, which name the tool.
- **Nothing is executed.** knip runs the configuration files of a project with Node. fknip
  evaluates them with its own interpreter, which starts no process and does not use the network.

## Install

```sh
npm install -D fast-knip
npx fknip
```

The package is `fast-knip`, as npm finds `fknip` too close to `knip`; the command is `fknip`.

npm brings the program for your system, without an install script: Linux on x64 and arm64, Alpine
included, or macOS 15 and later on Apple silicon. The programs are also in the
[releases](https://github.com/Salnika/fknip/releases), to use without Node.

### Build from source

It takes the [Blood](https://blood-lang.org) toolchain 0.0.26, with `clang` 16 or later and `lld`:

```sh
curl -fsSL https://blood-lang.org/install.sh | sh -s -- --version 0.0.26
export PATH="$HOME/.blood/bin:$PATH"

git clone https://github.com/Salnika/fknip.git
cd fknip
blood build apps/fknip --opt 3 --lto full -o build/fknip
```

Leave out `--opt 3 --lto full` for a much quicker build that is a few percent slower to run. The
program needs a processor with AVX2, unless you build it with `BLOOD_CPU=generic`.

## Use

Run it where you would run knip, with the same arguments:

```sh
fknip                                  # report everything
fknip --production --strict            # production code only
fknip --workspace packages/client      # one workspace
fknip --reporter json                  # another reporter
fknip --fix                            # remove what is unused
fknip --watch                          # report again at each change
fknip --help                           # every option
```

The configuration is the one of knip: `knip.json`, `knip.jsonc`, `knip.ts`, `knip.js`,
`knip.config.*` or the `knip` key of `package.json`. The
[documentation of knip](https://knip.dev/overview/configuration) applies.

The exit status is 0 without issues, 1 with issues, and 2 when the run failed.

## Limits

fknip has no JavaScript engine. A setting that depends on a child process, the network or a
native module is an unknown value and is ignored, and reporters or preprocessors written in
JavaScript that need one of these are refused with a message. `--cache` is accepted and does
nothing. [docs/differences.md](docs/differences.md) has the full list.

If you need an exact answer to "does knip itself agree?", run knip in CI and fknip everywhere
else.

## Development

| | |
|---|---|
| [CONTRIBUTING.md](CONTRIBUTING.md) | set up, compare with knip, send a change |
| [docs/architecture.md](docs/architecture.md) | the layers and how a run goes through them |
| [docs/benchmark.md](docs/benchmark.md) | figures, method, how to measure again |
| [docs/releasing.md](docs/releasing.md) | how a version gets on npm |
| [tools/README.md](tools/README.md) | the scripts that compare fknip with the real knip |
| [pkg/plugins/PORTING.md](pkg/plugins/PORTING.md) | how a plugin is made |

## Credits

fknip is an independent implementation of the behaviour of
[knip](https://github.com/webpro-nl/knip), by Lars Kappert and contributors. It is not
affiliated with knip. The rules, the plugins and the documentation are the work of the knip
project: if fknip is useful to you, consider [sponsoring knip](https://knip.dev/sponsors).

fknip is under the [MIT licence](LICENSE). The licence of knip is in
[THIRD_PARTY.md](THIRD_PARTY.md).
