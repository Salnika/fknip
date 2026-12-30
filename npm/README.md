# fast-knip

Find unused files, exports and dependencies in JavaScript and TypeScript projects. The results of
[knip](https://knip.dev) 6.59.0, 11 to 38 times faster, in a native binary.

```sh
npm install -D fast-knip
npx fknip
```

The command is `fknip`; without installing anything, `npx fast-knip` runs it. fknip reads the configuration of knip, takes the same options and prints the same reports. The
[documentation of knip](https://knip.dev/overview/configuration) applies.

```sh
fknip --production --strict            # production code only
fknip --workspace packages/client      # one workspace
fknip --reporter json                  # another reporter
fknip --fix                            # remove what is unused
fknip --help                           # every option
```

It runs on Linux: x64 and arm64, Alpine included. macOS on Apple silicon comes with the next version.

- [Benchmark](https://github.com/Salnika/fknip/blob/master/docs/benchmark.md)
- [Differences from knip](https://github.com/Salnika/fknip/blob/master/docs/differences.md)
- [Source and issues](https://github.com/Salnika/fknip)

fknip is an independent implementation, not affiliated with knip. The rules and the plugins are
the work of the knip project: consider [sponsoring it](https://knip.dev/sponsors).
