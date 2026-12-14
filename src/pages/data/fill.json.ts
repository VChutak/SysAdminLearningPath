// Fill-in-the-blank drill items, extracted at build time from the notes' config blocks.
import { getFillItems } from '../../lib/configs.mjs';

export function GET() {
  return new Response(JSON.stringify(getFillItems()), { headers: { 'content-type': 'application/json' } });
}
