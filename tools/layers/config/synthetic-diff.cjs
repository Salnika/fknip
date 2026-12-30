#!/usr/bin/env node
// Dev tool: compares `fknip.config` with the real knip on made-up monorepos.
//
// knip's fixtures have few projects with nested workspaces, ignored workspaces,
// configuration keys that are globs, workspaces that depend on each other and
// `--workspace` selections all at once. This tool writes such projects from a seeded
// random generator, runs the instrumented knip (tools/probe) and `build/fknip-config` in
// each and compares the `options` and `workspaces` events as `tools/layers/config/diff.cjs` does;
// when knip stops with an error, standard error and the exit status.
//
//   node tools/layers/config/synthetic-diff.cjs [--count N] [--seed N] [--show N] [--keep]
//
// --keep leaves the differing projects on disk and prints where.
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { spawnSync } = require("node:child_process");
const { normalize, firstDiff } = require("./diff.cjs");
const reference = require("../../reference.cjs");

const MODULES = reference.MODULES;
const PROBE = path.join(MODULES, "knip-probe/bin/knip.js");
const args = process.argv.slice(2);
const value = (name, fallback) => (args.includes(name) ? Number(args[args.indexOf(name) + 1]) : fallback);
const count = value("--count", 80);
const show = value("--show", 5);
const keep = args.includes("--keep");
const bin = path.join(__dirname, "../../../build/fknip-config");

let seed = value("--seed", 1);
const random = n => {
  seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
  return (seed >>> 8) % n;
};
const chance = percent => random(100) < percent;
const pick = list => list[random(list.length)];
const some = (list, percent) => list.filter(() => chance(percent));

const DIRS = ["packages/a", "packages/b", "packages/c", "packages/a/nested", "packages/a/nested/deep", "packages/skip", "apps/web", "apps/api", "apps/web/e2e", "libs/x/y", "libs/z", "tools/x", "other/q", "docs"];
const PATTERNS = ["packages/*", "apps/*", "packages/*/*", "packages/**", "libs/**", "libs/*", "tools/x", "docs", "!packages/skip", "!apps/api", "packages/a", "other/*", "packages/a/nested/deep", "apps/web/e2e", "./packages/b", "packages/*/"];
const KEYS = [".", "packages/*", "packages/a", "packages/b", "apps/*", "packages/*/nested", "packages/**", "other/q", "docs", "libs/x/y", "extra", "extra/deep", "apps/{web,api}", "packages/a/nested", "!packages/b", "tools/*"];
const IGNORED = ["packages/skip", "apps/*", "packages/b", "packages/a/nested", "libs/**", "nothing", "!packages/a", "docs", "extra", "packages/*", "apps/web/e2e"];
const SELECTORS = ["packages/a", "packages/b", "apps/web", "./packages/*", "./apps/*", "@s/*", "pkg-*", "pkg-a", "@s/web", "!packages/b", "!./apps/*", "!@s/*", ".", "docs", "extra", "packages/a/nested", "libs/x/y", "./libs/**", "!pkg-c", "other/q", "./nope/*", "nope", "packages/nope"];
const NAMES = { "packages/a": "pkg-a", "packages/b": "pkg-b", "packages/c": "pkg-c", "packages/a/nested": "@s/nested", "packages/a/nested/deep": "@s/deep", "packages/skip": "skip", "apps/web": "@s/web", "apps/api": "@s/api", "apps/web/e2e": "e2e", "libs/x/y": "lib-y", "libs/z": "lib-z", "tools/x": "tool-x", "other/q": "q", docs: "docs" };

const workspaceConfig = () => {
  const c = {};
  if (chance(50)) c.entry = pick([["src/index.ts"], "main.js", ["a.js", "b.js!"], []]);
  if (chance(40)) c.project = pick([["src/**/*.ts"], "**/*.js", ["**/*.{js,ts}!", "!**/*.spec.ts"]]);
  if (chance(25)) c.ignore = pick([["dist/**"], "tmp", []]);
  if (chance(15)) c.ignoreFiles = ["gen/**"];
  if (chance(15)) c.paths = { "@/*": ["./src/*"] };
  if (chance(20)) c.ignoreDependencies = pick([["lodash"], ["@types/.+", "x"], []]);
  if (chance(15)) c.ignoreBinaries = ["tsc", "ba.+"];
  if (chance(10)) c.ignoreUnresolved = ["virtual:.*"];
  if (chance(10)) c.ignoreMembers = ["render", "on.+"];
  if (chance(10)) c.includeEntryExports = chance(50);
  if (chance(20)) c.eslint = pick([true, false, "eslint.config.js", ["a.js", "b.js"], { config: "x.js" }, { entry: ["e.js"], project: "p/**" }, {}]);
  if (chance(15)) c.vitest = pick([true, false, { config: ["vitest.config.ts"], entry: "**/*.test.ts" }]);
  if (chance(10)) c.typescript = pick([false, "tsconfig.build.json"]);
  return c;
};

const makeProject = dir => {
  const present = some(DIRS, 60);
  const files = {};
  const root = { name: pick(["root", "@s/root", "pkg-a"]) };
  if (chance(8)) delete root.name;
  const patterns = some(PATTERNS, 25);
  const where = random(10);
  if (where < 6) root.workspaces = patterns;
  else if (where < 7) root.workspaces = { packages: patterns };
  else if (where < 9) files["pnpm-workspace.yaml"] = patterns.length ? `packages:\n${patterns.map(p => `  - '${p}'\n`).join("")}` : "packages: []\n";
  for (const d of present) {
    const manifest = { name: NAMES[d] };
    if (chance(8)) delete manifest.name;
    if (chance(5)) manifest.name = "pkg-a";
    for (const type of ["dependencies", "devDependencies", "peerDependencies"]) {
      if (!chance(45)) continue;
      manifest[type] = {};
      for (const other of some(present, 30)) {
        const name = NAMES[other];
        const how = random(5);
        if (how === 0) manifest[type][`alias-${name.replace(/\W/g, "")}`] = `workspace:${name}@*`;
        else manifest[type][name] = pick(["workspace:*", "*", "workspace:^", "1.0.0"]);
      }
    }
    if (chance(4)) files[`${d}/package.json`] = "{ broken";
    else files[`${d}/package.json`] = JSON.stringify(manifest, null, 2);
  }
  if (chance(30)) files["extra/index.js"] = "";
  const config = chance(40) ? workspaceConfig() : {};
  if (chance(70)) {
    config.workspaces = {};
    for (const key of some(KEYS, 30)) config.workspaces[key] = workspaceConfig();
  }
  if (chance(45)) config.ignoreWorkspaces = some(IGNORED, 25);
  if (chance(10)) config.ignoreExportsUsedInFile = pick([true, false, { interface: true, type: false }, { class: true }]);
  if (chance(10)) config.include = pick([["files"], ["nsExports", "nsTypes"], ["dependencies", "cycles"]]);
  if (chance(10)) config.exclude = pick([["files"], ["enumMembers"], ["types", "duplicates"]]);
  if (chance(10)) config.rules = pick([{ files: "warn" }, { exports: "off", types: "error" }]);
  if (chance(8)) config.tags = pick([["-internal"], ["+public", "-beta"]]);
  if (chance(8)) config.ignoreIssues = { "src/gen/**": ["exports", "types"], "**/*.d.ts": ["files"] };
  if (chance(8)) config.compilers = pick([{ css: true }, { mdx: false, astro: true }]);
  if (chance(8)) config.cycles = pick([{ dynamicImports: true }, { allow: [["a.ts", "b.ts"]] }]);
  if (chance(5)) config.includeEntryExports = true;
  if (chance(5)) config.treatConfigHintsAsErrors = true;
  if (chance(5)) config.ignoreGlobalBinaries = false;
  const place = random(10);
  if (place < 5) files["knip.json"] = JSON.stringify(config, null, 2);
  else if (place < 6) files["knip.jsonc"] = `// configuration\n${JSON.stringify(config, null, 2).replace(/\n}$/, ",\n}")}`;
  else if (place < 7) files[".knip.json"] = JSON.stringify(config);
  else if (place < 9) root.knip = config;
  files["package.json"] = JSON.stringify(root, null, 2);
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  }
  const flags = [];
  if (chance(15)) flags.push("--production");
  if (chance(8)) flags.push("--strict");
  if (chance(40)) for (let n = 1 + random(3); n > 0; n--) flags.push("--workspace", pick(SELECTORS));
  if (chance(8)) flags.push("--include", pick(["files", "exports,types", "dependencies"]));
  if (chance(8)) flags.push("--exclude", pick(["files", "exports,types", "unlisted"]));
  if (chance(5)) flags.push(pick(["--dependencies", "--exports", "--files", "--cycles"]));
  if (chance(5)) flags.push("--tags", pick(["-internal", "+public,-beta"]));
  if (chance(5)) flags.push("--include-entry-exports");
  if (chance(4)) flags.push("--fix");
  if (chance(3)) flags.push("--max-issues", "3");
  return flags;
};

const eventsOf = text => {
  const out = {};
  for (const line of text.split("\n")) {
    if (!line.startsWith('{"t":"')) continue;
    const e = JSON.parse(line);
    if (e.t === "options" || e.t === "workspaces") out[e.t] ??= e;
  }
  return out;
};

const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "config-synth-")));
let same = 0;
let shown = 0;
let stopped = 0;
for (let n = 0; n < count; n++) {
  const dir = path.join(base, `p${n}`);
  fs.mkdirSync(dir);
  const start = seed;
  const flags = makeProject(dir);
  // fknip-config first: with --fix knip rewrites the manifests.
  const fknip = spawnSync(bin, [dir, "--", "--reporter", "json", ...flags], { encoding: "utf8", maxBuffer: 1 << 30 });
  const log = path.join(base, `events-${n}.jsonl`);
  const env = { ...process.env, FKNIP_PROBE: log, FKNIP_PROBE_KINDS: "options,workspaces", NO_COLOR: "1", CI: "" };
  const knip = spawnSync(process.execPath, [PROBE, "--reporter", "json", ...flags], { cwd: dir, env, encoding: "utf8", maxBuffer: 1 << 30 });
  const want = eventsOf(fs.existsSync(log) ? fs.readFileSync(log, "utf8") : "");
  fs.rmSync(log, { force: true });
  const got = eventsOf(fknip.stdout || "");
  const diffs = [];
  if (fknip.signal || fknip.status === null) diffs.push(`fknip-config died: ${fknip.signal} ${fknip.stderr.slice(0, 300)}`);
  for (const t of ["options", "workspaces"]) {
    const d = firstDiff(normalize(want[t]), normalize(got[t]), t);
    if (d) diffs.push(d);
  }
  const warnings = text => text.split("\n").filter(line => line.startsWith("WARNING: ")).join("\n");
  if (!want.workspaces) {
    stopped++;
    if (knip.status !== fknip.status) diffs.push(`exit status: knip ${knip.status}, fknip ${fknip.status}`);
    if (knip.stderr !== fknip.stderr) diffs.push(`stderr:\n      knip : ${JSON.stringify(knip.stderr)}\n      fknip: ${JSON.stringify(fknip.stderr)}`);
  } else if (warnings(knip.stderr) !== warnings(fknip.stderr)) {
    diffs.push(`warnings:\n      knip : ${JSON.stringify(warnings(knip.stderr))}\n      fknip: ${JSON.stringify(warnings(fknip.stderr))}`);
  }
  if (diffs.length === 0) {
    same++;
    fs.rmSync(dir, { recursive: true, force: true });
    continue;
  }
  if (shown++ < show) {
    console.log(`--- project ${n} (--seed ${start} --count 1)  flags: ${flags.join(" ")}${keep ? `  kept in ${dir}` : ""}`);
    for (const d of diffs) console.log(`    ${d}`);
  }
  if (!keep) fs.rmSync(dir, { recursive: true, force: true });
}
if (!keep || same === count) fs.rmSync(base, { recursive: true, force: true });
console.log(`${same}/${count} projects identical (knip stopped with an error in ${stopped})`);
process.exit(same === count ? 0 : 1);
