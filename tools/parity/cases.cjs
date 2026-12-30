#!/usr/bin/env node
// Dev tool: lists the (fixture directory, options) pairs that knip's own test suite runs,
// as command lines. The parity harness runs the real knip and fknip on each of them.
//
//   node tools/parity/cases.cjs > cases.json       (reads the knip checkout, prints JSON)
//
// A case is { id, kind, cwd, flags, tests }: `cwd` is relative to knip's package directory
// ("fixtures/exports/basic"), `tests` the test files that use the pair.
//   kind "api": the test calls knip's `main` with options; `flags` are the equivalent CLI
//               flags. The harness adds reporters (symbols on stdout, json to a file).
//   kind "cli": the test runs the command line itself (`exec('knip --reporter compact')`);
//               `flags` is that command line, run as it is.
// Command lines that write files (--fix, suppressions, --output-file) or load JavaScript
// reporters and preprocessors are listed under `skipped`.
const fs = require("fs");
const path = require("path");
const reference = require("../reference.cjs");

const KNIP = reference.KNIP;

const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
  const p = path.join(dir, e.name);
  return e.isDirectory() ? walk(p) : e.name.endsWith(".test.ts") ? [p] : [];
});

// Options that have a CLI spelling. Anything else makes the case "special": it is listed
// with `skip` set, so the harness can report what it does not cover.
const toFlags = (key, value) => {
  const bool = v => v === "true" || v === true;
  switch (key) {
    case "isProduction": return value === undefined || bool(value) ? ["--production"] : value === "false" ? [] : null;
    case "isStrict": return value === undefined || bool(value) ? ["--strict"] : value === "false" ? [] : null;
    case "isIncludeEntryExports": return bool(value) ? ["--include-entry-exports"] : value === "false" ? [] : null;
    case "isUseTscFiles": return bool(value) ? ["--use-tsconfig-files"] : value === "false" ? [] : null;
    case "noSuppressions": return bool(value) ? ["--no-suppressions"] : [];
    case "workspace": {
      const list = parseStrings(value);
      return list ? list.map(w => `--workspace=${w}`) : null;
    }
    case "tags": {
      const list = parseStrings(value);
      // `--tags=-x`: a separate argument starting with "-" would be read as another option
      return list ? list.map(t => `--tags=${t}`) : null;
    }
    case "includedIssueTypes": {
      const list = parseStrings(value);
      return list ? [`--include=${list.join(",")}`] : null;
    }
    default: return null;
  }
};

// 'a' | ['a', 'b'] -> ["a", "b"]; anything not made of string literals -> null
function parseStrings(text) {
  if (text === undefined) return null;
  const t = text.trim();
  const one = /^'([^']*)'$/.exec(t) || /^"([^"]*)"$/.exec(t);
  if (one) return [one[1]];
  if (!t.startsWith("[") || !t.endsWith("]")) return null;
  const items = [];
  const re = /'([^']*)'|"([^"]*)"|([^\s,'"\[\]]+)/g;
  let m;
  while ((m = re.exec(t.slice(1, -1)))) {
    if (m[3] !== undefined) return null;
    items.push(m[1] ?? m[2]);
  }
  return items;
}

// Splits "a: 1, b: [x, y], c" at top-level commas.
function splitProps(body) {
  const parts = [];
  let depth = 0;
  let cur = "";
  let quote = "";
  for (const ch of body) {
    if (quote) {
      cur += ch;
      if (ch === quote) quote = "";
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") quote = ch;
    if (ch === "[" || ch === "{" || ch === "(") depth++;
    if (ch === "]" || ch === "}" || ch === ")") depth--;
    if (ch === "," && depth === 0) {
      parts.push(cur);
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) parts.push(cur);
  return parts.map(p => p.trim()).filter(Boolean);
}

// The text between the braces of `createOptions({ ... })`, starting at the `{`.
function braceBody(src, open) {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}" && --depth === 0) return src.slice(open + 1, i);
  }
  return null;
}

/** Reads knip's test files and returns `{ cases, skipped }`. */
function loadCases() {
  const cases = new Map();
  const skipped = [];
  for (const file of walk(path.join(KNIP, "test"))) {
    const src = fs.readFileSync(file, "utf8");
    const rel = path.relative(KNIP, file);
    const vars = new Map();
    for (const m of src.matchAll(/const\s+(\w+)\s*=\s*resolve\('(fixtures\/[^']+)'\)/g)) vars.set(m[1], m[2]);
    for (const m of src.matchAll(/const\s+(\w+)\s*=\s*join\((\w+),\s*'([^']+)'\)/g)) {
      if (vars.has(m[2])) vars.set(m[1], path.posix.join(vars.get(m[2]), m[3]));
    }
    for (const m of src.matchAll(/createOptions\(\s*\{/g)) {
      const body = braceBody(src, m.index + m[0].length - 1);
      if (body === null) continue;
      let cwd;
      const flags = [];
      let special;
      for (const prop of splitProps(body)) {
        const colon = prop.indexOf(":");
        const key = (colon < 0 ? prop : prop.slice(0, colon)).trim();
        const value = colon < 0 ? undefined : prop.slice(colon + 1).trim();
        if (key === "cwd") {
          const expr = value ?? "cwd";
          const lit = /^resolve\('(fixtures\/[^']+)'\)$/.exec(expr);
          cwd = lit ? lit[1] : vars.get(expr);
          if (!cwd) special = `cwd expression ${expr}`;
          continue;
        }
        // A shorthand property (`isProduction`) takes its value from a variable: unknown here.
        const f = colon < 0 ? null : toFlags(key, value);
        if (f === null) special = special ?? `option ${prop}`;
        else flags.push(...f);
      }
      if (!cwd || special) {
        skipped.push({ test: rel, cwd, reason: special ?? "no cwd", options: body.trim() });
        continue;
      }
      const key = cwd + " " + flags.join(" ");
      const entry = cases.get(key) ?? { id: "", kind: "api", cwd, flags, tests: [] };
      if (!entry.tests.includes(rel)) entry.tests.push(rel);
      cases.set(key, entry);
    }
    // exec('knip --reporter compact', { cwd })
    for (const m of src.matchAll(/\bexec\(\s*(?:'([^']*)'|`([^`]*)`)\s*,\s*\{([^}]*)\}/g)) {
      const command = m[1] ?? m[2];
      const cwdProp = splitProps(m[3]).find(prop => prop === "cwd" || prop.startsWith("cwd:"));
      const expr = !cwdProp ? undefined : cwdProp === "cwd" ? "cwd" : cwdProp.slice(4).trim();
      const lit = expr && /^resolve\('(fixtures\/[^']+)'\)$/.exec(expr);
      const cwd = lit ? lit[1] : expr && vars.get(expr);
      const flags = command.replace(/^knip/, "").trim().split(" ").filter(Boolean);
      let reason;
      if (!cwd) reason = `cwd expression ${expr}`;
      else if (command.includes("${")) reason = "command built at run time";
      else if (/(^|\s)(--fix|-f|--fix-type|--allow-remove-files|--format|--suppress-all|--prune-suppressions|--output-file|--cache|--watch|-w)(\s|=|$)/.test(command)) reason = "writes files";
      else if (/--(reporter|preprocessor)[ =]\.{0,2}\//.test(command)) reason = "JavaScript reporter or preprocessor";
      else if (/--(performance|memory|duration|debug)|(^|\s)-[du](\s|$)/.test(command)) reason = "output depends on timing";
      if (reason) {
        skipped.push({ test: rel, cwd, reason, options: command });
        continue;
      }
      const key = "cli " + cwd + " " + flags.join(" ");
      const entry = cases.get(key) ?? { id: "", kind: "cli", cwd, flags, tests: [] };
      if (!entry.tests.includes(rel)) entry.tests.push(rel);
      cases.set(key, entry);
    }
  }
  const sortKey = c => `${c.kind} ${c.cwd} ${c.flags.join(" ")}`;
  const list = [...cases.values()].sort((a, b) => (sortKey(a) < sortKey(b) ? -1 : sortKey(a) > sortKey(b) ? 1 : 0));
  const ids = new Set();
  for (const c of list) {
    const suffix = c.flags.length ? "@" + c.flags.join("").replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^_+/, "") : "";
    let id = (c.kind === "cli" ? "cli." : "") + c.cwd.replace(/^fixtures\//, "").replace(/\//g, "__") + suffix;
    while (ids.has(id)) id += "_";
    ids.add(id);
    c.id = id;
  }
  return { cases: list, skipped };
}

module.exports = { loadCases, KNIP };

if (require.main === module) {
  const data = loadCases();
  process.stdout.write(JSON.stringify(data, null, 1) + "\n");
  console.error(`${data.cases.length} cases, ${data.skipped.length} skipped`);
}
