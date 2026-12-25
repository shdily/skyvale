import { useEffect, useMemo, useRef, useState } from 'react';
import type { AtlasChapter, AtlasConcept } from '@/shared/atlas';
import { navigate } from '@/app/router';
import { Button, Icon, Tag } from '@/ui/components';
import { TopBar } from '@/ui/TopBar';
import { Shell } from '@/ui/layout';
import { useSettings } from '@/app/settings';
import { recordChapterMastered, useGameState } from '@/app/gameState';
import { toast } from '@/app/toast';
import { FORGETTING_TRIAL } from '@/world/learning/knowledge';
import { ForgettingTrialLink } from './ForgettingTrialLink';
import { graphCourseById } from '@/features/chapter/GraphCourse';
import { islandByChapterId } from '@/world/graph/worldContent';
import {
  ATLAS_CHAPTERS,
  ATLAS_SOURCES,
  LEVEL_LABEL,
  SOURCE_KIND_LABEL,
  chapterById,
  relatedConcepts,
} from './atlasData';
import { CONCEPT_STEPS } from './anim/registry';
import { StepPlayer } from './StepPlayer';
import { DocTree } from '@/features/doc/DocTree';
import {
  DocCallout,
  DocChip,
  DocCodeCard,
  DocCompare,
  DocTakeaways,
  DocVerdict,
} from '@/features/doc/docbits';

export interface ReaderViewProps {
  concept: AtlasConcept | null;
  chapter: AtlasChapter | null;
  onOpenConcept: (concept: AtlasConcept) => void;
  onOpenChapterInAtlas: (chapter: AtlasChapter) => void;
  onOpenOverview: () => void;
}

const conceptPractices: Record<string, string> = {
  metrics: '打开混淆矩阵试炼',
  'pretraining-alignment': '比较预训练与从零开始',
  'moe-frontier': '打开专家分诊试炼',
  rlhf: '打开偏好排序试炼',
  'retrieval-augmentation': '打开档案检索试炼',
  'distributed-training': '打开梯度同步试炼',
};

export function ReaderView({
  concept,
  chapter,
  onOpenConcept,
  onOpenChapterInAtlas,
  onOpenOverview,
}: ReaderViewProps) {
  const mode = useSettings((state) => state.mode);
  const game = useGameState();
  const activeChapter = chapter ?? (concept ? chapterById(concept.chapters[0]) : null);
  const station = activeChapter ? islandByChapterId(activeChapter.id) : null;
  const related = concept ? relatedConcepts(concept) : [];
  const sources = concept
    ? concept.sources.map((id) => ({ id, ...ATLAS_SOURCES[id] })).filter((item) => Boolean(item.label))
    : [];

  const [picked, setPicked] = useState<number | null>(null);
  const [solved, setSolved] = useState(false);
  const readerScroll = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setPicked(null);
    setSolved(false);
    readerScroll.current?.scrollTo({ top: 0, behavior: 'instant' });
  }, [activeChapter?.id, concept?.id]);

  const siblings = useMemo(() => {
    if (!activeChapter) return { prev: null as AtlasChapter | null, next: null as AtlasChapter | null };
    const index = ATLAS_CHAPTERS.findIndex((item) => item.id === activeChapter.id);
    return {
      prev: ATLAS_CHAPTERS[index - 1] ?? null,
      next: ATLAS_CHAPTERS[index + 1] ?? null,
    };
  }, [activeChapter]);

  const hasLab = Boolean(activeChapter && activeChapter.labStatus === 'interactive');
  const hasCourse = Boolean(activeChapter && graphCourseById(activeChapter.id));
  const conceptPractice = concept && conceptPractices[concept.id];
  const isDone = conceptPractice && concept ? Boolean(game.completed[concept.id])
    : activeChapter ? Boolean(game.completed[activeChapter.id]) : false;

  const handleAnswer = (idx: number) => {
    if (!activeChapter || !station) return;
    setPicked(idx);
    if (idx === station.challenge.correct) {
      setSolved(true);
      const res = recordChapterMastered(activeChapter.id, 120);
      toast(
        res.isNew
          ? `⚡ 第 ${activeChapter.id} 章已掌握！遗迹「${station.stationName}」已点亮 +${res.xpGained} XP`
          : `✅ 复习通过 · 第 ${activeChapter.id} 章掌握稳固`,
        'success',
      );
    } else {
      setSolved(false);
      toast('再对照上方要点想一想，重新选一次吧！', 'warning');
    }
  };

  return (
    <Shell className="reader-shell">
      <TopBar />
      <div className="reader" ref={readerScroll}>
        <DocTree
          activeConceptId={concept?.id ?? null}
          activeChapterId={activeChapter?.id ?? null}
          onOpenConcept={onOpenConcept}
          onOpenChapter={onOpenChapterInAtlas}
          onOpenOverview={onOpenOverview}
          overviewActive={!concept && !chapter}
        />

        <main className="reader__main">
          {concept ? (
            <article className="reader__doc">
              <header className="reader__head">
                <div className="reader__head-top">
                  <h1>
                    {activeChapter ? `${activeChapter.id}：` : ''}
                    {activeChapter ? activeChapter.title : concept.title}
                  </h1>
                  {station && (
                    <button
                      type="button"
                      className="reader__warp-pill"
                      onClick={() => navigate(`/world?node=${station.id}`)}
                      title={`前往 晴岚群岛查看「${station.stationName}」立体模型`}
                    >
                      <Icon name="compass" size={14} />
                      遗迹：{station.stationName}
                    </button>
                  )}
                </div>
                <p className="reader__lede">
                  {activeChapter?.oneLiner ?? `${concept.subtitle}。${concept.oneLiner}`}
                </p>
                <div className="reader__meta">
                  <Tag tone={concept.level === 'frontier' ? 'frontier' : concept.level === 'advanced' ? 'accent' : 'default'}>
                    {LEVEL_LABEL[concept.level]}
                  </Tag>
                  <span>概念卡：{concept.title}</span>
                  {hasLab && <Tag tone="success">可动手实验</Tag>}
                  {isDone && <Tag tone="success">{conceptPractice ? '✓ 专题试炼已完成' : '✓ 已掌握 · 遗迹已点亮'}</Tag>}
                  {station?.labTab && (
                    <button
                      type="button"
                      className="reader__meta-btn"
                      onClick={() => navigate(`/lab?tab=${station.labTab}`)}
                    >
                      去真机实验台验证 →
                    </button>
                  )}
                </div>
              </header>

              <section className="reader__section reader__demo" aria-labelledby="reader-demo-title">
                <h2 id="reader-demo-title">交互演示</h2>
                <StepPlayer
                  key={concept.id}
                  id={concept.id}
                  steps={CONCEPT_STEPS[concept.id] ?? [{ label: '总览', caption: concept.oneLiner }]}
                />
              </section>

              {concept.story && (
                <section className="reader__section">
                  <h2>背景与目标</h2>
                  <DocCallout tone="quote" title="先想一想">
                    {concept.story.hook}
                  </DocCallout>
                  <DocCallout tone="note" title="打个比方">
                    {concept.story.metaphor}
                  </DocCallout>
                  <p className="reader__goal">
                    <strong>本章目标：</strong>
                    {activeChapter?.keyQuestions.join('；') ?? concept.oneLiner}
                  </p>
                </section>
              )}

              <section className="reader__section">
                <h2>核心概念</h2>
                {concept.sections.map((section) => (
                  <section key={section.heading} className="reader__sub">
                    <h3>{section.heading}</h3>
                    {section.body.map((paragraph) => (
                      <p key={paragraph}>{paragraph}</p>
                    ))}
                  </section>
                ))}
              </section>

              {concept.formulas.length > 0 && (
                <section className="reader__section">
                  <h2>公式 / 口径</h2>
                  <DocCodeCard lang="math" title="formula">
                    {concept.formulas.join('\n')}
                  </DocCodeCard>
                  <DocCallout tone="warn" title="口径提醒">
                    演示曲面与浏览器小模型上的数值是<strong>教学尺度</strong>，不对应真实网络的绝对学习率；
                    迁移到真实框架时以官方文档与实测为准。
                  </DocCallout>
                </section>
              )}

              {concept.pitfalls.length > 0 && (
                <section className="reader__section">
                  <h2>常见坑：正确做法 vs 踩坑做法</h2>
                  <DocCompare
                    good={{
                      title: '成功案例（做对的样子）',
                      lines: [
                        ['做法', concept.sections[0]?.body[0] ?? concept.oneLiner],
                        ['结果', '指标与结论可复现，换数据也站得住。'],
                      ],
                    }}
                    bad={{
                      title: '失败案例（常见坑）',
                      lines: [
                        ['做法', concept.pitfalls[0]],
                        ['根源', concept.pitfalls[1] ?? '只盯单一信号，缺少对照与验证。'],
                      ],
                    }}
                    verdict={concept.oneLiner}
                  />
                  <ul className="reader__pitfalls">
                    {concept.pitfalls.map((pitfall) => (
                      <li key={pitfall}>{pitfall}</li>
                    ))}
                  </ul>
                </section>
              )}

              {mode === 'expert' && concept.expert && (
                <section className="reader__section">
                  <h2>精英补充</h2>
                  <p>{concept.expert}</p>
                </section>
              )}

              {/* Interactive Chapter Mastery Challenge — unlocks completion & lights up 3D Station for ALL 21 chapters! */}
              {activeChapter && station && (
                <section className="reader__section reader__challenge" aria-label="本章掌握检验">
                  <div className="reader__challenge-head">
                    <div>
                      <span className="kicker">CHAPTER MASTERY · 点亮 遗迹</span>
                      <h2>⚡ 本章随堂检验（{activeChapter.id} {station.stationName}）</h2>
                    </div>
                    <Tag tone={isDone ? 'success' : 'accent'}>
                      {isDone ? '已点亮 ✓' : '+120 XP'}
                    </Tag>
                  </div>
                  <p className="reader__challenge-q">{station.challenge.question}</p>
                  <div className="reader__challenge-opts">
                    {station.challenge.options.map((opt, idx) => {
                      const isPicked = picked === idx;
                      const isRight = idx === station.challenge.correct;
                      const cls = isPicked
                        ? isRight
                          ? 'is-right'
                          : 'is-wrong'
                        : solved && isRight
                          ? 'is-right'
                          : '';
                      return (
                        <button
                          key={opt}
                          type="button"
                          className={`reader__challenge-opt ${cls}`}
                          onClick={() => handleAnswer(idx)}
                        >
                          <span className="reader__challenge-key">{['A', 'B', 'C'][idx]}</span>
                          <span>{opt}</span>
                        </button>
                      );
                    })}
                  </div>
                  {(solved || isDone) && (
                    <p className="reader__challenge-explain">✓ {station.challenge.explain}</p>
                  )}
                  <div className="reader__challenge-actions">
                    <Button variant="ghost" size="sm" onClick={() => navigate(`/world?node=${station.id}`)}>
                      <Icon name="compass" size={14} />
                      在 晴岚群岛查看「{station.stationName}」
                    </Button>
                    {station.labTab && (
                      <Button variant="ghost" size="sm" onClick={() => navigate(`/lab?tab=${station.labTab}`)}>
                        打开配套真机实验
                        <Icon name="arrow-right" size={13} />
                      </Button>
                    )}
                  </div>
                </section>
              )}

              <section className="reader__section">
                <h2>核心要点总结</h2>
                <DocTakeaways
                  items={[
                    { title: '一句话记住', body: concept.oneLiner, icon: 'spark' },
                    {
                      title: '先动手再解释',
                      body: '进入章末试炼，先做预测，再用实验读数说明结果。',
                      icon: 'target',
                    },
                    {
                      title: '结论带出处',
                      body: `本卡 ${sources.length} 条溯源指向官方文档 / 论文；深入阅读从那里继续。`,
                      icon: 'book',
                    },
                  ]}
                />
              </section>

              {sources.length > 0 && (
                <DocCallout tone="note" title="来源入口">
                  <ul className="reader__sources">
                    {sources.map((source) => (
                      <li key={source.id}>
                        <span className={`source-kind source-kind--${source.kind}`}>
                          {SOURCE_KIND_LABEL[source.kind]}
                        </span>
                        <a href={source.url} target="_blank" rel="noreferrer noopener">
                          {source.label}
                        </a>
                      </li>
                    ))}
                  </ul>
                </DocCallout>
              )}

              {related.length > 0 && (
                <section className="reader__section">
                  <h2>顺着读</h2>
                  <div className="reader__related">
                    {related.map((item) => (
                      <button key={item.id} type="button" onClick={() => onOpenConcept(item)}>
                        {item.title}
                        <Icon name="chevron-right" size={11} />
                      </button>
                    ))}
                  </div>
                </section>
              )}

              <DocVerdict>
                完成试炼后，用实际结果向别人解释 <DocChip>{concept.title}</DocChip>。
              </DocVerdict>

              <footer className="reader__pager">
                {siblings.prev ? (
                  <button type="button" onClick={() => onOpenChapterInAtlas(siblings.prev!)}>
                    <Icon name="arrow-left" size={13} />
                    {siblings.prev.id} {siblings.prev.title}
                  </button>
                ) : (
                  <span />
                )}
                {conceptPractice ? <Button variant="primary" size="sm" onClick={() => navigate(`/chapter/${concept.id}`)}>
                  {conceptPractice}
                </Button> : (hasLab || hasCourse) && activeChapter && (
                  <div>
                    <Button variant="primary" size="sm" onClick={() => navigate(`/chapter/${activeChapter.id}`)}>
                      {hasCourse || activeChapter.id === FORGETTING_TRIAL.chapter ? '打开课程与试炼' : '打开应用试炼'}
                      <Icon name="arrow-right" size={13} />
                    </Button>
                    {activeChapter.id === FORGETTING_TRIAL.chapter && <ForgettingTrialLink />}
                    {activeChapter.id === '1.1' && <p><a href="#/first">用自己的手写数字试跑训练</a></p>}
                    {(activeChapter.id === '2.5' || activeChapter.id === '2.7') && <p><a href="#/atlas/metrics">选修 · 指标与混淆矩阵</a></p>}
                    {activeChapter.id === '3.9' && <p><a href="#/atlas/distributed-training">选修 · 分布式训练与梯度聚合</a></p>}
                  </div>
                )}
                {siblings.next ? (
                  <button type="button" onClick={() => onOpenChapterInAtlas(siblings.next!)}>
                    {siblings.next.id} {siblings.next.title}
                    <Icon name="arrow-right" size={13} />
                  </button>
                ) : (
                  <span />
                )}
              </footer>
            </article>
          ) : (
            <article className="reader__doc">
              <header className="reader__head">
                <h1>概览：训练全流程</h1>
                <p className="reader__lede">从左侧目录选一章开始；或回到主控台看全流程总览。</p>
              </header>
              <Button variant="primary" onClick={onOpenOverview}>
                回到主控台
              </Button>
            </article>
          )}
        </main>
      </div>
    </Shell>
  );
}
