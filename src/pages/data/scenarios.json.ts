// Break-fix scenarios for the browser: only what the learner may see. The hidden
// fault, evidence and fix stay on the server (src/pages/api/ask.ts).
import fs from 'node:fs';
import YAML from 'yaml';
import { getSite } from '../../lib/site.mjs';
import { resolveTitle } from '../../lib/vault.mjs';

export function GET() {
  const site = getSite();
  const list = YAML.parse(fs.readFileSync('src/data/scenarios.yaml', 'utf8')) || [];
  const seen = new Set();
  const out = list.map((s: any) => {
    for (const k of ['id', 'title', 'host', 'ticket', 'fault', 'evidence', 'fix']) if (!s[k]) throw new Error(`scenarios.yaml: ${s.id || s.title} needs ${k}`);
    if (seen.has(s.id)) throw new Error(`scenarios.yaml: duplicate id ${s.id}`);
    seen.add(s.id);
    const notes = (s.notes || [])
      .map((t: string) => site.byTitle.get(resolveTitle(t)))
      .filter(Boolean)
      .map((n: any) => ({ t: n.title, u: n.url }));
    // a script in lab/breakfix/ makes the scenario runnable on a real lab machine
    const f = `lab/breakfix/${s.id}.sh`;
    let real: { machine: string; vm: boolean } | undefined;
    if (fs.existsSync(f)) {
      const src = fs.readFileSync(f, 'utf8');
      const meta = (k: string) => (src.match(new RegExp(`^# ${k}: *(.+)$`, 'm')) || [])[1]?.trim();
      real = { machine: meta('machine') || 'ubuntu', vm: meta('needs') === 'vm' };
    }
    return { id: s.id, title: s.title, area: s.area || '', level: Number(s.level) || 1, host: s.host, ticket: s.ticket, notes, ...(real ? { real } : {}) };
  });
  return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json' } });
}
