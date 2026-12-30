// Dev tool: compares fknip.eval with what the real knip loaded.
//   node tools/layers/eval/diff.cjs [--show N] [--only SUBSTR] [--time [--warm]] [--probe DIR]
// --probe DIR reads the recordings of another directory (for example the `load` events of
// real projects). --time evaluates every file 20 times; --warm keeps the resolver's
// knowledge of the disk between the rounds, as a whole run of fknip does.
// Reads the `load` events of every probe recording (build/parity/probe/*.jsonl), keeps the
// JavaScript and TypeScript files, evaluates each with build/fknip-eval (build it first:
// tools/iso.sh build apps/fknip-eval -o build/fknip-eval) and compares the values.
// Two functions are equal whatever their names. A value fknip could not compute
// ({"$opaque":why}) is counted apart from a value that is wrong.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '../../..');
let probeDir = path.join(root, 'build/parity/probe');
const argv = process.argv.slice(2);
const flag = name => { const i = argv.indexOf(name); return i < 0 ? undefined : argv[i + 1]; };
const show = Number(flag('--show') ?? 0);
const only = flag('--only');
const timed = argv.includes('--time');
const warm = argv.includes('--warm');
if (flag('--probe')) probeDir = path.resolve(flag('--probe'));
const listName = flag('--probe') ? 'list-other.txt' : 'list.txt';

// file + cwd -> { file, cwd, variants: Map(json -> record), cases: [] }
const jobs = new Map();
let events = 0;
for (const name of fs.readdirSync(probeDir).sort()) {
  if (!name.endsWith('.jsonl')) continue;
  const lines = fs.readFileSync(path.join(probeDir, name), 'utf8').split('\n');
  let cwd;
  for (const line of lines) {
    if (line.startsWith('{"t":"options"')) {
      const o = JSON.parse(line).options;
      cwd = o.cwd ?? (o.cacheLocation ? o.cacheLocation.replace(/\/node_modules\/\.cache\/knip$/, '') : undefined);
      break;
    }
  }
  for (const line of lines) {
    if (!line.startsWith('{"t":"load"')) continue;
    const e = JSON.parse(line);
    if (!path.isAbsolute(e.file) || !/\.[cm]?[jt]sx?$/.test(e.file)) continue;
    if (only && !e.file.includes(only)) continue;
    events++;
    const dir = cwd ?? path.dirname(e.file);
    const key = e.file + '\t' + dir;
    if (!jobs.has(key)) jobs.set(key, { file: e.file, cwd: dir, variants: new Map(), cases: [] });
    const job = jobs.get(key);
    const record = 'error' in e ? { error: e.error } : { value: e.value };
    job.variants.set(JSON.stringify(record), record);
    job.cases.push(name.replace(/\.jsonl$/, ''));
  }
}

const list = [...jobs.values()];
const listFile = path.join(root, 'build/eval', listName);
fs.mkdirSync(path.dirname(listFile), { recursive: true });
fs.writeFileSync(listFile, list.map(j => j.file + '\t' + j.cwd).join('\n') + '\n');
const args = timed ? ['--time', '--rounds', '20', ...(warm ? ['--warm'] : []), listFile] : [listFile];
let stdout = '';
try {
  stdout = execFileSync(path.join(root, 'build/fknip-eval'), args, { encoding: 'utf8', maxBuffer: 1 << 28 });
} catch (error) {
  stdout = String(error.stdout ?? '');
  console.log(`fknip-eval stopped: ${error.signal ?? error.status}; ${stdout.split('\n').length - 1} of ${list.length} answers`);
}
const answers = stdout.split('\n').filter(Boolean).map(l => JSON.parse(l));

const isObject = v => v !== null && typeof v === 'object';
const hasOpaque = v => isObject(v) && ('$opaque' in v || (Array.isArray(v) ? v : Object.values(v)).some(hasOpaque));
// Deep equality where two functions are equal.
const same = (a, b) => {
  if (a === b) return true;
  if (!isObject(a) || !isObject(b) || Array.isArray(a) !== Array.isArray(b)) return false;
  if ('$function' in a && '$function' in b) return true;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i] || !same(a[ka[i]], b[kb[i]])) return false;
  return true;
};

let equal = 0, opaque = 0, wrong = 0, wrongError = 0, missing = 0, functions = 0;
const shown = [];
const times = [];
list.forEach((job, i) => {
  const got = answers[i];
  if (!got) { missing++; return; }
  if (timed) times.push([got.us, job.file]);
  const variants = [...job.variants.values()];
  const ok = variants.some(want => 'error' in want ? got.error === want.error : !('error' in got) && same(want.value, got.value));
  if (ok) {
    equal++;
    if (variants.some(v => isObject(v.value) && '$function' in v.value)) functions++;
    return;
  }
  const want = variants[0];
  let kind;
  if ('error' in want || 'error' in got) { wrongError++; kind = 'error'; }
  else if (hasOpaque(got.value)) { opaque++; kind = 'opaque'; }
  else { wrong++; kind = 'wrong'; }
  shown.push({ kind, file: job.file, cases: [...new Set(job.cases)].slice(0, 3), want, got });
});

console.log(`${events} load events of JS/TS files, ${list.length} distinct (file, working directory)`);
console.log(`equal ${equal} (${functions} of them functions), not computed ${opaque}, wrong value ${wrong}, error differs ${wrongError}, no answer ${missing}`);
for (const d of shown.slice(0, show)) {
  console.log(`\n[${d.kind}] ${d.file}\n  cases: ${d.cases.join(', ')}`);
  console.log('  knip:  ' + JSON.stringify(d.want).slice(0, 1500));
  console.log('  fknip: ' + JSON.stringify(d.got).slice(0, 1500));
}
if (timed) {
  times.sort((a, b) => b[0] - a[0]);
  const total = times.reduce((s, t) => s + t[0], 0);
  console.log(`\ntime per file: mean ${(total / times.length).toFixed(0)} µs, median ${times[times.length >> 1][0]} µs, max ${times[0][0]} µs (${times[0][1]})`);
  for (const t of times.slice(0, 5)) console.log(`  ${t[0]} µs  ${t[1]}`);
}
process.exitCode = opaque + wrong + wrongError + missing > 0 ? 1 : 0;
