#!/usr/bin/env node
"use strict";
// Starts the native program, which is in a package of its own for each system: npm installs those
// that fit, through the `os`, `cpu` and `libc` fields of the optional dependencies.

const name = `fknip-${process.platform}-${process.arch}`;

/** The oldest C library of GNU that the program of `fknip-linux-*` starts with. */
const OLDEST_GLIBC = [2, 34];

/** False on Alpine, which has another C library, and on systems older than the program. */
function hasRecentGlibc() {
  process.report.excludeNetwork = true;
  const [major, minor] = (process.report.getReport().header.glibcVersionRuntime ?? "0.0").split(".").map(Number);
  return major > OLDEST_GLIBC[0] || (major === OLDEST_GLIBC[0] && minor >= OLDEST_GLIBC[1]);
}

/** The path of the native program, or undefined when its package is not installed. */
function findProgram() {
  // The `-musl` program needs no library and runs on every Linux, but it is slower.
  const isLinux = process.platform === "linux";
  const names = isLinux ? [...(hasRecentGlibc() ? [name] : []), `${name}-musl`] : [name];
  for (const candidate of names) {
    try {
      return require.resolve(`${candidate}/fknip`);
    } catch {}
  }
  return undefined;
}

function explainMissing() {
  const supported = Object.keys(require("./package.json").optionalDependencies);
  if (supported.includes(name)) {
    return `fknip: the package with the program for ${process.platform} ${process.arch} is missing. It is an optional
dependency of fast-knip: install again without --omit=optional, and with a lockfile that has it.`;
  }
  return `fknip: there is no program for ${process.platform} ${process.arch} yet.
Available: ${supported.filter(p => !p.endsWith("-musl")).map(p => p.slice("fknip-".length)).join(", ")}.
It can be built from source: https://github.com/Salnika/fknip#build-from-source`;
}

const program = findProgram();
if (program === undefined) {
  console.error(explainMissing());
  process.exit(2);
}

const args = process.argv.slice(2);
// Node 22.15 and later can become the program, so that signals reach it and nothing waits for it.
if (typeof process.execve === "function") {
  process.execve(program, [program, ...args], process.env);
}

const run = require("node:child_process").spawnSync(program, args, { stdio: "inherit" });
if (run.error) {
  console.error(`fknip: cannot start ${program}: ${run.error.message}`);
  process.exit(2);
}
if (run.signal) process.kill(process.pid, run.signal);
process.exitCode = run.status ?? 2;
