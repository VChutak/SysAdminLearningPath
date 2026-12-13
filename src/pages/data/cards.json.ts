// All flashcards, generated at build time from the notes' question callouts.
import { getStudy } from '../../lib/study.mjs';

export async function GET() {
  const { cards } = await getStudy();
  return new Response(JSON.stringify(cards), { headers: { 'content-type': 'application/json' } });
}
