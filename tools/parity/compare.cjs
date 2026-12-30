#!/usr/bin/env node
// Dev tool: runs fknip on every parity case and compares it with what the real knip printed
// (recorded by expect.cjs).
//
//   node tools/parity/compare.cjs [--bin build/fknip] [--jobs N] [--only SUBSTR] [--show N]
//                                 [--list] [--timeout MS]
//
// A case passes when the exit status, the JSON report, the default (symbols) report and
// stderr are all identical. The summary also counts weaker matches, to show progress:
//   issues    same set of issues, ignoring their order
//   json      identical JSON report (order included)
// `--show N` prints the differences of the first N failing cases, `--list` every failing id.
// The full result goes to build/parity/report.json. The exit status is 0 when only the cases of
// NAMED_DIFFERENTLY fail.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const { loadCases, KNIP } = require("./cases.cjs");

const ROOT = path.resolve(__dirname, "../..");
const EXPECTED = path.join(ROOT, "build/parity/expected");

/** What these print holds the name or the version of the tool. */
const NAMED_DIFFERENTLY = new Set(["cli.cli@--help", "cli.cli@--version"]);

const args = process.argv.slice(2);
const opt = name => {
  const i = args.indexOf(name);
  return i < 0 ? undefined : args[i + 1];
};
const bin = path.resolve(opt("--bin") ?? path.join(ROOT, "build/fknip"));
const jobs = Number(opt("--jobs") ?? 4);
const only = opt("--only");
const show = Number(opt("--show") ?? 0);
const timeout = Number(opt("--timeout") ?? 60000);
const list = args.includes("--list");

if (!fs.existsSync(bin)) {
  console.error(`missing ${bin}: build it with  blood build apps/fknip -o build/fknip`);
  process.exit(2);
}

const read = file => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : undefined);

/** One line per issue: "type file name line:col:pos namespace kind specifier". */
const flatten = json => {
  const lines = [];
  for (const group of ["issues", "suppressed"]) {
    for (const row of json[group] ?? []) {
      for (const [type, items] of Object.entries(row)) {
        if (!Array.isArray(items)) continue;
        for (const item of items) {
          const parts = Array.isArray(item) ? item : [item];
          const text = parts
            .map(p => `${p.name} ${p.line ?? ""}:${p.col ?? ""}:${p.pos ?? ""} ${p.namespace ?? ""} ${p.kind ?? ""} ${p.specifier ?? ""}`.trim())
            .join(" | ");
          lines.push(`${group === "issues" ? "" : "suppressed "}${type} ${row.file} ${text}`);
        }
      }
    }
  }
  return lines;
};

const parse = text => {
  if (text === undefined) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

const compareCase = (c, got) => {
  const dir = path.join(EXPECTED, c.id);
  const want = {
    code: read(path.join(dir, "code")),
    json: read(path.join(dir, "json.out")),
    symbols: read(path.join(dir, "symbols.out")),
    stderr: read(path.join(dir, "stderr")),
  };
  const result = { id: c.id, cwd: c.cwd, flags: c.flags, same: {}, diff: [] };
  result.same.code = String(got.code) === want.code;
  if (!result.same.code) result.diff.push(`exit status: want ${want.code}, got ${got.code}`);

  const wantJson = parse(want.json);
  const gotJson = parse(got.json);
  result.same.json = want.json === got.json || (wantJson && gotJson && JSON.stringify(wantJson) === JSON.stringify(gotJson));
  if (want.json === undefined && got.json === undefined) result.same.issues = true;
  else if (!wantJson || !gotJson) {
    result.same.issues = false;
    result.diff.push(`json report: ${wantJson ? "expected one" : "expected none"}, ${got.json === undefined ? "got none" : gotJson ? "got one" : "got invalid JSON"}`);
  } else {
    const a = flatten(wantJson);
    const b = flatten(gotJson);
    const setA = new Set(a);
    const setB = new Set(b);
    const missing = a.filter(x => !setB.has(x));
    const extra = b.filter(x => !setA.has(x));
    result.same.issues = missing.length === 0 && extra.length === 0 && a.length === b.length;
    for (const x of missing) result.diff.push(`- ${x}`);
    for (const x of extra) result.diff.push(`+ ${x}`);
    if (result.same.issues && !result.same.json) result.diff.push("json report: same issues, different order or shape");
  }
  result.same.symbols = want.symbols === got.symbols;
  if (!result.same.symbols && (result.same.json || c.kind === "cli")) {
    result.diff.push(c.kind === "cli" ? "stdout differs" : "default report differs");
    const a = (want.symbols ?? "").split("\n");
    const b = (got.symbols ?? "").split("\n");
    const at = a.findIndex((line, i) => line !== b[i]);
    const i = at < 0 ? Math.min(a.length, b.length) : at;
    result.diff.push(`  line ${i + 1} want: ${JSON.stringify(a[i] ?? null)}`);
    result.diff.push(`  line ${i + 1} got:  ${JSON.stringify(b[i] ?? null)}`);
  }
  result.same.stderr = want.stderr === got.stderr;
  if (!result.same.stderr) {
    result.diff.push(`stderr want: ${JSON.stringify((want.stderr ?? "").slice(0, 300))}`);
    result.diff.push(`stderr got:  ${JSON.stringify((got.stderr ?? "").slice(0, 300))}`);
  }
  result.pass = Object.values(result.same).every(Boolean);
  return result;
};

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fknip-parity-"));

const runCase = c =>
  new Promise(done => {
    const jsonFile = path.join(tmp, `${c.id}.json`);
    const reporters = c.kind === "cli" ? [] : ["--reporter", "symbols", "--reporter", "json", "--output-file", `json=${jsonFile}`];
    const child = spawn(bin, [...reporters, ...c.flags], {
      cwd: path.join(KNIP, c.cwd),
      env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0", CI: "" },
    });
    const out = [];
    const err = [];
    child.stdout.on("data", d => out.push(d));
    child.stderr.on("data", d => err.push(d));
    const timer = setTimeout(() => child.kill("SIGKILL"), timeout);
    const started = process.hrtime.bigint();
    child.on("error", error => {
      clearTimeout(timer);
      done({ code: `spawn error ${error.message}`, symbols: "", stderr: "", ms: 0 });
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      const ms = Number(process.hrtime.bigint() - started) / 1e6;
      const json = read(jsonFile);
      fs.rmSync(jsonFile, { force: true });
      done({
        code: signal ? `signal ${signal}` : code,
        json,
        symbols: Buffer.concat(out).toString("utf8"),
        stderr: Buffer.concat(err).toString("utf8"),
        ms,
      });
    });
  });

(async () => {
  const cases = loadCases().cases.filter(c => !only || c.id.includes(only));
  const results = new Array(cases.length);
  let next = 0;
  const worker = async () => {
    while (next < cases.length) {
      const i = next++;
      const got = await runCase(cases[i]);
      results[i] = { ...compareCase(cases[i], got), ms: Math.round(got.ms * 10) / 10 };
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, jobs) }, worker));
  fs.rmSync(tmp, { recursive: true, force: true });

  const count = key => results.filter(r => (key === "pass" ? r.pass : r.same[key])).length;
  const failing = results.filter(r => !r.pass);
  fs.mkdirSync(path.join(ROOT, "build/parity"), { recursive: true });
  fs.writeFileSync(path.join(ROOT, "build/parity/report.json"), JSON.stringify(results, null, 1));
  if (list) for (const r of failing) console.log(r.id);
  for (const r of failing.slice(0, show)) {
    console.log(`\n== ${r.id}  (${r.cwd} ${r.flags.join(" ")})`);
    for (const line of r.diff.slice(0, 40)) console.log(`   ${line}`);
    if (r.diff.length > 40) console.log(`   ... ${r.diff.length - 40} more`);
  }
  const total = results.length;
  console.log(
    `\ncases ${total}  pass ${count("pass")}  issues ${count("issues")}  json ${count("json")}  symbols ${count("symbols")}  exit ${count("code")}  stderr ${count("stderr")}`
  );
  process.exit(failing.some(r => !NAMED_DIFFERENTLY.has(r.id)) ? 1 : 0);
})();
