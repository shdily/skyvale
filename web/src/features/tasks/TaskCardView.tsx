import { useEffect, useMemo, useState } from 'react';
import { Icon } from '@/ui/components';
import type { TaskCardSpec } from './taskCard';
import './taskcard.css';

/**
 * Task card view — checkbox steps + a platform-provided completion check.
 * Purely presentational: state lives in the host page.
 */
export function TaskCardView({ spec }: { spec: TaskCardSpec }) {
  const [ticked, setTicked] = useState<boolean[]>(() => spec.steps.map(() => false));
  const [checkedOnce, setCheckedOnce] = useState(false);
  const [done, setDone] = useState(false);

  // Reset the card when the host swaps in a different spec id.
  useEffect(() => {
    setTicked(spec.steps.map(() => false));
    setCheckedOnce(false);
    setDone(false);
  }, [spec.id, spec.steps.length]);

  const allTicked = useMemo(() => ticked.every(Boolean), [ticked]);

  const runCheck = () => {
    setCheckedOnce(true);
    setDone(spec.completeWhen.check());
  };

  return (
    <section className={'tc' + (done ? ' is-done' : '')} aria-label={`任务卡：${spec.title}`}>
      <header className="tc__head">
        <Icon name={done ? 'check' : 'target'} size={14} />
        <strong>{spec.title}</strong>
        <span className="tc__badge">{done ? '已完成' : '任务'}</span>
      </header>
      <p className="tc__goal">{spec.goal}</p>
      {spec.prerequisite && <p className="tc__pre">前置：{spec.prerequisite}</p>}
      <ol className="tc__steps">
        {spec.steps.map((step, i) => (
          <li key={i} className={ticked[i] ? 'is-tick' : ''}>
            <label>
              <input
                type="checkbox"
                checked={ticked[i]}
                onChange={(e) =>
                  setTicked((prev) => prev.map((v, j) => (j === i ? e.target.checked : v)))
                }
              />
              <span>{step.text}</span>
            </label>
          </li>
        ))}
      </ol>
      {!done && (
        <div className="tc__foot">
          <button type="button" className="tc__check" onClick={runCheck} disabled={!allTicked}>
            检查我的进度
          </button>
          {checkedOnce && !allTicked && <span className="tc__msg">先勾完全部步骤</span>}
          {checkedOnce && allTicked && !done && <span className="tc__msg">{spec.completeWhen.hint}</span>}
        </div>
      )}
      {done && <p className="tc__reward">{spec.reward ?? '任务完成——你已经亲手做过一遍了。'}</p>}
    </section>
  );
}
