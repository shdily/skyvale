import { useMemo } from 'react';
import sceneJson from '../../../../shared/content/scenes/neural-net.json';
import chapterJson from '../../../../shared/content/courses/2.1.json';
import type { ChapterPackage, SceneDefinition } from '@/shared/types';
import { Tag } from '@/ui/components';
import { NeuronSceneCanvas } from './NeuronSceneCanvas';
import { StagePlayer, type StagePhase, type StageFocus } from './StagePlayer';

const SCENE = sceneJson as unknown as SceneDefinition;
const CHAPTER = chapterJson as unknown as ChapterPackage;
const STEPS_PER_SECOND = 6;

const PHASES: StagePhase[] = [
  { until: 9, name: '建立网络', text: '三层网络已就位：每根线是一个权重，颜色表示它的符号与大小。' },
  { until: 18, name: '前向传播', text: '信号从左往右流动：输入 → 加权求和 → 激活 → 输出分数。' },
  { until: 27, name: '反向传播', text: '误差从右往左返回，红色信号就是梯度；越往左传，幅度越小。' },
  { until: 99, name: '权重更新', text: '权重被微调：暖色变强、冷色变弱。下一轮重新前向。' },
];

interface NeuronFocus {
  label: string;
  connections: number;
}

export function NeuronPage() {
  const bookmarks = useMemo(
    () => [
      { step: Math.round(9 * STEPS_PER_SECOND), kind: 'lr-change' as const, note: '前向传播开始' },
      { step: Math.round(18 * STEPS_PER_SECOND), kind: 'overfit' as const, note: '反向传播开始' },
      { step: Math.round(27 * STEPS_PER_SECOND), kind: 'best-val' as const, note: '权重更新' },
    ],
    [],
  );

  return (
    <StagePlayer
      scene={SCENE}
      chapter={CHAPTER}
      phases={PHASES}
      crumb={{ stage: '第二阶', title: '2.1 神经网络内部' }}
      head={{
        kicker: '第二阶 · 2.1 · 神经网络',
        title: '信号往前，误差往回',
        tags: <Tag tone="quiet">可点神经元</Tag>,
      }}
      atlasLink="/atlas/neural-net-backprop"
      stat={(focus) => ({
        label: '连接数',
        value: focus ? String((focus as unknown as NeuronFocus).connections) : '—',
      })}
      bookmarks={bookmarks}
      doneToast="看完了。试着点一个隐藏层神经元，只留下它的连线，再想一遍误差怎么回去。"
      selfCheckToast="自检完成。前向、反向、更新，三件事都记住了。"
      canvas={({ theme, reduceMotion, setFocus }) => (
        <NeuronSceneCanvas
          onFocusChange={(focus) => setFocus(focus as unknown as StageFocus)}
          shots={SCENE.shots}
          theme={theme}
          reduceMotion={reduceMotion}
          ariaLabel="三层神经网络三维演示：前向信号琥珀色，反向误差红色，点击神经元只看它的连线"
        />
      )}
    />
  );
}
