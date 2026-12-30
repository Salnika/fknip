#!/usr/bin/env node
// Dev tool: records what the plugin layer of the real knip hands to its graph build, so
// `build/fknip-graph` can replay a run without `fknip.plugins` (see tools/layers/graph/diff.cjs).
//
//   node tools/layers/graph/probe.cjs install                 builds the instrumented copy (once)
//   node tools/layers/graph/probe.cjs record [--jobs N] [--only SUBSTR] [--force]
//                                                      every parity case, into
//                                                      build/parity/graph-probe/<id>.jsonl
//   node tools/layers/graph/probe.cjs run DIR OUT [--env K=V]... [--kinds a,b] [-- knip flags]
//                                                      one run of knip in DIR, every event
//                                                      (those of tools/probe and the ones
//                                                      below) into the file OUT
//
// The copy lives in build/graph-probe/node_modules: links to the libraries of the reference
// knip and a copy of `knip-probe` (tools/probe/install.cjs) with these events added, all
// logged from knip's `build`, in the order things happen:
//
//   compilers   workspace, included (extensions with a compiler before the plugins register
//               theirs), custom (those that are functions of the configuration), all (after
//               the plugins), entry (extensions with an entry compiler)
//   sourceMaps  workspace, pairs: what `worker.resolveSourceMaps()` returned
//   handle      workspace, input: an input a plugin handed to `handleInput` while the
//               plugins of the workspace ran (configuration files and what they refer to)
//   loadError   workspace: a configuration file could not be loaded
//   patterns    workspace, project and config: the patterns of the enabled plugins
//               (`getPluginProjectFilePatterns` without the workspace exclusions,
//               `getPluginConfigPatterns`)
//   scriptInputs  file, inputs: what `getInputsFromScripts` made of the scripts found in a
//               source file (the plugins say how their binaries read their arguments)
//   compiled    file, text: the output of the compiler for a file outside the project
//               files that is not JavaScript or TypeScript (project files have theirs in
//               the `file` event)
const fs = require("fs");
const path = require("path");
const { spawn, spawnSync } = require("child_process");
const reference = require("../../reference.cjs");

const ROOT = path.resolve(__dirname, "../../..");
const REF_MODULES = reference.MODULES;
const MODULES = path.join(ROOT, "build/graph-probe/node_modules");
const BIN = path.join(MODULES, "knip-probe/bin/knip.js");
const OUT = path.join(ROOT, "build/parity/graph-probe");
const EXTRA_KINDS = ["compilers", "sourceMaps", "handle", "loadError", "patterns", "scriptInputs", "compiled"];

const args = process.argv.slice(2);
const command = args[0];
const opt = name => {
  const i = args.indexOf(name);
  return i < 0 ? undefined : args[i + 1];
};

const install = () => {
  const source = path.join(REF_MODULES, "knip-probe");
  if (!fs.existsSync(source)) {
    console.error(`missing ${source}: run node tools/probe/install.cjs first`);
    process.exit(2);
  }
  fs.rmSync(MODULES, { recursive: true, force: true });
  fs.mkdirSync(MODULES, { recursive: true });
  for (const name of fs.readdirSync(REF_MODULES)) {
    if (name === "knip-probe") continue;
    fs.symlinkSync(path.join(REF_MODULES, name), path.join(MODULES, name));
  }
  const target = path.join(MODULES, "knip-probe");
  fs.cpSync(source, target, { recursive: true });
  const file = path.join(target, "dist/graph/build.js");
  let text = fs.readFileSync(file, "utf8");
  const patch = (find, replace) => {
    if (text.split(find).length !== 2) throw new Error(`graph-probe: expected exactly one ${JSON.stringify(find)}`);
    text = text.replace(find, () => replace);
  };
  text = `import * as __probe from '../__probe.js';\n${text}`;
  patch(
    "handleInput: (input) => handleInput(input, workspace),",
    "handleInput: (input) => { __probe.log('handle', { workspace: name, input }); return handleInput(input, workspace); },",
  );
  patch(
    "handleConfigLoadError: () => collector.addConfigLoadError(),",
    "handleConfigLoadError: () => { __probe.log('loadError', { workspace: name }); return collector.addConfigLoadError(); },",
  );
  patch(
    "await worker.registerCompilers(registerCompiler, registerEntryCompiler);",
    "const __included = [...compilers.keys()];\n        const __custom = __included.filter(ext => typeof chief.config.compilers.get(ext) === 'function');\n        await worker.registerCompilers(registerCompiler, registerEntryCompiler);\n        __probe.log('compilers', { workspace: name, included: __included, custom: __custom, all: [...compilers.keys()], entry: [...entryCompilers.keys()] });",
  );
  patch(
    "const pluginSourceMaps = await worker.resolveSourceMaps();",
    "const pluginSourceMaps = await worker.resolveSourceMaps();\n        __probe.log('sourceMaps', { workspace: name, pairs: pluginSourceMaps });",
  );
  patch(
    "const inputsFromPlugins = await worker.runPlugins();",
    "const inputsFromPlugins = await worker.runPlugins();\n        {\n            const negated = chief.getNegatedWorkspacePatterns(name);\n            const project = worker.getPluginProjectFilePatterns();\n            __probe.log('patterns', { workspace: name, project: project.slice(0, project.length - negated.length), config: worker.getPluginConfigPatterns() });\n        }",
  );
  patch(
    "const inputs = _getInputsFromScripts(file.scripts, opts);",
    "const inputs = _getInputsFromScripts(file.scripts, opts);\n                __probe.log('scriptInputs', { file: filePath, inputs });",
  );
  fs.writeFileSync(file, text);
  const principal = path.join(target, "dist/ProjectPrincipal.js");
  text = fs.readFileSync(principal, "utf8");
  text = `import * as __probe from './__probe.js';\n${text}`;
  patch(
    "                    for (const specifier of extractSpecifiers(result, sourceText, filePath)) {",
    "                    if (!/\\.(js|mjs|cjs|jsx|ts|tsx|mts|cts)$/.test(filePath)) __probe.log('compiled', { file: filePath, text: sourceText });\n                    for (const specifier of extractSpecifiers(result, sourceText, filePath)) {",
  );
  fs.writeFileSync(principal, text);
  console.log(`installed ${target}`);
};

const needBin = () => {
  if (!fs.existsSync(BIN)) {
    console.error(`missing ${BIN}: run node tools/layers/graph/probe.cjs install first`);
    process.exit(2);
  }
};

const record = async () => {
  needBin();
  const { loadCases, KNIP } = require("../../parity/cases.cjs");
  const jobs = Number(opt("--jobs") ?? 4);
  const only = opt("--only");
  const force = args.includes("--force");
  fs.mkdirSync(OUT, { recursive: true });
  const selected = loadCases().cases.filter(c => !only || c.id.includes(only));
  const todo = selected.filter(c => force || !fs.existsSync(path.join(OUT, `${c.id}.jsonl`)));
  const runCase = c =>
    new Promise(done => {
      const target = path.join(OUT, `${c.id}.jsonl`);
      const partial = `${target}.tmp`;
      fs.writeFileSync(partial, "");
      const env = { ...process.env, FKNIP_PROBE: partial, FKNIP_PROBE_KINDS: EXTRA_KINDS.join(","), NO_COLOR: "1", CI: "" };
      const child = spawn(process.execPath, [BIN, "--reporter", "json", ...c.flags], { cwd: path.join(KNIP, c.cwd), env, stdio: "ignore" });
      const timer = setTimeout(() => child.kill("SIGKILL"), 120000);
      child.on("close", () => {
        clearTimeout(timer);
        fs.renameSync(partial, target);
        done();
      });
    });
  let next = 0;
  const worker = async () => {
    while (next < todo.length) await runCase(todo[next++]);
  };
  await Promise.all(Array.from({ length: jobs }, worker));
  console.log(`recorded ${todo.length} cases (${selected.length - todo.length} already there) in ${OUT}`);
};

const run = () => {
  needBin();
  const split = args.indexOf("--");
  const own = split < 0 ? args.slice(1) : args.slice(1, split);
  const flags = split < 0 ? [] : args.slice(split + 1);
  const env = { ...process.env, NO_COLOR: "1", CI: "" };
  const positional = [];
  for (let i = 0; i < own.length; i++) {
    if (own[i] === "--env") {
      const [key, ...value] = own[++i].split("=");
      env[key] = value.join("=");
    } else if (own[i] === "--kinds") env.FKNIP_PROBE_KINDS = own[++i];
    else positional.push(own[i]);
  }
  if (positional.length !== 2) {
    console.error("usage: node tools/layers/graph/probe.cjs run DIR OUT [--env K=V]... [--kinds a,b] [-- knip flags]");
    process.exit(2);
  }
  const out = path.resolve(positional[1]);
  fs.writeFileSync(out, "");
  env.FKNIP_PROBE = out;
  const result = spawnSync(process.execPath, [BIN, "--reporter", "json", ...flags], { cwd: path.resolve(positional[0]), env, encoding: "utf8", maxBuffer: 1 << 30 });
  console.error(`knip exit status ${result.status}${result.stderr ? `\n${result.stderr.trim()}` : ""}`);
};

if (command === "install") install();
else if (command === "record") record();
else if (command === "run") run();
else {
  console.error("usage: node tools/layers/graph/probe.cjs install | record [--jobs N] [--only SUBSTR] [--force] | run DIR OUT [--env K=V]... [-- knip flags]");
  process.exit(2);
}
