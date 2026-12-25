import { useEffect, useState } from 'react';
import type { PredictionCard } from '@/shared/types';
import { Button, Icon } from '@/ui/components';
import { InlineChapterDock } from './InlineChapterDock';

interface PredictionDialogProps {
  open: boolean;
  card: PredictionCard | null;
  onClose: () => void;
  onFinish: (recorded: boolean) => void;
}

const LETTERS = ['A', 'B', 'C', 'D'];

export function PredictionDialog({ open, card, onClose, onFinish }: PredictionDialogProps) {
  const [choice, setChoice] = useState<number | null>(null);
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    if (open) {
      setChoice(null);
      setRevealed(false);
    }
  }, [open, card?.id]);

  if (!card) return null;

  const correct = choice !== null && choice === card.answer;

  return (
    <InlineChapterDock
      open={open}
      onClose={onClose}
      title={card.prompt}
      footer={
        revealed ? (
          <>
            <Button variant="primary" onClick={() => onFinish(choice !== null)}>
              播放场景结果
              <Icon name="arrow-right" size={14} />
            </Button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="prediction__skip"
              onClick={() => {
                setChoice(null);
                setRevealed(true);
              }}
            >
              直接看结果
            </button>
            <Button
              variant="primary"
              disabled={choice === null}
              onClick={() => setRevealed(true)}
            >
              揭晓答案
            </Button>
          </>
        )
      }
    >
      <div className="prediction">
        <div className="prediction__options" role="group" aria-label="选项">
          {card.options.map((option, index) => {
            const selected = choice === index;
            const isAnswer = revealed && index === card.answer;
            return (
              <button
                key={option}
                type="button"
                className={`prediction__option ${selected ? 'is-selected' : ''} ${
                  isAnswer ? 'is-answer' : ''
                }`}
                aria-pressed={selected}
                disabled={revealed}
                onClick={() => setChoice(index)}
              >
                <span className="prediction__letter">{LETTERS[index]}</span>
                <span>{option}</span>
                {isAnswer && <Icon name="check" size={15} />}
              </button>
            );
          })}
        </div>

        {revealed && <p className="prediction__hint" role="status">{correct ? '预测正确' : '已标出正确选项'}</p>}
      </div>
    </InlineChapterDock>
  );
}
