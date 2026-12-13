// Command cheat sheet data, extracted at build time from the notes' shell blocks.
import { getCommands } from '../../lib/commands.mjs';

export function GET() {
  return new Response(JSON.stringify(getCommands()), { headers: { 'content-type': 'application/json' } });
}
