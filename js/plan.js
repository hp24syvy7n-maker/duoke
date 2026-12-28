// Decides who sings what. A plan is a list of lines: { start, end, who, text, words, notes }.
// `who` is 0, 1 or BOTH. Without timed words, a "line" is simply the next few seconds.

export const BOTH = 2;
const TURN = 3.5; // a turn in a relay lasts at least this long
const NEW_SECTION = 3; // seconds of rest between verses
const LONGEST_PART = 6; // lines before the other singer takes over
export const OPEN_TURN = { duet: 8, battle: 8, relay: 10 };

const plain = (s) => s.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim();

export function planSong({ lines, mode, first = 0 }) {
  if (mode === 'battle') return lines.map((l) => ({ ...l, who: BOTH }));
  if (mode === 'relay') return relay(lines, first);
  return duet(lines, first);
}

/** With no timed words, the lines are turns of a fixed length. This is number `n`. */
export function openLine(mode, first, n) {
  const long = OPEN_TURN[mode];
  return { start: n * long, end: (n + 1) * long, who: mode === 'relay' ? (first + n) % 2 : BOTH, open: true };
}
export const openAt = (mode, t) => Math.max(0, Math.floor(t / OPEN_TURN[mode]));

/** Lines grouped into screenfuls: [{ from, to, lines }]. */
export function pages(lines, longest = 10) {
  const out = [];
  for (const l of lines) {
    const page = out.at(-1);
    if (page && l.end - page.lines[0].start <= longest && l.start - page.to < 2.5) {
      page.lines.push(l);
      page.to = l.end;
    } else out.push({ lines: [l], to: l.end });
  }
  out.forEach((p, i) => {
    const before = out[i - 1]?.to ?? -Infinity;
    p.from = Math.max(p.lines[0].start - 0.6, before + 0.02);
    p.to += 0.3;
    p.to = Math.min(p.to, (out[i + 1]?.lines[0].start ?? Infinity) - 0.02);
  });
  return out;
}

/** The same lines, `seconds` later. */
export const moved = (lines, seconds) => lines.map((l) => ({
  ...l,
  start: l.start + seconds,
  end: l.end + seconds,
  words: l.words.map((w) => ({ ...w, start: w.start + seconds, end: w.end + seconds })),
  ...(l.notes && { notes: l.notes.map((n) => ({ ...n, start: n.start + seconds, end: n.end + seconds })) }),
}));

function relay(lines, first) {
  let who = first;
  let from = null;
  return lines.map((l, i) => {
    from ??= l.start;
    const line = { ...l, who };
    const next = lines[i + 1];
    if (next && next.start - from >= TURN) {
      who = 1 - who;
      from = null;
    }
    return line;
  });
}

function duet(lines, first) {
  // A notes file made for two says who sings what.
  if (lines.some((l) => l.part !== undefined)) return lines.map((l) => ({ ...l, who: l.part === undefined || l.part === BOTH ? BOTH : (l.part + first) % 2 }));

  const seen = new Map();
  for (const l of lines) seen.set(plain(l.text), (seen.get(plain(l.text)) ?? 0) + 1);
  // Lines that come round again are the chorus: sing those together.
  const chorus = lines.map((l) => seen.get(plain(l.text)) > 1);
  // One new line inside a chorus is still the chorus, and one repeat inside a verse isn't one.
  const smooth = chorus.map((c, i) => {
    const a = chorus[i - 1] ?? c;
    const b = chorus[i + 1] ?? c;
    return a === b ? a : c;
  });

  let who = 1 - first;
  let count = 0;
  const plan = lines.map((l, i) => {
    if (smooth[i]) { count = 0; return { ...l, who: BOTH }; }
    const rest = i ? l.start - lines[i - 1].end : Infinity;
    if (count === 0 || count >= LONGEST_PART || (rest > NEW_SECTION && count > 1)) {
      who = 1 - who;
      count = 0;
    }
    count++;
    return { ...l, who };
  });
  // Always finish together.
  if (!smooth.some(Boolean)) for (const l of plan.slice(-Math.max(1, Math.round(plan.length / 5)))) l.who = BOTH;
  return plan;
}
