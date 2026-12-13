import type { Build, Example } from "@shared/roverLab";
export type Note = Example & { assisted: boolean; guided?: boolean };
export const start = { stride: 2, hops: 2 };
export const same = (a: Build, b: Build) =>
  a.stride === b.stride && a.hops === b.hops;
export const days30 = 30 * 86400000;
export function recall(value: string | null, now = Date.now()): Note[] | null {
  if (!value) return null;
  try {
    const { time, notes } = JSON.parse(value);
    if (
      !Number.isSafeInteger(time) ||
      time > now ||
      now - time >= days30 ||
      !Array.isArray(notes) ||
      notes.length > 18
    )
      return null;
    const clean: Note[] = [];
    for (const { stride, hops, landing, assisted, guided } of notes) {
      if (
        !Number.isInteger(stride) ||
        stride < 1 ||
        stride > 3 ||
        !Number.isInteger(hops) ||
        hops < 1 ||
        hops > 6 ||
        landing !== stride * hops ||
        typeof assisted !== "boolean" ||
        clean.some(e => same(e, { stride, hops }))
      )
        return null;
      clean.push({
        stride,
        hops,
        landing,
        assisted,
        ...(guided === true ? { guided: true } : {}),
      });
    }
    return clean;
  } catch {
    return null;
  }
}
export function suggest(notes: Note[]): Build {
  const all = Array.from({ length: 18 }, (_, i) => ({
    stride: 1 + Math.floor(i / 6),
    hops: 1 + (i % 6),
  }));
  const fresh = (x: Build) => !notes.some(e => same(x, e));
  const last = notes.at(-1);
  const guided = last?.assisted
    ? all
        .filter(
          e => e.stride === last.stride && Math.abs(e.hops - last.hops) === 1
        )
        .reverse()
    : [];
  const next = [
    ...guided,
    start,
    { stride: 2, hops: 3 },
    { stride: 3, hops: 3 },
    { stride: 3, hops: 2 },
    ...all,
  ].find(fresh);
  return next ?? start;
}
