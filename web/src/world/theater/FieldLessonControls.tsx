import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, Icon } from '@/ui/components';
import { navigate } from '@/app/router';
import { chapterById } from '@/features/atlas/atlasData';
import { ENTROPY_EXPERIMENT, compareEntropyRuns, runEntropyProbe } from '@/world/learning/entropyExperiment';
import { HYDRA_EXPERIMENT, testHydraStepSize, testHydraWarmup } from '@/world/learning/hydraExperiment';
import type { ExperimentReadout, KnowledgeNode } from '@/world/learning/knowledge';
import type { BreakQuiz, WorldEnemyDef, WorldNpcDef } from '@/world/rpg/rpgContent';
import { CHAPTER_SIM_SPECS } from './chapterSimSpecs';
import type { ExhibitState } from './StationExhibit';
import { stageParameters } from './StationLessonControls';
import { stationModel } from './stationModels';
import './field-lesson.css';

type ProjectionFeedback = ExhibitState['result'];

interface FieldControls {
  reducedMotion: boolean;
  onProjection: (state: ExhibitState) => void;
  onClose: () => void;
}

export function MentorFieldLesson({
  npc, completed, reducedMotion, onProjection, onComplete, onClose, trials = [], onTrial,
}: FieldControls & {
  npc: WorldNpcDef;
  completed: boolean;
  onComplete: () => void;
  trials?: readonly { node: KnowledgeNode; locked: boolean }[];
  onTrial?: (node: KnowledgeNode) => void;
}) {
  const [choice, setChoice] = useState(0);
  const [visited, setVisited] = useState(() => new Set([0]));
  const chapterId = npc.chapters[choice];
  const dialogue = npc.dialogue.find((line) => line.chapterIds.includes(chapterId));
  const takeaway = dialogue?.text ?? stationModel(chapterId)?.takeaway;
  const nextTopic = npc.chapters.findIndex((_, index) => !visited.has(index));
  const ready = nextTopic < 0;

  const selectTopic = (index: number) => {
    setChoice(index);
    setVisited((previous) => previous.has(index) ? previous : new Set([...previous, index]));
  };
  const advance = () => {
    if (completed) onClose();
    else if (ready) onComplete();
    else selectTopic(nextTopic);
  };

  return (
    <FieldDock title={npc.name} subtitle={npc.role} label="导师现场演示" onClose={onClose}>
      <div className="field-lesson__topics" role="group" aria-label="导师演示主题">
        {npc.chapters.map((id, index) => (
          <button
            key={id}
            type="button"
            aria-pressed={index === choice}
            onClick={() => selectTopic(index)}
          >
            {id} · {chapterById(id)?.title ?? id}
          </button>
        ))}
      </div>
      <ProjectionControls
        key={chapterId}
        chapterId={chapterId}
        reducedMotion={reducedMotion}
        onProjection={onProjection}
      />
      {takeaway && <p className="field-lesson__takeaway">
        {takeaway}
        {dialogue?.formula && <span className="field-lesson__formula">{dialogue.formula}</span>}
      </p>}
      {trials.length > 0 && <div className="field-lesson__answers" role="group" aria-label="导师引导试炼">
        {trials.map(({ node, locked }) => <Button key={node.id} size="sm" variant="ghost" disabled={locked}
          onClick={() => onTrial?.(node)}>{node.title}{locked ? ' · 待完成前置' : ''}</Button>)}
      </div>}
      <div className="field-lesson__actions">
        <span aria-live="polite">
          {completed ? `授业已完成 · 可重看 ${npc.chapters.length} 个主题`
            : `已观摩 ${visited.size} / ${npc.chapters.length} 个主题${ready ? ` · ${npc.questHint}` : ''}`}
        </span>
        <Button size="sm" variant="ghost" onClick={() => navigate(`/chapter/${chapterId}`)}>打开本章试炼</Button>
        <Button variant="primary" size="sm" onClick={advance}>
          {completed ? '继续探索' : ready ? '完成居民授业' : '查看下一项演示'}
        </Button>
      </div>
    </FieldDock>
  );
}

type EnemyFieldControls = FieldControls & { enemy: WorldEnemyDef & { breakPhases: BreakQuiz[] }; onVictory: () => void };

export function EnemyFieldLesson(props: EnemyFieldControls) {
  if (props.enemy.id === ENTROPY_EXPERIMENT.enemy) return <EntropyFieldLesson {...props} />;
  if (props.enemy.id === HYDRA_EXPERIMENT.enemy) return <HydraFieldLesson {...props} />;
  return <EnemyQuestionLesson {...props} />;
}

function useExperimentProjection(chapterId: string, stage: number, title: string, readout: ExperimentReadout | null,
  revision: number, reducedMotion: boolean, onProjection: FieldControls['onProjection']): void {
  useEffect(() => {
    onProjection({
      chapterId, stageIdx: stage, paramA: 0, paramB: 0, toggleOn: false,
      playing: Boolean(readout) && !reducedMotion, revision,
      result: readout ? readout.passed ? 'correct' : 'retry' : null,
      experiment: { title, readout },
    });
  }, [chapterId, stage, title, readout, revision, reducedMotion, onProjection]);
}

function ExperimentReadings({ readout }: { readout: ExperimentReadout | null }) {
  if (!readout) return null;
  return <dl className="field-lesson__experiment-readout" aria-label="实验读数">
    {readout.metrics.map(({ label, value }) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
  </dl>;
}

function HydraFieldLesson({ enemy, reducedMotion, onProjection, onVictory, onClose }: EnemyFieldControls) {
  const { stepSize, warmup } = HYDRA_EXPERIMENT;
  const [stage, setStage] = useState(0);
  const [selection, setSelection] = useState<number>(stepSize.baseRate);
  const [readout, setReadout] = useState<ExperimentReadout | null>(null);
  const revision = useRef(0);
  const committed = useRef(false);
  const definition = stage === 0 ? stepSize : warmup;
  const options = stage === 0 ? stepSize.rates : warmup.warmupSteps;
  const passed = readout?.passed === true;
  useExperimentProjection(enemy.chapterId, stage, definition.title, readout, revision.current, reducedMotion, onProjection);

  const run = () => {
    revision.current++;
    setReadout(stage === 0 ? testHydraStepSize(selection) : testHydraWarmup(selection));
  };
  const advance = () => {
    if (!passed || committed.current) return;
    if (stage === 0) {
      setReadout(null);
      setSelection(warmup.warmupSteps[0]);
      setStage(1);
    } else {
      committed.current = true;
      onVictory();
    }
  };

  return (
    <FieldDock title={enemy.name} label="原位破防实验" experiment onClose={onClose}>
      <fieldset className="field-lesson__challenge field-lesson__experiment" disabled={passed}>
        <legend>反制 {stage + 1} / 2 · {definition.title}</legend>
        <p>{definition.prompt}</p>
        <p>两条曲线都用同一位置误差 E = (x² + y²) / 2 比较。</p>
        <div className="field-lesson__answers" role="group" aria-label={stage === 0 ? '学习率' : '预热步数'}>
          {options.map((value) => (
            <button key={value} type="button" aria-pressed={selection === value} onClick={() => {
              setSelection(value);
              setReadout(null);
            }}>
              {stage === 0 ? value.toFixed(2) : `${value} 步`}
            </button>
          ))}
        </div>
      </fieldset>
      <ExperimentReadings readout={readout} />
      <div className="field-lesson__actions">
        <span role="status">{readout?.feedback}</span>
        {passed ? <Button variant="primary" size="sm" onClick={advance}>
          {stage === 0 ? '进入预热实验' : '发动知识终结技'}
        </Button> : <Button variant="primary" size="sm" onClick={run}>运行实验</Button>}
      </div>
    </FieldDock>
  );
}

function EntropyFieldLesson({ enemy, reducedMotion, onProjection, onVictory, onClose }: EnemyFieldControls) {
  const { comparison, probe } = ENTROPY_EXPERIMENT;
  const [stage, setStage] = useState(0);
  const [learningRate, setLearningRate] = useState(comparison.baseRate);
  const [changeBatch, setChangeBatch] = useState(false);
  const [path, setPath] = useState(0);
  const [readout, setReadout] = useState<ExperimentReadout | null>(null);
  const revision = useRef(0);
  const committed = useRef(false);
  const definition = stage === 0 ? comparison : probe;
  const passed = readout?.passed === true;

  useExperimentProjection(enemy.chapterId, stage, definition.title, readout, revision.current, reducedMotion, onProjection);

  const run = () => {
    revision.current++;
    setReadout(stage === 0 ? compareEntropyRuns(learningRate, changeBatch) : runEntropyProbe(path));
  };
  const advance = () => {
    if (!passed || committed.current) return;
    if (stage === 0) {
      setReadout(null);
      setStage(1);
    } else {
      committed.current = true;
      onVictory();
    }
  };

  return (
    <FieldDock title={enemy.name} label="原位破防实验" experiment onClose={onClose}>
      <fieldset className="field-lesson__challenge field-lesson__experiment" disabled={passed}>
        <legend>反制 {stage + 1} / 2 · {definition.title}</legend>
        <p>{definition.prompt}</p>
        {stage === 0 ? (
          <div className="field-lesson__experiment-options">
            <label>学习率 <select value={learningRate} onChange={(event) => { setLearningRate(Number(event.target.value)); setReadout(null); }}>
              {comparison.rates.map((rate) => <option key={rate} value={rate}>{rate}</option>)}
            </select></label>
            <label>每批样本 <select value={Number(changeBatch)} onChange={(event) => { setChangeBatch(event.target.value === '1'); setReadout(null); }}>
              <option value={0}>{comparison.baseBatch}</option>
              <option value={1}>{comparison.changedBatch}</option>
            </select></label>
          </div>
        ) : (
          <div className="field-lesson__experiment-options">
            <label>更新回路 <select value={path} onChange={(event) => { setPath(Number(event.target.value)); setReadout(null); }}>
              {probe.paths.map((label, index) => <option key={label} value={index}>{label}</option>)}
            </select></label>
          </div>
        )}
      </fieldset>
      <ExperimentReadings readout={readout} />
      <div className="field-lesson__actions">
        <span role="status">{readout?.feedback}</span>
        {passed ? (
          <Button variant="primary" size="sm" onClick={advance}>
            {stage === 0 ? '校验更新回路' : '发动知识终结技'}
          </Button>
        ) : <Button variant="primary" size="sm" onClick={run}>{stage === 0 ? '运行对照' : '运行探针'}</Button>}
      </div>
    </FieldDock>
  );
}

function EnemyQuestionLesson({
  enemy, reducedMotion, onProjection, onVictory, onClose,
}: EnemyFieldControls) {
  const [index, setIndex] = useState(0);
  const [pick, setPick] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<ProjectionFeedback>(null);
  const [solvedExplain, setSolvedExplain] = useState<string | null>(null);
  const committed = useRef(false);
  const phase = enemy.breakPhases[index];
  const isFinalPhase = index + 1 >= enemy.breakPhases.length;

  const choose = (option: number) => {
    if (committed.current || solvedExplain) return;
    if (option !== phase.correct) {
      setPick(option);
      setFeedback('retry');
      return;
    }
    setPick(option);
    setFeedback('correct');
    setSolvedExplain(phase.explain);
  };

  const advance = () => {
    if (committed.current) return;
    if (!isFinalPhase) {
      setPick(null);
      setFeedback(null);
      setSolvedExplain(null);
      setIndex((v) => v + 1);
      return;
    }
    committed.current = true;
    onVictory();
  };

  return (
    <FieldDock
      title={`${enemy.isBoss ? '👑 ' : ''}${enemy.name}`}
      subtitle={enemy.lore}
      label="原位破防挑战"
      onClose={onClose}
    >
      <ProjectionControls
        key={index}
        chapterId={enemy.chapterId}
        reducedMotion={reducedMotion}
        onProjection={onProjection}
        feedback={feedback}
      />
      <fieldset className="field-lesson__challenge">
        <legend>反制 {index + 1} / {enemy.breakPhases.length} · {phase.prompt.replace(/^【[^】]+】/, '')}</legend>
        <div className="field-lesson__answers">
          {phase.options.map((option, i) => (
            <button
              key={option}
              type="button"
              data-retry={pick === i && feedback === 'retry'}
              data-solved={pick === i && Boolean(solvedExplain)}
              disabled={Boolean(solvedExplain)}
              onClick={() => choose(i)}
            >
              {option}
            </button>
          ))}
        </div>
      </fieldset>
      {solvedExplain ? (
        <div className="field-lesson__explain" role="status">
          <p>✓ 破防原理：{solvedExplain}</p>
          <Button variant="primary" size="sm" onClick={advance}>
            {isFinalPhase ? '⚡ 发动知识终结技 · 净化异常体' : `进入阶段 ${index + 2} 破防 →`}
          </Button>
        </div>
      ) : (
        <span className="field-lesson__status" role="status">
          {feedback === 'retry' ? '偏差未命中弱点，请结合上方三维演示再试一次' : ''}
        </span>
      )}
    </FieldDock>
  );
}

function ProjectionControls({ chapterId, reducedMotion, onProjection, feedback = null }: {
  chapterId: string;
  reducedMotion: boolean;
  onProjection: (state: ExhibitState) => void;
  feedback?: ProjectionFeedback;
}) {
  const spec = CHAPTER_SIM_SPECS[chapterId];
  const [stage, setStage] = useState(0);
  const [playing, setPlaying] = useState(!reducedMotion);

  useEffect(() => {
    if (reducedMotion) setPlaying(false);
  }, [reducedMotion]);

  useEffect(() => {
    onProjection({
      chapterId,
      stageIdx: stage,
      paramA: spec.paramA.defaultVal,
      paramB: spec.paramB?.defaultVal ?? 0,
      toggleOn: false,
      playing,
      revision: stage,
      result: feedback,
      ...stageParameters(chapterId, stage),
    });
  }, [chapterId, spec, stage, playing, feedback, onProjection]);

  return (
    <div className="field-lesson__demonstration">
      <p aria-live="polite">{spec.stages[stage].headline}</p>
      <div className="field-lesson__topics" role="group" aria-label="原位动画步骤">
        {spec.stages.map((step, index) => (
          <button key={step.label} type="button" aria-pressed={index === stage} onClick={() => setStage(index)}>
            {step.label.replace(/^[①②③④]\s*/, '')}
          </button>
        ))}
        <button type="button" onClick={() => setPlaying((value) => !value)}>
          <Icon name={playing ? 'pause' : 'play'} size={12} />
          {playing ? '暂停' : '播放'}
        </button>
      </div>
    </div>
  );
}

function FieldDock({ title, subtitle, label, experiment = false, onClose, children }: {
  title: string; subtitle?: string; label: string; experiment?: boolean; onClose: () => void; children: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  return (
    <section className="field-lesson" aria-label={label} data-world-experiment={experiment || undefined}>
      <header>
        <div className="field-lesson__title">
          <h2 ref={heading} tabIndex={-1}>{title}</h2>
          {subtitle && <p className="field-lesson__subtitle">{subtitle}</p>}
        </div>
        <Button variant="ghost" size="sm" onClick={onClose}>退出演示</Button>
      </header>
      {children}
    </section>
  );
}
