import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from 'react';
import { cx } from '@/shared/utils';

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  active?: boolean;
  size?: 'sm' | 'md';
  children: ReactNode;
  style?: CSSProperties;
}

export function IconButton({
  label,
  active,
  size = 'md',
  className,
  children,
  type = 'button',
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={cx(
        'icon-btn',
        size === 'sm' && 'icon-btn--sm',
        active && 'icon-btn--active',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
