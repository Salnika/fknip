// What knip answers for jobs of `fknip-sh --inputs`: reads jobs as JSON lines from a
// file, runs knip's `getInputsFromScripts` (or `getScriptCommands`) on each, and prints
// one JSON line per job: {"inputs": [...], "configArgs": [{plugin, cwd, args}]} or
// {"commands": [...]}, or {"error": message} when knip throws.
//
// Usage: node tools/layers/shell/inputs-oracle.mjs JOBS.jsonl > EXPECTED.jsonl
import reference from "../../reference.cjs";
import { readFileSync } from "node:fs";

const REF = reference.REF;
const dist = `${REF}/knip-bin/node_modules/knip/dist`;
const { _getInputsFromScripts } = await import(`${dist}/binaries/index.js`);
const { getScriptCommands } = await import(`${dist}/binaries/plugins.js`);
const { createManifest } = await import(`${dist}/util/package-json.js`);

const out = [];
for (const line of readFileSync(process.argv[2], "utf8").split("\n")) {
  if (!line) continue;
  const job = JSON.parse(line);
  try {
    if (typeof job.commands === "string") {
      out.push(JSON.stringify({ commands: getScriptCommands(job.commands, job.cwd) }));
      continue;
    }
    const manifests = new Map(Object.entries(job.manifests ?? {}).map(([dir, raw]) => [dir, raw ? createManifest(raw) : undefined]));
    // knip's `getManifest`: the manifest of the nearest workspace at or above `dir`.
    const getManifest = dir => {
      const path = `${dir}/`;
      for (let end = path.lastIndexOf("/"); end > 0; end = path.lastIndexOf("/", end - 1)) {
        const at = path.slice(0, end);
        if (manifests.has(at)) return manifests.get(at);
      }
    };
    const configArgsByPlugin = {};
    const options = {
      cwd: job.cwd,
      rootCwd: job.rootCwd ?? job.cwd,
      containingFilePath: job.containingFilePath,
      manifest: createManifest(job.manifest ?? {}),
      rootManifest: undefined,
      getManifest,
    };
    if (job.optionalBinaries) options.optionalBinaries = true;
    if (job.isForwardedArgs) options.isForwardedArgs = true;
    if (job.manifestDir) options.manifestDir = job.manifestDir;
    if (job.record) options.configArgsByPlugin = configArgsByPlugin;
    const inputs = _getInputsFromScripts(job.scripts, options);
    const configArgs = [];
    for (const [plugin, commands] of Object.entries(configArgsByPlugin)) for (const command of commands) configArgs.push({ plugin, ...command });
    out.push(JSON.stringify({ inputs, configArgs }));
  } catch (error) {
    out.push(JSON.stringify({ error: String(error?.message ?? error) }));
  }
}
process.stdout.write(out.join("\n") + (out.length ? "\n" : ""));
