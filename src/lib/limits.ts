// Daily limits on new review items, shared by Mixed review, Flashcards and Drill.
// Sized for about 12 study hours a week: roughly 18 new items a day keeps the
// reviews they bring back at about 20-30 minutes a session. Options get no new
// items in Mixed review (the command items already teach the flags); the Drill
// page still offers a few when you choose that mode yourself.
export const NEW_LIMITS = { card: 8, cmd: 5, opt: 0, fill: 3, err: 2 } as const;
export const DRILL_OPT_LIMIT = 5;

// On a heavy day no new items are added: when what is already due would take
// longer than this, the session only catches up.
export const HEAVY_DUE_MIN = 30;
// Rough seconds per due item, used only for that estimate.
export const SECONDS_PER = { card: 10, cmd: 12, opt: 10, fill: 15, err: 15, task: 120 } as const;
