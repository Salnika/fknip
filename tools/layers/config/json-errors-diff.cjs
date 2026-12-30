#!/usr/bin/env node
// Dev tool: compares `fknip.config.json_parse_error` with the message of Node's JSON.parse.
//
// knip prints that message when a package.json is not valid JSON, so fknip has to word
// the problem the way V8 does. The texts are made here: fixed ones for each kind of
// mistake, then valid JSON documents damaged at random (a character removed, replaced,
// inserted or the text cut), from a fixed seed.
//
//   node tools/layers/config/json-errors-diff.cjs [--count N] [--show N]
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { spawnSync } = require("node:child_process");

const args = process.argv.slice(2);
const value = (name, fallback) => (args.includes(name) ? Number(args[args.indexOf(name) + 1]) : fallback);
const count = value("--count", 20000);
const show = value("--show", 10);
const bin = path.join(__dirname, "../../../build/fknip-config");

let seed = 12345;
const random = n => {
  seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
  return (seed >>> 8) % n;
};
const pick = list => list[random(list.length)];

const fixed = [
  "", " ", "{", "}", "[", "]", "{]", "[}", ":", ",", "x", "tru", "truE", "true x", "nul", "nulL", "falsy", "t", "n1", 'n"', "NaN", "Infinity", "undefined", "[object Object]", " NaN",
  "-", "-x", "- 1", "01", "-01", "1.", "1.x", "1e", "1e+", "1E-x", "0x10", "1 2", "--1", "+1", ".5", "0.", "00", "-0", "1e5", "-Infinity",
  '"', '"abc', '"a\nb"', '"a\tb"', '"\\', '"\\x"', '"\\u12"', '"\\u12G4"', '"\\u', '"\\"', "'a'", '"a" "b"', '"\u0001"', '"\\é"',
  '{"a"', '{"a":', '{"a":1', '{"a":1,', '{"a":1,}', '{a:1}', "{'a':1}", '{"a" 1}', '{"a":1 "b":2}', '{"a":1,,}', '{,}', '{1:2}', '{"a":1]', '{"a":}', '{"a"::1}', '{"a":1}}', '{"a":tru}',
  "[1", "[1,", "[1,]", "[,]", "[1 2]", "[1}", "[1,,2]", '["a" "b"]', "[1]]", "[[]", "[1]x", "[nul]", "[-]", "[1.]",
  '{\n  "name": "x",\n  // comment\n  "version": "1"\n}', '{\n  "name": "x",\n}', '{\r\n  "name": "x",\r\n}', '{\r  "a": 1,\r}', "/* c */ {}", "\ufeff{}", "{}\u00a0", "é", "😀", '{"😀😀😀😀😀😀😀😀": x😀😀😀😀😀😀😀😀😀😀😀}', '{"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa": é}',
  "                         x                         ", "xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaax", "12345678901234567890x", "1234567890123456789x", "[1234567890,x234567890]", "[123456789,x1234567890]",
];
const documents = [
  { name: "pkg", version: "1.0.0", scripts: { build: "tsc -p .", test: "node --test" }, workspaces: ["packages/*"], private: true },
  [1, -2.5, 3e10, 1e-3, 0, -0, true, false, null, "a\"b\\c\n", "é😀", [], {}, [[]], { a: { b: [null] } }],
  { "": 0, "é": "ü", deep: [[[{ x: [1, 2, { y: "z" }] }]]] },
  "text",
  42,
  true,
];
const alphabet = [..."{}[]:,\"'\\-+.0123456789eEtrufalsn \n\r\t/x*é😀\u0001"];
const damage = text => {
  const chars = [...text];
  const at = random(chars.length + 1);
  switch (random(5)) {
    case 0:
      chars.splice(at, 1);
      break;
    case 1:
      chars.splice(at, 1, pick(alphabet));
      break;
    case 2:
      chars.splice(at, 0, pick(alphabet));
      break;
    case 3:
      chars.length = at;
      break;
    default:
      chars.splice(at, 1 + random(4));
  }
  return chars.join("");
};
const texts = [...fixed];
while (texts.length < count) {
  const doc = pick(documents);
  let text = JSON.stringify(doc, null, pick([0, 0, 2, "\t"]));
  if (random(4) === 0) text = text.replaceAll("\n", "\r\n");
  for (let n = 1 + random(2); n > 0; n--) text = damage(text);
  texts.push(text);
}

const expected = texts.map(text => {
  try {
    JSON.parse(text);
    return null;
  } catch (error) {
    // What ends up on a terminal: half a surrogate pair is written as U+FFFD.
    return Buffer.from(error.message, "utf8").toString("utf8");
  }
});
const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "config-json-")), "texts.json");
fs.writeFileSync(file, JSON.stringify(texts));
const run = spawnSync(bin, ["--json-errors", file], { encoding: "utf8", maxBuffer: 1 << 30 });
fs.rmSync(path.dirname(file), { recursive: true, force: true });
const actual = run.stdout.split("\n").filter(Boolean).map(line => JSON.parse(line));
let same = 0;
let shown = 0;
let invalid = 0;
for (let i = 0; i < texts.length; i++) {
  if (expected[i] !== null) invalid++;
  if (expected[i] === actual[i]) same++;
  else if (shown++ < show) console.log(`${JSON.stringify(texts[i])}\n  node : ${JSON.stringify(expected[i])}\n  fknip: ${JSON.stringify(actual[i])}`);
}
console.log(`${same}/${texts.length} texts get the same answer (${invalid} of them are not valid JSON)`);
process.exit(same === texts.length ? 0 : 1);
