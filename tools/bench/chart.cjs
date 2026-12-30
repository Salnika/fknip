#!/usr/bin/env node
// Draws docs/benchmark/results.json (written by `node tools/bench/table.cjs --save`): the bar
// chart of README.md, for a light and for a dark page, and the table of docs/benchmark.md.
//
//   node tools/bench/chart.cjs
const fs = require("node:fs");
const path = require("node:path");

const DOCS = path.join(__dirname, "../../docs");
const results = JSON.parse(fs.readFileSync(path.join(DOCS, "benchmark/results.json"), "utf8"));

/** The projects of the chart: a second run on the same project is left to the table. */
const CHARTED = ["sanity", "query", "astro", "rolldown", "prettier", "TypeScript", "mocha"];

const THEMES = {
  light: { surface: "#ffffff", text: "#191919", muted: "#666666", grid: "#e4e4e4", fknip: "#257de0", knip: "#f47230" },
  dark: { surface: "#191919", text: "#efefef", muted: "#9c9c9c", grid: "#333333", fknip: "#338ced", knip: "#e76624" },
};
const WIDTH = 760;
const LEFT = 150;
const RIGHT = 60;
const TOP = 84;
const ROW = 46;
const BAR = 13;
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";

const seconds = ms => `${(ms / 1000).toFixed(2)} s`;
const thousands = n => String(n).replace(/\B(?=(\d{3})+$)/g, ",");

const chart = theme => {
  const c = THEMES[theme];
  const rows = CHARTED.map(name => results.find(r => r.name === name)).filter(Boolean).sort((a, b) => b.knip - a.knip);
  const height = TOP + rows.length * ROW + 34;
  const last = Math.ceil(Math.max(...rows.map(r => r.knip)) / 2000) * 2;
  const x = ms => LEFT + (ms / (last * 1000)) * (WIDTH - LEFT - RIGHT);
  const out = [];
  const text = (at, y, content, attributes = "") => out.push(`<text x="${at}" y="${y}" ${attributes}>${content}</text>`);
  // Square at the baseline, rounded at the end of the value.
  const bar = (y, ms, fill) => {
    const end = Math.max(x(ms), LEFT + 2);
    const r = Math.min(4, (end - LEFT) / 2);
    out.push(`<path d="M${LEFT} ${y}H${(end - r).toFixed(1)}a${r} ${r} 0 0 1 ${r} ${r}v${BAR - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}H${LEFT}z" fill="${fill}"/>`);
    text((end + 6).toFixed(1), y + BAR - 2.5, seconds(ms), `font-size="12" fill="${c.text}"`);
  };

  out.push(`<rect width="${WIDTH}" height="${height}" rx="6" fill="${c.surface}"/>`);
  text(16, 28, "Time of a whole run on real projects", `font-size="16" font-weight="600" fill="${c.text}"`);
  text(16, 48, "Seconds, lower is better", `font-size="12.5" fill="${c.muted}"`);
  let legend = WIDTH - 210;
  for (const [name, label] of [["fknip", "fknip"], ["knip", "knip 6.59.0"]]) {
    out.push(`<rect x="${legend}" y="18" width="12" height="12" rx="3" fill="${c[name]}"/>`);
    text(legend + 18, 28.5, label, `font-size="12.5" fill="${c.text}"`);
    legend += 76;
  }
  const bottom = TOP + rows.length * ROW;
  for (let s = 0; s <= last; s += 2) {
    out.push(`<line x1="${x(s * 1000)}" x2="${x(s * 1000)}" y1="${TOP - 10}" y2="${bottom}" stroke="${c.grid}"/>`);
    text(x(s * 1000), bottom + 18, `${s}`, `font-size="11.5" text-anchor="middle" fill="${c.muted}"`);
  }
  rows.forEach((r, i) => {
    const y = TOP + i * ROW;
    text(LEFT - 12, y + 12, r.name, `font-size="13" font-weight="600" text-anchor="end" fill="${c.text}"`);
    text(LEFT - 12, y + 27, `${thousands(r.files)} files`, `font-size="11.5" text-anchor="end" fill="${c.muted}"`);
    bar(y, r.fknip, c.fknip);
    bar(y + BAR + 2, r.knip, c.knip);
  });
  const summary = rows.map(r => `${r.name}: fknip ${seconds(r.fknip)}, knip ${seconds(r.knip)}`).join("; ");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}" role="img" font-family="${FONT}">\n<title>Time of a whole run of fknip and knip on real projects</title>\n<desc>${summary}</desc>\n${out.join("\n")}\n</svg>\n`;
};

for (const theme of Object.keys(THEMES)) fs.writeFileSync(path.join(DOCS, `benchmark/${theme}.svg`), chart(theme));

const page = path.join(DOCS, "benchmark.md");
if (fs.existsSync(page)) {
  const rows = results.map(r => `| ${r.name} | ${thousands(r.files)} | ${seconds(r.knip)} | ${seconds(r.fknip)} | ${(r.knip / r.fknip).toFixed(1)}× |`);
  const table = ["| Project | Source files | knip | fknip | Faster |", "|---|--:|--:|--:|--:|", ...rows].join("\n");
  fs.writeFileSync(page, fs.readFileSync(page, "utf8").replace(/(<!-- table -->\n)[^]*?(\n<!-- \/table -->)/, (_, a, b) => a + table + b));
}
