#!/usr/bin/env node
// The version of fknip, read from the constant the program prints with `--version`.
//
//   node tools/release/version.cjs            prints it
//   node tools/release/version.cjs v0.1.0     fails unless this tag is the one of the version
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "../..");
const read = file => fs.readFileSync(path.join(ROOT, file), "utf8");

const VERSION = /^pub const VERSION: str = "([^"]+)"$/m.exec(read("pkg/config/help.blood"))[1];

/** The npm package people install. npm refuses `fknip` and `f-knip`, as too similar to `knip`. */
const PACKAGE = "fast-knip";

module.exports = { VERSION, PACKAGE };

if (require.main === module) {
  const tag = process.argv[2];
  const manifest = /version: "([^"]+)"/.exec(read("apps/fknip/package.blood"))[1];
  const problems = [];
  if (manifest !== VERSION) problems.push(`apps/fknip/package.blood says ${manifest}`);
  if (tag !== undefined && tag !== `v${VERSION}`) problems.push(`the tag is ${tag}`);
  if (!read("CHANGELOG.md").includes(`\n## ${VERSION}`)) problems.push("CHANGELOG.md has no section for it");
  if (problems.length > 0) {
    console.error(`pkg/config/help.blood says version ${VERSION}, but ${problems.join(" and ")}`);
    process.exit(1);
  }
  console.log(VERSION);
}
