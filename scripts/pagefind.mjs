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
