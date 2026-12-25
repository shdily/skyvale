import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ReadingNav, DirectoryGlyph } from '@/ui/ReadingNav';
import { TopBar } from '@/ui/TopBar';
import { Shell } from '@/ui/layout';
import { useRoute } from '@/app/router';
import { WALKTHROUGHS, validateWalkthroughs, type Walkthrough } from './walkthroughs';
import { cx } from '@/shared/utils';
import './code.css';

/** Lightweight zero-dependency TypeScript syntax highlighter for source lines. */
const TS_KEYWORDS = new Set([
  'import', 'export', 'from', 'const', 'let', 'var', 'function', 'return',
  'if', 'else', 'for', 'of', 'in', 'while', 'class', 'interface', 'type',
  'new', 'this', 'async', 'await', 'readonly', 'private', 'public', 'true',
  'false', 'null', 'undefined', 'void', 'number', 'string', 'boolean', 'as',
]);

function highlightTsLine(line: string): ReactNode {
  if (!line) return ' ';
  const commentIdx = line.indexOf('//');
  const codePart = commentIdx >= 0 ? line.slice(0, commentIdx) : line;
  const commentPart = commentIdx >= 0 ? line.slice(commentIdx) : '';

  const tokens: ReactNode[] = [];
  const regex = /('[^']*'|"[^"]*"|`[^`]*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_]\w*\b)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let k = 0;
  while ((match = regex.exec(codePart)) !== null) {
    if (match.index > last) tokens.push(codePart.slice(last, match.index));
    const tok = match[0];
    if (tok.startsWith("'") || tok.startsWith('"') || tok.startsWith('`')) {
      tokens.push(<span key={k++} className="tok-str">{tok}</span>);
    } else if (/^\d/.test(tok)) {
      tokens.push(<span key={k++} className="tok-num">{tok}</span>);
    } else if (TS_KEYWORDS.has(tok)) {
      tokens.push(<span key={k++} className="tok-kw">{tok}</span>);
    } else if (/^[A-Z]/.test(tok)) {
      tokens.push(<span key={k++} className="tok-type">{tok}</span>);
    } else {
      tokens.push(tok);
    }
    last = regex.lastIndex;
  }
  if (last < codePart.length) tokens.push(codePart.slice(last));
  if (commentPart) {
    tokens.push(<span key={k++} className="tok-com">{commentPart}</span>);
  }
  return tokens;
}

export function CodePage() {
  const route = useRoute();
  const [activeId, setActiveId] = useState(() => {
    if (route.name === 'code' && route.file && WALKTHROUGHS.some((w) => w.id === route.file)) {
      return route.file;
    }
    return WALKTHROUGHS[0].id;
  });
  const [activeSeg, setActiveSeg] = useState(0);

  const wt = useMemo(
    () => WALKTHROUGHS.find((item) => item.id === activeId) ?? WALKTHROUGHS[0],
    [activeId],
  );

  const lines = useMemo(() => wt.source.split('\n'), [wt]);
  const groups = useMemo(() => {
    const map = new Map<string, Walkthrough[]>();
    for (const item of WALKTHROUGHS) {
      const list = map.get(item.group) ?? [];
      list.push(item);
      map.set(item.group, list);
    }
    return [...map.entries()];
  }, []);

  useEffect(() => {
    validateWalkthroughs();
  }, []);

  useEffect(() => {
    setActiveSeg(0);
  }, [activeId]);

  // Highlight source lines & scroll ONLY inside #code-lines (fixes whole-window scroll hijack!)
  useEffect(() => {
    const seg = wt.segs[activeSeg];
    if (!seg) return;
    const host = document.getElementById('code-lines');
    const first = document.getElementById(`code-line-${seg.from}`);
    if (!host || !first) return;
    host.querySelectorAll('.code-line.is-hot').forEach((el) => el.classList.remove('is-hot'));
    for (let n = seg.from; n <= Math.min(seg.to, lines.length); n += 1) {
      document.getElementById(`code-line-${n}`)?.classList.add('is-hot');
    }
    const targetTop = Math.max(0, first.offsetTop - host.clientHeight * 0.32);
    host.scrollTo({ top: targetTop, behavior: 'smooth' });
  }, [activeSeg, wt, lines.length]);

  const handleLineClick = (lineNo: number) => {
    const idx = wt.segs.findIndex((seg) => lineNo >= seg.from && lineNo <= seg.to);
    if (idx >= 0) setActiveSeg(idx);
  };

  return (
    <Shell>
      <TopBar />

      <div className="code-reader">
        {/* 左树：文件目录 */}
        <ReadingNav kind="code-tree" title="源码目录" current={wt.file.replace('src/','')}
          summary={<><b>{WALKTHROUGHS.length}</b> 个文件 · {groups.length} 组</>}>
          {close=><>
            {groups.map(([group,items])=>(
              <section key={group} className="code-tree__group">
                <h3>{group}</h3>
                {items.map(item=>(
                  <button key={item.id} type="button" className="code-tree__item"
                    title={item.file} aria-current={item.id===activeId?'page':undefined}
                    onClick={()=>{setActiveId(item.id);close()}}>
                    <DirectoryGlyph name="file"/>
                    <span>{item.file.replace('src/','')}</span>
                  </button>
                ))}
              </section>
            ))}
            <p className="code-tree__hint">选择讲解段落可定位到源码行。点行号可返回对应讲解。</p>
          </>}
        </ReadingNav>

        {/* 中栏：逐段讲解 */}
        <section className="code-explain" aria-label="逐段讲解">
          <header className="code-explain__head">
            <span className="kicker">SOURCE CODE · {wt.file}</span>
            <h1>{wt.title}</h1>
            <p className="code-explain__lede">{wt.lede}</p>
          </header>

          <ol className="code-segs">
            {wt.segs.map((seg, index) => (
              <li key={seg.title}>
                <button
                  type="button"
                  className={cx('code-seg', index === activeSeg && 'is-active')}
                  onClick={() => setActiveSeg(index)}
                >
                  <span className="code-seg__index">{String(index + 1).padStart(2, '0')}</span>
                  <span className="code-seg__body">
                    <span className="code-seg__title">{seg.title}</span>
                    <span className="code-seg__range">
                      L{seg.from}–{seg.to}
                    </span>
                    {seg.body.map((paragraph) => (
                      <span key={paragraph} className="code-seg__text">
                        {paragraph}
                      </span>
                    ))}
                    {seg.formula && <code className="code-seg__formula">{seg.formula}</code>}
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </section>

        {/* 右栏：带语法高亮的完整源码 */}
        <aside className="code-source" aria-label="完整源码">
          <div className="code-source__bar">
            <span className="code-source__file">{wt.file}</span>
            <span className="code-source__meta">{lines.length} 行 · TypeScript</span>
          </div>
          <div className="code-lines" id="code-lines">
            {lines.map((line, index) => (
              <div
                key={index}
                className="code-line"
                id={`code-line-${index + 1}`}
                onClick={() => handleLineClick(index + 1)}
              >
                <span className="code-line__no">{index + 1}</span>
                <code>{highlightTsLine(line)}</code>
              </div>
            ))}
          </div>
        </aside>
      </div>
    </Shell>
  );
}
