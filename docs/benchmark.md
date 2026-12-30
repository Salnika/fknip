# Benchmark

Wall time of a whole run with the JSON reporter, on open-source projects that knip's own CI
uses, each at a fixed commit with its dependencies installed.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="benchmark/dark.svg">
  <img alt="Bar chart of the figures in the table below" src="benchmark/light.svg" width="760">
</picture>

<!-- table -->
| Project | Source files | knip | fknip | Faster |
|---|--:|--:|--:|--:|
| 10ten-ja-reader | 369 | 3.18 s | 0.13 s | 23.7× |
| DefinitelyTyped-tools | 373 | 1.36 s | 0.08 s | 16.4× |
| InvokeAI | 1,774 | 2.98 s | 0.23 s | 13.1× |
| InvokeAI-prod | 1,774 | 2.95 s | 0.17 s | 17.9× |
| TypeScript | 39,350 | 2.51 s | 0.16 s | 16.1× |
| astro | 3,534 | 4.91 s | 0.35 s | 14.0× |
| astro-prod | 3,534 | 3.90 s | 0.28 s | 14.2× |
| create-typescript-app | 304 | 1.14 s | 0.04 s | 30.8× |
| mocha | 487 | 1.59 s | 0.04 s | 37.9× |
| prettier | 6,155 | 4.16 s | 0.27 s | 15.5× |
| query | 2,267 | 6.01 s | 0.47 s | 12.8× |
| query-strict | 2,267 | 5.13 s | 0.37 s | 13.8× |
| rolldown | 12,961 | 4.27 s | 0.38 s | 11.2× |
| sanity | 7,202 | 9.46 s | 0.76 s | 12.4× |
| slonik | 228 | 1.17 s | 0.05 s | 22.1× |
<!-- /table -->

`-prod` is a run with `--production`, `-strict` one with
`--strict --include unlisted --no-gitignore`.

## Same results

On all of these the JSON report of fknip equals the one of knip. A sixteenth run, on eslint, is
left out: there knip cannot load `docs/.eleventy.js`, because the native part of `sharp` is not
built when packages are installed without their scripts, and ends with status 2. fknip does not
need `sharp` to evaluate that file, so the reports differ.

## Method

- knip 6.59.0 on Node 24.16, fknip built with `--opt 3 --lto full`, December 2026.
- 8 virtual cores (Intel Haswell), Linux.
- The two tools take turns and the best of three runs counts.
- The machine was also doing other work. From one series to the next, short runs varied by up to
  a third: read the figures as orders of magnitude.
- Each program is started directly. Installed from npm, fknip is started by a small script that
  Node runs first: add the time Node takes to start.
- Neither tool uses a cache. knip has one, with `--cache`, which was not measured.

## Measure again

```sh
tools/setup.sh                                    # knip, in ../fknip-ref
node tools/bench/prepare.cjs mocha slonik query   # clones and installs; --all takes 12 GB
node tools/bench/table.cjs                        # the table; --save also keeps the figures
node tools/bench/chart.cjs                        # draws them
tools/bench/real.sh build/fknip                   # are the reports equal?
```

`tools/bench/projects.json` lists the projects, their commits and the flags. Packages are
installed with their scripts disabled and no script of a project is run, but knip executes the
configuration files of the projects.
