#!/usr/bin/env node
// Dev tool: the conformance test of fknip's parser. Parses files with oxc-parser
// (tools/layers/syntax/oxc-ast.cjs) and with fknip (build/fknip-ast) and compares the two dumps.
//
//   node tools/layers/syntax/diff.cjs [options] FILE_OR_DIR...
//
// Directories are walked recursively for .js .mjs .cjs .jsx .ts .tsx .mts .cts files;
// nothing is skipped (node_modules and dot folders included), except that symbolic
// links to directories are not followed (fixtures have link cycles).
//
// A file passes when the two dumps are the same text. The `errors N` line is compared
// as "none" or "some". A file oxc gives up on (errors, and an empty `Program 0 0`)
// passes when fknip gives up on it too, whatever its comments and module lines say.
//
// Options:
//   --fknip PATH   the fknip-ast binary (default: build/fknip-ast next to tools/)
//   --max N        print at most N failing files (default 50)
//   --quiet        print only the summary
//   --list FILE    write the paths of the failing files to FILE, one per line
//   --from FILE    also check the files named in FILE, one path per line
//   --blood-tests  compare nothing: print, for each file, a Blood unit test that parses
//                  its text and expects the dump oxc gives (for pkg/syntax/*_tests.blood)
//   --show FILE    print both dumps of FILE around their first difference and stop
//
// Output: one block per failing file (the first differing line of each dump), then the
// counts, then the failures grouped by the node type at the first difference.
// Exit status: 0 when every file passes.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const { dump } = require("./oxc-ast.cjs");

const EXTENSIONS = new Set([".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx", ".mts", ".cts"]);

function usage() {
  process.stderr.write("usage: node tools/layers/syntax/diff.cjs [--fknip PATH] [--max N] [--quiet] [--list FILE] [--from FILE] [--show FILE] [--blood-tests] FILE_OR_DIR...\n");
  process.exit(2);
}

const options = { fknip: path.join(__dirname, "../../..", "build", "fknip-ast"), max: 50, quiet: false, list: null, show: null };
const inputs = [];
for (let i = 2; i < process.argv.length; i++) {
  const arg = process.argv[i];
  if (arg === "--fknip") options.fknip = process.argv[++i];
  else if (arg === "--max") options.max = Number(process.argv[++i]);
  else if (arg === "--quiet") options.quiet = true;
  else if (arg === "--list") options.list = process.argv[++i];
  else if (arg === "--show") options.show = process.argv[++i];
  else if (arg === "--blood-tests") options.bloodTests = true;
  else if (arg === "--from") {
    for (const line of fs.readFileSync(process.argv[++i], "utf8").split("\n")) if (line) inputs.push(line);
  }
  else if (arg.startsWith("--")) usage();
  else inputs.push(arg);
}
if (options.show) inputs.push(options.show);
if (inputs.length === 0) usage();

// Every source file under `target`, in a stable order.
function collect(target, out) {
  let stat;
  try {
    stat = fs.statSync(target);
  } catch {
    return;
  }
  if (stat.isFile()) {
    out.push(target);
    return;
  }
  if (!stat.isDirectory()) return;
  const entries = fs.readdirSync(target, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const entry of entries) {
    const full = path.join(target, entry.name);
    if (entry.isDirectory()) collect(full, out);
    else if (entry.isFile() && EXTENSIONS.has(path.extname(entry.name))) out.push(full);
    else if (entry.isSymbolicLink() && EXTENSIONS.has(path.extname(entry.name))) {
      // A link to a file is a file; a link to a directory is not followed.
      try {
        if (fs.statSync(full).isFile()) out.push(full);
      } catch {}
    }
  }
}

const files = [];
for (const input of inputs) collect(path.resolve(input), files);

// A Blood string literal for `text`.
function bloodString(text) {
  let out = '"';
  for (const ch of text) {
    if (ch === "\\") out += "\\\\";
    else if (ch === '"') out += '\\"';
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (ch === "\t") out += "\\t";
    else if (ch === "$") out += "$$";
    else out += ch;
  }
  return out + '"';
}

// The `Lang` variant fknip gives a path, as `Lang.of_path` does.
function bloodLang(file) {
  if (/\.d\.[mc]?ts$/.test(file)) return ".Dts";
  const ext = path.extname(file);
  return ext === ".jsx" ? ".Jsx" : ext === ".tsx" ? ".Tsx" : ext === ".js" || ext === ".mjs" || ext === ".cjs" ? ".Js" : ".Ts";
}

if (options.bloodTests) {
  for (const file of files) {
    const name = path.basename(file).replace(/\.(d\.)?[a-z]+$/, "").replace(/_+/g, " ").trim();
    const source = fs.readFileSync(file, "utf8");
    console.log("test " + bloodString(name) + " {");
    console.log("    assert dump_of(" + bloodString(source) + ", " + bloodLang(file) + ")");
    console.log("        == " + bloodString(dump(file)));
    console.log("}\n");
  }
  process.exit(0);
}

// Runs fknip-ast on `batch` and returns one Buffer per file: its dump, or null from
// the file on which fknip-ast stopped (a crash) onwards.
function runFknip(batch, tmp) {
  const listFile = path.join(tmp, "files.txt");
  const outFile = path.join(tmp, "out.txt");
  fs.writeFileSync(listFile, batch.join("\n") + "\n");
  const fd = fs.openSync(outFile, "w");
  spawnSync(options.fknip, ["--list", listFile], { stdio: ["ignore", fd, "ignore"] });
  fs.closeSync(fd);
  const output = fs.readFileSync(outFile);
  const dumps = new Array(batch.length).fill(null);
  let pos = 0;
  for (let i = 0; i < batch.length; i++) {
    const header = Buffer.from("== " + batch[i] + "\n");
    if (output.length < pos + header.length || output.compare(header, 0, header.length, pos, pos + header.length) !== 0) break;
    const from = pos + header.length;
    // No line of a dump starts with "== ": the next header ends this dump.
    let to = output.length;
    if (i + 1 < batch.length) {
      const next = output.indexOf("\n== " + batch[i + 1] + "\n", from - 1);
      if (next >= 0) to = next + 1;
    }
    // A whole dump ends with its `errors N` line.
    const tail = output.subarray(Math.max(from, to - 32), to).toString("latin1");
    if (!/(^|\n)(errors \d+|ERROR [^\n]*)\n$/.test(tail)) break;
    dumps[i] = output.subarray(from, to);
    pos = to;
  }
  return dumps;
}

// The dump with its `errors N` line reduced to none/some.
function normalize(text) {
  return text.replace(/\nerrors (\d+)\n$/, (m, n) => "\nerrors " + (n === "0" ? "none" : "some") + "\n");
}

const gaveUp = text => /^0 Program 0 0\n/.test(text) && !/\nerrors 0\n$/.test(text);

function firstDifference(expected, actual) {
  const a = expected.split("\n");
  const b = actual.split("\n");
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return { line: i + 1, expected: a[i] === undefined ? "<end>" : a[i], actual: b[i] === undefined ? "<end>" : b[i], context: a.slice(Math.max(0, i - 3), i) };
}

const nodeType = line => {
  const m = /^\d+ (\S+)/.exec(line);
  return m ? m[1] : line.split(" ")[0];
};

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ast-diff-"));
let identical = 0;
let gaveUpBoth = 0;
let crashed = 0;
const failures = [];
const groups = new Map();

function compare(file, actualBuffer) {
  let expected;
  try {
    expected = dump(file);
  } catch (e) {
    failures.push({ file, line: 0, expected: "<oxc-ast.cjs failed: " + e.message + ">", actual: "", context: [] });
    return;
  }
  if (actualBuffer === null) {
    crashed++;
    record(file, { line: 0, expected: expected.split("\n")[0], actual: "<fknip-ast crashed or printed nothing>", context: [] }, "CRASH");
    return;
  }
  const expectedBuffer = Buffer.from(expected);
  if (expectedBuffer.equals(actualBuffer)) {
    identical++;
    return;
  }
  const actual = actualBuffer.toString();
  if (gaveUp(expected)) {
    if (gaveUp(actual)) {
      gaveUpBoth++;
      return;
    }
  } else if (normalize(expected) === normalize(actual)) {
    identical++;
    return;
  }
  const diff = firstDifference(normalize(expected), normalize(actual));
  record(file, diff, nodeType(diff.expected) + " / " + nodeType(diff.actual));
}

function record(file, diff, group) {
  failures.push({ file, ...diff });
  if (!groups.has(group)) groups.set(group, []);
  groups.get(group).push(file);
}

// Batches of at most 200 files or 16 MB of source, so one crash loses little.
let batch = [];
let batchBytes = 0;
function flush() {
  if (batch.length === 0) return;
  let pending = batch;
  batch = [];
  batchBytes = 0;
  while (pending.length > 0) {
    const dumps = runFknip(pending, tmp);
    let done = 0;
    while (done < pending.length && dumps[done] !== null) {
      compare(pending[done], dumps[done]);
      done++;
    }
    if (done < pending.length) {
      // fknip stopped at this file: report it and carry on after it.
      compare(pending[done], null);
      done++;
    }
    pending = pending.slice(done);
  }
}
for (const file of files) {
  let size = 0;
  try {
    size = fs.statSync(file).size;
  } catch {}
  batch.push(file);
  batchBytes += size;
  if (batch.length >= 200 || batchBytes >= 16 << 20) flush();
}
flush();
fs.rmSync(tmp, { recursive: true, force: true });

if (options.show) {
  const f = failures[0];
  if (!f) console.log("identical: " + options.show);
  else {
    console.log(f.file + ": line " + f.line);
    for (const c of f.context) console.log("      " + c);
    console.log("  oxc:   " + f.expected);
    console.log("  fknip: " + f.actual);
  }
  process.exit(f ? 1 : 0);
}

if (!options.quiet) {
  for (const f of failures.slice(0, options.max)) {
    console.log(f.file + ": line " + f.line);
    console.log("  oxc:   " + f.expected);
    console.log("  fknip: " + f.actual);
  }
  if (failures.length > options.max) console.log("... and " + (failures.length - options.max) + " more failing files");
}
if (options.list) fs.writeFileSync(options.list, failures.map(f => f.file).join("\n") + (failures.length ? "\n" : ""));

const passed = identical + gaveUpBoth;
console.log("files: " + files.length + "  passed: " + passed + " (identical: " + identical + ", both gave up: " + gaveUpBoth + ")  failed: " + failures.length + (crashed ? "  (fknip crashed on " + crashed + ")" : ""));
if (groups.size > 0) {
  console.log("first difference by node type (oxc / fknip):");
  const sorted = [...groups.entries()].sort((a, b) => b[1].length - a[1].length);
  for (const [group, list] of sorted) console.log("  " + String(list.length).padStart(5) + "  " + group + "   e.g. " + list[0]);
}
process.exit(failures.length === 0 ? 0 : 1);
