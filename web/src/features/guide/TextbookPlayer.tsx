import { useEffect, useRef, useState } from 'react';
import { Icon, IconButton } from '@/ui/components';
import { Textbook, type TextbookPage } from './textbook';
import './guide.css';

interface TextbookPlayerProps {
  pages: TextbookPage[];
  onClose?: () => void;
  ariaLabel?: string;
}

/**
 * Textbook 播放器 —— React 外壳（移植自 transformer-explainer 的翻页交互，
 * MIT，详见 ./textbook.ts 头注）。键位：←/→ 翻页，Esc 关闭。
 * 卸载时 dispose：调用当前页 out() 并清除全部高亮，不留残留状态。
 */
export function TextbookPlayer({ pages, onClose, ariaLabel }: TextbookPlayerProps) {
  const bookRef = useRef<Textbook | null>(null);
  const [, setTick] = useState(0);

  useEffect(() => {
    const book = new Textbook(pages);
    bookRef.current = book;
    book.goto(0);
    const unsub = book.subscribe(() => setTick((t) => t + 1));
    return () => {
      unsub();
      book.dispose();
      bookRef.current = null;
    };
  }, [pages]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') bookRef.current?.next();
      else if (e.key === 'ArrowLeft') bookRef.current?.prev();
      else if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const book = bookRef.current;
  if (!book || !book.current) return null;
  const page = book.current;
  const paragraphs = page.content.split(/\n\s*\n/);

  return (
    <aside className="guide" aria-label={ariaLabel ?? '分步引导'}>
      <header className="guide__head">
        <span className="guide__step">
          {book.index + 1} / {book.pages.length}
        </span>
        <h3 className="guide__title">{page.title}</h3>
        {onClose && (
          <IconButton label="关闭引导" size="sm" onClick={onClose}>
            <Icon name="close" size={14} />
          </IconButton>
        )}
      </header>
      <div className="guide__body">
        {paragraphs.map((p, i) => (
          <p key={i}>{p}</p>
        ))}
      </div>
      <footer className="guide__foot">
        <div className="guide__dots" role="tablist" aria-label="引导页进度">
          {book.pages.map((p, i) => (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={i === book.index}
              aria-label={`第 ${i + 1} 页：${p.title}`}
              className={
                'guide__dot' + (i === book.index ? ' is-active' : '') + (p.complete?.() ? ' is-done' : '')
              }
              onClick={() => book.goto(i)}
            />
          ))}
        </div>
        <div className="guide__nav">
          <button type="button" className="guide__btn" disabled={book.index === 0} onClick={() => book.prev()}>
            上一页
          </button>
          {book.finished ? (
            <button type="button" className="guide__btn guide__btn--accent" onClick={onClose}>
              完成
            </button>
          ) : (
            <button type="button" className="guide__btn guide__btn--accent" onClick={() => book.next()}>
              下一页
            </button>
          )}
        </div>
      </footer>
    </aside>
  );
}
