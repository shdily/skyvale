import type { CSSProperties, ReactNode } from 'react';
import { cx } from '@/shared/utils';

export function Tag({
  children,
  tone = 'default',
  className,
  style,
}: {
  children: ReactNode;
  tone?: 'default' | 'accent' | 'danger' | 'success' | 'quiet' | 'frontier';
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <span
      className={cx('tag', tone !== 'default' && `tag--${tone}`, className)}
      style={style}
    >
      {children}
    </span>
  );
}

export function Stat({
  label,
  value,
  unit,
  hint,
}: {
  label: ReactNode;
  value: ReactNode;
  unit?: ReactNode;
  hint?: ReactNode;
}) {
  return (
    <div className="stat">
      <span className="stat__label">{label}</span>
      <span className="stat__value">
        {value}
        {unit && <span className="stat__unit">{unit}</span>}
      </span>
      {hint && <span className="stat__label">{hint}</span>}
    </div>
  );
}
