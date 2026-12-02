// Single source of truth for IPA -> mouth shape. Used by the React app (import) and the legacy index.html (window.Visemes).
// Shapes match the avatar runtime: neutral, mbp, fv, th, sh, o, wide, eh, open.
// The runtime MouthController falls back gracefully for older character packs that ship fewer sprites.

const CLOSED = 'mbp', FV = 'fv', TH = 'th', SH = 'sh', O = 'o', WIDE = 'wide', EH = 'eh', OPEN = 'open', NEUTRAL = 'neutral';

// Multi-character symbols first (matched greedily); each maps to a sequence of shapes.
const MULTI = {
  'tʃ': [SH], 'dʒ': [SH], 'tɕ': [SH], 'dʑ': [SH], 'tS': [SH], 'dZ': [SH],
  'ts': [WIDE], 'dz': [WIDE], 'pf': [CLOSED, FV],
  'aɪə': [OPEN, WIDE, EH], 'aɪɚ': [OPEN, WIDE, EH],
  'aɪ': [OPEN, WIDE], 'ɑɪ': [OPEN, WIDE], 'æi': [OPEN, WIDE], 'ai': [OPEN, WIDE],
  'aʊ': [OPEN, O], 'ɑʊ': [OPEN, O], 'au': [OPEN, O],
  'eɪ': [WIDE], 'ɛɪ': [WIDE],
  'ɔɪ': [O, WIDE], 'oɪ': [O, WIDE], 'øi': [O, WIDE],
  'oʊ': [O], 'əʊ': [EH, O], 'eʊ': [WIDE, O], 'ɛʊ': [WIDE, O],
  'ɪu': [WIDE, O], 'ɨu': [WIDE, O], 'ju': [WIDE, O], 'ja': [WIDE, OPEN],
  'ɪə': [WIDE, EH], 'eə': [WIDE, EH], 'ɛə': [WIDE, EH], 'iə': [WIDE, EH],
  'ʊə': [O, EH], 'uə': [O, EH], 'uo': [O], 'ui': [O, WIDE],
};

const SINGLE = {};
const add = (shape, chars) => { for (const c of chars) SINGLE[c] = shape; };
add(CLOSED, 'mbpɓ');
add(FV, 'fvɱʋɸβ');
add(TH, 'θð');
add(SH, 'ʃʒɕʑʂʐɹɻSZʧʤʨʥ');
add(O, 'ouwʍʊɔɒøyɵʉɯʏ');
add(WIDE, 'ieɪɛɨszjçʝʦʣ');
add(EH, 'əʌɐɜɚɝhɞœᵻ');
add(OPEN, 'aɑæxχX');
// Alveolar/retroflex/palatal/velar/uvular stops, nasals, laterals & trills stay neutral:
// t d k g ɡ n l r ŋ ɾ ʔ ɖ ʈ ɟ c q ɢ ɴ ɲ ɳ ɽ ʁ ħ ʕ ɰ ɬ ɮ ʎ ʟ ɫ

const STRIP = /[ˈˌːˑ:.,;!\-̀-ͯʰ-˿ᵃ-ᵺᵼ-ᶿ0-9^"'?/[()\]{}|‖‿↗↘\s]/g;
const MULTI_KEYS = Object.keys(MULTI).sort((a, b) => b.length - a.length);

/** Shapes for ONE phoneme symbol (diphthongs give two). Never empty. */
export function visemesForPhoneme(ipa) {
  // NFD so é / ā / ɑ̃ reduce to the bare letter; ç is recomposed. ᵻ (U+1D7B) is deliberately not in STRIP.
  const s = String(ipa ?? '').normalize('NFD').replace(/c\u0327/g, 'ç').replace(STRIP, '');
  if (!s) return [NEUTRAL];
  const out = [];
  for (let i = 0; i < s.length; ) {
    const m = MULTI_KEYS.find((k) => s.startsWith(k, i));
    if (m) { out.push(...MULTI[m]); i += m.length; continue; }
    out.push(SINGLE[s[i]] ?? NEUTRAL);
    i += 1;
  }
  return out;
}

/** First shape of a phoneme. */
export function ipaToViseme(ipa) {
  return visemesForPhoneme(ipa)[0];
}

// Relative time a phoneme holds the mouth: vowels linger, closures and stops are quick.
const WEIGHT = {
  [OPEN]: 1.6,
  [O]: 1.5,
  [WIDE]: 1.3,
  [EH]: 1.25,
  [SH]: 1.1,
  [TH]: 1.0,
  [FV]: 1.0,
  [CLOSED]: 0.8,
  [NEUTRAL]: 0.6,
};

/**
 * Timeline for a word: [{viseme, startMs, endMs}] filling [startMs, endMs] in proportion to WEIGHT.
 * Repeats of the same shape merge. A diphthong splits its phoneme's time between its two shapes.
 */
export function buildVisemeTimeline(phonemes, startMs, endMs) {
  const shapes = [];
  for (const p of Array.isArray(phonemes) ? phonemes : []) for (const v of visemesForPhoneme(p)) shapes.push(v);
  if (shapes.length === 0) return [];
  const total = shapes.reduce((t, v) => t + WEIGHT[v], 0);
  const from = Number.isFinite(startMs) ? startMs : 0;
  const span = Number.isFinite(endMs) ? Math.max(1, endMs - from) : 1;
  const out = [];
  let t = from;
  for (const v of shapes) {
    const end = t + (span * WEIGHT[v]) / total;
    const last = out[out.length - 1];
    if (last && last.viseme === v) last.endMs = end;
    else out.push({ viseme: v, startMs: t, endMs: end });
    t = end;
  }
  return out;
}

/** The shape active at `ms`; neutral outside the timeline. */
export function visemeAt(timeline, ms) {
  for (const seg of Array.isArray(timeline) ? timeline : []) if (ms >= seg.startMs && ms < seg.endMs) return seg.viseme;
  return NEUTRAL;
}

if (typeof window !== 'undefined') window.Visemes = { ipaToViseme, visemesForPhoneme, buildVisemeTimeline, visemeAt };
