import { useState } from 'react';
import type { ChapterPackage } from '@/shared/types';
import { Button, Icon } from '@/ui/components';
import { StepPlayer } from '@/features/atlas/StepPlayer';
import { CONCEPT_STEPS } from '@/features/atlas/anim/registry';
import { InlineChapterDock } from './InlineChapterDock';

interface FormulaDialogProps {
  open: boolean;
  chapter: ChapterPackage;
  onClose: () => void;
}

export function FormulaDialog({ open, chapter, onClose }: FormulaDialogProps) {
  const formula = chapter.expertNotes.formula;
  const [copyStatus, setCopyStatus] = useState('');

  const copyFormula = async () => {
    if (!formula) return;
    const text = [formula.title, ...formula.lines, formula.note ?? ''].filter(Boolean).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopyStatus('已复制');
    } catch {
      setCopyStatus('复制失败');
    }
  };

  return (
    <InlineChapterDock
      open={open}
      title="学习率与步幅"
      onClose={() => {
        setCopyStatus('');
        onClose();
      }}
      footer={formula && (
        <>
          <span className="u-muted" role="status">{copyStatus}</span>
          <Button variant="ghost" size="sm" onClick={copyFormula}>
            <Icon name="formula" size={13} /> 复制公式
          </Button>
        </>
      )}
    >
      <StepPlayer id="learning-rate" steps={CONCEPT_STEPS['learning-rate']} />
      {formula?.lines[0] && <code className="chapter-inline__formula">{formula.lines[0]}</code>}
    </InlineChapterDock>
  );
}

