// List of every page (title, url, file) — used by the "New page" parent picker.
import { getSite } from '../lib/site.mjs';

export function GET() {
  const site = getSite();
  const pages = site.reading.map((n: any) => ({ title: n.title, url: n.url, file: n.file }));
  return new Response(JSON.stringify(pages), { headers: { 'content-type': 'application/json' } });
}
