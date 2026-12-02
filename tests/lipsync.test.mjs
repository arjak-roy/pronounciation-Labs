// Run: node --test tests/lipsync.test.mjs   (Node 22.18+/24 strips the TypeScript types itself)
import test from 'node:test';
import assert from 'node:assert/strict';
import { phonemeTimings, wordSymbols } from '../frontend/src/lipsync.ts';

test('wordSymbols prefers expected, falls back to heard, skips empties, accepts plain strings', () => {
  assert.deepEqual(wordSymbols({ phonemes: [{ expected: 'θ' }, { expected: null, heard: 'ɪ' }, { expected: '' }, 'n'] }), ['θ', 'ɪ', 'n']);
  assert.deepEqual(wordSymbols({}), []);
});

test('without per-phoneme times a word becomes one timing over its window', () => {
  const t = phonemeTimings([{ start_ms: 100, end_ms: 500, phonemes: [{ expected: 'θ' }, { expected: 'ɪ' }, { expected: 'n' }] }]);
  assert.deepEqual(t, [{ ipa: 'θɪn', startMs: 100, endMs: 500 }]);
});

test('with per-phoneme times every phoneme keeps its own window', () => {
  const t = phonemeTimings([{ start_ms: 0, end_ms: 300, phonemes: [{ expected: 'm', start_ms: 0, end_ms: 100 }, { expected: 'ɑ', start_ms: 100, end_ms: 300 }] }]);
  assert.deepEqual(t, [{ ipa: 'm', startMs: 0, endMs: 100 }, { ipa: 'ɑ', startMs: 100, endMs: 300 }]);
});

test('one untimed phoneme makes the whole word fall back to its window', () => {
  const t = phonemeTimings([{ start_ms: 0, end_ms: 300, phonemes: [{ expected: 'm', start_ms: 0, end_ms: 100 }, { expected: 'ɑ' }] }]);
  assert.deepEqual(t, [{ ipa: 'mɑ', startMs: 0, endMs: 300 }]);
});

test('words without a usable window or sounds are skipped', () => {
  assert.deepEqual(phonemeTimings([
    { phonemes: ['a'] },
    { start_ms: 10, end_ms: 10, phonemes: ['a'] },
    { start_ms: NaN, end_ms: 50, phonemes: ['a'] },
    { start_ms: 0, end_ms: 50, phonemes: [] },
    { start_ms: 0, end_ms: 50 },
  ]), []);
});
