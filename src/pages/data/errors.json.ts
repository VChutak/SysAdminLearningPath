import { getErrors } from '../../lib/errors.mjs';

export const GET = () => new Response(JSON.stringify(getErrors()), { headers: { 'content-type': 'application/json' } });
