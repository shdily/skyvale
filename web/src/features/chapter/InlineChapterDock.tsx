import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Icon, IconButton } from '@/ui/components';

export function InlineChapterDock({ open, title, onClose, children, footer }: {
  open: boolean; title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode;
}) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    heading.current?.focus({ preventScroll: true });
    const panel = heading.current?.closest<HTMLElement>('.chapter-inline');
    if (panel && getComputedStyle(panel).position === 'relative') {
      panel.scrollIntoView({ block:'nearest', behavior:'instant' });
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      close.current();
    };
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('keydown', escape);
      opener?.focus({ preventScroll: true });
    };
  }, [open]);

  if (!open) return null;
  return (
    <section className="chapter-inline" aria-labelledby={id}>
      <header>
        <h2 id={id} ref={heading} tabIndex={-1}>{title}</h2>
        <IconButton size="sm" label="收起演示" onClick={onClose}><Icon name="close" size={16} /></IconButton>
      </header>
      <div className="chapter-inline__body">{children}</div>
      {footer && <footer>{footer}</footer>}
    </section>
  );
}
