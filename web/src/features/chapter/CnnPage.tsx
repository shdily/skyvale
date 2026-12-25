import { useMemo } from 'react';
import sceneJson from '../../../../shared/content/scenes/cnn.json';
import chapterJson from '../../../../shared/content/courses/2.2.json';
import type { ChapterPackage, SceneDefinition } from '@/shared/types';
import { Tag } from '@/ui/components';
import { CnnSceneCanvas } from './CnnSceneCanvas';
import { StagePlayer, type StagePhase, type StageFocus } from './StagePlayer';

const SCENE = sceneJson as unknown as SceneDefinition;
const CHAPTER = chapterJson as unknown as ChapterPackage;
const STEPS_PER_SECOND = 6;

const PHASES: StagePhase[] = [
  { until: 9, name: '建立网络', text: '8×8 输入图、6×6 卷积特征图、4×4 池化图、3 个输出类别。' },
  { until: 18, name: '卷积扫描', text: '3×3 卷积核从左到右、从上到下扫过输入图，逐格生成特征图。' },
  { until: 24, name: '池化', text: '2×2 取最大，得到 4×4：尺寸减半，保留最强响应。' },
  { until: 99, name: '全连接输出', text: '特征摊平接全连接，三个类别分数中最高的是预测；误差再往回传。' },
];

export function CnnPage() {
  const bookmarks = useMemo(
    () => [
      { step: Math.round(9 * STEPS_PER_SECOND), kind: 'lr-change' as const, note: '卷积扫描开始' },
      { step: Math.round(18 * STEPS_PER_SECOND), kind: 'overfit' as const, note: '池化与第二层' },
      { step: Math.round(24 * STEPS_PER_SECOND), kind: 'best-val' as const, note: '全连接输出' },
    ],
    [],
  );

  return (
    <StagePlayer
      scene={SCENE}
      chapter={CHAPTER}
      phases={PHASES}
      crumb={{ stage: '第二阶', title: '2.2 图像模型训练' }}
      head={{
        kicker: '第二阶 · 2.2 · 卷积网络',
        title: '特征，一层层长出来',
        tags: <Tag tone="quiet">可点输入格</Tag>,
      }}
      atlasLink="/atlas/cnn"
      stat={(focus) => ({ label: '感受野', value: focus ? '3×3' : '—' })}
      bookmarks={bookmarks}
      doneToast="看完了。试着点输入图的格子，感受野会告诉你是哪 9 个像素生成了特征图上的一个点。"
      selfCheckToast="自检完成。卷积、池化、全连接，三件事都记住了。"
      canvas={({ theme, reduceMotion, setFocus }) => (
        <CnnSceneCanvas
          onFocusChange={(focus) => setFocus(focus as unknown as StageFocus)}
          shots={SCENE.shots}
          theme={theme}
          reduceMotion={reduceMotion}
          ariaLabel="卷积神经网络三维演示：8×8 输入图、3×3 卷积核扫描、6×6 特征图与 4×4 池化，点击输入格查看感受野"
        />
      )}
    />
  );
}
