import { useState, type ReactNode } from 'react';
import { Icon } from '@/ui/components';
import { cx } from '@/shared/utils';

/**
 * 平面模式共享版式（参考设计图 image_1–15 的文档语言）：
 * 三圆点代码卡、绿边提示块、成功/失败对照卡、核心观点条、要点总结卡、
 * 泳道流程图。全部使用设计 token，不新造颜色体系；深色主题自动适配。
 */

/* ------------------------------------------------------- code / text card */

export function DocCodeCard({
  lang = 'text',
  title,
  children,
  copyable = true,
}: {
  lang?: string;
  title?: string;
  children: string;
  copyable?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(children);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard unavailable — stay silent, the text is selectable */
    }
  };
  return (
    <figure className="db-code">
      <figcaption className="db-code__bar">
        <span className="db-code__dots" aria-hidden>
          <i />
          <i />
          <i />
        </span>
        {title && <span className="db-code__title">{title}</span>}
        <span className="db-code__lang">{lang}</span>
        {copyable && (
          <button type="button" className="db-code__copy" onClick={copy}>
            {copied ? '已复制' : '复制'}
          </button>
        )}
      </figcaption>
      <pre className="db-code__pre">
        <code>{children}</code>
      </pre>
    </figure>
  );
}

/* ------------------------------------------------------------- callout */

export function DocCallout({
  tone = 'note',
  title,
  children,
}: {
  tone?: 'note' | 'warn' | 'quote';
  title?: string;
  children: ReactNode;
}) {
  return (
    <aside className={cx('db-callout', `db-callout--${tone}`)}>
      {title && <strong className="db-callout__title">{title}</strong>}
      <div className="db-callout__body">{children}</div>
    </aside>
  );
}

/* ---------------------------------------------------------- verdict bar */

export function DocVerdict({ children }: { children: ReactNode }) {
  return (
    <p className="db-verdict">
      <span className="db-verdict__label">核心观点</span>
      <span>{children}</span>
    </p>
  );
}

/* ------------------------------------------------------- compare cards */

export function DocCompare({
  good,
  bad,
  verdict,
}: {
  good: { title: string; lines: [string, string][] };
  bad: { title: string; lines: [string, string][] };
  verdict?: string;
}) {
  return (
    <div className="db-compare-wrap">
      <div className="db-compare">
        {([['good', good], ['bad', bad]] as const).map(([tone, card]) => (
          <section key={tone} className={cx('db-compare__card', `is-${tone}`)}>
            <header>
              <span className="db-compare__mark" aria-hidden>
                <Icon name={tone === 'good' ? 'check' : 'close'} size={13} />
              </span>
              <strong>{card.title}</strong>
            </header>
            <dl>
              {card.lines.map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
      {verdict && <DocVerdict>{verdict}</DocVerdict>}
    </div>
  );
}

/* --------------------------------------------------------- takeaway cards */

export function DocTakeaways({
  items,
}: {
  items: { title: string; body: string; icon?: 'spark' | 'route' | 'alert' | 'target' | 'layers' | 'book' }[];
}) {
  return (
    <div className="db-takeaways">
      {items.map((item, i) => (
        <section key={item.title} className="db-takeaway">
          <span className="db-takeaway__icon" aria-hidden>
            <Icon name={item.icon ?? 'spark'} size={18} />
          </span>
          <strong>
            {i + 1}. {item.title}
          </strong>
          <p>{item.body}</p>
        </section>
      ))}
    </div>
  );
}

/* ---------------------------------------------------------- inline code */

export function DocChip({ children }: { children: ReactNode }) {
  return <code className="db-chip">{children}</code>;
}

/* ------------------------------------------------------------ swimlanes */

export interface LaneStep {
  n: number;
  label: string;
  /** Dashed border = data / result flowing back, solid = main flow. */
  dashed?: boolean;
}

export interface Lane {
  id: string;
  title: string;
  tone: 'rose' | 'amber' | 'gold' | 'violet' | 'blue' | 'green';
  steps: LaneStep[];
}

/**
 * 泳道流程图（参考 image_1）：每个参与方一列，编号步骤卡落在所属泳道，
 * 列内竖向箭头表示主流程；底部图例区分实线调用与虚线回传。
 */
export function DocSwimlane({
  title,
  lede,
  lanes,
  legend = ['实线：主流程', '虚线：数据 / 结果回传'],
}: {
  title: string;
  lede?: string;
  lanes: Lane[];
  legend?: string[];
}) {
  return (
    <section className="db-swim">
      <header className="db-swim__head">
        <h2>{title}</h2>
        {lede && <p>{lede}</p>}
      </header>
      <div className="db-swim__grid" style={{ gridTemplateColumns: `repeat(${lanes.length}, minmax(0, 1fr))` }}>
        {lanes.map((lane) => (
          <div key={lane.id} className={cx('db-swim__lane', `tone-${lane.tone}`)}>
            <span className="db-swim__lane-title">{lane.title}</span>
            <ol className="db-swim__steps">
              {lane.steps.map((step, i) => (
                <li key={step.n} className={cx('db-swim__step', step.dashed && 'is-dashed')}>
                  <span className="db-swim__num">{step.n}</span>
                  <span className="db-swim__label">{step.label}</span>
                  {i < lane.steps.length - 1 && <span className="db-swim__arrow" aria-hidden />}
                </li>
              ))}
            </ol>
          </div>
        ))}
      </div>
      <footer className="db-swim__legend">
        {legend.map((item) => (
          <span key={item}>{item}</span>
        ))}
      </footer>
    </section>
  );
}
