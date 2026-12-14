// Build-time fill-in-the-blank items, extracted from the notes' config blocks
// (systemd units and other ini files, sshd_config, yaml, crontabs, fstab lines,
// nginx/haproxy, sudoers). Each item is one block with one part of one line
// blanked out: usually the directive name, the schedule of a cron line or the
// options of an fstab line. Nothing is written back to the notes.
import { getSite } from './site.mjs';
import { codeBlocks } from './commands.mjs';
import { lineHash } from './linehash.mjs';

const LANGS = new Set(['ini', 'conf', 'toml', 'yaml', 'yml', 'cron', 'crontab', 'sshdconfig', 'sshconfig', 'nginx', 'haproxy', 'sudoers', 'systemd', 'fstab', 'hcl']);
// keys whose answer is either trivial or arbitrary
const TRIVIAL = new Set(
  'name description documentation hosts title id label version tags vars msg debug containername syslogidentifier summary comment alias aliases src dest path'.split(' '),
);
// Ansible/compose/k8s yaml keys: generic plumbing, not something worth recalling
const YAML_GENERIC = new Set(
  'cmd command shell become become_user when loop register with_items args include include_tasks import_tasks include_role image state src dest owner group mode line regexp content notify handlers tasks roles gather_facts http_port https_port port ports volumes environment restart labels kind apiversion metadata spec replicas containers'.split(' '),
);
const PER_BLOCK = 5;
export const CONTEXT = 8; // lines shown above and below the blanked one

/** Split off a trailing comment ("key=value   # why"), ignoring # inside quotes. */
function codePart(line) {
  let q = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === q) q = null;
    } else if (c === "'" || c === '"') q = c;
    else if (c === '#' && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i).trimEnd();
  }
  return line.trimEnd();
}

const isComment = (t) => /^(#|;|\/\/)/.test(t);
const CRON_FIELD = /^(\*|\d+)([-,/]\S*)?$|^\*\/\d+$|^[A-Za-z]{3}(-[A-Za-z]{3})?$/;

/**
 * What to blank in one line: { start, ans, kind } or null.
 * kind: key (a directive or key name), cron (the five schedule fields),
 * opts (fstab mount options), fstype, rule (a sudoers rule).
 */
function blankOf(line, lang) {
  const code = codePart(line);
  const t = code.trim();
  if (!t || isComment(t) || /^\[.*\]$/.test(t) || t.startsWith('<') || t === '{' || t === '}') return null;
  const lead = code.length - code.trimStart().length;

  if (lang === 'cron' || lang === 'crontab') {
    const at = t.match(/^@(reboot|yearly|annually|monthly|weekly|daily|hourly)\b/);
    if (at) return { start: lead, ans: at[0], kind: 'cron' };
    const f = t.split(/\s+/);
    if (f.length >= 6 && f.slice(0, 5).every((x) => CRON_FIELD.test(x)) && /[\d*]/.test(f[0]))
      return { start: lead, ans: t.match(/^(\S+\s+){4}\S+/)[0], kind: 'cron' };
  }

  // fstab-style lines: device  mountpoint  type  options  dump  pass
  const f = t.split(/\s+/);
  if (f.length >= 4 && f.length <= 6 && /^(UUID=|LABEL=|PARTUUID=|\/dev\/|[\w.-]+:\/|\/\/)/.test(f[0]) && f[1].startsWith('/')) {
    const i = f[3] !== 'defaults' ? 3 : 2;
    let pos = lead;
    for (let k = 0; k < i; k++) pos = code.indexOf(f[k + 1], pos + f[k].length);
    return { start: pos, ans: f[i], kind: i === 3 ? 'opts' : 'fstype' };
  }

  if (lang === 'sudoers') {
    const m = t.match(/^(%?[\w.-]+)\s+(\S+\s*=\s*\(.*)$/);
    if (m) return { start: code.indexOf(m[2], lead + m[1].length), ans: m[2], kind: 'rule' };
    return null;
  }

  // key = value, key=value
  let m = t.match(/^([A-Za-z_][\w.-]*)\s*=\s*\S/);
  // yaml key: value
  if (!m && (lang === 'yaml' || lang === 'yml')) m = t.match(/^(?:-\s+)?([A-Za-z_][\w.-]*):\s+\S/);
  // Directive value (sshd_config, nginx, haproxy, chrony, logrotate...)
  if (!m && lang !== 'ini' && lang !== 'yaml' && lang !== 'yml' && lang !== 'toml' && lang !== 'hcl') {
    const d = t.match(/^([A-Za-z_][\w.-]*)\s+(\S.*)$/);
    if (d && d[2].split(/\s+/).length <= 4 && !/^(if|for|while|do|then|else|return|set|location|server|upstream|frontend|backend|listen|match)$/i.test(d[1])) m = d;
  }
  if (!m) return null;
  const key = m[1];
  if (key.length < 3 || TRIVIAL.has(key.toLowerCase())) return null;
  if ((lang === 'yaml' || lang === 'yml') && YAML_GENERIC.has(key.toLowerCase())) return null;
  if (/^(http|https)_port$/.test(key)) return null;
  return { start: code.indexOf(key, lead), ans: key, kind: 'key' };
}

let cache = null;

export function getFillItems() {
  const site = getSite();
  if (cache && cache.stamp === site.stamp) return cache.data;
  const notes = [];
  const noteIdx = new Map();
  const items = [];
  const blocks = [];
  const seen = new Set();
  for (const n of site.notes) {
    for (const block of codeBlocks(n.body, (l) => LANGS.has(l))) {
      // drop the indentation common to all lines (blocks inside lists)
      const raw = block.lines;
      const ind = Math.min(...raw.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length));
      const lines = raw.map((l) => l.slice(Number.isFinite(ind) ? ind : 0));
      while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
      if (lines.length < 2) continue;
      const lower = lines.join('\n').toLowerCase();
      const cands = [];
      lines.forEach((line, li) => {
        const b = blankOf(line, block.lang);
        if (!b || b.start < 0 || b.ans.length > 80) return;
        // skip it when the answer can be read off another line of the block
        if (b.kind === 'key') {
          const re = new RegExp(`(^|[^\\w.-])${b.ans.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^\\w.-]|$)`, 'g');
          if ((lower.match(re) || []).length > 1) return;
          // ...or as part of a longer key there (SELINUX= next to SELINUXTYPE=)
          if (lines.some((l, i) => i !== li && codePart(l).includes(b.ans))) return;
        }
        const key = line.trim().replace(/\s+/g, ' ');
        if (seen.has(key)) return;
        const commented = /\s#\s*\S/.test(line) || (li > 0 && isComment(lines[li - 1].trim()));
        cands.push({ li, b, key, commented });
      });
      // prefer lines that come with an explanation
      cands.sort((a, c) => Number(c.commented) - Number(a.commented) || a.li - c.li);
      const hashBlock = lineHash(lines.join('\n'));
      const chosen = cands.slice(0, PER_BLOCK);
      if (!chosen.length) continue;
      if (!noteIdx.has(n.title)) {
        noteIdx.set(n.title, notes.length);
        notes.push({ t: n.title, u: n.url, s: site.spines.findIndex((x) => x.title === site.spineOf(n.title)) });
      }
      // each block is stored once (only the lines any of its items show); the page cuts the context per item
      const from = Math.max(0, Math.min(...chosen.map((c) => c.li)) - CONTEXT);
      const to = Math.min(lines.length, Math.max(...chosen.map((c) => c.li)) + CONTEXT + 1);
      const b = blocks.length;
      blocks.push({ lang: block.lang, lines: lines.slice(from, to), note: noteIdx.get(n.title), anchor: block.anchor, heading: block.heading });
      for (const c of chosen) {
        seen.add(c.key);
        items.push({ id: `fill:${hashBlock}${lineHash(c.key)}`, b, kind: c.b.kind, li: c.li - from, at: c.b.start, ans: c.b.ans });
      }
    }
  }
  const data = { blocks, items, notes, spines: site.spines.map((s) => s.title) };
  cache = { stamp: site.stamp, data };
  return data;
}
