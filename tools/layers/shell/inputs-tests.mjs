// Translates knip's own tests of the binaries layer into Blood tests.
//
// Runs knip's test files (test/util/{get-inputs-from-scripts,npx,npm-exec,binary-policy,
// scripts}.test.ts of the knip checkout) with `_getInputsFromScripts`, `getScriptCommands`
// and `createManifest` replaced by recording wrappers, so every call becomes a job (see
// apps/fknip-sh/inputs_job.blood) with the value the test asserts. Then runs
// `build/fknip-sh --inputs` on the jobs and writes, for every job whose result is the
// same as knip's, a Blood assertion into apps/fknip-sh/knip_NAME_tests.blood (one test
// per knip test, same title). Jobs that differ are printed and left out: fix them and run
// this again.
//
// Usage: node tools/layers/shell/inputs-tests.mjs [--check]    (--check: compare only, write nothing)
import reference from "../../reference.cjs";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const REF = reference.REF;
const ROOT = new URL("../../..", import.meta.url).pathname;
const KNIP = `${REF}/knip-src/packages/knip`;
const DIST = `${REF}/knip-bin/node_modules/knip/dist`;
const WORK = join(ROOT, "build/shell/knip-tests");
const FILES = ["get-inputs-from-scripts", "npx", "npm-exec", "binary-policy", "scripts"];
const checkOnly = process.argv.includes("--check");

rmSync(WORK, { recursive: true, force: true });
mkdirSync(WORK, { recursive: true });

// ---- the recording wrappers ----
writeFileSync(
  join(WORK, "recorder.mjs"),
  `
import { _getInputsFromScripts as realInputs } from ${JSON.stringify(`${DIST}/binaries/index.js`)};
import { getScriptCommands as realCommands } from ${JSON.stringify(`${DIST}/binaries/plugins.js`)};
import { createManifest as realManifest } from ${JSON.stringify(`${DIST}/util/package-json.js`)};
import { join as realJoin } from ${JSON.stringify(`${DIST}/util/path.js`)};
// knip's tests run in the package directory: a relative directory is one in it.
export const resolve = id => (id.startsWith("/") ? id : realJoin(${JSON.stringify(KNIP)}, id));
export const records = [];
export const tests = [];
let current = "";
const raws = new WeakMap();
export const createManifest = raw => {
  const manifest = realManifest(raw);
  raws.set(manifest, raw);
  return manifest;
};
const rawOf = manifest => (manifest ? (raws.get(manifest) ?? { scripts: manifest.scripts }) : null);
export default function test(name, fn) {
  tests.push({ name, fn });
}
export const runTests = async () => {
  for (const { name, fn } of tests) {
    current = name;
    try {
      await fn();
    } catch (error) {
      console.error("knip's own test fails: " + name + ": " + String(error?.message).slice(0, 300));
    }
  }
};
export const _getInputsFromScripts = (scripts, options) => {
  const manifests = {};
  const getManifest = options.getManifest;
  const wrapped = {
    ...options,
    getManifest: dir => {
      const found = getManifest?.(dir);
      manifests[dir] = rawOf(found);
      return found;
    },
  };
  const before = {};
  for (const [plugin, commands] of Object.entries(options.configArgsByPlugin ?? {})) before[plugin] = commands.length;
  const job = {
    scripts: [scripts].flat(),
    cwd: options.cwd,
    rootCwd: options.rootCwd,
    containingFilePath: options.containingFilePath,
    manifest: rawOf(options.manifest) ?? {},
    manifests,
  };
  if (options.optionalBinaries) job.optionalBinaries = true;
  if (options.isForwardedArgs) job.isForwardedArgs = true;
  if (options.manifestDir) job.manifestDir = options.manifestDir;
  if (options.configArgsByPlugin) job.record = true;
  let inputs;
  try {
    inputs = realInputs(scripts, wrapped);
  } catch (error) {
    records.push({ test: current, job, error: String(error?.message) });
    throw error;
  }
  const configArgs = [];
  for (const [plugin, commands] of Object.entries(options.configArgsByPlugin ?? {}))
    for (const command of commands.slice(before[plugin] ?? 0)) configArgs.push({ plugin, ...command });
  records.push({ test: current, job, result: JSON.parse(JSON.stringify({ inputs, configArgs })) });
  return inputs;
};
export const getScriptCommands = (script, cwd) => {
  const commands = realCommands(script, cwd);
  records.push({ test: current, job: { commands: script, cwd: cwd ? resolve(cwd) : "" }, result: JSON.parse(JSON.stringify({ commands })) });
  return commands;
};
`
);

// ---- knip's test files, with their imports pointed at the wrappers and the build ----
const recorder = pathToFileURL(join(WORK, "recorder.mjs")).href;
const captured = [];
for (const name of FILES) {
  let source = readFileSync(`${KNIP}/test/util/${name}.test.ts`, "utf8");
  source = source
    .replace(/import test from 'node:test';/, `import test, { runTests, records } from '${recorder}';`)
    .replace(/import \{ _getInputsFromScripts \} from '[^']+';/, `import { _getInputsFromScripts } from '${recorder}';`)
    .replace(/import \{ getScriptCommands \} from '[^']+';/, `import { getScriptCommands } from '${recorder}';`)
    .replace(/import \{ createManifest \} from '[^']+';/, `import { createManifest } from '${recorder}';`)
    .replace(/import \{ resolve \} from '[^']+';/, `import { resolve } from '${recorder}';`)
    .replace(/from '\.\.\/\.\.\/src\/([^']+)\.ts'/g, `from '${DIST}/$1.js'`);
  source += `\nawait runTests();\nprocess.stdout.write(JSON.stringify(records));\n`;
  const file = join(WORK, `${name}.test.ts`);
  writeFileSync(file, source);
  const out = execFileSync("node", [file], { cwd: KNIP, maxBuffer: 1 << 30, stdio: ["ignore", "pipe", "inherit"] }).toString();
  for (const record of JSON.parse(out)) captured.push({ file: name, ...record });
}

// ---- compare with fknip ----
const clean = input => Object.fromEntries(Object.keys(input).sort().filter(key => input[key] !== undefined && input[key] !== false && input[key] !== "" && input[key] !== null).map(key => [key, input[key]]));
const sortKeys = value => {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map(key => [key, sortKeys(value[key])]));
  return value;
};
const normal = result => {
  if (result.error) return JSON.stringify({ error: result.error });
  if (result.commands) return JSON.stringify({ commands: result.commands });
  const byPlugin = {};
  for (const { plugin, cwd, args } of result.configArgs ?? []) (byPlugin[plugin] ??= []).push({ cwd, args: sortKeys(args) });
  return JSON.stringify({ inputs: (result.inputs ?? []).map(clean), configArgs: sortKeys(byPlugin) });
};
const jobsFile = join(WORK, "jobs.jsonl");
writeFileSync(jobsFile, captured.map(({ job }) => JSON.stringify(job)).join("\n") + "\n");
const actual = execFileSync(join(ROOT, "build/fknip-sh"), ["--inputs", jobsFile], { maxBuffer: 1 << 30 }).toString().split("\n").filter(Boolean);

let same = 0;
const unported = new Map();
const different = [];
captured.forEach((record, i) => {
  record.line = actual[i];
  const got = JSON.parse(actual[i]);
  const expected = record.error ? JSON.stringify({ error: record.error }) : normal(record.result);
  record.same = normal(got) === expected;
  if (record.same) same++;
  else if (got.unported?.length) for (const item of got.unported) unported.set(item, (unported.get(item) ?? 0) + 1);
  else different.push({ record, expected, got: normal(got) });
});
console.log(`${captured.length} calls in knip's tests: ${same} identical, ${different.length} real differences, ${captured.length - same - different.length} need a plugin function that the stand-in lacks`);
for (const [item, count] of [...unported].sort((a, b) => b[1] - a[1])) console.log(`  ${String(count).padStart(4)}  ${item}`);
for (const { record, expected, got } of different.slice(0, 10)) {
  console.log(`\n--- ${record.file}: ${record.test}`);
  const { manifests, ...rest } = record.job;
  console.log(`job  : ${JSON.stringify(rest)} manifests: ${JSON.stringify(manifests)}`);
  console.log(`knip : ${expected}`);
  console.log(`fknip: ${got}`);
}
if (checkOnly) process.exit(different.length ? 1 : 0);

// ---- the Blood tests ----
const q = text => JSON.stringify(text).replaceAll("$", "$$$$");
for (const name of FILES) {
  const records = captured.filter(record => record.file === name && record.same);
  const titles = new Map();
  for (const record of records) (titles.get(record.test) ?? titles.set(record.test, []).get(record.test)).push(record);
  const out = ["namespace fknip_sh", "", `// Generated by tools/layers/shell/inputs-tests.mjs from knip's test/util/${name}.test.ts: do not edit.`, "// Each line is one call of the knip test: the job, and the result knip's test asserts", "// (in the form `fknip-sh --inputs` prints). The paths are those of the knip checkout.", ""];
  const used = new Set();
  for (const [title, list] of titles) {
    let unique = title;
    for (let n = 2; used.has(unique); n++) unique = `${title} (${n})`;
    used.add(unique);
    out.push(`test ${q(`knip ${name}: ${unique}`)} {`, "    provide { std.sys.SystemFs } {");
    for (const record of list) out.push(`        assert job_result(${q(JSON.stringify(record.job))}) == ${q(record.line)}`);
    out.push("    }", "}", "");
  }
  writeFileSync(join(ROOT, `apps/fknip-sh/knip_${name.replaceAll("-", "_")}_tests.blood`), out.join("\n"));
  console.log(`apps/fknip-sh/knip_${name.replaceAll("-", "_")}_tests.blood: ${titles.size} tests, ${records.length} assertions`);
}
process.exit(different.length ? 1 : 0);
