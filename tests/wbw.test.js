const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { align, describe, hasBismillahPrefix } = require('../js/wbw.js');
const surah = n => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'wbw', n + '.json'), 'utf8')).a;

test('data covers every ayah and word, each with a Bengali meaning and segments', () => {
  let ayahs = 0, words = 0, gaps = 0;
  for(let s = 1; s <= 114; s++) for(const a of surah(s)){
    ayahs++;
    for(const w of a){ words++; assert.ok(w[0] && w[5].length, `surah ${s}: ${w[0]}`); if(!w[1]) gaps++; }
  }
  assert.strictEqual(ayahs, 6236);
  assert.strictEqual(words, 77429);
  assert.strictEqual(gaps, 8, 'words the Bengali source leaves blank (shown as unavailable)');
});

test('pause marks are skipped and split tokens share one word', () => {
  const words = surah(2)[1];                                   // 2:2
  const tokens = ['ذَٰلِكَ','ٱلْكِتَٰبُ','لَا','رَيْبَ','ۛ','فِيهِ','ۛ','هُدًى','لِّلْمُتَّقِينَ'];
  assert.deepStrictEqual(align(tokens, words), [[0],[1],[2],[3],[],[4],[],[5],[6]]);
  assert.deepStrictEqual(align(['سَلَٰمٌ','عَلَىٰٓ','إِلْ','يَاسِينَ'], surah(37)[129]), [[0],[1],[2],[2]]);
});

test('a mismatch yields null, never a partial mapping', () => {
  const words = surah(1)[0];
  assert.strictEqual(align(['بِسْمِ','ٱللَّهِ','ٱلرَّحِيمِ'], words), null);
  assert.strictEqual(align(words.map(w => w[0]).concat('قُلْ'), words), null);
  assert.strictEqual(align(words.slice(0, 2).map(w => w[0]), words), null);
});

test('Bismillah prefix on verse 1 is detected, except in surah 1 and 9', () => {
  const t = surah(1)[0].map(w => w[0]).concat('الٓمٓ');
  assert.ok(hasBismillahPrefix(2, 1, t));
  assert.ok(!hasBismillahPrefix(1, 1, t) && !hasBismillahPrefix(9, 1, t) && !hasBismillahPrefix(2, 2, t));
});

test('grammar tags are decoded', () => {
  const d = describe('سْمِ N ROOT:سمو|LEM:اسْم|M|GEN', 1);
  assert.deepStrictEqual([d.root, d.lemma, d.text], ['سمو', 'اسْم', 'Noun, Masculine, Genitive']);
  assert.strictEqual(describe('بِ P P|PREF|LEM:ب', 1).text, 'Particle, Preposition, Prefix');
});
