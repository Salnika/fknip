#!/usr/bin/env node
// Dev tool: checks the `fknip.data` readers and the JSON writer against the JavaScript
// libraries knip uses. For every input, Node parses it with the real library and prints
// `JSON.stringify(value)`; `build/fknip-data` parses the same input and prints `to_json`.
// The two lines must be the same bytes, and when one side refuses the input the other must
// refuse it too.
//
//   blood build apps/fknip-data -o build/fknip-data
//   node tools/layers/data/diff.cjs                    # every format, corpus + hand-written cases
//   node tools/layers/data/diff.cjs yaml toml          # only these formats
//   node tools/layers/data/diff.cjs json --show 5      # print the first 5 differences in full
//
// Options:
//   --bin PATH        the dev binary (default build/fknip-data)
//   --ref DIR         where knip-src and knip-bin live (default: tools/reference.cjs)
//   --known           list the known differences met, with their reasons
//   --json5 DIR       a copy of the `json5` npm package to use as the JSON5 oracle (default:
//                     $FKNIP_JSON5, else the hand-written expectations only)
//   --no-corpus       only the hand-written cases
//   --no-cases        only the corpus files
//   --show N          print N differences per format in full (default 3)
//   --dump DIR        keep the generated case files in DIR
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const cases = require("./cases.cjs");
const reference = require("../../reference.cjs");

const args = process.argv.slice(2);
const opt = { bin: path.join(__dirname, "../../..", "build", "fknip-data"), ref: reference.REF, json5: process.env.FKNIP_JSON5 || "", corpus: true, cases: true, show: 3, dump: "" };
const wanted = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === "--bin") opt.bin = args[++i];
  else if (a === "--ref") opt.ref = args[++i];
  else if (a === "--json5") opt.json5 = args[++i];
  else if (a === "--known") opt.known = true;
  else if (a === "--no-corpus") opt.corpus = false;
  else if (a === "--no-cases") opt.cases = false;
  else if (a === "--show") opt.show = Number(args[++i]);
  else if (a === "--dump") opt.dump = args[++i];
  else wanted.push(a);
}

const nodeModules = path.join(opt.ref, "knip-bin", "node_modules");
const roots = [path.join(opt.ref, "knip-src"), nodeModules];

// Every file under `dir` whose name satisfies `keep`. Symlinks are not followed.
function walk(dir, keep, out) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, keep, out);
    else if (e.isFile() && keep(e.name)) out.push(p);
  }
  return out;
}

const byExt = (...exts) => name => exts.some(ext => name.endsWith(ext));
const corpus = keep => (opt.corpus ? roots.flatMap(root => walk(root, keep, [])).sort() : []);

// What `JSON.stringify` prints, or "ERROR" when the library refuses the input or the value
// cannot be printed (a cycle). `undefined` prints as the empty line fknip prints for it.
function show(produce) {
  try {
    const text = stringify(produce());
    return text === undefined ? "" : text;
  } catch {
    return "ERROR";
  }
}

// `JSON.stringify(value)`, also for values nested deeper than V8's stack allows: those are
// printed by a loop that follows the same rules (key order, `toJSON`, what is left out).
function stringify(value) {
  try {
    return JSON.stringify(value);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
  }
  const unprintable = v => v === undefined || typeof v === "function" || typeof v === "symbol";
  const resolve = v => (v !== null && typeof v === "object" && typeof v.toJSON === "function" ? v.toJSON() : v);
  let out = "";
  const open = new Set();
  // Frames: { value, keys (objects only), index, printed }
  const frames = [];
  let current = resolve(value);
  if (unprintable(current)) return undefined;
  for (;;) {
    if (current === null || typeof current !== "object") {
      out += unprintable(current) ? "null" : JSON.stringify(current);
    } else {
      if (open.has(current)) throw new TypeError("cycle");
      open.add(current);
      const isArray = Array.isArray(current);
      out += isArray ? "[" : "{";
      frames.push({ value: current, keys: isArray ? null : Object.keys(current), index: 0, printed: 0 });
    }
    let found = false;
    while (!found) {
      const frame = frames[frames.length - 1];
      if (!frame) return out;
      if (frame.keys === null) {
        if (frame.index < frame.value.length) {
          if (frame.index > 0) out += ",";
          current = resolve(frame.value[frame.index++]);
          found = true;
        } else {
          out += "]";
          open.delete(frame.value);
          frames.pop();
        }
      } else {
        let next;
        while (frame.index < frame.keys.length) {
          const key = frame.keys[frame.index++];
          const v = resolve(frame.value[key]);
          if (!unprintable(v)) {
            next = { key, v };
            break;
          }
        }
        if (next) {
          if (frame.printed++ > 0) out += ",";
          out += `${JSON.stringify(next.key)}:`;
          current = next.v;
          found = true;
        } else {
          out += "}";
          open.delete(frame.value);
          frames.pop();
        }
      }
    }
  }
}

async function main() {
  const { default: stripJsonComments } = await import(path.join(nodeModules, "strip-json-comments", "index.js"));
  const YAML = require(path.join(nodeModules, "yaml"));
  const TOML = require(path.join(nodeModules, "smol-toml"));
  let JSON5 = null;
  if (opt.json5) JSON5 = require(opt.json5);

  // knip's own loaders (util/fs.ts, util/loader.ts), kept word for word in behaviour.
  const parseJSONC = text => JSON.parse(stripJsonComments(text, { trailingCommas: true, whitespace: false }));
  const parseYAML = text => YAML.parse(text, { logLevel: "error" });
  const loadJSON = text => {
    const contents = text.replace(/^\uFEFF/, "");
    try {
      return JSON.parse(contents);
    } catch {
      return parseJSONC(contents);
    }
  };

  const formats = {
    // `--format` of the binary -> { files, oracle, cases }
    json: {
      files: () => corpus(byExt(".json")),
      oracle: text => show(() => JSON.parse(text.replace(/^\uFEFF/, ""))),
      cases: cases.json,
    },
    jsonc: {
      files: () => corpus(byExt(".json", ".jsonc", ".json5")),
      oracle: text => show(() => parseJSONC(text)),
      cases: cases.jsonc,
    },
    "json-or-jsonc": {
      files: () => corpus(byExt(".json")),
      oracle: text => show(() => loadJSON(text)),
      cases: [...cases.json, ...cases.jsonc],
    },
    strip: {
      files: () => corpus(byExt(".json", ".jsonc", ".json5")),
      oracle: text => JSON.stringify(stripJsonComments(text)),
      cases: cases.jsonc,
    },
    "strip-commas": {
      files: () => corpus(byExt(".json", ".jsonc", ".json5")),
      oracle: text => JSON.stringify(stripJsonComments(text, { trailingCommas: true })),
      cases: cases.jsonc,
    },
    "strip-compact": {
      files: () => corpus(byExt(".json", ".jsonc", ".json5")),
      oracle: text => JSON.stringify(stripJsonComments(text, { trailingCommas: true, whitespace: false })),
      cases: cases.jsonc,
    },
    ...Object.fromEntries(
      [0, 1, 2, 4, 10, 12, "tab"].map(indent => [
        `pretty-${indent}`,
        {
          // The JSON writer with an indent, on a slice of the corpus and on every case.
          files: () => corpus(byExt(".json")).filter((_, i) => i % 7 === 0),
          oracle: text => {
            let value;
            try {
              value = JSON.parse(text.replace(/^\uFEFF/, ""));
            } catch {
              return "ERROR";
            }
            let pretty;
            try {
              pretty = JSON.stringify(value, null, indent === "tab" ? "\t" : indent);
            } catch {
              return null; // nested too deep for V8 to print: nothing to compare with
            }
            return JSON.stringify(pretty);
          },
          cases: cases.json,
          // An indented print grows with the square of the nesting depth (V8 gives up on
          // deep values anyway): keep the deep cases out of this comparison.
          accept: text => nesting(text) <= 500,
        },
      ])
    ),
    json5: {
      files: () => (JSON5 ? corpus(byExt(".json", ".jsonc", ".json5")) : []),
      oracle: JSON5 ? text => show(() => JSON5.parse(text)) : null,
      cases: cases.json5,
      expected: cases.json5Expected,
    },
    yaml: {
      files: () => corpus(byExt(".yml", ".yaml")),
      oracle: text => show(() => parseYAML(text)),
      cases: cases.yaml,
    },
    "yaml-all": {
      files: () => corpus(byExt(".yml", ".yaml")),
      oracle: text =>
        show(() =>
          YAML.parseAllDocuments(text, { logLevel: "error" }).map(document => {
            if (document.errors.length > 0) throw document.errors[0];
            return document.toJS();
          })
        ),
      cases: cases.yaml,
    },
    rc: {
      // A file whose name ends in `rc`: JSON with comments first, YAML when that fails.
      files: () => corpus(name => name.endsWith("rc")),
      oracle: text =>
        show(() => {
          try {
            return parseJSONC(text);
          } catch {
            return parseYAML(text);
          }
        }),
      cases: [...cases.jsonc, ...cases.yaml],
    },
    toml: {
      files: () => corpus(byExt(".toml")),
      oracle: text => show(() => TOML.parse(text)),
      cases: cases.toml,
    },
  };

  const names = wanted.length > 0 ? wanted : Object.keys(formats);
  const scratch = opt.dump || fs.mkdtempSync(path.join(os.tmpdir(), "fknip-data-diff-"));
  fs.mkdirSync(scratch, { recursive: true });
  let failed = 0;
  for (const name of names) {
    const format = formats[name];
    if (!format) {
      console.error(`unknown format ${name}; known: ${Object.keys(formats).join(", ")}`);
      process.exitCode = 2;
      continue;
    }
    // Inputs: corpus files as they are, hand-written cases written to files.
    const inputs = format.files().map(file => ({ file, label: file }));
    if (opt.cases) {
      const dir = path.join(scratch, name);
      fs.mkdirSync(dir, { recursive: true });
      (format.cases || []).forEach((text, i) => {
        const file = path.join(dir, `case-${String(i).padStart(4, "0")}.txt`);
        fs.writeFileSync(file, text);
        inputs.push({ file, label: `case ${i}: ${JSON.stringify(text.length > 120 ? `${text.slice(0, 120)}...` : text)}`, index: i });
      });
    }
    if (format.accept) {
      for (let i = inputs.length - 1; i >= 0; i--) {
        if (!format.accept(fs.readFileSync(inputs[i].file).toString())) inputs.splice(i, 1);
      }
    }
    if (inputs.length === 0) {
      console.log(`${name}: nothing to compare`);
      continue;
    }
    const list = path.join(scratch, `${name}.list`);
    fs.writeFileSync(list, `${inputs.map(input => input.file).join("\n")}\n`);
    let stdout;
    try {
      stdout = execFileSync(opt.bin, ["--format", name, "--list", list], { maxBuffer: 1 << 30 }).toString();
    } catch (error) {
      console.log(`${name}: the binary failed: ${error.message.split("\n")[0]}`);
      failed++;
      continue;
    }
    const got = stdout.split("\n");
    let pass = 0;
    let skipped = 0;
    const diffs = [];
    // Known differences (see `known` in data-cases.cjs): reason -> how many inputs.
    const knownDiffs = new Map();
    inputs.forEach((input, i) => {
      // Node reads a file the way knip does: bytes that are not UTF-8 become U+FFFD.
      const text = fs.readFileSync(input.file).toString();
      let want;
      if (format.expected && input.index !== undefined && format.expected[input.index] !== undefined) {
        want = format.expected[input.index];
        if (format.oracle) {
          const real = format.oracle(text);
          if (real !== want) diffs.push({ input, want: real, got: `(hand-written expectation) ${want}` });
        }
      } else if (format.oracle) {
        want = format.oracle(text);
        if (want === null) {
          skipped++;
          return;
        }
      } else {
        skipped++;
        return;
      }
      if (got[i] === want) {
        pass++;
        return;
      }
      const rule = (cases.known[name] || []).find(([applies]) => applies(text));
      if (rule) knownDiffs.set(rule[1], (knownDiffs.get(rule[1]) || 0) + 1);
      else diffs.push({ input, want, got: got[i] });
    });
    const total = inputs.length - skipped;
    const caseCount = inputs.filter(input => input.index !== undefined).length;
    const knownCount = [...knownDiffs.values()].reduce((sum, count) => sum + count, 0);
    console.log(
      `${name}: ${pass}/${total} identical, ${knownCount} known differences, ${diffs.length} unexpected (${inputs.length - caseCount} corpus files, ${caseCount} cases${skipped ? `, ${skipped} without oracle` : ""})`
    );
    if (opt.known) for (const [reason, count] of knownDiffs) console.log(`  known x${count}: ${reason}`);
    if (diffs.length > 0) failed++;
    for (const diff of diffs.slice(0, opt.show)) {
      console.log(`  DIFF ${diff.input.label}`);
      console.log(`    want ${clip(diff.want)}`);
      console.log(`    got  ${clip(diff.got)}`);
    }
    if (diffs.length > opt.show) console.log(`  ... and ${diffs.length - opt.show} more`);
  }
  if (!opt.dump) fs.rmSync(scratch, { recursive: true, force: true });
  if (failed > 0) process.exitCode = 1;
}

// How deep the brackets of `text` nest (brackets inside strings count too: this only has
// to be an upper bound).
function nesting(text) {
  let depth = 0;
  let deepest = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 0x5b || c === 0x7b) {
      if (++depth > deepest) deepest = depth;
    } else if (c === 0x5d || c === 0x7d) depth--;
  }
  return deepest;
}

// Long lines are cut so a difference stays readable.
function clip(text) {
  if (text === undefined) return "(no output line)";
  return text.length > 300 ? `${text.slice(0, 300)}... (${text.length} chars)` : text;
}

main();
