#!/usr/bin/env node
// Dev tool: writes a synthetic TypeScript monorepo to measure speed on, with no network.
//
//   node tools/bench/synth.cjs OUT_DIR [--packages 20] [--files 100] [--seed 1]
//
// The project has `--packages` workspaces of `--files` modules each. Modules import from
// modules of their package, from other workspaces and from stub packages in node_modules;
// each package has a barrel, a test file per ten modules, a few modules nobody imports,
// exports nobody uses, an unused and an unlisted dependency. The same arguments always give
// the same project, so two tools can be compared on identical input.
const fs = require("fs");
const path = require("path");

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i < 0 ? fallback : Number(args[i + 1]);
};
const out = args.find(a => !a.startsWith("--") && args[args.indexOf(a) - 1]?.startsWith("--") !== true) ?? args[0];
if (!out || out.startsWith("--")) {
  console.error("usage: node tools/bench/synth.cjs OUT_DIR [--packages N] [--files N] [--seed N]");
  process.exit(2);
}
const PACKAGES = opt("--packages", 20);
const FILES = opt("--files", 100);
let seed = opt("--seed", 1) >>> 0;

// Small deterministic generator (mulberry32).
const rand = () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = n => Math.floor(rand() * n);

const write = (file, text) => {
  const target = path.join(out, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, text);
};
const json = value => `${JSON.stringify(value, null, 2)}\n`;

const STUBS = ["stub-alpha", "stub-beta", "stub-gamma", "@stub/delta", "@stub/epsilon", "stub-unused", "stub-types"];
for (const name of STUBS) {
  write(`node_modules/${name}/package.json`, json({ name, version: "1.0.0", main: "index.js", types: "index.d.ts" }));
  write(`node_modules/${name}/index.js`, "exports.run = x => x;\nexports.make = () => ({});\n");
  write(`node_modules/${name}/index.d.ts`, "export declare function run<T>(x: T): T;\nexport declare function make(): object;\nexport interface Shape { id: number }\n");
}
write("node_modules/typescript/package.json", json({ name: "typescript", version: "5.9.0", bin: { tsc: "bin/tsc" } }));
write("node_modules/typescript/bin/tsc", "#!/usr/bin/env node\n");
write("node_modules/vitest/package.json", json({ name: "vitest", version: "3.0.0", bin: { vitest: "vitest.mjs" }, main: "index.js" }));
write("node_modules/vitest/index.js", "exports.test = () => {};\nexports.expect = () => ({ toBe() {} });\n");
write("node_modules/vitest/vitest.mjs", "#!/usr/bin/env node\n");

write(
  "package.json",
  json({
    name: "synth-root",
    private: true,
    workspaces: ["packages/*"],
    scripts: { build: "tsc -b", test: "vitest run" },
    devDependencies: { typescript: "^5.9.0", vitest: "^3.0.0" },
  })
);
write("tsconfig.json", json({ compilerOptions: { target: "es2022", module: "esnext", moduleResolution: "bundler", strict: true } }));

const moduleSource = (p, f) => {
  const lines = [];
  // Imports: earlier modules of the same package (so the graph has no cycles by default).
  const locals = [];
  for (let k = 0; k < 4 && f > 0; k++) {
    const target = pick(f);
    if (!locals.includes(target)) locals.push(target);
  }
  for (const target of locals) {
    lines.push(`import { value${target}, type Shape${target}, compute${target} } from './m${target}';`);
  }
  if (f % 7 === 0 && f > 2) lines.push(`import * as ns${f} from './m${f - 1}';`);
  if (p > 0 && f % 5 === 0) {
    const other = pick(p);
    lines.push(`import { value0 as remote${f}, Kind0 } from '@synth/pkg-${other}';`);
  }
  const stub = STUBS[pick(5)];
  if (f % 3 === 0) lines.push(`import { run } from '${stub}';`);
  if (f % 11 === 0) lines.push("import { run as unlistedRun } from 'stub-unlisted';");
  if (f % 13 === 0) lines.push("import type { Shape as External } from 'stub-types';");
  lines.push("");
  lines.push(`export interface Shape${f} {`, "  id: number;", "  label: string;", `  parent?: ${locals.length ? `Shape${locals[0]}` : "null"};`, "}", "");
  lines.push(`export enum Kind${f} {`, "  First = 'first',", "  Second = 'second',", "  Unused = 'unused',", "}", "");
  lines.push(`export const value${f} = ${f} + ${locals.map(t => `value${t}`).join(" + ") || "1"};`, "");
  lines.push(`export function compute${f}(input: number): number {`);
  lines.push(`  let total = input * ${f + 1};`);
  for (const target of locals) lines.push(`  total += compute${target}(total % 7);`);
  if (f % 7 === 0 && f > 2) lines.push(`  total += ns${f}.value${f - 1};`);
  if (f % 3 === 0) lines.push("  total = run(total);");
  if (f % 11 === 0) lines.push("  total = unlistedRun(total);");
  if (p > 0 && f % 5 === 0) lines.push(`  total += remote${f} + (Kind0.First === 'first' ? 1 : 0);`);
  lines.push(`  const kind: Kind${f} = total > 10 ? Kind${f}.First : Kind${f}.Second;`);
  lines.push("  return kind === 'first' ? total : -total;", "}", "");
  lines.push(`export class Service${f} {`, `  private readonly shape: Shape${f} = { id: ${f}, label: 'm${f}' };`);
  lines.push("  describe(): string {", "    return `${this.shape.id}:${this.shape.label}`;", "  }");
  lines.push(`  size(): number {`, `    return compute${f}(this.shape.id);`, "  }", "}", "");
  // Exports that nothing imports.
  lines.push(`export const unusedConst${f} = 'unused-${p}-${f}';`);
  lines.push(`export type UnusedType${f} = { [K in keyof Shape${f}]?: Shape${f}[K] };`);
  if (f % 4 === 0) lines.push(`export function unusedHelper${f}(a: string, b: string) {`, "  return a.localeCompare(b);", "}");
  if (f % 13 === 0) lines.push(`export type Ext${f} = External;`);
  lines.push("");
  return lines.join("\n");
};

for (let p = 0; p < PACKAGES; p++) {
  const dir = `packages/pkg-${p}`;
  const dependencies = { "stub-alpha": "^1.0.0", "stub-beta": "^1.0.0", "stub-gamma": "^1.0.0", "@stub/delta": "^1.0.0", "@stub/epsilon": "^1.0.0", "stub-unused": "^1.0.0" };
  for (let q = 0; q < p; q++) if (q % 3 === p % 3 || q === 0) dependencies[`@synth/pkg-${q}`] = "workspace:*";
  write(
    `${dir}/package.json`,
    json({
      name: `@synth/pkg-${p}`,
      version: "1.0.0",
      main: "src/index.ts",
      scripts: { test: "vitest run", typecheck: "tsc --noEmit" },
      dependencies,
      devDependencies: { "stub-types": "^1.0.0" },
    })
  );
  write(`${dir}/tsconfig.json`, json({ extends: "../../tsconfig.json", include: ["src"] }));
  const barrel = [];
  for (let f = 0; f < FILES; f++) {
    write(`${dir}/src/m${f}.ts`, moduleSource(p, f));
    // One module in twenty is left out of the barrel and of every import above it.
    const orphan = f % 20 === 19;
    if (!orphan && f % 2 === 0) barrel.push(`export { value${f}, compute${f}, Kind${f}, Service${f} } from './m${f}';`);
    if (!orphan && f % 2 === 1) barrel.push(`export type { Shape${f} } from './m${f}';`);
    if (f % 10 === 0) {
      write(
        `${dir}/src/m${f}.test.ts`,
        `import { expect, test } from 'vitest';\nimport { compute${f}, Service${f} } from './m${f}';\n\ntest('m${f}', () => {\n  expect(compute${f}(1)).toBe(compute${f}(1));\n  expect(new Service${f}().size()).toBe(new Service${f}().size());\n});\n`
      );
    }
  }
  write(`${dir}/src/index.ts`, `${barrel.join("\n")}\n`);
  // Workspace link, as package managers create them.
  const link = path.join(out, "node_modules/@synth", `pkg-${p}`);
  fs.mkdirSync(path.dirname(link), { recursive: true });
  fs.rmSync(link, { recursive: true, force: true });
  fs.symlinkSync(path.relative(path.dirname(link), path.join(out, dir)), link);
}
console.log(`wrote ${PACKAGES} packages x ${FILES} modules to ${out}`);
