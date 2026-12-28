import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { cx } from '@/shared/utils';
import { IconButton } from './IconButton';
import { Icon } from './Icon';

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  eyebrow?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  closeOnBackdrop?: boolean;
  dismissible?: boolean;
  bodyScroll?: boolean;
  keepMounted?: boolean;
  /** Stable focus destination for transient openers such as roaming creatures. */
  returnFocusRef?: RefObject<HTMLElement>;
}

export function Dialog({
  open,
  onClose,
  title,
  eyebrow,
  children,
  footer,
  wide,
  closeOnBackdrop = true,
  dismissible = true,
  bodyScroll = false,
  keepMounted = false,
  returnFocusRef,
}: DialogProps) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const node = ref.current;
    node?.focus({ preventScroll: true });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && dismissible) {
        event.preventDefault();
        closeRef.current();
        return;
      }
      if (event.key !== 'Tab' || !node) return;
      const focusables = [...node.querySelectorAll<HTMLElement>(
        'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
      )].filter((element) => element.tabIndex >= 0 && element.getClientRects().length > 0);
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === node)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      (returnFocusRef?.current ?? previous)?.focus({ preventScroll: true });
    };
  }, [open, dismissible, returnFocusRef]);

  if (!open && !keepMounted) return null;

  return createPortal(
    <div
      className={cx('overlay', keepMounted && 'overlay--prepared', !open && 'overlay--parked')}
      aria-hidden={!open || undefined}
      onPointerDown={(event) => {
        if (closeOnBackdrop && event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        className={cx('dialog', wide && 'dialog--wide', bodyScroll && 'dialog--scroll-body')}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div className="dialog__head">
          <div>
            {eyebrow && <span className="dialog__eyebrow">{eyebrow}</span>}
            <h2 className="dialog__title" id={titleId}>
              {title}
            </h2>
          </div>
          {dismissible && (
            <IconButton label="关闭" size="sm" onClick={onClose}>
              <Icon name="close" size={16} />
            </IconButton>
          )}
        </div>
        <div className="dialog__body">{children}</div>
        {footer && <div className="dialog__foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
