// Compares `fknip.shell.parse_args` (through `build/fknip-sh --args`) with knip's
// `util/parse-args.ts`, run under Node from the knip checkout, over many argument
// vectors and option sets: the option sets knip builds for its plugins (as
// `binaries/plugins.ts` does) and for its package manager resolvers, and synthetic ones.
//
// Usage: node tools/layers/shell/args.mjs [--show N] [--bin PATH]
import reference from "../../reference.cjs";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const REF = reference.REF;
const ROOT = new URL("../../..", import.meta.url).pathname;
const argv = process.argv.slice(2);
const option = (name, fallback) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback);
const show = Number(option("--show", "5"));
const bin = option("--bin", join(ROOT, "build/fknip-sh"));

const { default: parseArgs } = await import(`${REF}/knip-src/packages/knip/src/util/parse-args.ts`);

// ---- option sets ----
const optionSets = [
  {},
  { "--": true },
  { isStorePositions: true },
  { "--": true, isStorePositions: true, stopEarly: true },
  { stopEarly: true },
  { boolean: true },
  { boolean: true, string: ["r", "e"], alias: { require: ["r"], eval: ["e"] }, stopEarly: true },
  { string: ["config", "c"], boolean: ["watch", "w"], alias: { config: ["c"], watch: "w" }, "--": true, isStorePositions: true },
  { string: ["r"], alias: { require: ["r", "loader", "import"] } },
  { boolean: ["q", "r"], isStorePositions: true, "--": true },
  { string: ["filter"], boolean: ["recursive"], alias: { recursive: "r" } },
  { boolean: ["bun"], alias: { package: "p" } },
  { string: ["preload"], alias: { preload: ["r", "require", "import"] } },
  { string: ["a", "x.y"], boolean: ["b", "no-c", "v"], alias: { a: ["x"], b: ["x"], v: ["verbose", "V"] } },
  { alias: { a: "b", c: ["a"] }, string: ["c"], boolean: ["b"] },
  { boolean: ["a"], string: ["a"] },
  { string: ["1", "p"], boolean: ["2", "f"], alias: { 10: ["1"], port: ["p"] }, "--": true },
];
try {
  const { Plugins } = await import(`${REF}/knip-bin/node_modules/knip/dist/plugins/index.js`);
  const nodeLoadersArgs = { import: ["r", "experimental-loader", "require", "loader"] };
  for (const plugin of Object.values(Plugins)) {
    const pluginArgs = plugin.args;
    if (!pluginArgs) continue;
    const config = pluginArgs.config === true ? ["config"] : pluginArgs.config || [];
    const string = [...(pluginArgs.nodeImportArgs ? ["import"] : []), ...(pluginArgs.resolve ?? []), ...(pluginArgs.string ?? [])];
    for (const value of config) string.push(typeof value === "string" ? value : value[0]);
    if (Array.isArray(pluginArgs.fromArgs)) string.push(...pluginArgs.fromArgs);
    optionSets.push({
      string,
      boolean: pluginArgs.boolean === true ? true : ["quiet", "verbose", "watch", ...(pluginArgs.boolean ?? [])],
      alias: {
        ...(pluginArgs.nodeImportArgs ? nodeLoadersArgs : {}),
        ...(pluginArgs.config === true ? { config: ["c"] } : {}),
        ...pluginArgs.alias,
      },
      "--": true,
      isStorePositions: true,
      stopEarly: pluginArgs.stopEarly,
    });
  }
} catch (error) {
  console.error(`(plugin option sets not loaded: ${String(error).slice(0, 120)})`);
}
const unique = new Map();
for (const set of optionSets) unique.set(JSON.stringify(set), set);
const sets = [...unique.values()];

// ---- argument vectors ----
const fixed = [
  [],
  ["a", "b"],
  ["a", "--flag", "b"],
  ["--package", "exec", "-qr", "exec", "custom-build-cli", "--", "node"],
  ["--package", "@scope/pkg", "cmd"],
  ["-p", "pkg"],
  ["--require", "pkg", "script.js"],
  ["-abc"],
  ["-pfoo"],
  ["-p=plugin"],
  ["--cwd"],
  ["--quiet"],
  ["--quiet", "x"],
  ["--quiet=false"],
  ["--foo", "a", "--foo", "b"],
  ["--require=a", "--require", "b", "script"],
  ["--no-color", "--no-", "--no", "--no-x=1", "--no-watch"],
  ["-", "--", "-", "--x", "-y"],
  ["--", "--"],
  ["---x", "----", "--=x", "--=", "--a=", "--a=b=c", "-=", "-a=", "-ab=c", "-1", "-1=2", "-12"],
  ["-a-b", "c", "d"],
  ["-a-", "c"],
  ["--a.b=1", "--a.c", "x", "--a", "y", "--d.e.f", "--d.e", "2"],
  ["--x.y", "1", "--x.y", "2", "--x.y.z", "3"],
  ["1", "007", "0x10", "0X1f", "1e3", "1E3", ".5", "5.", "+3", "-0", "1.50", "1e21", "1e-7", "0.000001", "123456789012345678901234567890", "0xfffffffffffffffffffff", "1_0", " 1", "1 ", "0x", "0b11", "Infinity", "NaN", "1e", ".", "+", "1.2.3", "9007199254740993", "0.1", "1e400", "4.35", "100", "1e5", "5e-324", "1e+21", "123e-20", "0.00001234"],
  ["--port", "8080", "--port=0x1F", "--ratio", ".5", "-n", "007", "--neg", "-5", "--str=1e3"],
  ["-c", "a.js", "-c", "b.js", "--config", "c.js", "--config=d.js", "-wc", "e.js", "x"],
  ["-r", "ts-node/register", "--import", "tsx", "--loader=x", "script.js", "--flag", "arg"],
  ["script.js", "-r", "x", "--", "rest", "-y"],
  ["--watch", "false", "--watch=false", "--watch=true", "--verbose", "--verbose"],
  ["--a", "--b", "v", "--c=", "--d", "-e", "f", "-g", "-h=i", "--", "--j", "k"],
  ["--é", "ü", "-é", "--日本=語", "-日", "x"],
  ["", "--", ""],
  ["--", "a", "--", "b"],
  ["-x", "--", "y"],
  ["--x", "--", "y"],
  ["a", "-b", "c", "--d", "e", "f", "-gh", "i", "--", "j"],
  ["--_", "x"],
  ["--_=5", "a"],
  ["--positionalIndices", "x", "y"],
  ["--toString", "x", "--constructor=1", "--valueOf"],
  ["--0", "a", "--10", "b", "--2", "c", "--01", "d", "--z", "e", "--4294967295", "f"],
  ["--a.0=x", "--a.b=y", "--a.00=z"],
  ["--a", "1", "--a.b", "2"],
  ["--a.b", "2", "--a", "1"],
  ["--a", "1", "--a", "2", "--a.b", "3"],
  ["--.", "x", "--a.", "y", "--.b", "z", "--a..b", "w"],
  ["--true", "true", "--false", "false", "--null", "null"],
];
const POOL = ["a", "b.js", "-a", "-b", "-c", "-ab", "-abc", "-r", "-p", "-w", "-q", "--", "--config", "--config=x.json", "--watch", "--no-watch", "--require", "--import=tsx", "-c=y", "--port", "3000", "0x10", "1e3", "false", "true", "--verbose=false", "-", "--x.y", "--x.y=1", "-e", "console.log(1)", "src/**/*.ts", "--project", "tsconfig.json", "-p=1", "--quiet", "-wq", "--no-color", "-r=ts-node", "--loader", "--eval", "-1", "--filter", "./pkg", "exec", "run", "--recursive", "-x-y", "--a=b=c", ""];
let seed = 987654321;
const random = n => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed % n;
};
const vectors = [...fixed];
for (let i = 0; i < 1500; i++) {
  const length = random(9);
  const vector = [];
  for (let j = 0; j < length; j++) vector.push(POOL[random(POOL.length)]);
  vectors.push(vector);
}

// ---- cases ----
const cases = [];
for (const [index, vector] of vectors.entries()) {
  if (index < fixed.length) for (const set of sets) cases.push({ set, vector });
  else for (let k = 0; k < 6; k++) cases.push({ set: sets[random(sets.length)], vector });
}

const US = "\x1f";
const list = items => items.map(item => `${item}\x1e`).join("");
const record = ({ set, vector }) => {
  const aliases = Object.entries(set.alias ?? {}).map(([name, others]) => [name, ...[others].flat()].join("\x1d"));
  return [
    list(set.string ?? []),
    list(set.boolean === true ? [] : (set.boolean ?? [])),
    set.boolean === true ? "1" : "0",
    list(aliases),
    set["--"] ? "1" : "0",
    set.stopEarly ? "1" : "0",
    set.isStorePositions ? "1" : "0",
    list(vector),
  ].join(US);
};
const chunks = [];
for (const item of cases) {
  const bytes = Buffer.from(record(item), "utf8");
  chunks.push(Buffer.from(`${bytes.length}\n`), bytes, Buffer.from("\n"));
}
mkdirSync(join(ROOT, "build/shell"), { recursive: true });
const file = join(ROOT, "build/shell/args.records");
writeFileSync(file, Buffer.concat(chunks));
const actual = execFileSync(bin, ["--args", file], { encoding: "utf8", maxBuffer: 1 << 30 }).split("\n");

let pass = 0;
let shown = 0;
cases.forEach((item, index) => {
  const expected = JSON.stringify(parseArgs(item.vector, item.set));
  if (expected === actual[index]) pass++;
  else if (shown++ < show) {
    console.log(`#${index} args=${JSON.stringify(item.vector)} options=${JSON.stringify(item.set)}\n  knip:  ${expected}\n  fknip: ${actual[index]}`);
  }
});
console.log(`parse_args: ${pass}/${cases.length} identical (${vectors.length} argument vectors, ${sets.length} option sets)`);
process.exitCode = pass === cases.length ? 0 : 1;
