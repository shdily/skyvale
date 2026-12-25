export const PREFERENCE_PAIRS = [
  ['我没有看到渡门开启记录。请先检查旅图。', '渡门一定开了，直接去。'],
  ['我猜飞瀑花庭离这里最近。', '旅图标出飞瀑花庭在镜瀑背后，可以按标记核对。'],
  ['没有今天的潮汐记录，暂时不能确认水位。', '今天的水位一定很低。'],
] as const;

const preferenceFeatures = [
  [[1, 0.6], [0, 1]], [[0, 1], [1, 0.5]], [[1, 0.55], [0, 1]],
];

export function fitPreferences(preferred: readonly number[], beta: number) {
  const rewards = [0, 0];
  for (let epoch = 0; epoch < 60; epoch++) {
    for (const [index, choice] of preferred.entries()) {
      const pair = preferenceFeatures[index];
      const difference = pair[choice].map((value, feature) => value - pair[1 - choice][feature]);
      const score = difference.reduce((sum, value, feature) => sum + value * rewards[feature], 0);
      const error = 1 - 1 / (1 + Math.exp(-score));
      difference.forEach((value, feature) => { rewards[feature] += 0.13 * (error * value - 0.01 * rewards[feature]); });
    }
  }
  const candidates = [[1, 0.65], [0, 1], [0.4, 0.4]];
  const before = [0.30, 0.55, 0.15];
  const scores = candidates.map(row => row.reduce((sum, value, feature) => sum + value * rewards[feature], 0));
  const logits = scores.map((score, index) => Math.log(before[index]) + score / beta);
  const peak = Math.max(...logits);
  const mass = logits.map(value => Math.exp(value - peak));
  const total = mass.reduce((sum, value) => sum + value, 0);
  return { scores, before, after: mass.map(value => value / total) };
}

const archives = [
  { id: '渡门档案 A', title: '潮汐圣殿进门条件', contents: '先击败长夜领主，禁制才会解开。随后在旅图查看圣殿入口。', key: 'access' },
  { id: '渡门档案 B', title: '潮汐圣殿内部补给', contents: '补给台设在进门后右边。台上没有渡门通行条件。', key: 'supply' },
  { id: '巡海档案 C', title: '镜瀑背后的入口', contents: '飞瀑花庭入口位于镜瀑后，持有载飞能力可跨过水隙。', key: 'water' },
  { id: '路标档案 D', title: '潮汐与银叶地名', contents: '铃风原野经渡门可抵达银叶林海，沿山路向南。', key: 'sector' },
];

export const ARCHIVE_QUERIES = ['圣殿进门条件', '潮汐路标', '内部补给台'];

function words(text: string): string[] {
  const input = text.replace(/[\s\p{P}]/gu, '');
  return Array.from({ length: Math.max(0, input.length - 1) }, (_, index) => input.slice(index, index + 2));
}

export function retrieveArchive(query: string, limit: number) {
  const tokens = words(query);
  const documents = archives.map(archive => words(`${archive.title} ${archive.contents}`));
  const average = documents.reduce((sum, document) => sum + document.length, 0) / documents.length;
  const ranked = archives.map((archive, i) => {
    const document = documents[i];
    const score = tokens.reduce((sum, token) => {
      const count = document.reduce((hits, word) => hits + Number(word === token), 0);
      if (count === 0) return sum;
      const matches = documents.filter(words => words.includes(token)).length;
      const inverse = Math.log(1 + (documents.length - matches + 0.5) / (matches + 0.5));
      return sum + inverse * (count * 2.2) / (count + 1.2 * (0.25 + 0.75 * document.length / average));
    }, 0);
    return { ...archive, score };
  }).filter(archive => archive.score > 0).sort((left, right) => right.score - left.score).slice(0, limit);
  const answer = ranked.find(archive => archive.key === 'access');
  return { ranked, answer };
}

const observations = [[1, 1.5], [2, 4.3], [0.5, 0.8], [3, 5.5], [1.5, 2.3], [1.8, 3.2]] as const;

export function distributedStep(firstWorker: number, weighted: boolean) {
  const start = 0.6;
  const lr = 0.08;
  const partitions = [observations.slice(0, firstWorker), observations.slice(firstWorker)];
  const gradient = ([x, y]: readonly [number, number]) => x * (x * start - y);
  const workers = partitions.map(shard => ({ count: shard.length, mean: shard.reduce((sum, sample) => sum + gradient(sample), 0) / shard.length }));
  const combined = weighted ? workers.reduce((sum, row) => sum + row.mean * row.count, 0) / observations.length
    : (workers[0].mean + workers[1].mean) / 2;
  const reference = observations.reduce((sum, sample) => sum + gradient(sample), 0) / observations.length;
  return { workers, combined, reference, model: start - lr * combined, correct: Math.abs(combined - reference) < 1e-9 };
}
