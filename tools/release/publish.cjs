#!/usr/bin/env node
// Publishes the npm packages of build/npm. The packages with the programs go first, so that
// `fast-knip` never names one that is not there. A package whose version is already published is
// left alone: a release that stopped halfway can be started again. On GitHub Actions the packages
// also carry a proof of where they were built.
//
//   node tools/release/publish.cjs [--dry-run]
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");
const { VERSION, PACKAGE } = require("./version.cjs");

const PACKAGES = path.resolve(__dirname, "../../build/npm");
const isDryRun = process.argv.includes("--dry-run");

const { optionalDependencies } = require(path.join(PACKAGES, PACKAGE, "package.json"));

/** True when the registry has this version. A failure other than "not found" stops the release. */
function isPublished(name) {
  const run = spawnSync("npm", ["view", `${name}@${VERSION}`, "version", "--json"], { encoding: "utf8" });
  if (run.status === 0) return run.stdout.trim() !== "";
  if (/E404/.test(run.stdout + run.stderr)) return false;
  throw new Error(`npm view ${name}: ${run.stderr}`);
}

for (const name of [...Object.keys(optionalDependencies), PACKAGE]) {
  if (isPublished(name)) {
    console.log(`${name}@${VERSION} is already published`);
    continue;
  }
  const args = ["publish", "--access", "public"];
  if (isDryRun) args.push("--dry-run");
  else if (process.env.GITHUB_ACTIONS) args.push("--provenance");
  execFileSync("npm", args, { cwd: path.join(PACKAGES, name), stdio: "inherit" });
}
