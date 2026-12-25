import type { CSSProperties, HTMLAttributes, ReactNode } from 'react';
import { cx } from '@/shared/utils';

/* ------------------------------------------------------------------ shell */
export function Shell({
  children,
  className,
  ...rest
}: HTMLAttributes<HTMLDivElement> & { children: ReactNode }) {
  return (
    <div className={cx('shell', className)} {...rest}>
      {children}
    </div>
  );
}

/* ------------------------------------------------------------------- page */
interface PageProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  narrow?: boolean;
  flush?: boolean;
}

export function Page({ children, narrow, flush, className, ...rest }: PageProps) {
  return (
    <div
      className={cx('page', narrow && 'page--narrow', flush && 'page--flush', className)}
      {...rest}
    >
      <div className="page__inner">{children}</div>
    </div>
  );
}

/* -------------------------------------------------------------- page head */
interface PageHeadProps {
  kicker?: ReactNode;
  title: ReactNode;
  lede?: ReactNode;
  actions?: ReactNode;
  meta?: ReactNode;
  plain?: boolean;
}

export function PageHead({ kicker, title, lede, actions, meta, plain }: PageHeadProps) {
  return (
    <header className={cx('page-head', plain && 'page-head--plain')}>
      <div className="page-head__top">
        <div style={{ minWidth: 0 }}>
          {kicker && <span className="kicker">{kicker}</span>}
          <h1 className="page-head__title">{title}</h1>
        </div>
        {actions && <div className="page-head__actions">{actions}</div>}
      </div>
      {lede && <p className="page-head__lede">{lede}</p>}
      {meta && <div className="page-head__meta">{meta}</div>}
    </header>
  );
}

/* ---------------------------------------------------------------- section */
export function Section({
  children,
  className,
  id,
  tight,
}: {
  children: ReactNode;
  className?: string;
  id?: string;
  tight?: boolean;
}) {
  return (
    <section id={id} className={cx('section', tight && 'section--tight', className)}>
      {children}
    </section>
  );
}

export function SectionHead({
  kicker,
  title,
  note,
  action,
}: {
  kicker?: ReactNode;
  title: ReactNode;
  note?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="section-head">
      <div style={{ minWidth: 0 }}>
        {kicker && <span className="kicker">{kicker}</span>}
        <h2 className="section-head__title">{title}</h2>
      </div>
      {note && <p className="section-head__note">{note}</p>}
      {action}
    </div>
  );
}

/* ------------------------------------------------------------------ panel */
type PanelTone = 'default' | 'raised' | 'quiet' | 'sunken' | 'accent';

export function Panel({
  children,
  className,
  title,
  meta,
  action,
  foot,
  tone = 'default',
  bodyClass,
}: {
  children: ReactNode;
  className?: string;
  title?: ReactNode;
  meta?: ReactNode;
  action?: ReactNode;
  foot?: ReactNode;
  tone?: PanelTone;
  bodyClass?: string;
}) {
  return (
    <section className={cx('panel', tone !== 'default' && `panel--${tone}`, className)}>
      {(title || action) && (
        <header className="panel__head">
          <span className="panel__title">
            {title}
            {meta && <span className="panel__meta">{meta}</span>}
          </span>
          {action}
        </header>
      )}
      <div className={cx('panel__body', bodyClass)}>{children}</div>
      {foot && <footer className="panel__foot">{foot}</footer>}
    </section>
  );
}

/* ------------------------------------------------------------------- grid */
export function Grid({
  children,
  cols,
  min,
  className,
}: {
  children: ReactNode;
  cols?: 2 | 3 | 4;
  min?: number;
  className?: string;
}) {
  return (
    <div
      className={cx('grid', cols && `grid--${cols}`, min !== undefined && 'grid--auto', className)}
      style={min !== undefined ? ({ ['--min' as string]: `${min}px` } as CSSProperties) : undefined}
    >
      {children}
    </div>
  );
}

/* ------------------------------------------------------------------- stat */
export function Stat({
  value,
  label,
  accent,
}: {
  value: ReactNode;
  label: ReactNode;
  accent?: boolean;
}) {
  return (
    <div className="stat">
      <span className={cx('stat__value', accent && 'stat__value--accent')}>{value}</span>
      <span className="stat__label">{label}</span>
    </div>
  );
}

export function StatRow({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('stat-row', className)}>{children}</div>;
}
