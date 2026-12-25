/**
 * BPE (Byte-Pair Encoding) tokenizer — training as a serialized step list.
 *
 * Strategy semantics ported from rasbt/LLMs-from-scratch, ch02
 * `BPETokenizerSimple` (Apache-2.0, © Sebastian Raschka,
 * https://github.com/rasbt/LLMs-from-scratch). Source report:
 * docs/basemap/10-llms-from-scratch.md.
 *
 *   Copyright 2024-present ModelTrainLab 3D contributors (this adaptation).
 *   Apache License 2.0 applies to this file — see LICENSE / NOTICE.
 *   The original is Python/torch-free already; this is a faithful TS port of
 *   the greedy "count → merge most frequent pair → repeat" algorithm, adapted
 *   to also snapshot the corpus after every merge so the UI can animate it.
 *
 * 知识口径（核验见 docs/knowledge-verification/bpe-tokenizer.md）：
 *  · 经典 BPE 由 Sennrich et al. 2016 引入 NMT；GPT 系列使用 byte-level BPE
 *    （GPT-2, Radford et al. 2019）。本模块实现【经典字符级 BPE】用于教学，
 *    byte-level 变体在 UI 明确标注差异，不冒充 GPT-2 分词器。
 *  · 步骤语义与 LLMs-from-scratch ch02 一致：预切分（词/标点）→ 字符级
 *    起点 → 每轮统计相邻词对频次 → 合并最高频对 → 记录 merge 规则。
 */

/** A corpus word as a list of current tokens (strings). */
export interface BpeWord {
  tokens: string[];
}

/** One merge, with the corpus snapshot right after it happened. */
export interface MergeStep {
  /** 1-based step number. */
  id: number;
  pair: [string, string];
  merged: string;
  /** Occurrences of the pair across the corpus at merge time. */
  freq: number;
  /** Indices of words that contained the pair (before merging). */
  touched: number[];
  /** Full corpus state after applying this merge. */
  words: BpeWord[];
}

export interface BpeCorpus {
  initialWords: BpeWord[];
  initialVocab: string[];
  steps: MergeStep[];
  /** Token → id, in acquisition order (initial chars, then merges). */
  vocab: string[];
}

/** Teaching corpus — repetitive on purpose so merges tell a story. */
export const DEMO_CORPUS =
  'the cat sat on the mat. the cat saw the dog. the dog sat on the mat.';

/**
 * Pre-tokenize: words and standalone punctuation (LLMs-from-scratch ch02
 * splits on `([,.:;?_!"()\']|--|\s)`; whitespace tokens are dropped here so
 * the animation stays readable — noted in the UI).
 */
export function pretokenize(text: string): string[] {
  return text.match(/[A-Za-z]+|[.,:;?!"()']|--/g) ?? [];
}

function toChars(word: string): BpeWord {
  return { tokens: [...word] };
}

function pairFrequencies(words: BpeWord[]): Map<string, number> {
  const freq = new Map<string, number>();
  for (const word of words) {
    for (let i = 0; i < word.tokens.length - 1; i += 1) {
      const key = `${word.tokens[i]}\u0000${word.tokens[i + 1]}`;
      freq.set(key, (freq.get(key) ?? 0) + 1);
    }
  }
  return freq;
}

function applyMerge(words: BpeWord[], pair: [string, string]): { words: BpeWord[]; touched: number[] } {
  const [a, b] = pair;
  const out: BpeWord[] = [];
  const touched: number[] = [];
  words.forEach((word, idx) => {
    const next: string[] = [];
    let changed = false;
    for (let i = 0; i < word.tokens.length; ) {
      if (i < word.tokens.length - 1 && word.tokens[i] === a && word.tokens[i + 1] === b) {
        next.push(a + b);
        i += 2;
        changed = true;
      } else {
        next.push(word.tokens[i]);
        i += 1;
      }
    }
    if (changed) touched.push(idx);
    out.push({ tokens: changed ? next : word.tokens });
  });
  return { words: out, touched };
}

/**
 * Greedy BPE training — identical semantics to LLMs-from-scratch ch02:
 * count all adjacent pairs, merge the most frequent (ties → first seen),
 * repeat `numMerges` times or until no pair repeats.
 */
export function bpeTrain(text: string, numMerges: number): BpeCorpus {
  const initialWords = pretokenize(text).map(toChars);
  const initialVocab: string[] = [];
  const seen = new Set<string>();
  for (const word of initialWords) {
    for (const tok of word.tokens) {
      if (!seen.has(tok)) {
        seen.add(tok);
        initialVocab.push(tok);
      }
    }
  }

  let words = initialWords.map((w) => ({ tokens: [...w.tokens] }));
  const vocab = [...initialVocab];
  const steps: MergeStep[] = [];

  for (let step = 1; step <= numMerges; step += 1) {
    const freq = pairFrequencies(words);
    let bestKey: string | null = null;
    let bestFreq = 0;
    for (const [key, count] of freq) {
      if (count > bestFreq) {
        bestFreq = count;
        bestKey = key;
      }
    }
    if (!bestKey || bestFreq < 2) break; // no pair repeats — done early

    const [a, b] = bestKey.split('\u0000');
    const pair: [string, string] = [a, b];
    const merged = a + b;
    const result = applyMerge(words, pair);
    words = result.words;
    vocab.push(merged);
    steps.push({
      id: step,
      pair,
      merged,
      freq: bestFreq,
      touched: result.touched,
      words: words.map((w) => ({ tokens: [...w.tokens] })),
    });
  }

  return { initialWords, initialVocab, steps, vocab };
}

/**
 * Encode unseen text with learned merges — applied in training order
 * (same order-sensitivity as the original implementation).
 */
export function bpeEncode(text: string, steps: MergeStep[]): string[][] {
  const words = pretokenize(text).map(toChars);
  let current = words;
  for (const step of steps) {
    current = applyMerge(current, step.pair).words;
  }
  return current.map((w) => w.tokens);
}

/** Compression ratio: initial char count → final token count (whole corpus). */
export function compressionRatio(corpus: BpeCorpus): { before: number; after: number } {
  const count = (words: BpeWord[]) => words.reduce((sum, w) => sum + w.tokens.length, 0);
  return {
    before: count(corpus.initialWords),
    after:
      corpus.steps.length > 0
        ? count(corpus.steps[corpus.steps.length - 1].words)
        : count(corpus.initialWords),
  };
}
