// Run: node --test tests/visemes.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as v from '../app/static/visemes.mjs';

// One row per group: every symbol listed here must map to that shape (single phoneme, first shape).
const GROUPS = {
  mbp: ['m', 'b', 'p', 'ɓ'],
  fv: ['f', 'v', 'ɱ', 'ʋ', 'ɸ', 'β'],
  th: ['θ', 'ð'],
  sh: ['ʃ', 'ʒ', 'ɕ', 'ʑ', 'ʂ', 'ʐ', 'ɹ', 'ɻ', 'tʃ', 'dʒ', 'tɕ', 'dʑ', 'ʧ', 'ʤ'],
  o: ['o', 'u', 'w', 'ʍ', 'ʊ', 'ɔ', 'ɒ', 'ø', 'y', 'ɵ', 'ʉ', 'ɯ', 'ʏ', 'oʊ'],
  wide: ['i', 'e', 'ɪ', 'ɛ', 'ɨ', 's', 'z', 'j', 'ç', 'ʝ', 'ts', 'dz', 'ʦ', 'eɪ'],
  eh: ['ə', 'ʌ', 'ɐ', 'ɜ', 'ɚ', 'ɝ', 'h', 'ɞ', 'ᵻ'],
  open: ['a', 'ɑ', 'æ', 'x', 'χ'],
  neutral: ['t', 'd', 'k', 'g', 'ɡ', 'n', 'l', 'r', 'ŋ', 'ɾ', 'ʔ', 'ʁ', 'q', '😀'],
};

for (const [shape, symbols] of Object.entries(GROUPS)) {
  test(`${shape}: ${symbols.join(' ')}`, () => {
    for (const s of symbols) assert.equal(v.ipaToViseme(s), shape, `/${s}/`);
  });
}

test('diphthongs and affricates', () => {
  assert.deepEqual(v.visemesForPhoneme('aʊ'), ['open', 'o']);
  assert.deepEqual(v.visemesForPhoneme('aɪ'), ['open', 'wide']);
  assert.deepEqual(v.visemesForPhoneme('ɔɪ'), ['o', 'wide']);
  assert.deepEqual(v.visemesForPhoneme('ju'), ['wide', 'o']);
  assert.deepEqual(v.visemesForPhoneme('pf'), ['mbp', 'fv']);
  assert.deepEqual(v.visemesForPhoneme('tʃ'), ['sh']);
  assert.deepEqual(v.visemesForPhoneme('t͡ʃ'), ['sh']); // tie bar
});

test('stress, length, aspiration and nasal marks are stripped', () => {
  assert.deepEqual(v.visemesForPhoneme('ˈɑː'), ['open']);
  assert.deepEqual(v.visemesForPhoneme('ɑ̃'), ['open']);
  assert.deepEqual(v.visemesForPhoneme('pʰ'), ['mbp']);
  assert.deepEqual(v.visemesForPhoneme('s̪'), ['wide']);
});

test('precomposed accents reduce to the bare letter; ç stays ç; ᵻ is kept', () => {
  assert.deepEqual(v.visemesForPhoneme('é'), ['wide']);
  assert.deepEqual(v.visemesForPhoneme('ā'), ['open']);
  assert.deepEqual(v.visemesForPhoneme('ã'), ['open']);
  assert.deepEqual(v.visemesForPhoneme('ç'), ['wide']);
  assert.deepEqual(v.visemesForPhoneme('ᵻ'), ['eh']);
});

test('empty, junk and non-string input never throw and give one neutral shape', () => {
  for (const x of ['', ' ', 'ˈ', 'ː', '!', '123', null, undefined, 123, '😀']) {
    const out = v.visemesForPhoneme(x);
    assert.ok(out.length >= 1, JSON.stringify(x));
    assert.ok(out.every((s) => typeof s === 'string'));
  }
  assert.deepEqual(v.visemesForPhoneme(''), ['neutral']);
});

test('timeline fills the window, merges repeats, keeps order', () => {
  const tl = v.buildVisemeTimeline(['b', 'æ', 't'], 1000, 1400);
  assert.deepEqual(tl.map((s) => s.viseme), ['mbp', 'open', 'neutral']);
  assert.equal(tl[0].startMs, 1000);
  assert.equal(Math.round(tl[2].endMs), 1400);
  for (let i = 1; i < tl.length; i++) assert.equal(tl[i].startMs, tl[i - 1].endMs);
  assert.equal(v.buildVisemeTimeline(['m', 'm'], 0, 100).length, 1); // repeats merge
  // vowels hold longer than closures
  assert.ok(tl[1].endMs - tl[1].startMs > tl[0].endMs - tl[0].startMs);
});

test('timeline is robust to bad windows and input', () => {
  assert.deepEqual(v.buildVisemeTimeline([], 0, 100), []);
  assert.deepEqual(v.buildVisemeTimeline(null, 0, 100), []);
  const inverted = v.buildVisemeTimeline(['a'], 500, 100);
  assert.ok(inverted.every((s) => Number.isFinite(s.startMs) && Number.isFinite(s.endMs) && s.endMs >= s.startMs));
  const nan = v.buildVisemeTimeline(['m', 'a'], NaN, NaN);
  assert.ok(nan.every((s) => Number.isFinite(s.startMs) && Number.isFinite(s.endMs)));
});

test('visemeAt: inclusive start, exclusive end, neutral outside', () => {
  const tl = v.buildVisemeTimeline(['b', 'æ', 't'], 1000, 1400);
  assert.equal(v.visemeAt(tl, 1001), 'mbp');
  assert.equal(v.visemeAt(tl, tl[0].startMs), 'mbp');
  assert.equal(v.visemeAt(tl, tl[0].endMs), 'open'); // end is exclusive
  assert.equal(v.visemeAt(tl, 999), 'neutral');
  assert.equal(v.visemeAt(tl, 1400), 'neutral');
  assert.equal(v.visemeAt([], 5), 'neutral');
  assert.equal(v.visemeAt(null, 5), 'neutral');
});
