import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cx } from '@/shared/utils';

type Variant = 'primary' | 'ghost' | 'subtle' | 'quiet' | 'danger';
type Size = 'sm' | 'md' | 'lg';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  icon?: ReactNode;
  trailing?: ReactNode;
}

export function Button({
  variant = 'subtle',
  size = 'md',
  icon,
  trailing,
  className,
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cx('btn', `btn--${variant}`, size !== 'md' && `btn--${size}`, className)}
      {...rest}
    >
      {icon && <span className="btn__icon">{icon}</span>}
      {children}
      {trailing && <span className="btn__icon">{trailing}</span>}
    </button>
  );
}
