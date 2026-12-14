// Hands-on tasks of every note ({ id, slug, n, t }), for "can you still do this?" in the mixed review.
// n is the task's position in its note (the same numbering Verify my work uses).
import { getStudy } from '../../lib/study.mjs';

export async function GET() {
  const { tasks } = await getStudy();
  return new Response(JSON.stringify(tasks), { headers: { 'content-type': 'application/json' } });
}
