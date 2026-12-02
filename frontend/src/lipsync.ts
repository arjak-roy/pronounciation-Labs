// Turns assessment words into lip-sync timings for the avatar runtime's speakIPA({ timings, clock }).
// Per-phoneme times are used when the backend sent them; otherwise the whole word's window is passed with its phonemes
// joined, and the runtime splits that window between the word's mouth shapes.

export interface PhonemeTiming { ipa: string; startMs: number; endMs: number }

interface PhonemeLike { expected?: string | null; heard?: string | null; start_ms?: number | null; end_ms?: number | null }
interface WordLike { start_ms?: number; end_ms?: number; phonemes?: Array<PhonemeLike | string> }

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** The symbols of a word as the learner is meant to say them. */
export function wordSymbols(w: WordLike): string[] {
  return (w.phonemes ?? []).map((p) => (typeof p === 'string' ? p : p.expected || p.heard || '')).filter(Boolean);
}

/** Timings for a list of words (in audio time, ms). Words without a usable window are skipped. */
export function phonemeTimings(words: WordLike[]): PhonemeTiming[] {
  const out: PhonemeTiming[] = [];
  for (const w of words) {
    if (!finite(w.start_ms) || !finite(w.end_ms) || w.end_ms <= w.start_ms) continue;
    const items = w.phonemes ?? [];
    const timed = items.length > 0 && items.every((p) => typeof p !== 'string' && finite(p.start_ms) && finite(p.end_ms) && p.end_ms > p.start_ms);
    if (timed) {
      for (const p of items as PhonemeLike[]) {
        const ipa = p.expected || p.heard || '';
        if (ipa) out.push({ ipa, startMs: p.start_ms as number, endMs: p.end_ms as number });
      }
    } else {
      const ipa = wordSymbols(w).join('');
      if (ipa) out.push({ ipa, startMs: w.start_ms, endMs: w.end_ms });
    }
  }
  return out;
}
