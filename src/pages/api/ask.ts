// POST /api/ask { file, title, messages: [{ role, content }] } -> streamed plain-text answer
// The study tutor: answers questions about the current note with Claude.
// Needs ANTHROPIC_API_KEY and the edit password, so only you can spend on it.
import type { APIRoute } from 'astro';
import Anthropic from '@anthropic-ai/sdk';
import { checkAuth, env, handle, HttpError, readFile, validFile } from '../../lib/server';

export const prerender = false;

const MODEL = 'claude-opus-5-5';
const MAX_TURNS = 40;
const MAX_CHARS = 20_000;

const SYSTEM = `You are a patient Linux system administration tutor inside a personal study site. The learner is working through their own notes towards RHCSA and CompTIA Linux+ and real sysadmin work on RHEL and Ubuntu.

How to answer:
- Ground answers in the note below. When you add something the note does not cover, say so briefly.
- Be concrete: show the exact commands, with a one-line explanation of each option used. Point out RHEL vs Ubuntu differences when they matter.
- Keep it short by default: a few sentences or a short list. Go longer only when asked or when a walkthrough is needed.
- Use Markdown. Put commands in fenced code blocks with the language "bash".
- Never use emojis.
- If the learner gets something wrong, say what is wrong and why, kindly and directly.

Special requests:
- "Quiz me": ask ONE question at a time about the note, wait for the answer, grade it, explain, then ask the next.
- "Lab task": give one realistic hands-on task they can do on a practice VM, with a goal, constraints, a hint hidden under "Hint:", and how to verify success. Do not give the solution until asked.
- "Flashcards": write 3 to 6 cards in exactly this Obsidian format, one blank line between cards, and nothing before or after them:

> [!question]- The question?
> The answer.`;

// "Explain it back": the learner explains the note from memory and gets it graded.
const EXPLAIN = `This turn is an "explain it back" check. The learner has written, from memory, an explanation of the topic of the note above, as if teaching a junior colleague. Grade it against the note.

Reply in exactly this format and nothing else:
SCORE: <a whole number from 0 to 100>

## What you got right
(2 to 4 short bullets, specific)

## Gaps
(the most important points from the note that are missing, most important first, at most 5 bullets; say why each matters)

## Mistakes
(anything wrong or misleading, with the correction; write "None." if there are none)

## Try next
(one sentence: the single most useful thing to review or practise now)

Scoring: 90+ means they could teach it, with nothing important missing or wrong. 70-89: solid, minor gaps. 40-69: the main idea with real gaps. Below 40: mostly missing or wrong. A confident wrong statement costs more than an omission. Judge understanding, not wording, spelling or length. Never use emojis.`;

const notes = new Map<string, { at: number; text: string }>();

async function noteText(file: string) {
  const hit = notes.get(file);
  if (hit && Date.now() - hit.at < 60_000) return hit.text;
  const f = await readFile(file);
  if (!f) throw new HttpError(404, 'Note not found in the repository.');
  notes.set(file, { at: Date.now(), text: f.content });
  return f.content;
}

function cleanMessages(input: unknown): Anthropic.Beta.BetaMessageParam[] {
  if (!Array.isArray(input) || !input.length) throw new HttpError(400, 'No question.');
  const msgs = input.slice(-MAX_TURNS).map((m: any) => {
    if ((m?.role !== 'user' && m?.role !== 'assistant') || typeof m.content !== 'string' || !m.content.trim())
      throw new HttpError(400, 'Bad message.');
    return { role: m.role, content: m.content.slice(0, MAX_CHARS) } as Anthropic.Beta.BetaMessageParam;
  });
  while (msgs.length && msgs[0].role !== 'user') msgs.shift();
  if (!msgs.length || msgs[msgs.length - 1].role !== 'user') throw new HttpError(400, 'The last message must be a question.');
  return msgs;
}

export const POST: APIRoute = ({ request }) =>
  handle(async () => {
    const denied = checkAuth(request);
    if (denied) return denied;
    const apiKey = env('ANTHROPIC_API_KEY');
    if (!apiKey)
      throw new HttpError(503, 'The tutor is not set up: add ANTHROPIC_API_KEY in Vercel and redeploy.');

    const input = await request.json().catch(() => ({}));
    const messages = cleanMessages(input.messages);
    const title = typeof input.title === 'string' ? input.title.slice(0, 200) : '';
    const file = input.file ? validFile(input.file) : '';
    const note = file ? await noteText(file) : '';

    const task = input.task === 'explain' ? 'explain' : '';
    if (task === 'explain' && !note) throw new HttpError(400, 'Explain it back needs a note.');
    const client = new Anthropic({ apiKey });
    const system: Anthropic.Beta.BetaTextBlockParam[] = [{ type: 'text', text: SYSTEM }];
    // The note stays the same for a whole conversation, so it is cached.
    if (note) system.push({ type: 'text', text: `The learner is reading the note "${title}":\n\n<note>\n${note}\n</note>`, cache_control: { type: 'ephemeral' } });
    else system.push({ type: 'text', text: 'The learner is not on a specific note right now.', cache_control: { type: 'ephemeral' } });
    if (task === 'explain') system.push({ type: 'text', text: EXPLAIN });

    const stream = client.beta.messages.stream({
      model: MODEL,
      max_tokens: 16000,
      output_config: { effort: 'medium' },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system,
      messages,
    });

    const enc = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      async start(ctrl) {
        try {
          for await (const ev of stream) {
            if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') ctrl.enqueue(enc.encode(ev.delta.text));
          }
          const final = await stream.finalMessage();
          if (final.stop_reason === 'refusal') ctrl.enqueue(enc.encode('\n\n*The model declined to answer this. Try rephrasing the question.*'));
          else if (final.stop_reason === 'max_tokens') ctrl.enqueue(enc.encode('\n\n*(Answer cut off: it was too long. Ask for the rest.)*'));
        } catch (e) {
          let msg = 'The tutor failed to answer.';
          if (e instanceof Anthropic.AuthenticationError) msg = 'The Anthropic API key is invalid.';
          else if (e instanceof Anthropic.RateLimitError) msg = 'Rate limited by the Anthropic API. Wait a moment and try again.';
          else if (e instanceof Anthropic.APIError) msg = `Anthropic API error ${e.status ?? ''}: ${e.message}`;
          console.error('ask failed', e);
          ctrl.enqueue(enc.encode(`\n\n[[error]] ${msg}`));
        }
        ctrl.close();
      },
      cancel() {
        stream.abort();
      },
    });
    return new Response(body, {
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' },
    });
  });
