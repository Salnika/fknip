# fknip

fknip ("fast knip") finds unused files, exports and dependencies in JavaScript and TypeScript
projects. It is a rewrite of [knip](https://knip.dev) in the [Blood](https://blood-lang.org)
language. The goals, in order: give the same results as knip 6.59.0, run much faster, keep
the code easy to find your way around.

The tool is 100% Blood. Node is used only by the developer scripts in `tools/`, which run
the real knip as an oracle, and by `npm/fknip.js`, which starts the program when it was
installed from npm (`docs/releasing.md`).

## Commands

```sh
export PATH="$HOME/.blood/bin:$PATH"      # every shell: the toolchain is not on PATH
blood check pkg/NAME                      # type-check one package (fast, use it constantly)
blood test pkg/NAME                       # run the tests of one package
blood test pkg/NAME -k SUBSTR             # only the tests whose name contains SUBSTR
blood check                               # whole workspace
blood build apps/fknip -o build/fknip     # release binary
```

`blood` loads every package of the workspace before it does anything, so a file that is
half-written anywhere (an unbound name, a manifest error) makes every command fail, also for
packages that do not use it. When several people or agents work at once, run the same
commands through `tools/iso.sh`, which works on a private copy holding only the package and
the fknip packages it depends on:

```sh
tools/iso.sh check pkg/NAME
tools/iso.sh test pkg/NAME -k SUBSTR
tools/iso.sh build apps/fknip -o build/fknip
```

An error located in a package you are not working on is somebody's work in progress: do
not fix it, use `tools/iso.sh` or retry later. Several `blood` commands can run at once.
Do not pipe `blood` into `tail`/`head` when you need its exit status. A package that uses
one with capabilities grants them in its manifest: `Dep { name: "fknip.vfs", caps: [.Fs] }`.

## Architecture

The layers, how a run goes through them and the rules for files:
@docs/architecture.md

## Reference material (read-only, outside the repository)

`tools/setup.sh` puts knip in `../fknip-ref` (or `$FKNIP_REF`); scripts find it through
`tools/reference.cjs`.

- knip 6.59.0 source, the specification: `../fknip-ref/knip-src/packages/knip/src`
  (design notes in `../fknip-ref/knip-src/.agents/*.md`,
  fixtures in `../fknip-ref/knip-src/packages/knip/fixtures`,
  knip's own tests in `../fknip-ref/knip-src/packages/knip/test`).
- The real knip, to compare against:
  `node ../fknip-ref/knip-bin/node_modules/knip/bin/knip.js --reporter json` run inside a
  fixture directory. Its `node_modules` also has `oxc-parser`, `picomatch`, `oxc-resolver`
  and the other libraries knip is built on: run them from a Node script to get expected values.
- Blood: `~/.blood/toolchains/v0.0.26/share/skill/SKILL.md` and `references/*.md` (language,
  traps, errors), `std.sig` and `pkg.sig` in the same folder (every std and package
  signature, grep them), guides in `~/.blood/toolchains/v0.0.26/share/guide/*.md`,
  std and sample app sources in the Blood repository (`std/`, `apps/bgrep`, `apps/bfd`).

fknip is an independent implementation: port behaviour, do not paste knip's code. knip is
ISC licensed, © Lars Kappert.

## Blood in five minutes

Read `SKILL.md` and `references/language.md` before writing code. The points below are the
ones that cost time in this repository.

- No imports: write full paths (`fknip.syntax.Ast`, `std.sys.Fs.read_text`). Inside a
  namespace its own items are bare. Dots, never `::`. No trailing `;`.
- `let` is mutable. An integer local needs a type: `let i: u64 = 0`. There is no `usize`
  and no `as`: convert with `x.to_u64()`, `x.to_u32()`, `x.to_u8()`.
- Parameters borrow. `mut x: T` to change the caller's value, `move x: T` to take it; the
  call repeats the word: `f(mut out)`, `g(move buf)`. A method call `out.push(x)` needs none.
  A borrowed parameter cannot be stored in what you return: `.clone()` it (strings, small
  values) or declare it `move` (big buffers). Struct fields can have defaults
  (`pub tags: Vec<str> = []`), so literals name only what differs.
- Strings: no `+`. Use `s.push(t)`, `"$name"`, `"${expr}"` (`$$` is a dollar sign).
  `s[a..b]` is a `view str` (no copy); `.to_owned()` makes it a `str`; `.clone()` of a view
  is still a view. `let b: [u8] = s` gives the bytes; index bytes, not `s.byte(i)`, in loops.
  A character literal takes the type of its slot: `if b[i] == '/' { ... }`.
- Returning a borrow names its source: `-> [u32] from { a }`, `-> view str from { a, src }`.
- `Option`/`Result`: `if x is .Some(v) { ... }`, `let .Some(v) = x else { return }`,
  `x ?? default`, `expr?` to pass a failure on. A function that can fail says
  `fails { ErrType }`; effects are `needs { std.sys.Fs }`.
- Collections: `Vec<T>` (`v[i]` borrows and traps out of range, `v.get_view(i)`),
  `Map<K, V>` (`m.get_view(k)` borrows, `m.lookup(k)` clones), `Set<T>`. Maps keep insertion
  order until something is removed.
- Enums: `@derive(Copy, Eq)`; add `@repr(u8)` and `std.arena.Ordinal` to turn a field-less
  enum into a number and back: `std.arena.Ordinal.index(k)`, `std.arena.Ordinal.of<Kind>(n)`.
- No trait objects and no stored closures that capture or have `needs`/`fails`. Dispatch
  over a set of implementations with an enum (or an id) and a `match`.
- Do not write recursive owned types (`Vec<Self>`). Trees live in flat arenas: a `Vec` of
  small `Copy` nodes addressed by `u32` ids, as `fknip.syntax.Ast` and `fknip.data.Doc` do.
- Threads: `provide { std.tasks.PoolTasks } { std.tasks.run_workers(width, { w => ... }) }`.
  A worker closure may read borrowed data and share a `std.sync.Atomic<u64>` counter; it
  returns its results. No shared mutable state besides atomics and mutexes.
- Tests: `test "name" { assert a == b }`. File system tests use `provide { std.sys.MemFs }`.
- Small traps: `f() ?? x` handles a failing call (no `try`); `Vec.pop()` fails with
  `std.NotFound`; `region` is a keyword; `s.push_byte` traps on non-ASCII bytes; a callback
  that receives slices is typed `(view str) -> ()`; to return part of a text build it with
  `out.push(text[a..b])`.
- More traps: a `priv fn Type.method` is visible only in its own file (a `priv` free
  function is visible in the whole namespace); `Env.arg(0)` is the first argument, not the
  program name; `let r = try f()` then `r is .Ok(_)`; write `let one: u64 = 1` before
  `one << c`; MemFs refuses a backslash in a file name; `"$name"` makes an owned copy of a
  view. `fknip.vfs.read_text` keeps a byte order mark (knip counts it as one UTF-16 unit).
- Views: a view returned from a `mut` method keeps the receiver borrowed (copy the fields
  you need); a `view str` cannot go to service calls (`Fs.*`) or to std functions that
  return heap values: make it owned first. `Map.values_view()` items cannot be returned:
  keep a `Vec<V>` plus a `Map<K, u32>` of indices. `Vec.insert`/`Vec.remove` fail with
  `std.NotFound`. `(try f()) is .Err(_)` needs the parentheses. A local named like a
  function shadows it. `fknip.vfs.relative` is knip's (`.` for equal paths), not Node's.
- `let .Ok(v) = try f() else { ... }` binds, `if try f() is .Ok(v)` does not. `??` binds
  looser than `==`: `(f() ?? "") == "x"`. No `.unwrap()` (tests: `opt.get()?`). Unsigned
  subtraction traps: use `i64` for arithmetic that can go negative. Deep recursion is a
  segfault, not a trap (test threads have about 1.5 MB of stack): count depth. A test that
  starts a process provides `std.sys.Process.Test`. `tools/iso.sh test` printing
  `refused=1` on a package without tests means "no tests", not a compile error.
- Names are unique within a package, also the `priv` ones. A struct with `priv` fields cannot
  be built by a literal in another namespace. `@derive(Clone)` is refused: such types clone
  without it. A file named `*_spec.blood` is taken for a test file; `test` is a keyword.
- `Vec<str>` has no `.join`, `[str]` no `.contains`, `Vec` no `append`: use
  `append_move(move w)` or `append_cloned(w)`. `[x]` in a call moves `x`; a loop variable or a
  borrowed parameter must be cloned to go in a list. A list literal without a typed slot is a
  fixed array and needs a suffix: `[0u64, 8]`.
- `for (k, v) in map` does not work: `m.for_each { k, v => ... }`, `m.keys_view()`,
  `m.entries()`. A pattern cannot bind `mut`: take the value out with `std.mem.take`.
- `try f()` is refused when `f` has two failure types: use `??` or an annotated `Option`.
- Raw strings `r#"..."#` do not interpolate. Cutting a string at a computed offset can cut a
  UTF-8 character, which traps.
- A package whose tests provide `PoolTasks` says `test_caps: [.Scheduler]` in its manifest.
- When the compiler refuses something, read the hint: it usually names the fix. The error
  catalogue is `references/errors.md`.

## Parity

knip's behaviour is the specification, including its quirks. When a result differs from the
real knip on a fixture, knip is right until proven otherwise. Positions (`line`, `col`,
`pos`) are part of the result; knip counts `pos` and `col` in UTF-16 code units.

fknip does not run JavaScript. Where knip executes a config file (through jiti), fknip
evaluates it statically (`fknip.eval`). Cases that cannot be evaluated are
listed in `docs/differences.md`.

### Measuring parity

`tools/parity/` compares whole runs, `tools/layers/NAME/` one layer, with what `tools/probe/`
recorded or with the library knip uses. `tools/README.md` describes every folder.

```sh
node tools/parity/cases.cjs > /dev/null        # prints how many cases knip's own tests give (1199)
node tools/parity/expect.cjs                   # once: records what the real knip prints, in build/parity/expected/
node tools/parity/compare.cjs --show 5         # runs build/fknip on every case and compares
node tools/parity/compare.cjs --only plugins__vite --show 1
```

A case is a fixture directory plus the flags one of knip's tests uses for it. A case passes
when the exit status, the JSON report, the default report and stderr are all identical.

`tools/bench/real.sh build/fknip [name...]` runs the binary on real open-source projects
(the ones knip's CI uses, in `../fknip-ref/real`, prepared by
`tools/bench/prepare.cjs`, baselines recorded with `CI=1`) and
prints times and whether the JSON report equals knip's; `tools/bench/synth.cjs` writes a
synthetic monorepo of any size. `tools/bench/table.cjs` measures knip and fknip in turns.

`tools/probe/` is the real knip with logging added (`node tools/probe/install.cjs` once). It
prints what knip computed at each stage as JSON lines: the value each config file evaluates
to (`load`), the inputs each plugin returns (`plugin`), each module resolution (`resolve`),
the facts of each source file (`file`), glob calls, script analyses, workspaces, options.
`tools/probe/README.md` lists the events. The events of every case are recorded in
`build/parity/probe/<case id>.jsonl` by `node tools/probe/all.cjs`: grep them for expected
values instead of guessing what knip does.

```sh
node tools/probe/run.cjs fixtures/plugins/vite --kinds load,plugin
node tools/probe/run.cjs fixtures/exports/basic --kinds file -- --production
```
