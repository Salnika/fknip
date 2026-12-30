#!/usr/bin/env node
// Prepares the real projects of the benchmark (projects.json: those of knip's own CI, each at
// a fixed commit): clones them, installs their dependencies and records what knip prints.
//
//   node tools/bench/prepare.cjs mocha slonik        # some of them
//   node tools/bench/prepare.cjs --all               # all of them: 12 GB
//
// They go to `real/` in the reference directory (tools/reference.cjs), or to $REAL_DIR. A
// project that is already there is not cloned or installed again. Dependencies are installed
// with their scripts disabled and no script of a project is run, but knip itself executes the
// configuration files of the projects. Needs npm, pnpm and yarn (`corepack enable`).
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const reference = require("../reference.cjs");

const REAL = process.env.REAL_DIR ? path.resolve(process.env.REAL_DIR) : reference.REAL;
const projects = JSON.parse(fs.readFileSync(path.join(__dirname, "projects.json"), "utf8"));

const run = (command, args, cwd, env = {}) => {
  console.log(`  ${command} ${args.join(" ")}`);
  const done = spawnSync(command, args, { cwd, stdio: ["ignore", "inherit", "inherit"], env: { ...process.env, ...env } });
  if (done.status !== 0) throw new Error(`${command} ended with status ${done.status}`);
};

const clone = (project, dir) => {
  fs.mkdirSync(dir, { recursive: true });
  run("git", ["init", "-q"], dir);
  run("git", ["remote", "add", "origin", `https://github.com/${project.repo}.git`], dir);
  if (project.dir) run("git", ["sparse-checkout", "set", project.dir], dir);
  run("git", ["fetch", "-q", "--depth", "1", "--filter=blob:none", "origin", project.commit], dir);
  run("git", ["checkout", "-q", "FETCH_HEAD"], dir);
};

const install = (project, dir) => {
  const inDir = path.join(dir, project.dir ?? ".");
  if (project.install === "pnpm") {
    const env = { CI: "1", PNPM_CONFIG_BLOCK_EXOTIC_SUBDEPS: "false", PNPM_CONFIG_MINIMUM_RELEASE_AGE: "0", PNPM_CONFIG_TRUST_POLICY: "off", PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN: "false" };
    run("pnpm", ["install", "--ignore-scripts", "--no-frozen-lockfile"], inDir, env);
  } else if (project.install === "yarn") {
    for (const at of [".", ...(project.also ?? [])]) run("yarn", ["install", "--mode=skip-build"], path.join(inDir, at));
  } else {
    for (const at of [".", ...(project.also ?? [])]) run("npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund"], path.join(inDir, at));
  }
};

/** Runs knip as tools/bench/real.sh runs fknip, and keeps what it needs to compare. */
const record = (project, name, flags) => {
  const out = path.join(REAL, `${name}.baseline`);
  fs.mkdirSync(out, { recursive: true });
  const cwd = path.join(REAL, project.name, project.dir ?? ".");
  const env = { ...process.env, CI: "1", NO_COLOR: "1" };
  const args = [reference.KNIP_BIN, ...flags.split(" ").filter(Boolean), "--reporter", "json", "--no-exit-code"];
  const times = [];
  for (let i = 0; i < 3; i++) {
    const start = process.hrtime.bigint();
    const done = spawnSync(process.execPath, args, { cwd, env, encoding: "utf8", maxBuffer: 1 << 30 });
    times.push((Number(process.hrtime.bigint() - start) / 1e9).toFixed(2));
    fs.writeFileSync(path.join(out, "json.out"), done.stdout);
    if (done.status !== 0) console.log(`  ${name}: knip ends with status ${done.status}`);
  }
  const files = spawnSync("git", ["ls-files"], { cwd, encoding: "utf8", maxBuffer: 1 << 28 }).stdout.split("\n").filter(f => /\.[cm]?[jt]sx?$/.test(f));
  fs.writeFileSync(path.join(out, "command.txt"), `clone=${project.name}\ncwd=${project.dir ?? "."}\nflags=${flags}\nenv=CI=1 NO_COLOR=1\n`);
  fs.writeFileSync(path.join(out, "files.txt"), `files=${files.length}\n`);
  fs.writeFileSync(path.join(out, "time.txt"), `# wall seconds of knip\n${times.join("\n")}\n`);
};

const asked = process.argv.slice(2);
const chosen = asked.includes("--all") ? projects : projects.filter(p => asked.includes(p.name));
if (chosen.length === 0) {
  console.error(`usage: node tools/bench/prepare.cjs --all | NAME...\nprojects: ${projects.map(p => p.name).join(" ")}`);
  process.exit(2);
}
let failed = false;
for (const project of chosen) {
  console.log(project.name);
  const dir = path.join(REAL, project.name);
  try {
    if (!fs.existsSync(dir)) {
      clone(project, dir);
      install(project, dir);
    }
    for (const [name, flags] of Object.entries(project.runs)) record(project, name, flags);
  } catch (error) {
    failed = true;
    console.error(`${project.name}: ${error.message}. Remove ${dir} to start again.`);
  }
}
process.exit(failed ? 1 : 0);
