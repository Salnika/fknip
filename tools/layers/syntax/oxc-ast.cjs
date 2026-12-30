#!/usr/bin/env node
// Dev tool: prints the tree oxc-parser builds for a file, one node per line, in the
// format `apps/fknip-ast` prints for fknip's own parser. Diffing the two is the parser's
// conformance test (see tools/layers/syntax/diff.cjs).
//
//   node tools/layers/syntax/oxc-ast.cjs FILE
//
// Line format:  <depth> <Type> <start> <end>[ <attr>...]
//   - start/end are UTF-16 offsets, as oxc reports them
//   - a hole in an array is "<depth> null"
//   - attributes are printed in the fixed order of ATTRS below, only when set
// Trailer lines: "comments <Line|Block>:<start>:<end> ...", "module <true|false>",
// "errors <count>".
const reference = require("../../reference.cjs");
const path = require("path");
const fs = require("fs");
const NM = reference.MODULES;
const oxc = require(path.join(NM, "oxc-parser"));

const DEFAULT_EXTENSIONS = new Set([".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx", ".mts", ".cts"]);

// Boolean attributes, printed as the bare word when true.
const BOOLS = [
  "computed", "shorthand", "method", "optional", "static", "async", "generator", "declare", "abstract",
  "override", "readonly", "definite", "delegate", "await", "prefix", "tail", "expression", "const", "in", "out",
  "asserts",
];

function attrs(n) {
  const out = [];
  const t = n.type;
  if (t === "Identifier" || t === "JSXIdentifier" || t === "PrivateIdentifier") out.push("name=" + JSON.stringify(n.name));
  if (t === "Literal") {
    if (n.regex) out.push("regex=" + JSON.stringify(n.raw));
    else if (typeof n.bigint === "string" || typeof n.value === "bigint") out.push("bigint=" + JSON.stringify(n.raw));
    else if (n.value === null) out.push("null");
    else if (typeof n.value === "string") out.push("str=" + JSON.stringify(n.value));
    else if (typeof n.value === "number") out.push("num=" + JSON.stringify(n.raw));
    else if (typeof n.value === "boolean") out.push(String(n.value));
  }
  if (t === "TemplateElement") out.push("raw=" + JSON.stringify(n.value.raw));
  if (t === "JSXText") out.push("raw=" + JSON.stringify(n.raw));
  if (typeof n.operator === "string") out.push("op=" + n.operator);
  if (typeof n.kind === "string") out.push("kind=" + n.kind);
  for (const b of BOOLS) {
    const v = n[b];
    // TSMappedType has optional/readonly: true | "+" | "-"
    if (v === true) out.push(b);
    else if (v === "+" || v === "-") out.push(b + "=" + v);
  }
  if (n.importKind === "type" || n.exportKind === "type") out.push("type");
  if (typeof n.accessibility === "string") out.push("access=" + n.accessibility);
  if (typeof n.phase === "string") out.push("phase=" + n.phase);
  if (typeof n.directive === "string") out.push("directive=" + JSON.stringify(n.directive));
  return out.length ? " " + out.join(" ") : "";
}

function dump(file) {
  const src = fs.readFileSync(file, "utf8");
  const ext = path.extname(file);
  const isTs = !DEFAULT_EXTENSIONS.has(ext) || /^\.[mc]?tsx?$/.test(ext);
  // knip parses a file with an unknown extension as TypeScript.
  const name = DEFAULT_EXTENSIONS.has(ext) ? file : file + ".ts";
  const r = oxc.parseSync(name, src, { sourceType: "unambiguous" });
  const vk = oxc.visitorKeys;
  const out = [];
  const walk = (n, d) => {
    let start = n.start;
    let end = n.end;
    // In TypeScript files oxc follows typescript-eslint and makes a TemplateElement span
    // include its delimiters; fknip keeps the acorn span (the text only) everywhere.
    if (isTs && n.type === "TemplateElement") {
      start += 1;
      end -= n.tail ? 1 : 2;
    }
    out.push(d + " " + n.type + " " + start + " " + end + attrs(n));
    for (const k of vk[n.type] || []) {
      const v = n[k];
      if (Array.isArray(v)) {
        for (const c of v) {
          if (c === null) out.push(d + 1 + " null");
          else walk(c, d + 1);
        }
      } else if (v && typeof v.type === "string") walk(v, d + 1);
    }
  };
  walk(r.program, 0);
  out.push("comments" + r.comments.map(c => " " + c.type + ":" + c.start + ":" + c.end).join(""));
  out.push("module " + r.module.hasModuleSyntax);
  out.push("errors " + r.errors.length);
  return out.join("\n") + "\n";
}

if (require.main === module) process.stdout.write(dump(process.argv[2]));
module.exports = { dump };
