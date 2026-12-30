// Collects the shell scripts `tools/layers/shell/diff.cjs` compares `fknip.shell` and unbash on.
// Writes one JSON array of unique strings per corpus in build/shell/corpus/:
//
//   npm       every value of `scripts` in every package.json under the knip checkout and
//             the installed knip's node_modules
//   fixtures  every script knip analysed while running its fixtures (the `scripts` events
//             of the probe recordings in build/parity/probe/), the hook files in `.husky/`
//             folders, and the command-like strings of the YAML and TOML files of the fixtures
//   tests     every string literal of knip's own tests that feed scripts to the parser
//   hand      the hand-written cases of tools/layers/shell/cases.mjs, one per construct, with
//             malformed input
//   mutants   prefixes and small edits of scripts from the other corpora (broken input)
//   fuzz      random sequences of shell tokens (a fixed seed: the same scripts every time)
//   stress    nesting thousands of levels deep, to check that nothing overflows (unbash
//             needs a large stack for these: see tools/layers/shell/diff.cjs)
//
// Usage: node tools/layers/shell/corpus.mjs
import reference from "../../reference.cjs";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { cases as handCases } from "./cases.mjs";

const REF = reference.REF;
const ROOT = new URL("../../..", import.meta.url).pathname;
const OUT = join(ROOT, "build/shell/corpus");
const KNIP = join(REF, "knip-src/packages/knip");
const require = createRequire(join(REF, "knip-bin/node_modules/"));

const walk = (dir, visit, skip = () => false) => {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === ".git" || skip(path)) continue;
      walk(path, visit, skip);
    } else if (entry.isFile()) visit(path, entry.name);
  }
};

const strings = (value, into) => {
  if (typeof value === "string") into.add(value);
  else if (Array.isArray(value)) for (const item of value) strings(item, into);
  else if (value && typeof value === "object") for (const item of Object.values(value)) strings(item, into);
};

// 1. npm scripts
const npm = new Set();
let manifests = 0;
for (const root of [join(REF, "knip-src"), join(REF, "knip-bin/node_modules")]) {
  walk(root, (path, name) => {
    if (name !== "package.json") return;
    manifests++;
    try {
      const scripts = JSON.parse(readFileSync(path, "utf8")).scripts;
      if (scripts && typeof scripts === "object") {
        for (const value of Object.values(scripts)) if (typeof value === "string") npm.add(value);
      }
    } catch {}
  });
}

// 2. fixtures
const fixtures = new Set();
const probeDir = join(ROOT, "build/parity/probe");
let probeFiles = 0;
if (existsSync(probeDir)) {
  for (const name of readdirSync(probeDir)) {
    if (!name.endsWith(".jsonl")) continue;
    probeFiles++;
    for (const line of readFileSync(join(probeDir, name), "utf8").split("\n")) {
      if (!line.startsWith('{"t":"scripts"')) continue;
      try {
        strings(JSON.parse(line).scripts, fixtures);
      } catch {}
    }
  }
}
const yaml = require("yaml");
const toml = require("smol-toml");
const COMMAND_KEYS = /^(run|script|scripts|command|commands|cmd|before_script|after_script|install|build|test|exec|shell|pre-commit|pre-push|commit-msg|steps|tasks|jobs|hooks)$/;
const commandStrings = (value, into, inside = false) => {
  if (typeof value === "string") {
    if (inside) into.add(value);
  } else if (Array.isArray(value)) for (const item of value) commandStrings(item, into, inside);
  else if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) commandStrings(item, into, inside || COMMAND_KEYS.test(key));
  }
};
walk(join(KNIP, "fixtures"), (path, name) => {
  const text = () => readFileSync(path, "utf8");
  try {
    if (path.includes("/.husky/") && !name.includes(".")) fixtures.add(text());
    else if (/\.ya?ml$/.test(name) && statSync(path).size < 200000) {
      for (const doc of yaml.parseAllDocuments(text())) commandStrings(doc.toJS(), fixtures);
    } else if (/\.toml$/.test(name)) commandStrings(toml.parse(text()), fixtures);
    else if (/^(Makefile|.*\.sh|Dockerfile|justfile|Taskfile.*)$/.test(name)) fixtures.add(text());
    else if (name === "package.json") {
      const manifest = JSON.parse(text());
      strings(manifest.scripts, fixtures);
      strings(manifest["lint-staged"], fixtures);
      strings(manifest.husky, fixtures);
      strings(manifest["simple-git-hooks"], fixtures);
      strings(manifest.nano_staged, fixtures);
    }
  } catch {}
}, path => path.endsWith("/node_modules/.cache"));

// 3. knip's tests
const tests = new Set();
const oxc = require("oxc-parser");
const literals = (node, into) => {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) literals(item, into);
    return;
  }
  if (node.type === "Literal" && typeof node.value === "string") into.add(node.value);
  if (node.type === "TemplateLiteral" && node.expressions.length === 0) into.add(node.quasis[0].value.cooked ?? "");
  for (const key in node) if (key !== "type") literals(node[key], into);
};
const testFiles = [];
walk(join(KNIP, "test"), (path, name) => {
  if (!name.endsWith(".ts")) return;
  const source = readFileSync(path, "utf8");
  if (/script|getInputsFrom|parseArgs|parse-args|unbash|binary/i.test(name) || /getInputsFromScripts|parseArgs\(|from 'unbash'/.test(source)) {
    testFiles.push(path);
    literals(oxc.parseSync(path, source).program, tests);
  }
});

// 4. hand-written
const hand = new Set(handCases);

// 5. mutants: deterministic prefixes and edits
const mutants = new Set();
let seed = 12345;
const random = n => {
  seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
  return seed % n;
};
const INSERTS = ["'", '"', "`", "$(", "${", "((", "))", ")", "(", "{", "}", "[[", "]]", "\\", "\n", ";", "|", "&", "<<EOF\n", "$((", "[", "]", " if ", " fi ", " do ", " done ", " case ", " esac ", " then ", "<(", "!", "#", "=", "+=("];
const pool = [...hand, ...[...tests].filter(s => s.length < 300), ...[...fixtures].filter(s => s.length < 400).slice(0, 1500), ...[...npm].filter(s => s.length < 300).slice(0, 1500)];
for (const script of pool) {
  const units = [...script];
  if (units.length < 2) continue;
  for (let k = 0; k < 3; k++) mutants.add(units.slice(0, 1 + random(units.length - 1)).join(""));
  const at = random(units.length);
  mutants.add(units.slice(0, at).join("") + units.slice(at + 1).join(""));
  const where = random(units.length + 1);
  mutants.add(units.slice(0, where).join("") + INSERTS[random(INSERTS.length)] + units.slice(where).join(""));
}
for (const script of hand) {
  const units = [...script];
  for (let i = 1; i < units.length && units.length <= 120; i++) mutants.add(units.slice(0, i).join(""));
}

// 6. stress: deep nesting
const r = (text, n) => text.repeat(n);
const N = 3000;
const stress = new Set([
  r("$(", N) + "a" + r(")", N),
  "echo " + r("$(", N) + "a" + r(")", N),
  "echo " + r('"$(', N) + "a" + r(')"', N),
  "echo " + r("${a:-", N) + "b" + r("}", N),
  "echo " + r('"${a:-', N) + "b" + r('}"', N),
  "echo " + r("`", N),
  "echo " + r("<(", N) + "a" + r(")", N),
  "echo " + r("@(", N) + "a" + r(")", N),
  "echo " + r("{a,", N) + "b" + r("}", N),
  "echo " + r("$((", N) + "1" + r("))", N),
  "echo " + r("$(( 1 + ", N) + "1" + r("))", N),
  "(( " + r("(", N) + "1" + r(")", N) + " ))",
  "(( " + r("a[", N) + "1" + r("]", N) + " ))",
  "(( " + r("$(", N) + "1" + r(")", N) + " ))",
  "(( " + r("-", N * 10) + "1 ))",
  "(( " + r("1?", N) + "1" + r(":1", N) + " ))",
  "(( " + r("1**", N * 10) + "1 ))",
  r("(", N) + "a" + r(")", N),
  r("{ ", N) + "a;" + r(" }", N),
  r("if a; then ", N) + "b;" + r(" fi;", N),
  "[[ ( " + r("( ", N) + "a" + r(" )", N) + " ]]",
  "[[ " + r("! ", N * 10) + "a ]]",
  r("f() ", N) + "{ a; }",
  r("a=(", N) + r(")", N),
  "a=" + r("(", N) + "x" + r(")", N),
  "echo " + r("a[", N) + r("]", N) + "=1",
  r("a[", N) + r("]", N) + "=1",
  "echo " + r("[", N) + r("]", N),
  r("coproc ", N) + "a",
  r("! ", N * 10) + "a",
  r("time ", N * 10) + "a",
  r("case x in a) ", N) + "b" + r(" ;; esac", N),
  r("while a; do ", N) + "b;" + r(" done;", N),
  r("a | ", N * 20) + "b",
  r("a && ", N * 20) + "b",
  r("$( ( ", N) + "a" + r(" ) )", N),
  r("$(if a; then ", N) + "b" + r("; fi)", N),
  "x=" + r('$(echo ${a:-"`', 200),
  r("cat <<A\n$(", 500) + "x" + r(")\nA\n", 500),
  r("echo $(cat <<A\n", 500) + "x" + r("\nA\n)", 500),
  "echo ${a:-" + r("$(echo ${b:-", N) + "c" + r("})", N) + "}",
  "echo ${a/" + r("${a/", N) + "x/y" + r("}", N) + "/z}",
  "echo ${a[" + r("${a[", N) + "1" + r("]}", N) + "]}",
  "echo ${a:" + r("$((", 1000) + "1" + r("))", 1000) + ":2}",
  r(r("(", 250) + "echo $(", 30) + "a" + r(")" + r(")", 250), 30),
  r('echo "$(' + r("{ ", 200), 40) + "a" + r(r("; }", 200) + ')"', 40),
]);

// 7. fuzz: random sequences of shell tokens, most of them malformed
const FUZZ_TOKENS = ["a", "b", "echo", "x=1", "x+=2", "a[1]=b", "a=(", ")", "(", "((", "))", "{", "}", "[[", "]]", "[", "]", "if", "then", "else", "elif", "fi", "for", "in", "do", "done", "while", "until", "case", "esac", "select", "function", "coproc", "time", "!", ";", ";;", ";&", ";;&", "&", "&&", "||", "|", "|&", "\n", "\n", " ", " ", " ", " ", "\t", "<", ">", ">>", "<<", "<<-", "<<<", "<&", ">&", "&>", "2>", "<>", ">|", "<(", ">(", "$(", "$((", "${", "$", "$x", "${x}", "${x:-", "${x#", "${x/", "${x:", "${#x", "${!x", "${x[", "${x@Q}", "`", "'", '"', "$'", '$"', "\\", "\\\n", "#", "# c\n", "*", "?", "[a-z]", "{a,b}", "{1..3}", "~", "~/x", "@(", "!(", "+(", "-f", "-z", "==", "=~", "!=", "-eq", "=", "+", "-", "/", "%", ":", ",", "^", "1", "0", "EOF", "EOF\n", "<<EOF\n", "<<'EOF'\n", "é", "😀", "\\😀", "-p", "--", "export", "local", "eval", "let", "declare", "f()", "()", "x", "y", ".", "'q'", '"d $x"', "$(c)", "`c`", "$((1+2))", "a=b", "[1]=", "(x)", "{ x; }", "\r", "\u00a0", "a\\ b"];
let fuzzSeed = 1;
const fuzzRandom = n => {
  fuzzSeed = (Math.imul(fuzzSeed, 1103515245) + 12345) >>> 0;
  return (fuzzSeed >>> 8) % n;
};
const fuzz = new Set();
for (let i = 0; i < 120000; i++) {
  const count = 1 + fuzzRandom(14);
  let text = "";
  for (let j = 0; j < count; j++) {
    text += FUZZ_TOKENS[fuzzRandom(FUZZ_TOKENS.length)];
    if (fuzzRandom(3) === 0) text += " ";
  }
  fuzz.add(text);
}

mkdirSync(OUT, { recursive: true });
const write = (name, set) => {
  // The binary reads UTF-8: a lone surrogate cannot reach it.
  const list = [...new Set([...set].map(s => Buffer.from(s, "utf8").toString("utf8")))];
  writeFileSync(join(OUT, `${name}.json`), JSON.stringify(list));
  return list.length;
};
console.log(`npm       ${write("npm", npm)} scripts (${manifests} package.json files)`);
console.log(`fixtures  ${write("fixtures", fixtures)} scripts (${probeFiles} probe recordings + fixture files)`);
console.log(`tests     ${write("tests", tests)} strings (${testFiles.length} test files)`);
console.log(`hand      ${write("hand", hand)} cases`);
console.log(`mutants   ${write("mutants", mutants)} scripts`);
console.log(`stress    ${write("stress", stress)} scripts`);
console.log(`fuzz      ${write("fuzz", fuzz)} scripts`);
