// A bilingual TF-IDF nearest-neighbour classifier. Train from synthetic utterances
// at startup. Only the item family is predicted; item references never enter it.
const training = {
  pack: ['backpack', 'rucksack', 'daypack', 'school bag', 'book bag', 'back pack',
    'a bag with two shoulder straps', '背包', '書包', '书包', '雙肩包', '後背包', '背在肩上的袋子'],
  flask: ['thermos', 'flask', 'water bottle', 'drinking bottle', 'insulated bottle',
    'something to keep my tea hot', '水壺', '水壶', '水瓶', '保溫杯', '保温杯', '裝熱茶的瓶子'],
  other: ['umbrella', 'parasol', 'wallet', 'phone', 'headphones', 'keys', 'laptop', 'raincoat',
    '雨傘', '雨伞', '錢包', '手機', '鑰匙', '耳機', '電腦', '外套', '錢夾']
};

const stopWords = new Set(['a','an','the','i','it','my','to','with','on','in','of','for','and','something','keep','two']);
function features(text) {
  const normalized = text.normalize('NFKC').toLowerCase();
  const words = (normalized.match(/[a-z0-9]+/g) ?? []).filter(word => !stopWords.has(word));
  for (const run of normalized.match(/\p{Script=Han}+/gu) ?? []) {
    for (let i = 1; i < run.length; i++) words.push(run.slice(i - 1, i + 1));
  }
  return new Set(words);
}

const examples = Object.entries(training).flatMap(([kind, rows]) =>
  rows.map(row => ({ kind, words: features(row) })));
const idf = new Map();
for (const { words } of examples) {
  for (const word of words) idf.set(word, (idf.get(word) ?? 0) + 1);
}
for (const [word, count] of idf) idf.set(word, Math.log(1 + examples.length / count));

function norm(words) {
  return Math.sqrt([...words].reduce((sum, word) => sum + (idf.get(word) ?? 0) ** 2, 0));
}
export function classify(text) {
  const words = features(text);
  const length = norm(words);
  if (!length) return null;
  const scores = new Map();
  for (const example of examples) {
    const shared = [...example.words].filter(word => words.has(word));
    const score = norm(shared) ** 2 / (length * norm(example.words));
    scores.set(example.kind, Math.max(scores.get(example.kind) ?? 0, score));
  }
  const [[kind, best], [, next]] = [...scores].sort((a, b) => b[1] - a[1]);
  if (best < 0.50 || best - next < 0.16) return null;
  return kind;
}
