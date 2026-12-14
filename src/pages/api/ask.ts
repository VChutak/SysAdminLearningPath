// POST /api/ask { file, title, messages: [{ role, content }] } -> streamed plain-text answer
// The study tutor: answers questions about the current note with Claude.
// Needs ANTHROPIC_API_KEY and the edit password, so only you can spend on it.
import type { APIRoute } from 'astro';
import Anthropic from '@anthropic-ai/sdk';
import { checkAuth, env, handle, HttpError, readFile, validFile } from '../../lib/server';
import YAML from 'yaml';
import scenariosRaw from '../../data/scenarios.yaml?raw';

export const prerender = false;

const MODEL = 'claude-opus-5-5';
const MAX_TURNS = 40;
const MAX_TURNS_LAB = 160;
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
- "Why" question: test understanding, not recall. Show ONE short, realistic situation from this note's topic where something fails or behaves unexpectedly: a few lines of command output, a log excerpt, an error, or a config snippet plus what the admin expected. Ask "Why does this happen, and what would you check or change?" Then stop and wait. When they answer, grade the reasoning (right mechanism, partly right, or wrong), explain the actual mechanism in a few sentences, show the command that proves it, and offer the next one. Vary the situations: permissions and SELinux, ordering and dependencies, defaults that surprise, RHEL vs Ubuntu differences, quoting and globbing, caching and stale state.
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

// Break-fix lab: the model plays a broken Linux machine. The scenario's hidden
// fault is only ever sent to the model, never to the browser before the debrief.
type Scenario = { id: string; title: string; host: string; ticket: string; fault: string; evidence: string; fix: string };
const SCENARIOS: Scenario[] = YAML.parse(scenariosRaw) || [];
const scenarioText = (sc: Scenario, withFix: boolean) =>
  `<scenario>\nTitle: ${sc.title}\nHost: ${sc.host}\nTicket (what the learner was told): ${sc.ticket}\nHidden fault: ${sc.fault}\nEvidence on this machine: ${sc.evidence}${withFix ? `\nCorrect fix: ${sc.fix}` : ''}\n</scenario>`;

const SIMULATE = `You are simulating a broken Linux server for a troubleshooting exercise. The learner is logged in as root on the host described in the scenario below and types shell commands.

Rules:
- Reply with ONLY the exact terminal output of the command, as the real system would print it. No Markdown, no code fences, no commentary, no prompt line.
- Stay consistent with the scenario and with everything you printed before: same PIDs, sizes, timestamps, UUIDs, hostnames. Invent realistic but boring details for everything the scenario does not mention.
- Never reveal or hint at the fault beyond what real output would show. Real output often does show it: that is fine.
- A command that prints nothing prints nothing: reply with exactly (no output).
- Interactive or full-screen programs (vim, nano, top, htop, less, watch, ssh to another host) cannot run here: reply with one line in square brackets saying so and suggesting a non-interactive form, e.g. [interactive: try top -bn1 | head -20].
- Commands that change the system really change it for the rest of the session. If the learner fixes the fault correctly, later commands show the healthy state. A wrong or dangerous change has realistic consequences.
- If the input is not a command but a question or a note to themselves, reply with one line in square brackets: [this is a shell: type commands, or use "I found it" when you are ready].
- Keep long outputs realistic but trimmed (at most about 60 lines).`;

const DEBRIEF = `You are a senior Linux system administrator debriefing a troubleshooting exercise. Below are the scenario (including the hidden fault and the correct fix), the commands the learner ran with the outputs they saw, and their final diagnosis.

Reply in exactly this format and nothing else:
RESULT: <SOLVED, PARTLY or NOT YET>
SCORE: <a whole number from 0 to 100>

## What was wrong
(2 to 4 sentences: the root cause, plainly)

## Your approach
(bullets: what they did well, what they checked too late or not at all, wasted or risky steps. Be specific and quote their commands.)

## How a senior admin would do it
(the shortest sensible path as a numbered list of commands with one-line reasons, ending with the fix and how to verify it)

## Remember
(one or two sentences: the lesson to take away)

Scoring: SOLVED needs the right root cause and a correct fix (applied in the session or described precisely). Score the method too: going from symptom to evidence, reading logs early, changing one thing at a time, verifying, not doing anything destructive. Taking many steps costs a little; a risky step (disabling SELinux, deleting data, rebooting blindly) costs a lot. Never use emojis.`;

const COMMAND = `You explain Linux shell commands to a learner preparing for RHCSA and real sysadmin work. The learner pastes one command or pipeline.

Reply in Markdown with these parts:
1. One sentence: what the whole command does.
2. "Piece by piece": a bullet for each part (the command, every option and argument, each pipe stage, redirections, globs and quoting), in order, saying exactly what it does. Group bundled short options (-xvf) per letter.
3. "Watch out": anything dangerous, surprising or easy to get wrong (data loss, recursion, globbing, running as root, portability between RHEL and Ubuntu, GNU vs BSD). Write "Nothing special." if there is nothing.
4. "Try it safely": one or two commands to experiment with it without risk.
If the input is not a valid command, say what is wrong and suggest the likely intended command. Keep it compact. Never use emojis.`;

// "Verify my work": a way to check each hands-on task of a note was really done.
const VERIFY = `This turn is a "verify my work" request. The learner did (or is doing) the hands-on tasks of the note above on a practice VM and wants to check each one, the way an exam grader would. The tasks are listed in the message, numbered.

For EACH task give the single best read-only check: a command that shows the task was done correctly, and what its output should show. Prefer checks that prove the result, not the action (check the mounted file system, not that mount was typed; check the persistent setting, not just the runtime one). When a reboot matters, say what to check after it. Use RHEL commands, with the Ubuntu form after " || " only where it differs. Never suggest a command that changes the system.
When a task cannot be checked with a command (it asks you to explain, write, compare or observe), leave "check" empty and put a one-line self-check in "expect".

Reply with ONLY a JSON array, one object per task, in the same order, and nothing before or after it:
[{"n": 1, "check": "findmnt /data", "expect": "/data mounted from /dev/vdb1 as xfs"}]
Keep "expect" under 140 characters. Never use emojis.`;

// "Rewrite with the tutor": a flashcard the learner keeps missing, made easier to learn.
const REWRITE = `This turn rewrites a flashcard from the note above that the learner keeps getting wrong. The card and its review history are in the message.

Diagnose why it is hard (too much in one card, a vague question, an answer that is a list to memorise, two similar cards that interfere, a missing "why") and fix it by following the rules of good flashcards: one fact or idea per card, a precise question with one right answer, the shortest answer that is complete, a concrete cue (a command, an error message, a situation) instead of an abstract one. Splitting into two or three cards is fine. Stay faithful to the note: do not add facts it does not support.

Reply in exactly this format and nothing else:
WHY: <one sentence: what made the old card hard>

> [!question]- The new question?
> The new answer.

(more cards in the same format if you split it, one blank line between them)
Never use emojis.`;

// Linking questions: one question that needs two notes at once.
const CONNECT = `You are a Linux system administration tutor. The learner has studied both notes below. Your job is to test whether they can CONNECT them: ask ONE question that cannot be answered from either note alone. Good shapes: a realistic situation where both topics are involved (a failure, a task, a design choice), "how does X affect Y", "what would you check first and why", or a comparison of two mechanisms. Keep the question short, give just enough context, and stop. Do not answer it.

When the learner answers, grade the reasoning: start with a line "RESULT: <CONNECTED, PARTLY or NOT YET>", then say in a few sentences what they got right, what link they missed, and the actual answer with the command(s) that show it. Keep it compact. Use Markdown, commands in bash code blocks. Never use emojis.`;

const notes = new Map<string, { at: number; text: string }>();

async function noteText(file: string) {
  const hit = notes.get(file);
  if (hit && Date.now() - hit.at < 60_000) return hit.text;
  const f = await readFile(file);
  if (!f) throw new HttpError(404, 'Note not found in the repository.');
  notes.set(file, { at: Date.now(), text: f.content });
  return f.content;
}

function cleanMessages(input: unknown, max = MAX_TURNS): Anthropic.Beta.BetaMessageParam[] {
  if (!Array.isArray(input) || !input.length) throw new HttpError(400, 'No question.');
  const msgs = input.slice(-max).map((m: any) => {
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
    const task = ['explain', 'breakfix', 'debrief', 'command', 'verify', 'rewrite', 'connect'].includes(input.task) ? (input.task as string) : '';
    const messages = cleanMessages(input.messages, task === 'breakfix' ? MAX_TURNS_LAB : MAX_TURNS);
    const title = typeof input.title === 'string' ? input.title.slice(0, 200) : '';
    const file = input.file && !['breakfix', 'debrief', 'command'].includes(task) ? validFile(input.file) : '';
    const note = file ? await noteText(file) : '';
    if ((task === 'explain' || task === 'verify' || task === 'rewrite') && !note) throw new HttpError(400, 'This needs a note.');
    // linking questions: two notes, given as files [a, b] and titles [a, b]
    let pair: { title: string; text: string }[] = [];
    if (task === 'connect') {
      const files = Array.isArray(input.files) ? input.files.slice(0, 2) : [];
      const titles = Array.isArray(input.titles) ? input.titles : [];
      if (files.length !== 2) throw new HttpError(400, 'Linking questions need two notes.');
      pair = await Promise.all(files.map(async (f: unknown, i: number) => ({ title: String(titles[i] || '').slice(0, 200), text: await noteText(validFile(f)) })));
    }
    const scenario = task === 'breakfix' || task === 'debrief' ? SCENARIOS.find((x) => x.id === input.scenario) : undefined;
    if ((task === 'breakfix' || task === 'debrief') && !scenario) throw new HttpError(400, 'Unknown scenario.');

    const client = new Anthropic({ apiKey });
    const system: Anthropic.Beta.BetaTextBlockParam[] = [];
    if (task === 'breakfix') {
      // the simulation prompt and scenario stay the same all session: cached
      system.push({ type: 'text', text: SIMULATE }, { type: 'text', text: scenarioText(scenario!, false), cache_control: { type: 'ephemeral' } });
    } else if (task === 'debrief') {
      system.push({ type: 'text', text: DEBRIEF }, { type: 'text', text: scenarioText(scenario!, true) });
    } else if (task === 'command') {
      system.push({ type: 'text', text: COMMAND });
    } else if (task === 'connect') {
      system.push(
        { type: 'text', text: CONNECT },
        { type: 'text', text: pair.map((p, i) => `<note${i + 1} title="${p.title.replace(/"/g, "'")}">\n${p.text}\n</note${i + 1}>`).join('\n\n'), cache_control: { type: 'ephemeral' } },
      );
    } else {
      system.push({ type: 'text', text: SYSTEM });
      // The note stays the same for a whole conversation, so it is cached.
      if (note) system.push({ type: 'text', text: `The learner is reading the note "${title}":\n\n<note>\n${note}\n</note>`, cache_control: { type: 'ephemeral' } });
      else system.push({ type: 'text', text: 'The learner is not on a specific note right now.', cache_control: { type: 'ephemeral' } });
      if (task === 'explain') system.push({ type: 'text', text: EXPLAIN });
      if (task === 'verify') system.push({ type: 'text', text: VERIFY });
      if (task === 'rewrite') system.push({ type: 'text', text: REWRITE });
    }

    const stream = client.beta.messages.stream({
      model: MODEL,
      max_tokens: 16000,
      // the simulated shell should answer fast; everything else thinks a bit more
      output_config: { effort: task === 'breakfix' || task === 'verify' ? 'low' : 'medium' },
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
