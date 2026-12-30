# Differences from knip

The reference is knip 6.59.0. On the 1199 cases taken from its own tests fknip prints the same
reports, messages and exit status, except for `--help` and `--version`. This page lists what is
known to differ outside of them.

## Configuration files are not executed

knip runs configuration files with Node. fknip has no JavaScript engine: it evaluates them
statically, with an interpreter that covers the language, the common part of the Node API
and the installed packages the files import. What follows from it:

- A package is evaluated only when the configuration uses its value. When a package fails
  to load for a reason of its own (a native module that is not built, for example), knip
  reports that the configuration cannot be loaded; fknip carries on when the value does not
  matter.
- What cannot be known without running the code (network, child processes, native modules,
  random values) is an unknown value. Settings that depend on it are ignored.
- Every name of a CommonJS module is visible to `import`, also those Node does not detect.
- Compilers in the configuration of knip, custom reporters and preprocessors run in the same
  interpreter.
- Options a webpack plugin or loader checks with `schema-utils` are taken to be valid.
- A promise rejected while a package loads, or under a condition fknip cannot decide, is not
  reported as unhandled. A timer with `unref()` runs only while something else is awaited.

## Reporters and preprocessors written in JavaScript

They run in the interpreter of fknip, with the packages they import. The run stops with
status 2 and a reason when a script needs something the interpreter does not have: child
processes, the network, `Proxy`, typed arrays, `new Function`, or asynchronous functions that
print in an order it cannot guarantee.

These differences give no warning:

- assigning to a `const`, `new` on an arrow function and `in` on a string do not throw;
- a `.then` callback runs at once, so what it sets is visible earlier than in Node;
- `console.log` prints the holes of an array as `undefined` and a promise as its value;
- an uncaught error prints one line, without a stack trace, and the wording of syntax errors
  and of some `TypeError` differs;
- in the data given to the script, `includedWorkspaceDirs` can miss a workspace that is outside
  the graph.

## Plugins

- Vue: single-file components are read by fknip, not by the `vue/compiler-sfc` of the
  project; the version in vue's `package.json` selects Vue 2 or 3. Templates in another
  language (pug) give no names. Where the compiler of Vue 2 throws, knip stops and fknip
  continues.
- React Router: `flatRoutes()` is imitated from the files on disk; options that are not
  literal text are ignored.
- Vitest: a `Promise` in `test.projects` is treated as an ordinary project; a repeated
  `--environment` keeps the `vitest` binary where knip drops the whole script.
- Vite and Vitest: an alias whose value cannot be evaluated is skipped.
- varlock: `load --path` is read from the scripts of `package.json` only.
- A plugin configuration of the wrong shape that makes knip crash is skipped.

## Options

- `--watch` analyses the project again at each change instead of updating the last result. It
  prints no progress lines and does not watch `node_modules`. It follows changes with inotify
  and looks at the files once a second where that is not available;
  `FKNIP_WATCH_POLLING=1` asks for the latter (network drives).
- `--cache` and `--cache-location` are accepted and do nothing: there is no cache to keep.
- `--performance` lists the phases of fknip, which are not the functions of knip. Phases
  contain one another and run on several threads: the shares do not add up to 100 %.
- `--memory` shows the memory of the process, as there is no JavaScript heap.

## Messages

- `--help` and `--version` name fknip.
- `fast-knip`, the npm package of fknip, is not reported as unused, as knip does for itself.
- The reason given for a file that cannot be parsed (YAML, TOML, JSON) or read is worded
  differently.
- Names in alphabetical order follow the English collation; the order of scripts other than
  Latin can differ.
- A workspace whose `package.json` is not an object is skipped with a warning.
