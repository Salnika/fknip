#!/usr/bin/env node
// Dev tool: records what the real knip's reporters print for every probe recording.
//
// Each file in build/parity/probe/ has a `report` event: exactly what knip handed to its
// reporters. This script revives the event and calls the ten built-in reporter functions of
// the real knip with a capturing `write` (and a captured `console.warn`/`console.error`,
// where the default reporter prints its hints), in each of these variants:
//   - with the event's own settings and with `maxShowIssues: 2`
//   - for a terminal of 120 columns (knip's fallback) and of 40 columns (tables are cut)
//   - colours off and colours on (FORCE_COLOR=1): knip decides that when it is loaded, so the
//     script runs itself once per colour mode
// and, for the codeowners and json reporters, once more with `--reporter-options` naming
// tools/layers/report/codeowners.txt (variant names `codeowners+owners|...`, `json+owners|...`): no
// fixture has a CODEOWNERS file, so without it the codeowners reporter only ever fails.
// The made-up events of `tools/layers/report/cases.cjs` (build/parity/report-synth/) are recorded too.
// The results go to build/parity/report-oracle/<case>.<plain|color>.json as
// { "<reporter>|max=<0|1>|cols=<0|40>": { out, err } | { error: true } }.
// `tools/layers/report/diff.cjs` compares them with what `build/fknip-report variants` prints.
//
//   node tools/layers/report/oracle.cjs                 # every recording
//   node tools/layers/report/oracle.cjs --only SUBSTR   # recordings whose name contains SUBSTR
const fs = require("node:fs");
const path = require("node:path");
const util = require("node:util");
const { spawnSync } = require("node:child_process");
const { pathToFileURL } = require("node:url");
const reference = require("../../reference.cjs");

const ROOT = path.join(__dirname, "../../..");
const REF = reference.REF;
const PROBE = path.join(ROOT, "build/parity/probe");
const SYNTH = path.join(ROOT, "build/parity/report-synth");
const OUT = path.join(ROOT, "build/parity/report-oracle");
const CODEOWNERS = path.join(__dirname, "codeowners.txt");
const REPORTERS = ["symbols", "compact", "codeowners", "cycles", "disclosure", "codeclimate", "json", "markdown", "sarif", "github-actions"];

const args = process.argv.slice(2);
const onlyAt = args.indexOf("--only");
const only = onlyAt < 0 ? "" : args[onlyAt + 1];
const mode = process.env.FKNIP_REPORT_ORACLE_MODE;

if (!mode) {
  fs.mkdirSync(OUT, { recursive: true });
  for (const [name, env] of [["plain", { NO_COLOR: undefined, FORCE_COLOR: undefined }], ["color", { NO_COLOR: undefined, FORCE_COLOR: "1" }]]) {
    const childEnv = { ...process.env, ...env, FKNIP_REPORT_ORACLE_MODE: name };
    for (const k of Object.keys(childEnv)) if (childEnv[k] === undefined) delete childEnv[k];
    const r = spawnSync(process.execPath, [__filename, ...args], { env: childEnv, stdio: ["ignore", "pipe", "inherit"], encoding: "utf8", maxBuffer: 1 << 30 });
    process.stdout.write(r.stdout);
    if (r.status !== 0) process.exit(r.status ?? 1);
  }
  return;
}

// Undo the markers the probe uses for values JSON cannot hold.
const revive = (_key, value) => {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    if (Array.isArray(value.$set)) return new Set(value.$set);
    if (Array.isArray(value.$map)) return new Map(value.$map);
    if (typeof value.$regexp === "string") return new RegExp(value.$regexp, value.flags ?? "");
    if (value.$undefined === true) return undefined;
  }
  return value;
};

(async () => {
  const reporters = (await import(pathToFileURL(path.join(REF, "knip-bin/node_modules/knip/dist/reporters/index.js")).href)).default;
  const realWarn = console.warn;
  const realError = console.error;
  const home = process.cwd();
  let cases = 0;
  let runs = 0;
  const recordings = [];
  for (const dir of [PROBE, SYNTH]) {
    if (fs.existsSync(dir)) for (const file of fs.readdirSync(dir).sort()) recordings.push([dir, file]);
  }
  for (const [dir, file] of recordings) {
    if (!file.endsWith(".jsonl") || (only && !file.includes(only))) continue;
    const line = fs.readFileSync(path.join(dir, file), "utf8").split("\n").find(l => l.startsWith('{"t":"report"'));
    const target = path.join(OUT, `${file.slice(0, -6)}.${mode}.json`);
    if (!line) {
      fs.rmSync(target, { force: true });
      continue;
    }
    cases++;
    const result = {};
    for (const variantName of [...REPORTERS, "codeowners+owners", "json+owners"]) {
      const [name, withOwners] = variantName.split("+");
      for (const limited of [0, 1]) {
        for (const cols of [0, 40]) {
          if (withOwners && (limited || cols)) continue;
          const event = JSON.parse(line, revive);
          const options = event.options;
          if (limited) options.maxShowIssues = 2;
          if (withOwners) options.options = JSON.stringify({ path: CODEOWNERS, codeowners: CODEOWNERS });
          let out = "";
          let err = "";
          options.write = text => {
            if (text) out += `${text}\n`;
          };
          console.warn = (...a) => {
            err += `${util.format(...a)}\n`;
          };
          console.error = console.warn;
          process.stdout.columns = cols || undefined;
          // Reporters resolve the CODEOWNERS path against the working directory.
          try {
            process.chdir(options.cwd);
          } catch {
            process.chdir(home);
          }
          let entry;
          try {
            await reporters[name](options);
            entry = { out, err };
          } catch {
            entry = { error: true };
          }
          console.warn = realWarn;
          console.error = realError;
          process.chdir(home);
          result[`${variantName}|max=${limited}|cols=${cols}`] = entry;
          runs++;
        }
      }
    }
    fs.writeFileSync(target, JSON.stringify(result));
  }
  console.log(`${mode}: ${cases} recordings with a report event, ${runs} reporter runs recorded in ${path.relative(ROOT, OUT)}`);
})();
