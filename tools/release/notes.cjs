#!/usr/bin/env node
// Prints the section of CHANGELOG.md about the current version, for the GitHub release.
const fs = require("node:fs");
const path = require("node:path");
const { VERSION } = require("./version.cjs");

const changelog = fs.readFileSync(path.resolve(__dirname, "../../CHANGELOG.md"), "utf8");
const section = changelog.split(/^## /m).find(part => part.split(/\s/, 1)[0] === VERSION);
if (section === undefined) {
  console.error(`CHANGELOG.md has no section for ${VERSION}`);
  process.exit(1);
}
console.log(section.slice(section.indexOf("\n")).trim());
