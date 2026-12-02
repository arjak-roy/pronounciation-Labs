export type Viseme = 'neutral' | 'mbp' | 'fv' | 'th' | 'sh' | 'o' | 'wide' | 'eh' | 'open';
export interface VisemeSegment { viseme: Viseme; startMs: number; endMs: number }
export function visemesForPhoneme(ipa: string): Viseme[];
export function ipaToViseme(ipa: string): Viseme;
export function buildVisemeTimeline(phonemes: string[], startMs: number, endMs: number): VisemeSegment[];
export function visemeAt(timeline: VisemeSegment[], ms: number): Viseme;
