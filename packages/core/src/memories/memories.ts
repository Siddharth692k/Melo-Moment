// "On this day", reminders and simple search over memories.

export interface MemorySummary {
  id: string;
  /** From EXIF: local wall-clock time, optionally with an offset. */
  takenAt: string | null;
  /** When the memory was saved: an ISO instant (UTC). */
  createdAt: string;
  caption?: string;
  locked?: boolean;
}

export interface CalendarDay {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
}

/**
 * The calendar day a memory belongs to. The photo's own date wins, read as the wall
 * clock where it was taken (a sunset in Goa stays on that day wherever you are now).
 */
export function memoryDay(m: MemorySummary): CalendarDay {
  const local = m.takenAt && /^(\d{4})-(\d{2})-(\d{2})/.exec(m.takenAt);
  if (local) return { year: +local[1]!, month: +local[2]!, day: +local[3]! };
  const d = new Date(m.createdAt);
  return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() };
}

function isLeap(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

/** Feb 29 memories are remembered on Feb 28 in years without a Feb 29. */
function matchesDay(memory: CalendarDay, today: CalendarDay): boolean {
  if (memory.month === today.month && memory.day === today.day) return true;
  return memory.month === 2 && memory.day === 29 && today.month === 2 && today.day === 28 && !isLeap(today.year);
}

export function toCalendarDay(d: Date): CalendarDay {
  return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() };
}

export interface OnThisDayGroup<M extends MemorySummary> {
  yearsAgo: number;
  year: number;
  memories: M[];
}

/** Memories from this day in earlier years, most recent year first. */
export function onThisDay<M extends MemorySummary>(memories: readonly M[], today: Date): OnThisDayGroup<M>[] {
  const t = toCalendarDay(today);
  const byYear = new Map<number, M[]>();
  for (const m of memories) {
    const d = memoryDay(m);
    if (d.year >= t.year || !matchesDay(d, t)) continue;
    const list = byYear.get(d.year) ?? [];
    list.push(m);
    byYear.set(d.year, list);
  }
  return [...byYear.entries()]
    .sort(([a], [b]) => b - a)
    .map(([year, list]) => ({ year, yearsAgo: t.year - year, memories: list }));
}

export interface Reminder {
  /** Local date "YYYY-MM-DD" to notify on. */
  date: string;
  count: number;
  lockedCount: number;
  /** Text for the notification. Never includes a locked memory's caption. */
  title: string;
  body: string;
}

/**
 * Reminders to schedule as local notifications for the next `days` days.
 * Phones can't run code when a notification fires, so the app calls this each
 * time it opens and reschedules (iOS allows at most 64 pending notifications).
 */
export function upcomingReminders(
  memories: readonly MemorySummary[],
  from: Date,
  opts: { days?: number; max?: number } = {},
): Reminder[] {
  const days = opts.days ?? 30;
  const max = opts.max ?? 64;
  const out: Reminder[] = [];
  for (let k = 0; k < days && out.length < max; k++) {
    const date = new Date(from.getFullYear(), from.getMonth(), from.getDate() + k);
    const groups = onThisDay(memories, date);
    if (!groups.length) continue;
    const all = groups.flatMap((g) => g.memories);
    const locked = all.filter((m) => m.locked).length;
    const oldest = groups[groups.length - 1]!.yearsAgo;
    const visible = all.find((m) => !m.locked && m.caption?.trim());
    const p = (n: number) => String(n).padStart(2, '0');
    out.push({
      date: `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`,
      count: all.length,
      lockedCount: locked,
      title: groups.length === 1 && oldest === 1 ? 'One year ago today' : `On this day, ${oldest} ${oldest === 1 ? 'year' : 'years'} ago`,
      body:
        locked === all.length
          ? locked === 1
            ? 'You have a locked memory from this day.'
            : `You have ${locked} locked memories from this day.`
          : visible
            ? `“${visible.caption!.trim()}”${all.length > 1 ? ` and ${all.length - 1} more` : ''}`
            : `${all.length} ${all.length === 1 ? 'memory' : 'memories'} to listen to again.`,
    });
  }
  return out;
}

/** Caption search. Locked memories are never matched (their captions are encrypted). */
export function searchMemories<M extends MemorySummary>(memories: readonly M[], query: string): M[] {
  const q = query.trim().toLocaleLowerCase();
  if (!q) return memories.filter((m) => !m.locked);
  return memories.filter((m) => !m.locked && (m.caption ?? '').toLocaleLowerCase().includes(q));
}
