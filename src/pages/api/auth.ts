import type { APIRoute } from 'astro';
import { checkAuth, json } from '../../lib/server';

export const prerender = false;

export const POST: APIRoute = async ({ request }) => checkAuth(request) || json({ ok: true });
