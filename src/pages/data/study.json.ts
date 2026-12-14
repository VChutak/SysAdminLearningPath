// Per-note counts (flashcards, checklist items) and the spine list for progress views.
import { getStudy } from '../../lib/study.mjs';

export async function GET() {
  const { notes, spines, tracks } = await getStudy();
  return new Response(JSON.stringify({ notes, spines, tracks }), { headers: { 'content-type': 'application/json' } });
}
