#!/usr/bin/env node
// Dev tool: writes made-up `report` events to build/parity/report-synth/, in the format of
// the probe recordings, for `tools/layers/report/oracle.cjs` and `tools/layers/report/diff.cjs`.
//
// The recordings of knip's own fixtures leave parts of the reporters untouched: more than
// ten hints of a type, hints about missing configuration (many unused files), warnings and
// fixed issues, several issues of a duplicate group in one file, regular expressions as
// identifiers, non-ASCII names, tables wider than the terminal. These events are random but
// reproducible (a seeded generator), and cover those. The names stay inside what
// `fknip.text.compare` orders exactly as `Intl.Collator` does, plus a few it orders the same
// way by its fallback rule (see the doc comment of `compare` for where the two part).
//
//   node tools/layers/report/cases.cjs [COUNT]      # default 300
const fs = require("node:fs");
const path = require("node:path");

const OUT = path.join(__dirname, "../../..", "build/parity/report-synth");
const COUNT = Number(process.argv[2] || 300);
const TYPES = ["files", "subpaths", "dependencies", "devDependencies", "optionalPeerDependencies", "unlisted", "binaries", "unresolved", "exports", "nsExports", "types", "nsTypes", "enumMembers", "namespaceMembers", "duplicates", "catalog", "catalogReferences", "cycles"];
const HINTS = ["ignore", "ignoreFiles", "ignoreBinaries", "ignoreDependencies", "ignoreUnresolved", "cycles.allow", "workspaces", "ignoreWorkspaces", "entry-redundant", "project-redundant", "entry-top-level", "project-top-level", "entry-empty", "project-empty", "project-extension-unregistered", "project-extension-excluded", "package-entry"];
const SYMBOL_TYPES = ["unknown", "class", "enum", "function", "interface", "member", "namespace", "type", "variable"];
const KINDS = ["import", "importAs", "importNS", "reExport", "reExportAs", "reExportNS", "reExportStar", "dynamicImport", "sideEffectImport", "require"];
const NAMES = ["alpha", "Beta", "gamma_delta", "épsilon", "zeta|eta", "θήτα", "名前", "a", "default", "x".repeat(40), "_store", "UPPER", "kebab-case", "🎉party", "42", "7", "with space", "@scope/pkg", "@scope/pkg/deep/import", "lodash", "react-dom", "ns.member"];
const DIRS = ["", "src", "src/components", "packages/lib", "packages/lib/src", "packages/app", "apps/web/pages", "docs", "a/very/deeply/nested/directory/structure/that/goes/on/and/on", "ünï/cödé"];
const FILES = ["index.ts", "main.js", "util.tsx", "package.json", "types.d.ts", "Component.vue", "a.ts", "b.ts", "c.ts", "pnpm-workspace.yaml", "résumé.ts", "10.ts", "Zed.ts", "zed.ts"];

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

for (let n = 0; n < COUNT; n++) {
  let seed = (n + 1) * 2654435761;
  const rnd = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };
  const int = max => Math.floor(rnd() * max);
  const pick = list => list[int(list.length)];
  const chance = p => rnd() < p;
  const cwd = pick(["/proj", "/home/user/work/repo", "/p"]);
  const relFile = () => {
    const dir = pick(DIRS);
    return dir ? `${dir}/${pick(FILES)}` : pick(FILES);
  };
  const position = target => {
    if (chance(0.8)) {
      target.line = 1 + int(300);
      target.col = 1 + int(120);
      if (chance(0.9)) target.pos = int(20000);
    }
  };
  const makeIssues = density => {
    const issues = {};
    for (const type of TYPES) {
      issues[type] = {};
      if (!chance(density)) continue;
      const fileCount = 1 + int(type === "files" && chance(0.3) ? 60 : 5);
      for (let f = 0; f < fileCount; f++) {
        const rel = type === "files" && fileCount > 5 ? `${pick(DIRS.slice(1, 7))}/f${f}.ts` : relFile();
        const record = (issues[type][rel] ??= {});
        const symbolCount = type === "files" ? 1 : 1 + int(4);
        for (let s = 0; s < symbolCount; s++) {
          const issue = { type, filePath: `${cwd}/${rel}`, workspace: pick([".", "packages/lib", "packages/app"]), symbol: type === "files" ? rel : pick(NAMES), fixes: [] };
          if (type === "duplicates" || type === "cycles") {
            const members = Array.from({ length: 2 + int(3) }, () => {
              const member = { symbol: type === "cycles" ? relFile() : pick(NAMES) };
              if (type === "cycles") {
                if (chance(0.9)) member.kind = pick(KINDS);
                if (member.kind && chance(0.8)) member.specifier = `./${pick(NAMES)}`;
              }
              position(member);
              return member;
            });
            if (type === "cycles" && chance(0.4)) members[0].symbol = pick(["src/root.ts", "a.ts"]);
            issue.symbols = members;
            issue.symbol = members.map(m => m.symbol).join(type === "cycles" ? " → " : "|");
          }
          if (["exports", "types", "nsExports", "nsTypes", "enumMembers", "namespaceMembers"].includes(type) && chance(0.8)) issue.symbolType = pick(SYMBOL_TYPES);
          if (["enumMembers", "namespaceMembers", "catalog", "nsExports", "nsTypes"].includes(type) && chance(0.8)) issue.parentSymbol = pick(["Parent", "default", "NS", "Größe"]);
          if (type === "unlisted" && chance(0.7)) issue.specifier = chance(0.5) ? `${issue.symbol}/sub/path` : `prefix-${issue.symbol}`;
          if (type !== "files") position(issue);
          issue.severity = pick(["error", "error", "warn", "off"]);
          if (chance(0.15)) issue.isFixed = true;
          const key = issue.parentSymbol ? `${issue.parentSymbol}.${issue.symbol}` : issue.symbol;
          record[key] = issue;
        }
      }
    }
    return issues;
  };
  const issues = makeIssues(0.45);
  const counters = { processed: int(200), total: 0 };
  for (const type of TYPES) counters[type] = Object.values(issues[type]).reduce((sum, r) => sum + Object.keys(r).length, 0);
  counters.total = counters.processed + counters.files;
  const hints = [];
  const hintCount = chance(0.3) ? 0 : int(chance(0.2) ? 40 : 8);
  for (let h = 0; h < hintCount; h++) {
    const type = pick(HINTS);
    const hint = { type, identifier: chance(0.1) ? { $regexp: pick(["^@org\\/", "foo.+", "\\/x\\/y"]), flags: pick(["", "i", "gi"]) } : pick([...NAMES, ".", "src/**/*.ts", "*.md", "packages/*"]) };
    if (chance(0.5)) hint.workspaceName = pick([".", "packages/lib", "packages/app"]);
    if (chance(0.3)) hint.configKey = pick([".", "packages/*", "packages/lib"]);
    if (chance(0.4)) hint.filePath = `${cwd}/${pick(["knip.json", "package.json", "packages/lib/package.json", "config/knip.ts"])}`;
    if (chance(0.5) && (type === "ignore" || type === "ignoreFiles")) hint.reason = pick(["no-issues", "gitignored", "no-matches"]);
    hints.push(hint);
  }
  const tagHints = Array.from({ length: chance(0.7) ? 0 : int(5) }, () => ({ type: "tag", filePath: `${cwd}/${relFile()}`, identifier: pick(NAMES), tagName: pick(["@internal", "@public", "@lintignore"]) }));
  const report = {};
  const allTypes = chance(0.6);
  for (const type of TYPES) report[type] = allTypes || chance(0.5);
  const options = {
    issues,
    counters,
    tagHints: { $set: tagHints },
    configurationHints: hints,
    hasConfigLoadErrors: false,
    includedWorkspaceDirs: chance(0.5) ? [cwd] : [cwd, `${cwd}/packages/lib`, `${cwd}/packages/app`, `${cwd}/apps/web`, `${cwd}/src`],
    enabledPlugins: {},
    suppressedIssues: chance(0.3) ? makeIssues(0.15) : makeIssues(0),
    suppressedCount: chance(0.3) ? int(9) : 0,
    report,
    cwd,
    isDisableConfigHints: chance(0.15),
    isDisableTagHints: chance(0.15),
    isProduction: chance(0.2),
    isTreatConfigHintsAsErrors: chance(0.3),
    isTreatTagHintsAsErrors: chance(0.3),
    options: "",
    preprocessorOptions: "",
  };
  if (chance(0.5)) options.isShowProgress = true;
  if (chance(0.7)) options.configFilePath = `${cwd}/${pick(["knip.json", "package.json", "config/knip.ts"])}`;
  const event = { t: "report", reporter: ["symbols"], outputFiles: [], options };
  fs.writeFileSync(path.join(OUT, `synth.${String(n).padStart(3, "0")}.jsonl`), `${JSON.stringify(event)}\n`);
}
console.log(`${COUNT} events written to ${OUT}`);
