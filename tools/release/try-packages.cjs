#!/usr/bin/env node
// Installs the npm packages in a new project, as a user would, and runs `fknip` there.
//
//   node tools/release/try-packages.cjs [--packages build/npm]
//
// Needs npm and nothing else, so that it also runs in a bare container.
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");
const { VERSION, PACKAGE } = require("./version.cjs");

const given = process.argv.indexOf("--packages");
const packages = path.resolve(given < 0 ? path.join(__dirname, "../../build/npm") : process.argv[given + 1]);
const { optionalDependencies } = require(path.join(packages, PACKAGE, "package.json"));

const project = fs.mkdtempSync(path.join(os.tmpdir(), "fknip-try-"));
try {
  const write = (file, text) => fs.writeFileSync(path.join(project, file), text);
  const pack = name => {
    execFileSync("npm", ["pack", "--silent", "--pack-destination", project], { cwd: path.join(packages, name), stdio: "ignore" });
    return `file:${name}-${VERSION}.tgz`;
  };
  // The programs are optional dependencies here as well: npm takes those made for this system.
  // `--offline` keeps it from looking for the others in the registry.
  const programs = Object.fromEntries(Object.keys(optionalDependencies).map(name => [name, pack(name)]));
  write("package.json", JSON.stringify({ name: "demo", dependencies: { [PACKAGE]: pack(PACKAGE) }, optionalDependencies: programs }));
  execFileSync("npm", ["install", "--offline", "--no-audit", "--no-fund"], { cwd: project, stdio: ["ignore", "ignore", "inherit"] });
  const installed = Object.keys(programs).filter(name => fs.existsSync(path.join(project, "node_modules", name)));

  // Now what a user has: `fast-knip` alone in the manifest. Lodash is there to be reported.
  const devDependencies = { [PACKAGE]: VERSION };
  write("package.json", JSON.stringify({ name: "demo", main: "index.js", dependencies: { lodash: "4" }, devDependencies }));
  write("index.js", 'require("./used").a;\n');
  write("used.js", "exports.a = 1;\nexports.b = 2;\n");
  write("old.js", "exports.c = 3;\n");

  const fknip = (...args) => {
    const env = { ...process.env, NO_COLOR: "1" };
    const run = spawnSync(path.join(project, "node_modules/.bin/fknip"), args, { cwd: project, env, encoding: "utf8" });
    if (run.error) throw run.error;
    return run;
  };
  const version = fknip("--version");
  assert.strictEqual(version.stdout.trim(), VERSION, version.stderr);

  const report = fknip();
  assert.strictEqual(report.stderr, "");
  assert.match(report.stdout, /^Unused files \(1\)\nold\.js\nUnused dependencies \(1\)\nlodash /);
  assert.doesNotMatch(report.stdout, /knip/);
  assert.strictEqual(report.status, 1);

  assert.strictEqual(fknip("--include", "duplicates").status, 0);
  console.log(`${PACKAGE} ${VERSION} runs with Node ${process.version}; npm installed ${installed.join(" and ")}`);
} finally {
  fs.rmSync(project, { recursive: true, force: true });
}
