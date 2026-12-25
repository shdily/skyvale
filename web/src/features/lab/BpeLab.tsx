import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSettings } from '@/app/settings';
import { Tag } from '@/ui/components';
import {
  DEMO_CORPUS,
  bpeEncode,
  bpeTrain,
  compressionRatio,
  type BpeWord,
} from '@/train/bpe';
import './bpe.css';

const MAX_MERGES = 10;
const PLAY_INTERVAL = 1100;
/** A second sentence the learner can encode with the learned merges. */
const ENCODE_DEMO = 'the cat sat.';

export function BpeLab() {
  const mode = useSettings((s) => s.mode);
  const corpus = useMemo(() => bpeTrain(DEMO_CORPUS, MAX_MERGES), []);
  const ratio = useMemo(() => compressionRatio(corpus), [corpus]);

  const [stepIdx, setStepIdx] = useState(0); // 0 = char-level start
  const [playing, setPlaying] = useState(false);
  const timer = useRef(0);

  const total = corpus.steps.length;
  const finished = stepIdx >= total;

  const words: BpeWord[] = useMemo(
    () => (stepIdx === 0 ? corpus.initialWords : corpus.steps[stepIdx - 1].words),
    [corpus, stepIdx],
  );

  const nextStep = !finished ? corpus.steps[stepIdx] : null;
  const lastStep = stepIdx > 0 ? corpus.steps[stepIdx - 1] : null;

  const stepForward = useCallback(() => {
    setStepIdx((idx) => {
      if (idx >= total) {
        setPlaying(false);
        return idx;
      }
      if (idx + 1 >= total) setPlaying(false);
      return idx + 1;
    });
  }, [total]);

  useEffect(() => {
    if (!playing || finished) return;
    timer.current = window.setInterval(stepForward, PLAY_INTERVAL);
    return () => window.clearInterval(timer.current);
  }, [playing, finished, stepForward]);

  const reset = () => {
    setPlaying(false);
    setStepIdx(0);
  };

  // Encode demo with the merges learned so far.
  const encoded = useMemo(
    () => bpeEncode(ENCODE_DEMO, corpus.steps.slice(0, stepIdx)),
    [corpus, stepIdx],
  );

  const tokenCount = words.reduce((sum, w) => sum + w.tokens.length, 0);

  return (
    <div className="bp">
      <div className="bp__main">
        <div className="bp__panel">
          <div className="bp__panel-head">
            <h2>BPE 分词动画</h2>
            <Tag tone="quiet">逐步合并 · 策略移植自 LLMs-from-scratch ch02（Apache-2.0）</Tag>
          </div>
          <p className="bp__lead">
            最开始，每个字母都是一个 token。BPE 反复做同一件事：
            <strong>数出语料里最高频的相邻 token 对，把它合并成一个新 token</strong>。
            看着词表长大、句子被越切越「省」。这是经典字符级 BPE 教学（GPT-2 用的是 byte 级变体，见下方标注）。
          </p>

          {/* corpus flow */}
          <div className="bp__corpus">
            {words.map((word, wi) => (
              <span
                key={wi}
                className={
                  'bp__word' +
                  (lastStep && lastStep.touched.includes(wi) ? ' is-touched' : '') +
                  (nextStep && wordHasPair(word, nextStep.pair) ? ' is-next' : '')
                }
              >
                {word.tokens.map((tok, ti) => (
                  <span key={ti} className="bp__tok">
                    {tok}
                  </span>
                ))}
              </span>
            ))}
          </div>

          {/* transport */}
          <div className="bp__transport">
            <button type="button" className="bp__btn" onClick={() => setPlaying((v) => !v)} disabled={finished}>
              {playing ? '暂停' : '自动播放'}
            </button>
            <button type="button" className="bp__btn bp__btn--primary" onClick={stepForward} disabled={finished}>
              合并一次
            </button>
            <button type="button" className="bp__btn" onClick={reset}>
              重置
            </button>
            <span className="bp__readout">
              步骤 {stepIdx}/{total} · 当前 {tokenCount} 个 token（初始 {ratio.before}）
              {finished && ` · 压缩 ${ratio.before} → ${ratio.after}`}
            </span>
          </div>

          {/* next merge banner */}
          <div className="bp__banner" data-state={finished ? 'done' : 'pending'}>
            {finished ? (
              <>没有再出现 ≥2 次的词对了——合并结束。{ratio.before} 个字符被压成 {ratio.after} 个 token。</>
            ) : nextStep ? (
              <>
                下一轮：高频词对
                <code className="bp__pair">
                  「{nextStep.pair[0]}」+「{nextStep.pair[1]}」
                </code>
                出现了 <strong>{nextStep.freq}</strong> 次 → 合并成新 token
                <code className="bp__pair">「{nextStep.merged}」</code>
              </>
            ) : null}
          </div>
        </div>

        <div className="bp__row">
          {/* merge log */}
          <div className="bp__panel bp__log">
            <h3>合并日志</h3>
            {corpus.steps.length === 0 && <p className="bp__hint">语料太短，没有可合并的重复词对。</p>}
            <ol>
              {corpus.steps.map((step, si) => (
                <li
                  key={step.id}
                  className={
                    si === stepIdx - 1 ? 'is-now' : si < stepIdx - 1 ? 'is-done' : ''
                  }
                >
                  <span className="bp__log-n">#{step.id}</span>
                  <code>
                    {step.pair[0]}+{step.pair[1]} → {step.merged}
                  </code>
                  <em>×{step.freq}</em>
                </li>
              ))}
            </ol>
          </div>

          {/* vocab */}
          <div className="bp__panel bp__vocab">
            <h3>
              词表（{corpus.vocab.length} 个 token）
              <span>初始字符 + 每轮合并产物</span>
            </h3>
            <div className="bp__vocab-grid">
              {corpus.vocab.map((tok, vi) => {
                const isInitial = vi < corpus.initialVocab.length;
                const bornAt = isInitial ? 0 : corpus.steps.findIndex((s) => s.merged === tok) + 1;
                const visible = isInitial || bornAt <= stepIdx;
                return (
                  <span
                    key={vi}
                    className={
                      'bp__vocab-tok' +
                      (isInitial ? ' is-base' : '') +
                      (bornAt === stepIdx ? ' is-new' : '')
                    }
                    style={{ visibility: visible ? 'visible' : 'hidden' }}
                    title={isInitial ? '初始字符' : `第 ${bornAt} 轮合并产生`}
                  >
                    {tok}
                  </span>
                );
              })}
            </div>
          </div>
        </div>

        {mode === 'expert' && (
          <div className="bp__panel bp__encode">
            <h3>
              用学到的规则编码新句子
              <span>「{ENCODE_DEMO}」· 合并规则按学习顺序应用</span>
            </h3>
            <div className="bp__corpus bp__corpus--encode">
              {encoded.map((word, wi) => (
                <span key={wi} className="bp__word is-touched">
                  {word.map((tok, ti) => (
                    <span
                      key={ti}
                      className={'bp__tok' + (tok.length > 1 ? ' is-merged' : '')}
                      title={tok.length > 1 ? '学到的多字符 token' : '仍是单字符'}
                    >
                      {tok}
                    </span>
                  ))}
                </span>
              ))}
            </div>
            <p className="bp__hint">
              压缩是「免费」的：规则见过什么组合，就能把什么组合打包。真实 GPT 分词器使用
              <strong> byte 级 BPE</strong>（GPT-2, Radford et al. 2019）：先按 UTF-8 字节切，
              任何语言、任何符号都能编码——本页是字符级教学版，语义同源、粒度不同。
              本页为原理模拟演示，非真实训练。
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

function wordHasPair(word: BpeWord, pair: [string, string]): boolean {
  for (let i = 0; i < word.tokens.length - 1; i += 1) {
    if (word.tokens[i] === pair[0] && word.tokens[i + 1] === pair[1]) return true;
  }
  return false;
}
