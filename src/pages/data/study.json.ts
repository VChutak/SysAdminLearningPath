// Per-note counts (flashcards, checklist items) and the spine list for progress views.
import { getStudy } from '../../lib/study.mjs';

export async function GET() {
  const { notes, spines } = await getStudy();
  return new Response(JSON.stringify({ notes, spines }), { headers: { 'content-type': 'application/json' } });
}
