import { getExams } from '../../lib/exams.mjs';

export const GET = () => new Response(JSON.stringify(getExams()), { headers: { 'content-type': 'application/json' } });
