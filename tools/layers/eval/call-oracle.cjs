// Dev tool: what the real loader of knip (jiti, with knip's options) gives for modules, and
// what the functions they export return when called, to compare with fknip.eval.
//   node tools/layers/eval/call-oracle.cjs LIST             prints one JSON line per job
//   node tools/layers/eval/call-oracle.cjs LIST --compare   also runs build/fknip-eval and reports differences
// LIST is the job file of apps/fknip-eval: PATH [TAB CWD [TAB CALLS]] per line, where CALLS is
// a JSON array of {"path":[names...],"args":[...]}: the loaded value's property at `path` is
// called with `args`, as a plugin calls a configuration function. Inside `args`:
//   {"$host":"value","value":V}   a function that returns V ("first": its first argument,
//                                  "this": its `this`); "props":{name: ARG} are set on it
//   {"$module":PATH,"export":NAME} the export NAME of the module at PATH (the whole loaded
//                                  value without "export"); "new":true makes an instance of it
// With "after":true the result is {"result":R,"args":[...]}: the arguments as the call left them.
// The files are executed by Node: use it on fixtures and on files you wrote, never on the
// real projects (tools/bench/prepare.cjs).
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const reference = require("../../reference.cjs");

const MODULES = reference.MODULES;

// The probe's notation (tools/probe/README.md).
const ser = (value, stack, depth) => {
  if (value === undefined) return { $undefined: true };
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : { $number: String(value) };
  if (typeof value === 'bigint') return { $bigint: String(value) };
  if (typeof value === 'symbol') return { $symbol: value.description ?? '' };
  if (typeof value === 'function') return { $function: value.name ?? '' };
  if (stack.includes(value) || depth > 60) return { $circular: true };
  stack.push(value);
  try {
    if (Array.isArray(value)) return Array.from(value, v => ser(v, stack, depth + 1));
    if (value instanceof RegExp) return { $regexp: value.source, flags: value.flags };
    if (value instanceof Map) return { $map: [...value].map(([k, v]) => [ser(k, stack, depth + 1), ser(v, stack, depth + 1)]) };
    if (value instanceof Set) return { $set: [...value].map(v => ser(v, stack, depth + 1)) };
    if (value instanceof Date) return { $date: Number.isNaN(value.getTime()) ? 'Invalid Date' : value.toISOString() };
    if (value instanceof URL) return { $url: value.href };
    if (value instanceof Error) return { $error: String(value.message) };
    if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return { $bytes: value.byteLength };
    const out = {};
    let keys = [];
    try { keys = Object.keys(value); } catch {}
    for (const key of keys) {
      let v;
      try { v = value[key]; } catch (error) { v = error; }
      if (v !== undefined) out[key] = ser(v, stack, depth + 1);
    }
    return out;
  } finally {
    stack.pop();
  }
};

// One child process per working directory: knip makes its jiti for the directory it runs in.
const child = async jobs => {
  const { createJiti } = require(path.join(MODULES, 'jiti'));
  const empty = path.join(MODULES, 'knip/dist/util/empty.js');
  const jiti = createJiti(path.join(process.cwd(), '_index.js'), {
    alias: {
      '@rushstack/eslint-config/patch/modern-module-resolution': empty,
      '@rushstack/eslint-patch/modern-module-resolution': empty,
    },
    tsconfigPaths: true,
    jsx: true,
    extensions: ['.js', '.mjs', '.cjs', '.ts', '.tsx', '.mts', '.cts', '.mtsx', '.ctsx', '.jsx'],
    fsCache: false,
  });
  const lines = [];
  const log = console.log;
  // The arguments of a call, with the markers replaced by what they stand for.
  const materialize = async v => {
    if (v === null || typeof v !== 'object') return v;
    if (Array.isArray(v)) return Promise.all(v.map(materialize));
    if (typeof v.$host === 'string') {
      const value = await materialize(v.value);
      const f = v.$host === 'first' ? function (a) { return a; } : v.$host === 'this' ? function () { return this; } : function () { return value; };
      for (const [name, prop] of Object.entries(v.props ?? {})) f[name] = await materialize(prop);
      return f;
    }
    if (typeof v.$module === 'string') {
      const loaded = await jiti.import(v.$module, { default: true });
      const picked = v.export === undefined ? loaded : loaded[v.export];
      return v.new ? new picked() : picked;
    }
    const out = {};
    for (const [key, item] of Object.entries(v)) out[key] = await materialize(item);
    return out;
  };
  for (const k of ['log', 'warn', 'error', 'info', 'debug']) console[k] = () => {};
  for (const job of jobs) {
    let record;
    try {
      const value = await jiti.import(job.file, { default: true });
      record = { value: ser(value, [], 0) };
      if (job.calls) {
        record.calls = [];
        for (const call of job.calls) {
          try {
            let target = value;
            let self;
            for (const name of call.path ?? []) { self = target; target = target[name]; }
            const args = await materialize(call.args ?? []);
            const result = await target.apply(self, args);
            record.calls.push({ value: ser(call.after ? { result, args } : result, [], 0) });
          } catch (error) {
            record.calls.push({ error: String(error?.message ?? error) });
          }
        }
      }
    } catch (error) {
      record = { error: String(error?.message ?? error) };
    }
    lines.push(JSON.stringify(record));
  }
  log(lines.join('\n'));
};

const isObject = v => v !== null && typeof v === 'object';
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

const main = () => {
  const argv = process.argv.slice(2);
  const compare = argv.includes('--compare');
  const listFile = argv.find(a => !a.startsWith('--'));
  if (!listFile) {
    console.error('usage: node tools/layers/eval/call-oracle.cjs LIST [--compare]');
    process.exit(2);
  }
  const jobs = fs.readFileSync(listFile, 'utf8').split('\n').filter(Boolean).map(line => {
    const [file, cwd, calls] = line.split('\t');
    return { file, cwd: cwd || path.dirname(file), calls: calls ? JSON.parse(calls) : undefined };
  });
  const byCwd = new Map();
  jobs.forEach((job, i) => {
    if (!byCwd.has(job.cwd)) byCwd.set(job.cwd, []);
    byCwd.get(job.cwd).push({ ...job, index: i });
  });
  const answers = new Array(jobs.length);
  for (const [cwd, group] of byCwd) {
    const r = spawnSync(process.execPath, [__filename, '--child'], {
      cwd, input: JSON.stringify(group), encoding: 'utf8', maxBuffer: 1 << 28,
      env: { ...process.env, JITI_FS_CACHE: 'false' },
    });
    const lines = (r.stdout ?? '').split('\n').filter(Boolean);
    group.forEach((job, k) => {
      answers[job.index] = lines[k] ?? JSON.stringify({ error: `oracle failed: ${(r.stderr ?? '').trim().split('\n').pop()}` });
    });
  }
  if (!compare) {
    console.log(answers.join('\n'));
    return;
  }
  const out = execFileSync(path.resolve(__dirname, '../../../build/fknip-eval'), [listFile], { encoding: 'utf8', maxBuffer: 1 << 28 });
  const ours = out.split('\n').filter(Boolean);
  let equal = 0;
  jobs.forEach((job, i) => {
    const want = JSON.parse(answers[i]);
    const got = JSON.parse(ours[i] ?? '{"error":"no answer"}');
    delete got.abort;
    const ok = 'error' in want ? want.error === got.error : !('error' in got) && same(want.value, got.value) && same(want.calls, got.calls);
    if (ok) { equal++; return; }
    console.log(`\n${job.file}\n  node:  ${JSON.stringify(want).slice(0, 2000)}\n  fknip: ${JSON.stringify(got).slice(0, 2000)}`);
  });
  console.log(`\n${equal} of ${jobs.length} equal`);
  process.exitCode = equal === jobs.length ? 0 : 1;
};

if (process.argv.includes('--child')) {
  let input = '';
  process.stdin.on('data', d => (input += d));
  process.stdin.on('end', () => child(JSON.parse(input)));
} else {
  main();
}
