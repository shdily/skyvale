import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from '@/shared/utils';

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  solid?: boolean;
  children: ReactNode;
}

export function Card({ solid, className, children, ...rest }: CardProps) {
  return (
    <div className={cx('card', solid && 'card--solid', className)} {...rest}>
      {children}
    </div>
  );
}

export function CardHead({
  title,
  meta,
  action,
}: {
  title: ReactNode;
  meta?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="card__head">
      <span className="card__title">{title}</span>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
        {meta && <span className="card__meta">{meta}</span>}
        {action}
      </span>
    </div>
  );
}
