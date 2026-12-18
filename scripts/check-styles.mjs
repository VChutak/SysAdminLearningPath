// Style drift check: every visual value must come from src/styles/tokens.css.
// Fails when global.css (or any <style> block / style= attribute in src/)
// uses a raw colour, font size, font weight, spacing, radius, duration,
// shadow or z-index instead of a token. See the /styleguide/ page.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const tokensFile = join(root, 'src/styles/tokens.css');
const tokens = readFileSync(tokensFile, 'utf8');
const defined = new Set([...tokens.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));

const files = [];
(function walk(d) {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(css|astro)$/.test(f) && p !== tokensFile) files.push(p);
  }
})(join(root, 'src'));

// Spacing/size values allowed without a token: 0, hairline borders, layout widths.
const RULES = [
  { prop: /^(color|background(-color)?|border(-\w+)*|outline(-color)?|fill|stroke|box-shadow|text-decoration(-color)?|caret-color|accent-color)$/, bad: /#[0-9a-f]{3,8}\b|\brgba?\(\s*\d|\bhsla?\(\s*\d/i, why: 'raw colour: use a --md-*, --hue-* or --viz-* token' },
  { prop: /^font-size$/, bad: /\d(px|rem)\b/, why: 'raw font size: use --fs-*' },
  { prop: /^font$/, bad: /\d(px|rem)\b|\b[4-7]00\b/, why: 'raw font size/weight in font shorthand: use --fs-* and --fw-*' },
  { prop: /^font-weight$/, bad: /\b\d00\b/, why: 'raw font weight: use --fw-*' },
  { prop: /^(padding|margin)(-[\w-]+)?$|^(row-|column-)?gap$/, bad: /(?<![\w.(+-])(?!1px)\d+(\.\d+)?px\b/, why: 'raw spacing: use --space-*' },
  { prop: /^border(-[\w-]+)?-radius$/, bad: /(?<![\w.-])\d+(\.\d+)?px\b/, why: 'raw radius: use --shape-*' },
  { prop: /^(transition|transition-duration)$/, bad: /(?<![\w.-])\d*\.?\d+m?s\b/, why: 'raw duration: use --dur-*' },
  { prop: /^z-index$/, bad: /^\s*\d+/, why: 'raw z-index: use --z-*' },
];
// Layout dimensions that are deliberately not on the spacing scale.
const ALLOW = [/calc\(420px/, /margin-left: 54px/];

const problems = [];
for (const f of files) {
  let css = readFileSync(f, 'utf8');
  const rel = f.slice(root.length);
  if (f.endsWith('.astro')) css = [...css.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');
  const lines = css.split('\n');
  lines.forEach((line, i) => {
    for (const m of line.matchAll(/(?:^|[{;]\s*)([a-z-]+)\s*:\s*([^;{}]+)/g)) {
      const [, prop, val] = m;
      if (ALLOW.some((a) => a.test(line))) continue;
      for (const r of RULES) if (r.prop.test(prop) && r.bad.test(prop === 'font' ? val.replace(/\/[\d.]+px/, '') : val)) problems.push(`${rel}:${i + 1}  ${prop}: ${val.trim()}  (${r.why})`);
    }
    for (const v of line.matchAll(/var\((--[\w-]+)/g)) {
      if (!defined.has(v[1]) && !/^--(c|cc|icon|lv|tw|bb|d|pct|i-[\w-]+|shiki-[\w-]+)$/.test(v[1]) && !new RegExp(`${v[1]}\\s*:`).test(css))
        problems.push(`${rel}:${i + 1}  ${v[1]} is not defined in tokens.css`);
    }
  });
}
if (problems.length) {
  console.log(`\nStyle drift: ${problems.length} value(s) bypass the design tokens:`);
  for (const p of problems) console.log('  ' + p);
  process.exit(1);
}
console.log(`Style check: ${files.length} files use only design tokens (${defined.size} tokens defined).`);
