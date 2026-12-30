#!/usr/bin/env node
// Dev tool: compares what `fknip.report` does after the analysis (suppressions, `--fix`,
// `--format`, the report, the exit status) with the real knip, on copies of knip's fixtures.
//
// A scenario is a fixture, files to add to it, and a list of knip command lines to run one
// after the other. For every step three copies of the project are used:
//   A  the real knip runs with the step's flags;
//   C  the instrumented knip (tools/probe) runs with the same flags, but with the
//      suppressions flags replaced by `--no-suppressions`: its events (`options`,
//      `workspaces`, `build`, `report`) are the analysis fknip-report starts from;
//   B  `build/fknip-report cli` runs on those events (paths rewritten from C to B) with the
//      step's suppressions flags.
// After the step, A and B must hold the same files with the same bytes, and the two runs
// must have printed the same standard output and error and ended with the same status.
//
//   tools/iso.sh build apps/fknip-report -o build/fknip-report
//   node tools/layers/report/fix-diff.cjs                  # the scenarios of knip's own tests
//   node tools/layers/report/fix-diff.cjs --all-fixtures   # also `--fix` on every fixture directory
//   node tools/layers/report/fix-diff.cjs --only SUBSTR --show 3 --keep
//   node tools/layers/report/fix-diff.cjs --tool           # B runs the whole tool, build/fknip
//
// Options:
//   --tool            compare the whole tool (--bin, or build/fknip) instead of the reporting
//                     layer: B runs with the flags of the step, and C is not needed
//   --only SUBSTR     scenarios whose name contains SUBSTR
//   --show N          print N differences in full (default 5)
//   --jobs N          scenarios run at once (default 6)
//   --keep            keep the copies (in --work DIR) for a look
//   --work DIR        where the copies go (default: a new directory in the temp directory)
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const reference = require("../../reference.cjs");

const ROOT = path.join(__dirname, "../../..");
const REF = reference.REF;
const KNIP_PACKAGE = path.join(REF, "knip-src/packages/knip");
const KNIP = path.join(REF, "knip-bin/node_modules/knip/bin/knip.js");
const PROBE = path.join(REF, "knip-bin/node_modules/knip-probe/bin/knip.js");

const args = process.argv.slice(2);
const value = name => {
  const at = args.indexOf(name);
  return at < 0 ? undefined : args[at + 1];
};
const isTool = args.includes("--tool");
const bin = value("--bin") || path.join(ROOT, isTool ? "build/fknip" : "build/fknip-report");
const only = value("--only") || "";
const show = Number(value("--show") ?? 5);
const jobs = Number(value("--jobs") ?? 6);
const keep = args.includes("--keep");
const work = fs.realpathSync(value("--work") ? (fs.mkdirSync(value("--work"), { recursive: true }), value("--work")) : fs.mkdtempSync(path.join(os.tmpdir(), "fknip-report-fix-")));

// --- scenarios

const SUPPRESSIONS = ".knip-suppressions.json";
const writeSuppressions = (suppressions, file = SUPPRESSIONS) => dir =>
  fs.writeFileSync(path.join(dir, file), JSON.stringify({ version: 1, suppressions }, null, 2));
const writeText = (file, text) => dir => fs.writeFileSync(path.join(dir, file), text);
const append = (file, text) => dir => fs.appendFileSync(path.join(dir, file), text);

const stale = {
  "module.ts": { exports: { unusedExport: {}, anotherUnused: {}, ghostThatNoLongerExists: {} } },
  "package.json": { dependencies: { "unused-pkg": {}, "used-pkg": {} } },
  "unused.ts": { files: { "unused.ts": {} } },
};

// A stand-in for a formatter or a package manager: it notes how it was called in
// `format.log` of the working directory and marks the files it was given.
const FAKE_PROGRAM = `#!/bin/sh
{
  printf '%s' "$(basename "$0")"
  for a in "$@"; do printf ' %s' "\${a#"$PWD"/}"; done
  printf '\\n'
} >> "$PWD/format.log"
for a in "$@"; do
  if [ -f "$a" ]; then printf '// formatted by %s\\n' "$(basename "$0")" >> "$a"; fi
done
`;
const fakeBin = name => dir => {
  const binDir = path.join(dir, "node_modules/.bin");
  fs.mkdirSync(binDir, { recursive: true });
  fs.writeFileSync(path.join(binDir, name), FAKE_PROGRAM, { mode: 0o755 });
};
const FAKE_PATH = path.join(work, "fake-path");
fs.mkdirSync(FAKE_PATH, { recursive: true });
for (const name of ["deno", "npx", "pnpm", "yarn", "bun", "rush-pnpm", "vlt", "aube", "nub", "upm"]) fs.writeFileSync(path.join(FAKE_PATH, name), FAKE_PROGRAM, { mode: 0o755 });
const patchManifest = change => dir => {
  const file = path.join(dir, "package.json");
  const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
  change(manifest);
  fs.writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`);
};
const all = (...steps) => dir => {
  for (const step of steps) step(dir);
};

const FIX = ["--fix", "--tags=-lintignore"];
const scenarios = [
  // test/fix/*.test.ts
  { name: "fix", fixture: "fix", steps: [FIX] },
  { name: "fix types", fixture: "fix", steps: [["--fix", "--fix-type", "types", "--tags=-lintignore"]] },
  { name: "fix exports", fixture: "fix", steps: [["--fix-type", "exports", "--tags=-lintignore"]] },
  { name: "fix dependencies", fixture: "fix", steps: [["--fix-type", "dependencies"]] },
  { name: "fix json reporter", fixture: "fix", steps: [[...FIX, "--reporter", "json"]] },
  { name: "fix twice", fixture: "fix", steps: [FIX, FIX] },
  { name: "fix allow-remove-files", fixture: "fix", steps: [[...FIX, "--allow-remove-files"]] },
  { name: "fix files only", fixture: "fix", steps: [["--allow-remove-files", "--fix-type", "files"]] },
  { name: "fix exclude dependencies", fixture: "fix", steps: [["--fix", "--exclude", "dependencies"]] },
  { name: "fix import attributes", fixture: "fix-import-attributes", steps: [["--fix"]] },
  { name: "fix members", fixture: "fix-members", steps: [["--fix"]] },
  { name: "fix members remove files", fixture: "fix-members", steps: [["--fix", "--allow-remove-files"]] },
  { name: "fix workspaces", fixture: "fix-workspaces", steps: [FIX] },
  { name: "fix workspaces types", fixture: "fix-workspaces", steps: [["--fix", "--fix-type", "types", "--tags=-lintignore"]] },
  { name: "fix workspaces one workspace", fixture: "fix-workspaces", steps: [[...FIX, "--workspace", "packages/lib"]] },
  { name: "fix catalog json root", fixture: "dependencies/catalog-named-package-json-root", steps: [["--fix"]] },
  { name: "fix catalog json", fixture: "dependencies/catalog-named-package-json", steps: [["--fix"]] },
  { name: "fix catalog yaml grouped", fixture: "dependencies/catalog-pnpm-grouped", steps: [["--fix", "--fix-type", "catalog"]] },
  { name: "fix catalog yaml grouped unused", fixture: "dependencies/catalog-pnpm-grouped-unused", steps: [["--fix", "--fix-type", "catalog"], []] },
  { name: "fix catalog yaml named", fixture: "dependencies/catalog-named", steps: [["--fix"]] },
  { name: "fix catalog yaml named empty", fixture: "dependencies/catalog-named-empty", steps: [["--fix"]] },
  { name: "fix catalog yarn", fixture: "dependencies/catalog-yarn", steps: [["--fix"]] },
  { name: "fix catalog pnpm", fixture: "dependencies/catalog-pnpm", steps: [["--fix"]] },
  { name: "fix catalog include split", fixture: "dependencies/catalog-pnpm-include-split", steps: [["--fix", "--fix-type", "catalog"]] },
  { name: "fix strict dependencies", fixture: "dependencies/strict-type-fix", steps: [["--strict", "--fix"], ["--strict"]] },
  // package.json layouts
  { name: "fix manifest tabs", fixture: "fix", setup: dir => fs.writeFileSync(path.join(dir, "package.json"), `${JSON.stringify(JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")), null, "\t")}\n`), steps: [["--fix"]] },
  { name: "fix manifest crlf", fixture: "fix", setup: dir => fs.writeFileSync(path.join(dir, "package.json"), `${JSON.stringify(JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")), null, 4)}\n`.replaceAll("\n", "\r\n")), steps: [["--fix"]] },
  { name: "fix manifest one line", fixture: "fix", setup: dir => fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify(JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")))), steps: [["--fix"]] },
  { name: "fix manifest bom", fixture: "fix", setup: dir => fs.writeFileSync(path.join(dir, "package.json"), `\uFEFF${fs.readFileSync(path.join(dir, "package.json"), "utf8")}`), steps: [["--fix"]] },
  { name: "fix source crlf", fixture: "fix", setup: dir => { for (const f of ["mod.ts", "reexported.ts", "reexports.mjs", "access.js"]) fs.writeFileSync(path.join(dir, f), fs.readFileSync(path.join(dir, f), "utf8").replaceAll("\n", "\r\n")); }, steps: [FIX] },
  { name: "fix source non-ascii", fixture: "fix", setup: dir => { for (const f of ["mod.ts", "reexported.ts", "reexports.mjs", "access.js"]) fs.writeFileSync(path.join(dir, f), `// «é» 名前 🎉 before\n${fs.readFileSync(path.join(dir, f), "utf8").replaceAll(";", "; /* é🎉 */")}`); }, steps: [FIX] },
  // test/fix/format.test.ts, with stand-in formatters
  { name: "format prettier", fixture: "fix", setup: all(writeText(".prettierrc", "{}\n"), fakeBin("prettier")), steps: [[...FIX, "--format"]] },
  { name: "format prettier types", fixture: "fix", setup: all(writeText("prettier.config.mjs", "export default {};\n"), fakeBin("prettier")), steps: [["--fix", "--format", "--fix-type", "types", "--tags=-lintignore"]] },
  { name: "format biome", fixture: "fix", setup: all(writeText("biome.json", "{}\n"), fakeBin("biome")), steps: [[...FIX, "--format"]] },
  { name: "format biome via npx", fixture: "fix", setup: writeText("biome.jsonc", "{}\n"), steps: [[...FIX, "--format"]] },
  { name: "format dprint", fixture: "fix", setup: all(dir => fs.mkdirSync(path.join(dir, ".config")), writeText(".config/dprint.json", "{}\n"), fakeBin("dprint")), steps: [[...FIX, "--format"]] },
  { name: "format dprint via pnpm", fixture: "fix", setup: all(writeText("dprint.json", "{}\n"), writeText("pnpm-lock.yaml", "")), steps: [[...FIX, "--format"]] },
  { name: "format oxfmt via yarn", fixture: "fix", setup: all(writeText(".oxfmtrc.json", "{}\n"), writeText("yarn.lock", "")), steps: [[...FIX, "--format"]] },
  { name: "format oxfmt via yarn berry", fixture: "fix", setup: all(writeText(".oxfmtrc.json", "{}\n"), writeText("yarn.lock", ""), patchManifest(m => { m.packageManager = "yarn@4.1.0"; })), steps: [[...FIX, "--format"]] },
  { name: "format oxfmt via bun", fixture: "fix", setup: all(writeText("oxfmt.config.ts", "export default {};\n"), writeText("bun.lock", "")), steps: [[...FIX, "--format"]] },
  { name: "format deno", fixture: "fix", setup: writeText("deno.json", "{}\n"), steps: [[...FIX, "--format"]] },
  { name: "format by format script", fixture: "fix", setup: all(patchManifest(m => { m.scripts = { lint: "prettier --check .", format: "biome format --write ." }; }), fakeBin("biome"), fakeBin("prettier")), steps: [[...FIX, "--format"]] },
  { name: "format by script", fixture: "fix", setup: all(patchManifest(m => { m.scripts = { lint: "eslint . && dprint" }; }), fakeBin("dprint")), steps: [[...FIX, "--format"]] },
  { name: "format by package key", fixture: "fix", setup: all(patchManifest(m => { m.prettier = { semi: false }; }), fakeBin("prettier")), steps: [[...FIX, "--format"]] },
  { name: "format via pnpm 6 field", fixture: "fix", setup: all(writeText("biome.json", "{}\n"), patchManifest(m => { m.packageManager = "pnpm@6.32.0"; })), steps: [[...FIX, "--format"]] },
  { name: "format via devEngines", fixture: "fix", setup: all(writeText("biome.json", "{}\n"), patchManifest(m => { m.devEngines = { packageManager: { name: "yarn", version: "^1.22.0" } }; })), steps: [[...FIX, "--format"]] },
  { name: "format without formatter", fixture: "fix", steps: [[...FIX, "--format"]] },
  { name: "format catalog yaml", fixture: "dependencies/catalog-named", setup: all(writeText(".prettierrc.yaml", "{}\n"), fakeBin("prettier")), steps: [["--fix", "--format"]] },
  // test/cli/cli-suppressions.test.ts
  { name: "suppressions modes", fixture: "suppressions", steps: [
    ["--strict", "--suppress-all"],
    ["--strict", "--check-suppressions"],
    { pre: writeSuppressions({ "deleted.ts": { files: { "deleted.ts": {} } } }, ".knip-suppressions.production.json"), args: ["--production", "--check-suppressions"] },
    ["--production", "--prune-suppressions"],
    ["--production", "--suppress-all"],
    ["--production", "--check-suppressions"],
    ["--check-suppressions"],
  ] },
  ...[[], ["--production"], ["--strict"]].map(mode => ({ name: `suppressions location ${mode.join("")}`, fixture: "re-exports/aliased-ns", steps: [
    [...mode, "--suppressions-location", "shared.json", "--suppress-all"],
    [...mode, "--suppressions-location", "shared.json", "--check-suppressions"],
  ] })),
  { name: "suppressions dot location", fixture: "re-exports/aliased-ns", steps: [
    ["--suppressions-location", "./custom.json", "--suppress-all"],
    ["--suppressions-location", "./custom.json", "--check-suppressions"],
    ["--suppressions-location", "./custom.json", "--prune-suppressions"],
  ] },
  { name: "suppressions unresolved plugin files", fixture: "plugins/jest", steps: [
    ["--include", "unresolved", "--suppressions-location", "node_modules/baseline.json", "--suppress-all"],
    ["--include", "unresolved", "--suppressions-location", "node_modules/baseline.json", "--check-suppressions"],
    ["--include", "unresolved", "--suppressions-location", "node_modules/baseline.json", "--suppress-all"],
  ] },
  { name: "suppressions config load error", fixture: "plugin-config/load-error-only", setup: writeSuppressions({ "old.ts": { files: { "old.ts": {} } } }), steps: [["--no-exit-code", "--suppress-all"], ["--no-exit-code", "--prune-suppressions"]] },
  ...[["truncated", '{"version":', "--check-suppressions"], ["empty", "", "--suppress-all"], ["conflict", "{\n<<<<<<< HEAD\n=======\n>>>>>>> topic\n}", "--prune-suppressions"]].map(([label, contents, flag]) => ({
    name: `suppressions bad input ${label}`, fixture: "suppressions", setup: writeText("custom.json", contents), steps: [[flag, "--suppressions-location", "./custom.json", "--no-exit-code"]],
  })),
  ...[["{}", "--check-suppressions"], ['{"lib.js":{"no-unused":{"count":2}}}', "--suppress-all"], ["null", "--prune-suppressions"], ["[]", "--check-suppressions"], ['{"version":1}', "--check-suppressions"], ['{"version":1,"suppressions":null}', "--prune-suppressions"], ['{"version":1,"suppressions":[]}', "--suppress-all"], ['{"version":"1","suppressions":{}}', "--check-suppressions"]].map(([contents, flag], i) => ({
    name: `suppressions invalid ${i}`, fixture: "suppressions", setup: writeText("custom.json", contents), steps: [[flag, "--suppressions-location", "./custom.json"]],
  })),
  { name: "suppressions unsupported version", fixture: "suppressions", setup: writeText(SUPPRESSIONS, '{"version":2,"suppressions":{}}'), steps: [["--suppress-all"]] },
  { name: "suppressions check stale", fixture: "suppressions", setup: writeSuppressions({ "module.ts": { exports: { unusedExport: {}, ghostThatNoLongerExists: {} } } }), steps: [["--check-suppressions"]] },
  { name: "suppressions check up to date", fixture: "suppressions", steps: [["--check-suppressions"], []] },
  { name: "suppressions regular run", fixture: "suppressions", setup: writeSuppressions(stale), steps: [[], ["--reporter", "json"], ["--no-suppressions"], ["--reporter", "compact", "--reporter", "markdown"]] },
  { name: "suppressions prune", fixture: "suppressions", setup: writeSuppressions(stale), steps: [["--prune-suppressions"], ["--prune-suppressions"]] },
  { name: "suppressions prune up to date", fixture: "suppressions", steps: [["--prune-suppressions"]] },
  { name: "suppressions prune empty file entry", fixture: "suppressions", setup: writeSuppressions({ "package.json": {} }), steps: [["--prune-suppressions"]] },
  ...["ignore/patterns-monorepo", "ignore/dependencies-binaries"].map(fixture => ({ name: `suppressions repeated ${fixture}`, fixture, steps: [["--suppress-all", "--include", "dependencies,unlisted"], ["--suppress-all", "--include", "dependencies,unlisted"]] })),
  { name: "suppressions workspace scope", fixture: "suppressions-workspaces", setup: writeSuppressions({ "workspace-a/module.ts": { exports: { unusedA: {} } }, "workspace-b/module.ts": { exports: { unusedB: {} } } }), steps: [["--prune-suppressions", "-W", "workspace-a"], ["--reporter", "json"]] },
  { name: "suppressions workspace scope prunes", fixture: "suppressions-workspaces", setup: writeSuppressions({ "workspace-a/module.ts": { exports: { unusedA: {}, ghostThatNoLongerExists: {} } }, "workspace-b/module.ts": { exports: { unusedB: {} } } }), steps: [["--prune-suppressions", "-W", "workspace-a"]] },
  { name: "suppressions issue type scope", fixture: "suppressions", steps: [["--prune-suppressions", "--exports"]] },
  { name: "suppressions issue type scope prunes", fixture: "suppressions", setup: writeSuppressions(stale), steps: [["--prune-suppressions", "--exports"]] },
  { name: "suppressions config scope", fixture: "suppressions-configs", setup: writeSuppressions({ "client/renderer.ts": { exports: { unusedRenderHook: {} } }, "server/listener.ts": { exports: { unusedListenHook: {} } } }), steps: [["--prune-suppressions", "-c", "knip.client.json"]] },
  { name: "suppressions config scope prunes", fixture: "suppressions-configs", setup: writeSuppressions({ "client/renderer.ts": { exports: { unusedRenderHook: {}, ghostThatNoLongerExists: {} } }, "server/listener.ts": { exports: { unusedListenHook: {} } } }), steps: [["--prune-suppressions", "-c", "knip.client.json"], ["-c", "knip.server.json", "--suppress-all"], ["-c", "knip.server.json"]] },
  { name: "suppressions prune deleted file", fixture: "suppressions", setup: writeSuppressions({ ...stale, "deleted-file.ts": { exports: { gone: {} } } }), steps: [["--prune-suppressions"]] },
  { name: "suppressions prune dependencies", fixture: "suppressions", setup: writeSuppressions({ "module.ts": { exports: { unusedExport: {}, anotherUnused: {} } }, "package.json": { dependencies: { "unused-pkg": {}, "used-pkg": {}, "never-listed-pkg": {} } }, "unused.ts": { files: { "unused.ts": {} } } }), steps: [["--prune-suppressions"]] },
  { name: "suppressions converge", fixture: "suppressions", setup: writeSuppressions({ "module.ts": { exports: { unusedExport: {}, ghostFromTheirBranch: {} } }, "package.json": { dependencies: { "unused-pkg": {}, "used-pkg": {} } }, "unused.ts": { files: { "unused.ts": {} } } }), steps: [["--suppress-all"], []] },
  { name: "suppressions metadata", fixture: "suppressions", setup: writeSuppressions({ "module.ts": { exports: { unusedExport: { until: "2099-12-31", "nested": { a: [1, 2.5, "x\u00e9\n"], b: null } } } } }), steps: [["--suppress-all"], ["--prune-suppressions"]] },
  { name: "suppressions proto names", fixture: "re-exports/aliased-ns", steps: [["--suppress-all"], { pre: append("2-second.ts", "export const __proto__ = 3;\nexport const constructor = 4;\n"), args: ["--suppress-all"] }, ["--check-suppressions"]] },
  { name: "suppressions catalog", fixture: "dependencies/catalog-pnpm", steps: [["--include", "catalog", "--suppress-all"], { pre: append("pnpm-workspace.yaml", "\ncatalogs:\n  legacy:\n    lodash: ^3.10.1\n"), args: ["--include", "catalog", "--check-suppressions"] }, ["--include", "catalog", "--suppress-all"], ["--include", "catalog", "--check-suppressions"]] },
  { name: "suppressions catalog references", fixture: "dependencies/catalog-references", steps: [["--include", "catalogReferences", "--suppress-all"], { pre: append("pnpm-workspace.yaml", "  missing@^2: 'catalog:next'\n"), args: ["--include", "catalogReferences", "--check-suppressions"] }, ["--include", "catalogReferences", "--suppress-all"], ["--include", "catalogReferences", "--check-suppressions"]] },
  { name: "suppressions scope flags", fixture: "suppressions", setup: writeSuppressions({}), steps: [["--suppress-all", "--exports"]] },
  // test/cli/cli-suppressions-reporting.test.ts
  { name: "suppressions reporting json check", fixture: "suppressions", steps: [["--reporter", "json", "--check-suppressions"]] },
  { name: "suppressions reporting json", fixture: "suppressions", steps: [["--reporter", "json"]] },
  { name: "suppressions reporting workspaces", fixture: "suppressions-workspaces", steps: [["--reporter", "json"], ["--suppress-all"], ["--reporter", "json"]] },
  { name: "suppressions reporting default", fixture: "suppressions", steps: [[]] },
  { name: "suppressions reporting output file", fixture: "suppressions", steps: [["--output-file", "report.txt"]] },
  // suppressions and fixes together
  { name: "suppressions then fix", fixture: "suppressions", steps: [["--fix"], ["--suppress-all"], ["--fix", "--allow-remove-files"]] },
  { name: "suppress all then fix", fixture: "fix", steps: [["--suppress-all", "--tags=-lintignore"], FIX, ["--no-suppressions", ...FIX]] },
  { name: "max issues and no exit code", fixture: "suppressions", setup: writeSuppressions({}), steps: [["--max-issues", "2"], ["--max-issues", "20"], ["--no-exit-code"], ["--treat-config-hints-as-errors"]] },
];

if (args.includes("--all-fixtures")) {
  // `--fix` on every fixture directory: a wide net for the removal of exports.
  const fixtures = path.join(KNIP_PACKAGE, "fixtures");
  const visit = (rel, depth) => {
    const dir = path.join(fixtures, rel);
    if (fs.existsSync(path.join(dir, "package.json"))) {
      scenarios.push({ name: `all ${rel}`, fixture: rel, steps: [["--fix", "--allow-remove-files"]] });
      return;
    }
    if (depth >= 2) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) if (entry.isDirectory() && entry.name !== "node_modules") visit(path.join(rel, entry.name), depth + 1);
  };
  for (const entry of fs.readdirSync(fixtures, { withFileTypes: true })) if (entry.isDirectory()) visit(entry.name, 0);
}

// --- running

const SUPPRESSION_FLAGS = new Set(["--suppress-all", "--prune-suppressions", "--check-suppressions", "--no-suppressions"]);
const env = { ...process.env, NO_COLOR: "1", CI: "", PATH: `${FAKE_PATH}${path.delimiter}${process.env.PATH}`, HOME: process.env.HOME || os.homedir() };
delete env.FORCE_COLOR;

const run = (command, commandArgs, options) =>
  new Promise(resolve => {
    const child = spawn(command, commandArgs, { ...options, stdio: ["ignore", "pipe", "pipe"] });
    const out = [];
    const err = [];
    child.stdout.on("data", d => out.push(d));
    child.stderr.on("data", d => err.push(d));
    child.on("error", error => resolve({ status: -1, stdout: "", stderr: String(error) }));
    child.on("close", status => resolve({ status, stdout: Buffer.concat(out).toString(), stderr: Buffer.concat(err).toString() }));
  });

const tree = (dir, rel = "", out = new Map()) => {
  for (const entry of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    const child = rel ? `${rel}/${entry.name}` : entry.name;
    if (child === "node_modules/.cache") continue;
    if (entry.isDirectory()) tree(dir, child, out);
    else if (entry.isFile()) out.set(child, fs.readFileSync(path.join(dir, child)));
    else out.set(child, Buffer.from(`link:${fs.readlinkSync(path.join(dir, child))}`));
  }
  return out;
};

const copy = (from, to) => {
  fs.rmSync(to, { recursive: true, force: true });
  fs.cpSync(from, to, { recursive: true, verbatimSymlinks: true });
};

// What is allowed to differ, and why:
// - the wording after `Reason:` when a suppressions file is not JSON is the parser's own
//   (V8's in knip, fknip.data's in fknip);
// - fknip always starts Prettier as a program and passes `--log-level warn`, the arguments
//   knip uses when it runs Prettier inside its own process (which the stand-in cannot be);
// - what knip prints while it analyses (a plugin configuration file that fails to load) is
//   not printed by the reporting layer, so it is left out of knip's standard error.
const normalizeOutput = (text, dir) =>
  text
    .replaceAll(dir, "<dir>")
    .replace(/^Reason: .*$/gm, "Reason: <parser message>")
    .replace(/^ERROR: (?:Error loading .*|Please fix or visit https:\/\/knip\.dev\/reference\/known-issues)\n/gm, "");
const normalizeFile = (name, content) => (name === "format.log" ? content.toString().replaceAll("prettier --log-level warn --write", "prettier --write") : content.toString("latin1"));

const results = { steps: 0, same: 0, skipped: 0 };
const failures = [];
const skipped = [];

const runScenario = async (scenario, index) => {
  const base = path.join(work, String(index));
  const [a, b, c] = ["a", "b", "c"].map(n => path.join(base, n));
  fs.mkdirSync(base, { recursive: true });
  copy(path.join(KNIP_PACKAGE, "fixtures", scenario.fixture), a);
  scenario.setup?.(a);
  copy(a, b);
  for (const [stepIndex, raw] of scenario.steps.entries()) {
    const step = Array.isArray(raw) ? { args: raw } : raw;
    const label = `${scenario.name} [${stepIndex + 1}] knip ${step.args.join(" ")}`;
    step.pre?.(a);
    step.pre?.(b);
    if (!isTool) copy(a, c);
    const expected = await run(process.execPath, [KNIP, ...step.args], { cwd: a, env });
    results.steps++;
    let actual;
    if (isTool) {
      actual = await run(bin, step.args, { cwd: b, env });
    } else {
      const log = path.join(base, "events.jsonl");
      fs.rmSync(log, { force: true });
      const probeArgs = [...step.args.filter(arg => !SUPPRESSION_FLAGS.has(arg)), "--no-suppressions"];
      await run(process.execPath, [PROBE, ...probeArgs], { cwd: c, env: { ...env, FKNIP_PROBE: log, FKNIP_PROBE_KINDS: "options,workspaces,build,report" } });
      const events = fs.existsSync(log) ? fs.readFileSync(log, "utf8") : "";
      if (!events.includes('{"t":"report"')) {
        // knip stopped before its report (a configuration error): nothing for fknip.report to do.
        results.skipped++;
        skipped.push(`${label}: knip exits ${expected.status} before reporting (${expected.stderr.trim().split("\n")[0]})`);
        copy(a, b);
        continue;
      }
      fs.writeFileSync(log, events.replaceAll(c, b));
      const flags = step.args.filter(arg => SUPPRESSION_FLAGS.has(arg) || arg === "--no-exit-code");
      actual = await run(bin, ["cli", log, ...flags, "--process-cwd", b, "--home", env.HOME], { cwd: b, env });
    }
    const differences = [];
    if (expected.status !== actual.status) differences.push(`status: knip ${expected.status}, fknip ${actual.status}`);
    for (const stream of ["stdout", "stderr"]) {
      const want = normalizeOutput(expected[stream], a);
      const got = normalizeOutput(actual[stream], b);
      if (want !== got) differences.push(`${stream}:\n  knip : ${JSON.stringify(want)}\n  fknip: ${JSON.stringify(got)}`);
    }
    const wantTree = tree(a);
    const gotTree = tree(b);
    for (const name of new Set([...wantTree.keys(), ...gotTree.keys()])) {
      const want = wantTree.get(name);
      const got = gotTree.get(name);
      if (want === undefined) differences.push(`file ${name}: only fknip has it`);
      else if (got === undefined) differences.push(`file ${name}: only knip has it`);
      else if (normalizeFile(name, want).replaceAll(a, "<dir>") !== normalizeFile(name, got).replaceAll(b, "<dir>")) differences.push(`file ${name}:\n  knip : ${JSON.stringify(want.toString())}\n  fknip: ${JSON.stringify(got.toString())}`);
    }
    if (differences.length === 0) results.same++;
    else {
      failures.push({ label, differences });
      // Carry on from knip's state, so one difference does not hide the next steps.
      copy(a, b);
    }
  }
  if (!keep) fs.rmSync(base, { recursive: true, force: true });
};

(async () => {
  const selected = scenarios.map((s, i) => [s, i]).filter(([s]) => !only || s.name.includes(only));
  let next = 0;
  await Promise.all(
    Array.from({ length: jobs }, async () => {
      while (next < selected.length) {
        const [scenario, index] = selected[next++];
        try {
          await runScenario(scenario, index);
        } catch (error) {
          failures.push({ label: scenario.name, differences: [`the tool failed: ${error.stack}`] });
        }
      }
    })
  );
  failures.sort((x, y) => x.label.localeCompare(y.label));
  for (const failure of failures.slice(0, show)) {
    console.log(`--- ${failure.label}`);
    for (const d of failure.differences.slice(0, 6)) console.log(d.length > 3000 ? `${d.slice(0, 3000)}…` : d);
  }
  if (failures.length > show) for (const failure of failures.slice(show)) console.log(`--- ${failure.label} (${failure.differences.length} differences)`);
  if (args.includes("--skipped")) for (const s of skipped) console.log(`skipped: ${s}`);
  console.log(`${selected.length} scenarios, ${results.steps} steps: ${results.same} identical, ${failures.length} different, ${results.skipped} not comparable (knip stops before its report)`);
  if (!keep) fs.rmSync(work, { recursive: true, force: true });
  else console.log(`copies kept in ${work}`);
  process.exit(failures.length === 0 ? 0 : 1);
})();
