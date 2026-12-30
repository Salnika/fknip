#!/usr/bin/env node
// Dev tool: compares how `fknip.config` and the real knip fail (or warn) on small projects
// made for the purpose: a missing or broken package.json, a broken configuration file,
// unknown configuration keys, unknown issue types, `--workspace` values that match
// nothing, flags that contradict each other, bad numbers, command line mistakes.
//
// Each project is written to a temporary directory; the real knip and
// `build/fknip-config` are run in it with the same flags. Compared: the exit status
// (only when knip fails: when it runs to the end its status counts issues, which this
// layer does not know), standard error, and, when knip fails, standard output with
// knip's version of the help text ("knip" for "fknip").
//
//   node tools/layers/config/errors-diff.cjs [--show] [--only SUBSTR]
//
// A scenario marked `reason: true` compares standard error without its `Reason:` part:
// that part is the message of the YAML or TOML parser with a picture of the place, and
// fknip's readers word their messages differently from `yaml` and `smol-toml`. (The
// messages of JSON.parse are reproduced: see tools/layers/config/json-errors-diff.cjs.)
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { spawnSync } = require("node:child_process");
const reference = require("../../reference.cjs");

const KNIP = reference.KNIP_BIN;
const args = process.argv.slice(2);
const bin = path.join(__dirname, "../../../build/fknip-config");
const show = args.includes("--show");
const only = args.includes("--only") ? args[args.indexOf("--only") + 1] : "";

const pkg = (extra = {}) => JSON.stringify({ name: "root", ...extra }, null, 2);
const mono = { "package.json": pkg({ workspaces: ["packages/*"] }), "packages/a/package.json": pkg({ name: "@scope/a" }), "packages/b/package.json": pkg({ name: "b" }) };
const scenarios = [
  { name: "no package.json", files: { "index.js": "" } },
  { name: "package.json is not JSON", files: { "package.json": "{ name: " } },
  { name: "package.json is empty", files: { "package.json": "" } },
  { name: "package.json is an array", files: { "package.json": "[]" } },
  { name: "package.json has comments", files: { "package.json": '{ /* c */ "name": "x", }' } },
  { name: "knip.json is not JSON", files: { "package.json": pkg(), "knip.json": "{ entry: [" } },
  { name: "knip.json is an array", files: { "package.json": pkg(), "knip.json": "[]" } },
  { name: "knip.json is a string", files: { "package.json": pkg(), "knip.json": '"x"' } },
  { name: "knip.jsonc has comments", files: { "package.json": pkg(), "knip.jsonc": '{ // c\n "entry": ["a.js"], }' } },
  { name: "knip.json5 broken", files: { "package.json": pkg(), "knip.json5": "{ entry: [ }" } },
  { name: "knip.yaml broken", files: { "package.json": pkg(), "knip.yaml": "entry: [a\n  b: : c" }, flags: ["-c", "knip.yaml"], reason: true },
  { name: "knip.toml broken", files: { "package.json": pkg(), "knip.toml": "entry = [" }, flags: ["-c", "knip.toml"], reason: true },
  { name: ".knip.json found", files: { "package.json": pkg(), ".knip.json": '{"entry":["x.js"]}' } },
  { name: "unknown root key", files: { "package.json": pkg(), "knip.json": '{"entri":["a.js"]}' } },
  { name: "two unknown root keys", files: { "package.json": pkg(), "knip.json": '{"entri":["a.js"],"projekt":1}' } },
  { name: "unknown key in package.json#knip", files: { "package.json": pkg({ knip: { nope: true } }) } },
  { name: "wrong type for entry", files: { "package.json": pkg(), "knip.json": '{"entry":5}' } },
  { name: "wrong type in entry array", files: { "package.json": pkg(), "knip.json": '{"entry":["a",5]}' } },
  { name: "wrong type for ignoreExportsUsedInFile", files: { "package.json": pkg(), "knip.json": '{"ignoreExportsUsedInFile":{"klass":true}}' } },
  { name: "wrong type for rules", files: { "package.json": pkg(), "knip.json": '{"rules":{"files":"fatal"}}' } },
  { name: "unknown rule", files: { "package.json": pkg(), "knip.json": '{"rules":{"filez":"error"}}' } },
  { name: "unknown key in workspace", files: { ...mono, "knip.json": '{"workspaces":{"packages/a":{"entri":[]}}}' } },
  { name: "wrong plugin config", files: { "package.json": pkg(), "knip.json": '{"eslint":5}' } },
  { name: "unknown key in plugin config", files: { "package.json": pkg(), "knip.json": '{"eslint":{"konfig":"x"}}' } },
  { name: "wrong type for ignoreIssues", files: { "package.json": pkg(), "knip.json": '{"ignoreIssues":{"a.js":["nope"]}}' } },
  { name: "wrong type for workspaces", files: { "package.json": pkg(), "knip.json": '{"workspaces":[]}' } },
  { name: "wrong type for cycles", files: { "package.json": pkg(), "knip.json": '{"cycles":{"allow":"x","more":1}}' } },
  { name: "wrong type for compilers", files: { "package.json": pkg(), "knip.json": '{"compilers":{"css":5}}' } },
  { name: "wrong type for tags and treatConfigHintsAsErrors", files: { "package.json": pkg(), "knip.json": '{"tags":"x","treatConfigHintsAsErrors":"yes"}' } },
  { name: "unknown issue type in config include", files: { "package.json": pkg(), "knip.json": '{"include":["files","nope"],"exclude":["zzz"]}' } },
  { name: "unknown issue type in config, then an unknown key", files: { "package.json": pkg(), "knip.json": '{"include":["nope"],"entri":1}' } },
  { name: "unknown issue type in config, then a bad number", files: { "package.json": pkg(), "knip.json": '{"exclude":["nope"]}' }, flags: ["--max-issues", "x"] },
  { name: "unknown issue type in config, then in --include", files: { "package.json": pkg(), "knip.json": '{"exclude":["nope"]}' }, flags: ["--include", "nope"] },
  { name: "broken workspace manifest, then a selector that matches nothing", files: { ...mono, "packages/c/package.json": "{ nope" }, flags: ["--workspace", "packages/zzz"] },
  { name: "unknown issue type in --include", files: { "package.json": pkg() }, flags: ["--include", "nope"] },
  { name: "unknown issue type in --exclude", files: { "package.json": pkg() }, flags: ["--exclude", "files,nope"] },
  { name: "--workspace package name matches nothing", files: mono, flags: ["--workspace", "nope"] },
  { name: "--workspace directory not found", files: mono, flags: ["--workspace", "packages/nope"] },
  { name: "--workspace directory glob matches nothing", files: mono, flags: ["--workspace", "./nope/*"] },
  { name: "--workspace name glob matches nothing", files: mono, flags: ["--workspace", "@nope/*"] },
  { name: "--workspace negated matches nothing", files: mono, flags: ["--workspace", "!nope"] },
  { name: "--workspace by package name", files: mono, flags: ["--workspace", "@scope/a"] },
  { name: "--workspace existing directory", files: mono, flags: ["-W", "packages/b"] },
  { name: "--workspace in a project without workspaces", files: { "package.json": pkg() }, flags: ["--workspace", "x"] },
  { name: "workspace manifest is not JSON", files: { ...mono, "packages/c/package.json": "{ nope" } },
  { name: "workspace manifest without a name", files: { ...mono, "packages/c/package.json": "{}" } },
  { name: "--fix with --suppress-all", files: { "package.json": pkg() }, flags: ["--fix", "--suppress-all"] },
  { name: "--fix-type with --prune-suppressions", files: { "package.json": pkg() }, flags: ["--fix-type", "exports", "--prune-suppressions"] },
  { name: "--format with --suppress-all", files: { "package.json": pkg() }, flags: ["--format", "--suppress-all"] },
  { name: "--max-issues abc", files: { "package.json": pkg() }, flags: ["--max-issues", "abc"] },
  { name: "--max-issues -1", files: { "package.json": pkg() }, flags: ["--max-issues=-1"] },
  { name: "--max-issues 1.5", files: { "package.json": pkg() }, flags: ["--max-issues", "1.5"] },
  { name: "--max-issues empty", files: { "package.json": pkg() }, flags: ["--max-issues="] },
  { name: "--max-show-issues x", files: { "package.json": pkg() }, flags: ["--max-show-issues", "x"] },
  { name: "--config missing file", files: { "package.json": pkg() }, flags: ["--config", "nope.json"] },
  { name: "--config a directory", files: { "package.json": pkg(), "dir/x": "" }, flags: ["--config", "dir"] },
  { name: "--directory missing", files: { "package.json": pkg() }, flags: ["--directory", "nope"] },
  { name: "--tsConfig missing", files: { "package.json": pkg() }, flags: ["--tsConfig", "nope.json"] },
  { name: "unknown option", files: { "package.json": pkg() }, flags: ["--nope"] },
  { name: "unknown short option", files: { "package.json": pkg() }, flags: ["-x"] },
  { name: "option without its value", files: { "package.json": pkg() }, flags: ["--config"] },
  { name: "short option without its value", files: { "package.json": pkg() }, flags: ["-c"] },
  { name: "flag given a value", files: { "package.json": pkg() }, flags: ["--production=yes"] },
  { name: "value looks like an option", files: { "package.json": pkg() }, flags: ["--config", "-x"] },
  { name: "positional argument", files: { "package.json": pkg() }, flags: ["src"] },
  { name: "positional after --", files: { "package.json": pkg() }, flags: ["--", "src"] },
];

// The text up to its `Reason:` line (the reason of a YAML or TOML failure has several lines).
const dropReason = text => (text.includes("\nReason: ") ? text.slice(0, text.indexOf("\nReason: ") + 1) : text);
let same = 0;
let total = 0;
for (const s of scenarios) {
  if (only && !s.name.includes(only)) continue;
  total++;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "config-errors-"));
  for (const [file, text] of Object.entries(s.files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  }
  const flags = s.flags || [];
  const env = { ...process.env, NO_COLOR: "1", CI: "" };
  const knip = spawnSync(process.execPath, [KNIP, ...flags], { cwd: dir, encoding: "utf8", env });
  const fknip = spawnSync(bin, [dir, "--", ...flags], { encoding: "utf8" });
  const failed = knip.status !== 0 && /^(ERROR:|Unknown option|Option |Unexpected argument)/m.test(knip.stderr);
  const clean = text => {
    let out = text.split(fs.realpathSync(dir)).join("DIR").split(dir).join("DIR");
    if (s.reason) out = dropReason(out);
    return out;
  };
  const diffs = [];
  // When knip runs to the end its standard error also has what later stages print
  // (configuration hints): only the warnings are this layer's.
  const warnings = text => (failed ? text : text.split("\n").filter(line => line.startsWith("WARNING: ")).join("\n"));
  if (warnings(clean(knip.stderr)) !== warnings(clean(fknip.stderr))) diffs.push(["stderr", warnings(clean(knip.stderr)), warnings(clean(fknip.stderr))]);
  if (failed) {
    if (knip.status !== fknip.status) diffs.push(["status", knip.status, fknip.status]);
    // fknip-config prints the events it got to before the failure.
    const out = fknip.stdout.split("\n").filter(line => !line.startsWith('{"t":"')).join("\n").replaceAll("fknip", "knip");
    if (knip.stdout !== out) diffs.push(["stdout", knip.stdout, out]);
  } else if (fknip.status !== 0) {
    diffs.push(["status", `${knip.status} (knip ran to the end)`, fknip.status]);
  }
  if (diffs.length === 0) same++;
  if (diffs.length || show) {
    console.log(`${diffs.length ? "DIFF" : "same"} ${s.name}  [${flags.join(" ")}]  knip: ${failed ? `fails with ${knip.status}` : "runs"}`);
    if (show && !diffs.length) console.log(`     ${JSON.stringify(knip.stderr.split(dir).join("DIR"))}\n     ${JSON.stringify(fknip.stderr.split(dir).join("DIR"))}`);
    for (const [what, a, b] of diffs) console.log(`     ${what}\n       knip : ${JSON.stringify(a)}\n       fknip: ${JSON.stringify(b)}`);
  }
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log(`${same}/${total} scenarios identical`);
process.exit(same === total ? 0 : 1);
