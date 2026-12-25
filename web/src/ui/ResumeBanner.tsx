import { Icon } from '@/ui/components';
import { navigate } from '@/app/router';
import { getProgress } from '@/app/progress';
import { ATLAS_CHAPTERS } from '@/features/atlas/atlasData';
import { useT } from '@/i18n';

/**
 * 「上次学到第 X 章，继续」—— 直接回答"下一步该怎么做"。
 * 只在有足迹时出现；无足迹则完全不占地方。
 */
export function ResumeBanner() {
  const t = useT();
  const progress = getProgress();
  const id = progress.lastChapter;
  if (!id) return null;

  const chapter = ATLAS_CHAPTERS.find((item) => item.id === id);
  if (!chapter) return null;
  const live = chapter.labStatus === 'interactive';
  const done = Boolean(progress.completed[id]);

  return (
    <div className="resume-banner" role="status">
      <span className="resume-banner__icon">
        <Icon name="play" size={12} />
      </span>
      <span className="resume-banner__text">
        {t('resume.text')} <strong>第 {chapter.id} 章 · {chapter.title}</strong>
        {done ? t('resume.done') : ''}
      </span>
      <button
        type="button"
        className="resume-banner__cta"
        onClick={() => navigate(live ? `/chapter/${chapter.id}` : `/atlas/${chapter.conceptId}`)}
      >
        {t('resume.cta')}
        <Icon name="arrow-right" size={13} />
      </button>
    </div>
  );
}
