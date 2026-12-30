#!/usr/bin/env node
// Dev tool: compares `fknip.config.parse_args` with Node's `util.parseArgs` on knip's
// option table (knip's own `parseCLIArgs`, loaded from its source).
//
// The command lines are made here from a seeded random generator: options with and
// without values, `--name=value`, short options alone, grouped and with a value attached,
// unknown options, positional arguments, `--`, values that look like options. Compared:
// the object of values with its key order, or the message of the error.
//
//   tools/iso.sh build apps/fknip-config -o build/fknip-config
//   node tools/layers/config/args-diff.cjs [--count N] [--show N]
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { spawnSync } = require("node:child_process");
const reference = require("../../reference.cjs");

const KNIP = reference.KNIP;
const args = process.argv.slice(2);
const value = (name, fallback) => (args.includes(name) ? Number(args[args.indexOf(name) + 1]) : fallback);
const count = value("--count", 50000);
const show = value("--show", 10);
const bin = path.join(__dirname, "../../../build/fknip-config");

let seed = 7;
const random = n => {
  seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
  return (seed >>> 8) % n;
};
const pick = list => list[random(list.length)];

const FLAGS = ["--production", "--strict", "--fix", "--help", "--version", "--no-progress", "--debug", "--cache", "--watch", "--format", "--files", "--trace", "--no-exit-code", "--include-entry-exports", "--allow-remove-files"];
const VALUED = ["--config", "--directory", "--include", "--exclude", "--tags", "--workspace", "--reporter", "--max-issues", "--tsConfig", "--fix-type", "--reporter-options", "--trace-export", "--output-file", "--cache-location", "--preprocessor"];
const SHORT_FLAGS = [..."hVndpsfFuw"];
const SHORT_VALUED = [..."cDtW"];
const VALUES = ["x", "knip.json", "files,exports", "-", "-1", "-p", "--production", "", "a=b", "=", "--", "é😀", " ", "packages/*", "-x", "--nope", "-c"];
const ODD = ["--", "-", "--nope", "--nope=1", "-x", "-xyz", "src", "--=x", "---production", "--Production", "--no-production", "--production=", "--production=true", "--config=", "--config=a=b", "-c=x", "-pc", "-cp", "-pcx", "-fpn", "-fx", "--tsconfig", "-W", "--help=1", "-h=1", "-", "é", "--é", "-é", "--include", "-t", "-D"];
const token = () => {
  switch (random(9)) {
    case 0:
      return [pick(FLAGS)];
    case 1:
      return [pick(VALUED), pick(VALUES)];
    case 2:
      return [`${pick(VALUED)}=${pick(VALUES)}`];
    case 3:
      return [`-${pick(SHORT_FLAGS)}`];
    case 4:
      return [`-${pick(SHORT_VALUED)}`, pick(VALUES)];
    case 5:
      return [`-${pick(SHORT_FLAGS)}${pick(SHORT_FLAGS)}${random(2) ? pick(SHORT_VALUED) : ""}${random(3) === 0 ? pick(VALUES) : ""}`];
    case 6:
      return [`-${pick(SHORT_VALUED)}${pick(VALUES)}`];
    case 7:
      return [pick(VALUED)];
    default:
      return [pick(ODD)];
  }
};
const lines = [[], ["--"], ["--", "--production"], ["-c"], ["--config"], ["--config", "--"], ["-c", "-"], ["-W", "a", "-W", "b", "--workspace=c"]];
while (lines.length < count) {
  const line = [];
  // Mostly well-formed lines, so that the values and their order get compared too.
  const wild = random(3) === 0;
  for (let n = random(6); n > 0; n--) line.push(...(wild ? token() : [[pick(FLAGS)], [pick(VALUED), pick(["x", "a,b", "knip.json", "1"])], [`${pick(VALUED)}=${pick(VALUES)}`], [`-${pick(SHORT_FLAGS)}${pick(SHORT_FLAGS)}`], [`-${pick(SHORT_VALUED)}`, "v"]][random(5)]));
  if (wild && random(4) === 0) line.splice(random(line.length + 1), 0, ...token());
  lines.push(line);
}

(async () => {
  const { default: parseCLIArgs } = await import(path.join(KNIP, "src/util/cli-arguments.ts"));
  const argv = process.argv;
  const expected = lines.map(line => {
    process.argv = [argv[0], "knip", ...line];
    try {
      return JSON.stringify(parseCLIArgs());
    } catch (error) {
      return `error: ${JSON.stringify(error.message)}`;
    }
  });
  process.argv = argv;
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "config-args-")), "lines.json");
  fs.writeFileSync(file, JSON.stringify(lines));
  const run = spawnSync(bin, ["--args-batch", file], { encoding: "utf8", maxBuffer: 1 << 30 });
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
  const actual = run.stdout.split("\n");
  let same = 0;
  let shown = 0;
  let errors = 0;
  for (let i = 0; i < lines.length; i++) {
    if (expected[i].startsWith("error: ")) errors++;
    if (expected[i] === actual[i]) same++;
    else if (shown++ < show) console.log(`${JSON.stringify(lines[i])}\n  node : ${expected[i]}\n  fknip: ${actual[i]}`);
  }
  console.log(`${same}/${lines.length} command lines get the same answer (${errors} of them are refused)`);
  process.exit(same === lines.length ? 0 : 1);
})();
