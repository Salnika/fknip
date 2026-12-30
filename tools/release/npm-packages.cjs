#!/usr/bin/env node
// Writes the npm packages, ready to publish: `fast-knip`, which only starts the program, and one
// package per system with the program itself.
//
//   node tools/release/npm-packages.cjs [--programs build/release] [--out build/npm]
//                                       [--only linux-x64[,linux-arm64...]]
//
// The programs are in `<programs>`, under the names of their packages. `--only` makes the packages
// for some systems, to try them there; `fast-knip` then depends on those only.
const fs = require("node:fs");
const path = require("node:path");
const { VERSION, PACKAGE } = require("./version.cjs");

const ROOT = path.resolve(__dirname, "../..");

/**
 * The packages with a program. `os` and `cpu` are named as Node does (`process.platform`,
 * `process.arch`). The `-musl` programs run on every Linux, so nothing keeps them from being
 * installed: `npm/fknip.js` uses them where the faster one, made for glibc, does not start.
 */
const PROGRAMS = [
  { name: "fknip-linux-x64", os: "linux", cpu: "x64", libc: "glibc" },
  { name: "fknip-linux-x64-musl", os: "linux", cpu: "x64" },
  { name: "fknip-linux-arm64", os: "linux", cpu: "arm64", libc: "glibc" },
  { name: "fknip-linux-arm64-musl", os: "linux", cpu: "arm64" },
  { name: "fknip-darwin-arm64", os: "darwin", cpu: "arm64" },
];

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i < 0 ? fallback : args[i + 1];
};
const programs = path.resolve(opt("--programs", path.join(ROOT, "build/release")));
const out = path.resolve(opt("--out", path.join(ROOT, "build/npm")));
const only = opt("--only")?.split(",");

const wanted = PROGRAMS.filter(p => only === undefined || only.includes(`${p.os}-${p.cpu}`));
if (wanted.length === 0) {
  console.error(`no such system: ${only}`);
  process.exit(2);
}

const shared = {
  version: VERSION,
  license: "MIT",
  homepage: "https://github.com/Salnika/fknip#readme",
  bugs: "https://github.com/Salnika/fknip/issues",
  repository: { type: "git", url: "git+https://github.com/Salnika/fknip.git" },
};

/** Writes the package `name`: its manifest, the licences and `files` (name to source and mode). */
function writePackage(name, manifest, files) {
  const dir = path.join(out, name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "package.json"), `${JSON.stringify({ name, ...manifest }, null, 2)}\n`);
  const licences = { LICENSE: { from: "LICENSE" }, "THIRD_PARTY.md": { from: "THIRD_PARTY.md" } };
  for (const [file, { from, mode }] of Object.entries({ ...licences, ...files })) {
    fs.copyFileSync(path.resolve(ROOT, from), path.join(dir, file));
    fs.chmodSync(path.join(dir, file), mode ?? 0o644);
  }
  console.log(path.relative(process.cwd(), dir));
}

const optionalDependencies = {};
for (const { name, os, cpu, libc } of wanted) {
  const program = path.join(programs, name);
  if (!fs.existsSync(program)) {
    console.error(`missing ${program}`);
    process.exit(2);
  }
  optionalDependencies[name] = VERSION;
  writePackage(
    name,
    {
      description: `The program of fknip for ${name.slice("fknip-".length)}. Install ${PACKAGE} instead.`,
      ...shared,
      os: [os],
      cpu: [cpu],
      ...(libc && { libc: [libc] }),
      files: ["fknip", "THIRD_PARTY.md", "BLOOD_NOTICES.md"],
      // Yarn keeps packages zipped, and a program cannot start from there.
      preferUnplugged: true,
    },
    { fknip: { from: program, mode: 0o755 }, "BLOOD_NOTICES.md": { from: "npm/BLOOD_NOTICES.md" } },
  );
}

writePackage(
  PACKAGE,
  {
    description: "Find unused files, exports and dependencies: the results of knip, much faster, in a native binary",
    ...shared,
    keywords: ["knip", "unused", "dead-code", "exports", "dependencies", "typescript", "javascript", "monorepo", "cli"],
    bin: { fknip: "fknip.js" },
    files: ["fknip.js", "THIRD_PARTY.md"],
    engines: { node: ">=18" },
    optionalDependencies,
  },
  { "fknip.js": { from: "npm/fknip.js", mode: 0o755 }, "README.md": { from: "npm/README.md" } },
);
