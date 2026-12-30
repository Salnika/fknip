// Compares `fknip.shell` (through build/fknip-sh) with unbash (through tools/layers/shell/oracle.mjs)
// on the corpora of tools/layers/shell/corpus.mjs. Prints, per corpus, how many scripts give an
// identical tree, and the first differing line of the failing ones.
//
// Usage: node tools/layers/shell/diff.cjs [--show N] [--only CORPUS[,CORPUS]] [--file FILE.json] [--bin PATH] [--script TEXT]
//   --show N      print the first difference of at most N failing scripts per corpus (default 5)
//   --only LIST   corpora to compare; the default is every corpus but `stress`, whose deep
//                 nesting overflows the default JavaScript stack inside unbash: run
//                 `node --stack-size=6000 tools/layers/shell/diff.cjs --only stress` for it
//   --file FILE   compare the scripts of a JSON array in FILE instead of the corpora
//   --script TEXT compare one script given on the command line and print both trees on a difference
const { execFileSync } = require("node:child_process");
const { existsSync, mkdirSync, readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");

const ROOT = join(__dirname, "../../..");
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(name);
  return at === -1 ? fallback : args[at + 1];
};
const show = Number(option("--show", "5"));
const bin = option("--bin", join(ROOT, "build/fknip-sh"));
const only = option("--only", "");
const single = option("--script", undefined);
const extra = option("--file", undefined);
const work = join(ROOT, "build/shell");

const records = scripts => {
  const chunks = [];
  for (const script of scripts) {
    const bytes = Buffer.from(script, "utf8");
    chunks.push(Buffer.from(`${bytes.length}\n`), bytes, Buffer.from("\n"));
  }
  return Buffer.concat(chunks);
};

const split = output => {
  const dumps = [];
  for (const piece of output.split(/^=== \d+\n/m).slice(1)) dumps.push(piece);
  return dumps;
};

const runBinary = (scripts, name) => {
  const file = join(work, `${name}.records`);
  writeFileSync(file, records(scripts));
  try {
    return split(execFileSync(bin, [file], { encoding: "utf8", maxBuffer: 1 << 30 }));
  } catch (error) {
    // A crash: find the scripts that crash by running them one at a time.
    const dumps = [];
    for (const script of scripts) {
      writeFileSync(file, records([script]));
      try {
        dumps.push(split(execFileSync(bin, [file], { encoding: "utf8", maxBuffer: 1 << 30, stdio: ["ignore", "pipe", "ignore"] }))[0] ?? "CRASH\n");
      } catch (inner) {
        dumps.push(`CRASH ${inner.signal ?? inner.status}\n`);
      }
    }
    return dumps;
  }
};

const firstDifference = (expected, actual) => {
  const a = expected.split("\n");
  const b = actual.split("\n");
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] !== b[i]) return { line: i + 1, expected: a[i], actual: b[i] };
  }
  return undefined;
};

(async () => {
  const { dump, normalize } = await import(join(ROOT, "tools/layers/shell/oracle.mjs"));
  mkdirSync(work, { recursive: true });
  if (single !== undefined) {
    const script = normalize(single);
    const expected = dump(script);
    const actual = runBinary([script], "single")[0];
    if (expected === actual) {
      process.stdout.write(`${expected}identical\n`);
      return;
    }
    process.stdout.write(`--- unbash\n${expected}--- fknip\n${actual}`);
    const diff = firstDifference(expected, actual);
    process.stdout.write(`first difference at line ${diff.line}\n  unbash: ${diff.expected}\n  fknip:  ${diff.actual}\n`);
    process.exitCode = 1;
    return;
  }
  const names = extra
    ? ["file"]
    : ["npm", "fixtures", "tests", "hand", "mutants", "fuzz", "stress"].filter(name => (only ? only.split(",").includes(name) : name !== "stress"));
  let failed = 0;
  for (const name of names) {
    const file = extra ?? join(work, "corpus", `${name}.json`);
    if (!existsSync(file)) {
      console.log(`${name}: no corpus (run node tools/layers/shell/corpus.mjs)`);
      continue;
    }
    const scripts = JSON.parse(readFileSync(file, "utf8")).map(normalize);
    const actual = runBinary(scripts, name);
    let pass = 0;
    const failures = [];
    scripts.forEach((script, index) => {
      const expected = dump(script);
      if (expected === actual[index]) pass++;
      else failures.push({ index, script, diff: firstDifference(expected, actual[index] ?? "") });
    });
    failed += failures.length;
    console.log(`${name}: ${pass}/${scripts.length} identical`);
    for (const failure of failures.slice(0, show)) {
      console.log(`  #${failure.index} ${JSON.stringify(failure.script.length > 300 ? `${failure.script.slice(0, 300)}…` : failure.script)}`);
      console.log(`    line ${failure.diff.line}\n      unbash: ${failure.diff.expected}\n      fknip:  ${failure.diff.actual}`);
    }
    writeFileSync(join(work, `${name}.failures.json`), JSON.stringify(failures.map(f => f.script)));
  }
  process.exitCode = failed > 0 ? 1 : 0;
})();
