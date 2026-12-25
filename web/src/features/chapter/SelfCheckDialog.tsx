import { useEffect, useState } from 'react';
import type { ChapterPackage } from '@/shared/types';
import { Button, Icon, Tag } from '@/ui/components';
import { InlineChapterDock } from './InlineChapterDock';

interface SelfCheckDialogProps {
  open: boolean;
  chapter: ChapterPackage;
  onClose: () => void;
  onComplete: () => void;
}

interface AnswerState {
  choice: number | null;
  attempts: number;
  resolved: boolean;
}

const LETTERS = ['A', 'B', 'C', 'D'];

export function SelfCheckDialog({ open, chapter, onClose, onComplete }: SelfCheckDialogProps) {
  const [answers, setAnswers] = useState<Record<string, AnswerState>>({});
  const [current, setCurrent] = useState(0);

  useEffect(() => {
    if (!open) return;
    setCurrent(0);
    const initial: Record<string, AnswerState> = {};
    chapter.selfCheck.forEach((question) => {
      initial[question.id] = { choice: null, attempts: 0, resolved: false };
    });
    setAnswers(initial);
  }, [open, chapter]);

  const resolvedCount = Object.values(answers).filter((answer) => answer.resolved).length;
  const correctCount = chapter.selfCheck.filter((question) => {
    const answer = answers[question.id];
    return answer?.choice === question.answer && answer.resolved;
  }).length;
  const currentQuestion = chapter.selfCheck[current];
  const resolvedCurrent = Boolean(currentQuestion && answers[currentQuestion.id]?.resolved);
  const isLast = current + 1 >= chapter.selfCheck.length;

  const choose = (questionId: string, optionIndex: number) => {
    setAnswers((prev) => {
      const question = chapter.selfCheck.find((item) => item.id === questionId);
      if (!question) return prev;
      const current = prev[questionId] ?? { choice: null, attempts: 0, resolved: false };
      if (current.resolved) return prev;
      const attempts = current.attempts + 1;
      const isCorrect = optionIndex === question.answer;
      const resolved = isCorrect || attempts >= 2;
      return {
        ...prev,
        [questionId]: { choice: optionIndex, attempts, resolved },
      };
    });
  };

  return (
    <InlineChapterDock
      open={open}
      onClose={onClose}
      title={`学习率自检 · ${current + 1} / ${chapter.selfCheck.length}`}
      footer={
        <>
          <span className="u-muted" style={{ fontSize: 12 }}>
            已完成 {resolvedCount} / {chapter.selfCheck.length} · 答对 {correctCount}
          </span>
          <Button
            variant="primary"
            disabled={!resolvedCurrent}
            onClick={() => {
              if (!isLast) {
                setCurrent((previous) => previous + 1);
                return;
              }
              onComplete();
              onClose();
            }}
          >
            {isLast ? '完成自检' : '下一题'}
            <Icon name="check" size={14} />
          </Button>
        </>
      }
    >
      <div className="selfcheck">
        {chapter.selfCheck.slice(current, current + 1).map((question) => {
          const answer = answers[question.id] ?? { choice: null, attempts: 0, resolved: false };
          const isCorrect = answer.choice === question.answer && answer.resolved;
          const showExplanation = answer.resolved;
          return (
            <section className="selfcheck__item" key={question.id}>
              <div className="selfcheck__head">
                <h3>{question.prompt}</h3>
                {isCorrect && <Tag tone="success">答对</Tag>}
              </div>

              <div className="selfcheck__options">
                {question.options.map((option, optionIndex) => {
                  const selected = answer.choice === optionIndex;
                  const isAnswer = showExplanation && optionIndex === question.answer;
                  return (
                    <button
                      key={option}
                      type="button"
                      className={`selfcheck__option ${selected ? 'is-selected' : ''} ${
                        isAnswer ? 'is-answer' : ''
                      }`}
                      disabled={answer.resolved}
                      aria-pressed={selected}
                      onClick={() => choose(question.id, optionIndex)}
                    >
                      <span className="selfcheck__letter">{LETTERS[optionIndex]}</span>
                      <span>{option}</span>
                      {isAnswer && <Icon name="check" size={14} />}
                    </button>
                  );
                })}
              </div>

              {showExplanation ? (
                <div className={`selfcheck__feedback ${isCorrect ? 'is-correct' : ''}`}>
                  <strong>{isCorrect ? '答对了' : '已标出正确选项'}</strong>
                </div>
              ) : answer.attempts === 1 ? (
                <p className="selfcheck__retry">
                  请再选一次
                </p>
              ) : null}
            </section>
          );
        })}
      </div>
    </InlineChapterDock>
  );
}
