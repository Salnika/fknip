// Compares `fknip.shell.inputs_from_scripts` (through `build/fknip-sh --inputs`) with knip.
//
//   node tools/layers/shell/inputs-diff.cjs                  the `scripts` events of build/parity/probe/*.jsonl:
//                                                     what the real knip computed in every parity case
//   node tools/layers/shell/inputs-diff.cjs --jobs F.jsonl   jobs of your own (see apps/fknip-sh/inputs_job.blood),
//                                                     expected values from tools/layers/shell/inputs-oracle.mjs
//   node tools/layers/shell/inputs-diff.cjs --corpus npm,fixtures,tests,hand,mutants
//                                                     every script of the corpora of tools/layers/shell/corpus.mjs
//                                                     (build/shell/corpus/NAME.json) as a job in knip's
//                                                     fixtures/binaries, in turn plain, with optional binaries,
//                                                     and as forwarded arguments; `edge` is
//                                                     tools/layers/shell/inputs-edge.json: commands on which
//                                                     knip's JavaScript misbehaves (`--config.a`, a
//                                                     binary named `toString`...)
//   options: --show N (differences to print, default 5), --only SUBSTR (probe files), --bin PATH
//
// `fknip-sh` has a stand-in for the plugins: the declarative `args` of all of them, the
// functions of some. A job whose result differs and that needed a function that is not
// ported is counted under "needs the plugin"; every other difference is a real one.
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const reference = require("../../reference.cjs");

const ROOT = path.join(__dirname, "../../..");
const argv = process.argv.slice(2);
const option = (name, fallback) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback);
const show = Number(option("--show", "5"));
const only = option("--only", "");
const bin = option("--bin", path.join(ROOT, "build/fknip-sh"));
let jobsFile = option("--jobs", "");
const corpus = option("--corpus", "");
const OUT = path.join(ROOT, "build/shell");
fs.mkdirSync(OUT, { recursive: true });

// ---- normal forms ----
const cleanInput = input => {
  const out = {};
  for (const key of Object.keys(input).sort()) {
    const value = input[key];
    if (value === undefined || value === false || value === "" || value === null) continue;
    out[key] = value;
  }
  return out;
};
const byPlugin = configArgs => {
  const out = {};
  for (const { plugin, cwd, args } of configArgs ?? []) (out[plugin] ??= []).push({ cwd, args: sortKeys(args) });
  return Object.fromEntries(Object.keys(out).sort().map(key => [key, out[key]]));
};
const sortKeys = value => {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map(key => [key, sortKeys(value[key])]));
  return value;
};
const normal = result => {
  if (result.error) return JSON.stringify({ error: result.error });
  if (result.commands) return JSON.stringify({ commands: result.commands });
  return JSON.stringify({ inputs: result.inputs.map(cleanInput), configArgs: byPlugin(result.configArgs) });
};

// ---- jobs ----
const jobs = []; // { job, expected (normal form), count, from }
if (corpus) {
  const cwd = path.join(reference.REF, "knip-src/packages/knip/fixtures/binaries");
  const manifest = {
    scripts: { build: "tsc -p tsconfig.build.json && node ./script.js", test: "vitest run --coverage", start: "node --import tsx ./server.ts", program: "program --flag", dev: "tsx watch main.ts", lint: "eslint -c eslint.config.js ." },
    dependencies: { typescript: "5.0.0" },
    devDependencies: { eslint: "9.0.0" },
  };
  const lines = [];
  for (const name of corpus.split(",")) {
    const scripts = JSON.parse(fs.readFileSync(name === "edge" ? path.join(__dirname, "inputs-edge.json") : path.join(OUT, "corpus", `${name}.json`), "utf8"));
    scripts.forEach((script, i) => {
      const job = { scripts: [script], cwd, rootCwd: cwd, containingFilePath: path.join(cwd, "package.json"), manifest, manifests: { [cwd]: manifest, [path.join(cwd, "dir")]: { scripts: { build: "rollup -c", program: "./run.sh" } } }, record: true };
      if (i % 3 === 1) job.optionalBinaries = true;
      if (i % 3 === 2) job.isForwardedArgs = true;
      lines.push(JSON.stringify(job));
    });
  }
  jobsFile = path.join(OUT, "jobs-corpus.jsonl");
  fs.writeFileSync(jobsFile, lines.join("\n") + "\n");
}
if (jobsFile) {
  const lines = fs.readFileSync(jobsFile, "utf8").split("\n").filter(Boolean);
  const expected = execFileSync("node", [path.join(__dirname, "inputs-oracle.mjs"), jobsFile], { maxBuffer: 1 << 30 }).toString().split("\n").filter(Boolean);
  lines.forEach((line, i) => jobs.push({ job: JSON.parse(line), expected: normal(JSON.parse(expected[i])), count: 1, from: `${jobsFile}:${i + 1}` }));
} else {
  const dir = path.join(ROOT, "build/parity/probe");
  const seen = new Map();
  const manifestCache = new Map();
  const readManifest = file => {
    if (!manifestCache.has(file)) {
      let value = null;
      try {
        value = JSON.parse(fs.readFileSync(file, "utf8"));
      } catch {}
      manifestCache.set(file, value);
    }
    return manifestCache.get(file);
  };
  let events = 0;
  for (const name of fs.readdirSync(dir).sort()) {
    if (!name.endsWith(".jsonl") || (only && !name.includes(only))) continue;
    let manifests = {};
    const recorded = new Map(); // cwd -> plugin -> how many commands the previous call had recorded
    for (const line of fs.readFileSync(path.join(dir, name), "utf8").split("\n")) {
      if (line.startsWith('{"t":"workspaces"')) {
        manifests = {};
        for (const ws of JSON.parse(line).workspaces ?? []) manifests[ws.dir] = readManifest(ws.manifestPath ?? path.join(ws.dir, "package.json"));
        continue;
      }
      if (!line.startsWith('{"t":"scripts"')) continue;
      events++;
      const event = JSON.parse(line);
      const o = event.options;
      const manifest = { ...event.manifest };
      delete manifest.scriptNames;
      delete manifest.allDependencies;
      delete manifest.getMajor;
      const job = { scripts: event.scripts, cwd: o.cwd, rootCwd: o.rootCwd, containingFilePath: o.containingFilePath, manifest, manifests };
      if (o.optionalBinaries) job.optionalBinaries = true;
      if (o.isForwardedArgs) job.isForwardedArgs = true;
      if (o.manifestDir) job.manifestDir = o.manifestDir;
      const configArgs = [];
      if (o.configArgsByPlugin) {
        job.record = true;
        // The object is shared by the calls of one workspace: this call added what the
        // previous one did not have.
        const before = recorded.get(o.cwd) ?? {};
        const now = {};
        for (const [plugin, commands] of Object.entries(o.configArgsByPlugin)) {
          now[plugin] = commands.length;
          for (const command of commands.slice(before[plugin] ?? 0)) configArgs.push({ plugin, ...command });
        }
        recorded.set(o.cwd, now);
      }
      const expected = normal({ inputs: event.inputs, configArgs });
      const key = JSON.stringify(job) + expected;
      const known = seen.get(key);
      if (known) known.count++;
      else {
        const entry = { job, expected, count: 1, from: name };
        seen.set(key, entry);
        jobs.push(entry);
      }
    }
  }
  console.log(`${events} scripts events, ${jobs.length} distinct`);
}

// ---- run ----
const file = path.join(OUT, jobsFile ? "jobs-given.jsonl" : "jobs-probe.jsonl");
fs.writeFileSync(file, jobs.map(({ job }) => JSON.stringify(job)).join("\n") + "\n");
const actual = execFileSync(bin, ["--inputs", file], { maxBuffer: 1 << 30 }).toString().split("\n").filter(Boolean);
if (actual.length !== jobs.length) {
  console.log(`fknip-sh printed ${actual.length} results for ${jobs.length} jobs`);
  process.exit(1);
}

let same = 0;
let sameEvents = 0;
let real = 0;
const needs = new Map();
const shown = [];
jobs.forEach((entry, i) => {
  const result = JSON.parse(actual[i]);
  const got = normal(result);
  if (got === entry.expected) {
    same++;
    sameEvents += entry.count;
    return;
  }
  if (result.unported?.length) {
    for (const item of result.unported) needs.set(item, (needs.get(item) ?? 0) + 1);
    return;
  }
  real++;
  if (shown.length < show) shown.push({ entry, got });
});

console.log(`${jobs.length} jobs: ${same} identical, ${real} real differences, ${jobs.length - same - real} need a plugin function that the stand-in lacks`);
if (needs.size) {
  console.log("needs the args functions of:");
  for (const [item, count] of [...needs].sort((a, b) => b[1] - a[1])) console.log(`  ${String(count).padStart(4)}  ${item}`);
}
for (const { entry, got } of shown) {
  console.log(`\n--- ${entry.from}`);
  console.log(`scripts: ${JSON.stringify(entry.job.scripts ?? entry.job.commands)}`);
  const { scripts, manifests, manifest, ...rest } = entry.job;
  console.log(`options: ${JSON.stringify(rest)}  manifest scripts: ${JSON.stringify(manifest?.scripts)}`);
  console.log(`knip : ${entry.expected}`);
  console.log(`fknip: ${got}`);
}
process.exit(real ? 1 : 0);
