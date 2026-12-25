import type { ChapterPackage, Mode } from '@/shared/types';
import { Button, Card, CardHead, Icon, Stat, Tag, Term } from '@/ui/components';import type { SimSample } from '@/scene3d/scenes/lossTerrain/simulation';
import { TERRAINS } from '@/scene3d/scenes/lossTerrain/terrain';
import { formatNumber } from '@/shared/utils';

interface ChapterRailProps {
  chapter: ChapterPackage;
  sample: SimSample;
  step: number;
  totalSteps: number;
  mode: Mode;
  guided: boolean;
  activeStep: number;
  selfCheckDone: boolean;
  onSeekZero: () => void;
  onExperiment: () => void;
  onSelfCheck: () => void;
  onOpenFormula: () => void;
  onOpenKnowledge: () => void;
}

export function ChapterRail({
  chapter,
  sample,
  step,
  totalSteps,
  mode,
  guided,
  activeStep,
  selfCheckDone,
  onSeekZero,
  onExperiment,
  onSelfCheck,
  onOpenFormula,
  onOpenKnowledge,
}: ChapterRailProps) {
  const status =
    sample.status === 'diverged'
      ? { text: '发散了', tone: 'danger' as const }
      : sample.status === 'oscillating'
        ? { text: '在震荡', tone: 'accent' as const }
        : step === 0
          ? { text: '准备出发', tone: 'quiet' as const }
          : { text: '正在下山', tone: 'success' as const };

  const loss = Number.isFinite(sample.loss) ? formatNumber(sample.loss, 1) : 'NaN';

  const steps = [
    { label: '引入', note: '一句话看懂目标' },
    { label: '动画', note: '10 句字幕 · 约 72 秒' },
    { label: '实验', note: '拖小车、调步子' },
    { label: '自检', note: '3 个问题' },
  ];

  return (
    <aside className="rail" aria-label="本章导航与实时指标">
      <Card className="rail__chapter">
        <div className="rail__chapter-body">
          <span className="kicker">第一阶 · 建立直觉</span>
          <h2 className="rail__title">
            第 {chapter.id} 章 · {chapter.title}
          </h2>
          <p className="rail__goal">{chapter.goal}</p>
        </div>

        <ol className="rail__steps">
          {steps.map((item, index) => {
            const active = index === activeStep;
            return (
              <li key={item.label}>
                <button
                  type="button"
                  className={`rail__step ${active ? 'is-active' : ''}`}
                  aria-current={active ? 'step' : undefined}
                  onClick={() => {
                    if (index <= 1) onSeekZero();
                    else if (index === 2) onExperiment();
                    else onSelfCheck();
                  }}
                >
                  <span className="rail__step-index">{index + 1}</span>
                  <span className="rail__step-text">
                    <strong>{item.label}</strong>
                    <span>{item.note}</span>
                  </span>
                  {index === 3 && selfCheckDone && <Icon name="check" size={14} />}
                  {active && <span className="rail__step-dot" aria-hidden />}
                </button>
              </li>
            );
          })}
        </ol>
      </Card>

      <Card className="rail__live">
        <CardHead title="实时指标" meta={<Tag tone="quiet">演示回放</Tag>} />
        <div className="rail__live-body">
          <div className="rail__loss">
            <span className="rail__loss-label">
              <Term simple="答错程度" expert="损失 loss" />
            </span>
            <span className={`rail__loss-value ${sample.status === 'diverged' ? 'is-danger' : ''}`}>
              {loss}
            </span>
            <Tag tone={status.tone === 'quiet' ? 'default' : status.tone}>{status.text}</Tag>
          </div>

          <div className="rail__stats">
            <Stat
              label={<Term simple="步子" expert="学习率 η" />}
              value={sample.lr.toFixed(3)}
            />
            <Stat label="步数" value={step} unit={`/ ${totalSteps}`} />
            {mode === 'expert' && (
              <>
                <Stat
                  label={<Term simple="下坡力度" expert="梯度范数" />}
                  value={Number.isFinite(sample.gradNorm) ? formatNumber(sample.gradNorm, 2) : 'NaN'}
                />
                <Stat label="地形" value={TERRAINS[sample.terrain].name} />
              </>
            )}
          </div>

          {guided ? (
            <p className="rail__note">正在跟剧本走。动一下滑块，就由你接管。</p>
          ) : (
            <p className="rail__note rail__note--accent">
              已接管。小车从新起点重新出发，曲线也会重画。
            </p>
          )}

          <Button variant="primary" size="sm" onClick={onSelfCheck} style={{ width: '100%' }}>
            {selfCheckDone ? '再看一遍自检' : '开始自检三问'}
            <Icon name="arrow-right" size={14} />
          </Button>

          <div className="rail__links">
            <button type="button" className="rail__expert-link" onClick={onOpenKnowledge} title="学习率知识卡、来源与常见坑">
              <Icon name="book" size={12} />
              本章知识卡
            </button>
            <button type="button" className="rail__expert-link" onClick={onOpenFormula} title="公式、梯度与量纲">
              <Icon name="formula" size={12} />
              公式
            </button>
          </div>
        </div>
      </Card>
    </aside>
  );
}
