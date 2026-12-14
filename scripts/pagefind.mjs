// Build the Pagefind search index into the folder that is actually deployed.
// With @astrojs/vercel that is .vercel/output/static; otherwise dist/ (or dist/client/).
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const candidates = ['.vercel/output/static', 'dist/client', 'dist'];
const site = candidates.find((d) => existsSync(`${d}/index.html`));
if (!site) {
  console.error('[pagefind] no built site found in', candidates.join(', '));
  process.exit(1);
}
console.log(`[pagefind] indexing ${site}`);
execFileSync('npx', ['pagefind', '--site', site], { stdio: 'inherit' });

// Let browsers keep the study data (/data/*.json) for a while: it only changes
// when the site is rebuilt, and the study pages load about 1 MB of it.
// The Vercel adapter writes its own routing config, so the header goes in there.
import { readFileSync, writeFileSync } from 'node:fs';
const cfgPath = '.vercel/output/config.json';
if (existsSync(cfgPath)) {
  const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
  const src = '^/data/(.*)\\.json$';
  if (!cfg.routes.some((r) => r.src === src)) {
    cfg.routes.unshift({ src, headers: { 'cache-control': 'public, max-age=600, stale-while-revalidate=604800' }, continue: true });
    writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));
    console.log('[cache] /data/*.json cached for 10 minutes in browsers');
  }
}
