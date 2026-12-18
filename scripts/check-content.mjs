#!/usr/bin/env node
// Content checks for the vault, run in CI and locally with `npm run check`.
//
//   1. links   every [[wikilink]] in every note resolves to a note
//   2. emoji   no emoji in notes or site source (plain check marks are allowed)
//   3. shell   fenced bash/sh blocks that are complete scripts (they start with
//              a #! line) pass `bash -n`, and `shellcheck -S error` when it is
//              installed. Command snippets with placeholders such as <pid> are
//              not scripts and are skipped.
//   4. dates   a `verified:` value, when present, is a real YYYY-MM-DD date;
//              `difficulty:` is easy | medium | hard and `priority:` is later,
//              when present (they weight study time and order the calendar)
//   5. spines  (warning only) every spine note (01-22, D01-D14) links every note under it, in
//              its "Sub-notes in reading order" section (`npm run spine-lists`)
//
// Exit code 1 if anything fails, so the workflow goes red.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadVault, extractLinks, resolveTitle, splitFrontmatter } from '../src/lib/vault.mjs';
import { getSite } from '../src/lib/site.mjs';
import { spineTree, isNumberedSpine } from './spine-lists.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONTENT = path.join(ROOT, 'content');
const problems = [];
const fail = (kind, where, msg) => problems.push(`${kind.padEnd(6)} ${where}: ${msg}`);
// warnings are reported (as annotations in GitHub Actions) but do not fail the run
const warnings = [];
const warn = (kind, where, msg) => {
  warnings.push(`${kind.padEnd(6)} ${where}: ${msg}`);
  if (process.env.GITHUB_ACTIONS) console.log(`::warning file=content/${where},title=${kind}::${msg}`);
};

const vault = loadVault();

/* 1. links */
// Tools that will get their own note in the DevOps track. Links to them are kept on
// purpose and render as "doesn't exist yet"; anything else that does not resolve fails.
const PLANNED_LINKS = new Set(['Loki', 'Grafana', 'Elastic Stack', 'Vault', 'Nexus', 'Artifactory']);
for (const n of vault.notes) {
  for (const l of extractLinks(n.body)) {
    if (!resolveTitle(l) && !PLANNED_LINKS.has(String(l).split(/[|#]/)[0].trim())) fail('link', n.file, `[[${l}]] does not resolve`);
  }
}

/* 2. emoji (U+2713/U+2717 check marks are fine) */
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}]/gu;
const ALLOWED = new Set(['✓', '✗']);
const walk = (dir, exts, out = []) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.') || e.name === 'node_modules') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, exts, out);
    else if (exts.includes(path.extname(e.name))) out.push(p);
  }
  return out;
};
const textFiles = [...walk(CONTENT, ['.md', '.canvas']), ...walk(path.join(ROOT, 'src'), ['.astro', '.ts', '.mjs', '.js', '.css', '.yaml', '.md'])];
for (const f of textFiles) {
  const lines = fs.readFileSync(f, 'utf8').split('\n');
  lines.forEach((line, i) => {
    for (const ch of line.match(EMOJI) || []) {
      if (!ALLOWED.has(ch)) fail('emoji', `${path.relative(ROOT, f)}:${i + 1}`, `U+${ch.codePointAt(0).toString(16).toUpperCase()}`);
    }
  });
}

/* 3. shell scripts inside notes */
const hasShellcheck = spawnSync('shellcheck', ['--version']).status === 0;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vault-sh-'));
let scripts = 0;
for (const n of vault.notes) {
  const raw = fs.readFileSync(path.join(CONTENT, n.file), 'utf8');
  const re = /^([ \t]*)```(bash|sh|shell)[^\n]*\n([\s\S]*?)^\1```/gm;
  let m;
  while ((m = re.exec(raw))) {
    const code = m[3].replace(new RegExp(`^${m[1]}`, 'gm'), '');
    if (!/^#!.*\b(ba)?sh\b/.test(code)) continue;
    scripts++;
    const line = raw.slice(0, m.index).split('\n').length;
    const file = path.join(tmp, `s${scripts}.sh`);
    fs.writeFileSync(file, code);
    const syn = spawnSync('bash', ['-n', file], { encoding: 'utf8' });
    if (syn.status !== 0) {
      fail('bash', `${n.file}:${line}`, syn.stderr.trim().replaceAll(file, 'script'));
      continue;
    }
    if (hasShellcheck) {
      const sc = spawnSync('shellcheck', ['-S', 'error', '-f', 'gcc', file], { encoding: 'utf8' });
      if (sc.status !== 0) {
        for (const l of sc.stdout.trim().split('\n')) {
          const mm = l.match(/:(\d+):\d+: (.*)$/);
          fail('shchk', `${n.file}:${mm ? line + Number(mm[1]) : line}`, mm ? mm[2] : l);
        }
      }
    }
  }
}
fs.rmSync(tmp, { recursive: true, force: true });

/* 4. verified dates */
for (const n of vault.notes) {
  const { data } = splitFrontmatter(fs.readFileSync(path.join(CONTENT, n.file), 'utf8'));
  if (data.difficulty != null && !['easy', 'medium', 'hard'].includes(data.difficulty)) fail('meta', n.file, `difficulty: "${data.difficulty}" is not easy, medium or hard`);
  if (data.priority != null && data.priority !== 'later') fail('meta', n.file, `priority: "${data.priority}" is not "later"`);
  if (data.verified == null) continue;
  const v = String(data.verified);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || isNaN(Date.parse(v))) fail('date', n.file, `verified: "${v}" is not YYYY-MM-DD`);
  else if (Date.parse(v) > Date.now() + 86400000) fail('date', n.file, `verified: ${v} is in the future`);
}

// 5. spines --------------------------------------------------------------------
const site = getSite();
for (const spine of site.spines.filter((s) => isNumberedSpine(s.title))) {
  const sec = spine.body.split('## Sub-notes in reading order')[1];
  const listed = new Set(sec ? extractLinks(sec.split('\n## ')[0]).map((l) => resolveTitle(l)) : []);
  for (const [, n] of spineTree(site, spine.title)) {
    if (!listed.has(n.title)) warn('spine', spine.file, `[[${n.title}]] is not in "Sub-notes in reading order" (run npm run spine-lists)`);
  }
}

const verified = vault.notes.filter((n) => n.verified).length;
console.log(
  `${vault.notes.length} notes, ${textFiles.length} files scanned for emoji, ${scripts} shell scripts checked${hasShellcheck ? '' : ' (bash -n only: shellcheck not installed)'}, ${verified} notes with a verified date`,
);
if (warnings.length) {
  console.log(`\n${warnings.length} warning(s):`);
  for (const w of warnings) console.log('  ' + w);
}
if (problems.length) {
  console.log(`\n${problems.length} problem(s):`);
  for (const p of problems) console.log('  ' + p);
  process.exit(1);
}
console.log(warnings.length ? 'Content checks passed, with warnings.' : 'All content checks passed.');
