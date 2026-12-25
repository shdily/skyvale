import { useMemo, useState } from 'react';
import sceneJson from '../../../../shared/content/scenes/pipeline.json';
import chapterJson from '../../../../shared/content/courses/1.1.json';
import type { ChapterPackage, SceneDefinition } from '@/shared/types';
import { Segmented, Tag } from '@/ui/components';
import { PipelineSceneCanvas } from './PipelineSceneCanvas';
import { StagePlayer, type StagePhase, type StageFocus } from './StagePlayer';

const SCENE = sceneJson as unknown as SceneDefinition;
const CHAPTER = chapterJson as unknown as ChapterPackage;
const STEPS_PER_SECOND = 6;

const PHASES: StagePhase[] = [
  { until: 4, name: '总览', text: '五个站点连成一条流水线：数据 → 特征 → 损失 → 反传 → 更新。' },
  { until: 16, name: '前向', text: '一批样本从数据舱出发，经特征车间变成预测，送到损失台打分。' },
  { until: 24, name: '反向', text: '误差沿回廊从右往左，每站按责任领到一份梯度。' },
  { until: 32, name: '更新', text: '更新站按梯度微调参数——只有这一步真正改变模型。' },
  { until: 99, name: '下一圈', text: '流水线回到起点，换下一批样本，再来一轮。' },
];

export function PipelineStagePage() {
  const [batchSize, setBatchSize] = useState(26);
  const bookmarks = useMemo(
    () => [
      { step: Math.round(4 * STEPS_PER_SECOND), kind: 'lr-change' as const, note: '前向开始' },
      { step: Math.round(16 * STEPS_PER_SECOND), kind: 'overfit' as const, note: '反向开始' },
      { step: Math.round(24 * STEPS_PER_SECOND), kind: 'best-val' as const, note: '参数更新' },
    ],
    [],
  );

  return (
    <StagePlayer
      scene={SCENE}
      chapter={CHAPTER}
      phases={PHASES}
      crumb={{ stage: '第一阶', title: '1.1 训练流水线' }}
      head={{
        kicker: '第一阶 · 1.1 · 训练循环',
        title: '五步，转一圈',
        tags: (
          <>
            <Tag tone="quiet">可点站点</Tag>
            <span className="stage-knob">
              <span className="stage-knob__label">batch</span>
              <Segmented
                ariaLabel="批大小"
                value={String(batchSize)}
                onChange={(value) => setBatchSize(Number(value))}
                options={[8, 16, 26, 40, 64].map((value) => ({ value: String(value), label: String(value) }))}
              />
            </span>
          </>
        ),
      }}
      atlasLink="/atlas/training-loop"
      stat={() => ({ label: '站点', value: '5 个' })}
      bookmarks={bookmarks}
      doneToast="看完了。点任意站点，看这一步在做什么、容易出什么错。"
      selfCheckToast="自检完成。数据 → 特征 → 损失 → 反传 → 更新，五步记住了。"
      canvas={({ theme, reduceMotion, setFocus }) => (
        <PipelineSceneCanvas
          onFocusChange={(focus) => setFocus(focus as unknown as StageFocus)}
          batchSize={batchSize}
          shots={SCENE.shots}
          theme={theme}
          reduceMotion={reduceMotion}
          ariaLabel="训练流水线三维演示：数据、特征、损失、反传、更新五个站点，点击站点查看讲解"
        />
      )}
    />
  );
}
