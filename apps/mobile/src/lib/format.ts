import { memoryDay, type MemorySummary } from '@melo/core';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2 May 2024" — the day the photo was taken (or saved). */
export function formatMemoryDate(m: MemorySummary): string {
  const d = memoryDay(m);
  return `${d.day} ${MONTHS[d.month - 1]} ${d.year}`;
}

/** 83500 → "1:23" */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
