// Writes `pkg/plugins/<name>/meta.blood` for every knip plugin: the plain data of knip's
// plugin object (title, enablers, patterns, flags, the declarative part of `args`), read
// from the real knip. The functions of a plugin cannot be generated; the header of each
// file lists the ones knip has, to be ported by hand in `plugin.blood` beside it
// (see pkg/plugins/PORTING.md).
//
// Usage: node tools/generate/plugin-meta.cjs [--check] [name...]
//   --check   writes nothing; exits 1 when a file on disk differs from what would be written
const fs = require("node:fs");
const path = require("node:path");
const reference = require("../reference.cjs");

const REF = reference.REF;
const ROOT = path.join(__dirname, "../..");
const OUT = path.join(ROOT, "pkg/plugins");

const q = s => JSON.stringify(String(s)).replaceAll("$", "$$$$");
const list = values => `[${values.map(q).join(", ")}]`;
const folderOf = name => name.replaceAll("-", "_");

// Plugins whose command lines fknip reads in a later hook, where files can be read.
const PASSES_COMMANDS = new Set(["varlock"]);

/// The functions of a plugin object, by knip's names, `args` functions as `args.NAME`.
function hooksOf(plugin) {
  const hooks = [];
  for (const [key, value] of Object.entries(plugin)) {
    if (typeof value === "function") hooks.push(key);
  }
  for (const [key, value] of Object.entries(plugin.args ?? {})) {
    if (typeof value === "function") hooks.push(`args.${key}`);
    if (key === "config" && Array.isArray(value) && value.some(item => typeof item !== "string")) hooks.push("args.config");
  }
  return hooks;
}

function argsSpec(name, args) {
  const fields = [`plugin: ${q(name)}`];
  if (typeof args.positional === "function") fields.push("picks_positionals: true");
  else if (args.positional) fields.push("positional: true");
  if (args.string?.length) fields.push(`strings: ${list(args.string)}`);
  if (args.boolean === true) fields.push("all_boolean: true");
  else if (args.boolean?.length) fields.push(`booleans: ${list(args.boolean)}`);
  if (args.stopEarly) fields.push("stop_early: true");
  const aliases = Object.entries(args.alias ?? {});
  if (aliases.length) fields.push(`aliases: [${aliases.map(([key, others]) => `fknip.shell.ArgAlias { name: ${q(key)}, others: ${list([others].flat())} }`).join(", ")}]`);
  if (args.resolve?.length) fields.push(`resolve: ${list(args.resolve)}`);
  if (args.nodeImportArgs) fields.push("node_import_args: true");
  if (args.config === true) fields.push("config_flag: true");
  else if (args.config?.length) {
    const items = args.config.map(item => (typeof item === "string" ? `fknip.shell.ConfigArg { name: ${q(item)} }` : `fknip.shell.ConfigArg { name: ${q(item[0])}, transform: true }`));
    fields.push(`config: [${items.join(", ")}]`);
  }
  // varlock reads files named by its commands: fknip does that in `resolve`, which sees them.
  if (args.passToConfig || PASSES_COMMANDS.has(name)) fields.push("pass_to_config: true");
  if (typeof args.fromArgs === "function") fields.push("wraps_command: true");
  else if (args.fromArgs?.length) fields.push(`from_args: ${list(args.fromArgs)}`);
  if (typeof args.args === "function") fields.push("filters_args: true");
  if (typeof args.resolveInputs === "function") fields.push("resolves_inputs: true");
  return fields;
}

function metaFile(name, plugin) {
  const hooks = hooksOf(plugin);
  const fields = [`title: ${q(plugin.title)}`];
  const notes = [];
  if (Array.isArray(plugin.enablers)) {
    const names = plugin.enablers.filter(e => typeof e === "string");
    const patterns = plugin.enablers.filter(e => e instanceof RegExp);
    for (const p of patterns) if (p.flags) throw new Error(`${name}: enabler ${p} has flags`);
    if (names.length) fields.push(`enablers: ${list(names)}`);
    if (patterns.length) fields.push(`enabler_patterns: ${list(patterns.map(p => p.source))}`);
  } else if (typeof plugin.enablers === "string") {
    notes.push(`// knip documents how it is enabled: ${plugin.enablers.replace(/\s+/g, " ")}`);
  }
  if (plugin.isRootOnly) fields.push("is_root_only: true");
  if (Array.isArray(plugin.config) && plugin.config.length) fields.push(`config: ${list(plugin.config)}`);
  if (plugin.entry?.length) fields.push(`entry: ${list(plugin.entry)}`);
  if (plugin.production?.length) fields.push(`production: ${list(plugin.production)}`);
  if (plugin.project?.length) fields.push(`project: ${list(plugin.project)}`);
  if (typeof plugin.packageJsonPath === "string") fields.push(`package_json_path: ${q(plugin.packageJsonPath)}`);
  if (plugin.isLoadConfigOptional) fields.push("is_load_config_optional: true");
  if (plugin.isFilterTransitiveDependencies) fields.push("is_filter_transitive_dependencies: true");
  if (plugin.args) {
    fields.push(`args: .Some(fknip.shell.ArgsSpec {\n            ${argsSpec(name, plugin.args).join(",\n            ")},\n        })`);
    if (Array.isArray(plugin.args.binaries)) fields.push(`binaries: ${list(plugin.args.binaries)}`);
  }
  const out = [];
  out.push(`namespace fknip.plugins.${folderOf(name)}`);
  out.push("");
  out.push("// Generated by tools/generate/plugin-meta.cjs from knip's plugin object: do not edit.");
  out.push(hooks.length ? `// Functions of knip's plugin, ported by hand in plugin.blood: ${hooks.join(", ")}` : "// knip's plugin has no functions: this file is the whole plugin.");
  out.push(...notes);
  out.push("");
  out.push(`/// What knip declares for the \`${name}\` plugin.`);
  out.push("pub fn meta() -> fknip.plugins.Meta {");
  out.push("    fknip.plugins.Meta {");
  for (const field of fields) out.push(`        ${field},`);
  out.push("    }");
  out.push("}");
  out.push("");
  return out.join("\n");
}

(async () => {
  const { Plugins } = await import(`${REF}/knip-bin/node_modules/knip/dist/plugins.js`);
  const args = process.argv.slice(2);
  const check = args.includes("--check");
  const only = args.filter(arg => !arg.startsWith("--"));
  let written = 0;
  let stale = 0;
  for (const [name, plugin] of Object.entries(Plugins)) {
    if (only.length && !only.includes(name)) continue;
    const dir = path.join(OUT, folderOf(name));
    const file = path.join(dir, "meta.blood");
    const text = metaFile(name, plugin);
    const current = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : undefined;
    if (current === text) continue;
    if (check) {
      console.log(`stale: ${path.relative(ROOT, file)}`);
      stale++;
      continue;
    }
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, text);
    written++;
  }
  console.log(check ? `${stale} stale` : `${written} written`);
  process.exit(stale ? 1 : 0);
})();
