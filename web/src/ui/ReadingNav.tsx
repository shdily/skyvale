import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from '@/ui/components';
import './styles/readingNav.css';

type SymbolName = 'ideas' | 'layers' | 'graph' | 'file' | 'library' | 'code' | 'fold' | 'lab';

export function DirectoryGlyph({name}: {name: SymbolName}) {
  const paths = {
    ideas: 'M8.3 16.8c0-2.2-3.1-3.3-3.1-7.3A6.8 6.8 0 1 1 18.8 9.5c0 4-3.1 5.1-3.1 7.3Z M9.3 20h5.4 M10.7 22h2.6 M12 16.5v-5l-2.4-2.3m2.4 2.3 2.4-2.3',
    layers: 'M12 2 2 7l10 5 10-5Z M2 12l10 5 10-5 M2 17l10 5 10-5',
    graph: 'M3 3v17h18 M6 14l4-5 4 3 6-8 M15.5 4H20v4.5',
    file: 'M5 2.5h9L19 8v13.5H5Z M14 2.5v5.6h5 M10 12l-2 2 2 2 M14 12l2 2-2 2',
    library: 'M3 5.5Q7 3.5 12 6v15q-5-2.5-9-.5Z M21 5.5Q17 3.5 12 6v15q5-2.5 9-.5Z M6.5 9.5l2 .3 M15.5 9.8l2-.3',
    code:'M7 6 1 12l6 6 M17 6l6 6-6 6 M14 3l-4 18',
    fold:'M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z M9 4v16 M16 9l-3 3 3 3',
    lab:'M3.5 7 12 2l8.5 5v10L12 22l-8.5-5Z M3.5 7l8.5 5 8.5-5 M12 12v10',
  };
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none"
    stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8">
    <path d={paths[name]} />
  </svg>;
}

interface Props {
  kind: 'dtree' | 'code-tree';
  title: string;
  summary: ReactNode;
  current: string;
  tools?: ReactNode;
  children: (close: () => void) => ReactNode;
}

/** Desktop minimises the column. A phone instead expands in the document
 * flow, and returns focus to the disclosure after a selection. */
export function ReadingNav({kind,title,summary,current,tools,children}: Props) {
  const [short, setShort] = useState(false);
  const [open, setOpen] = useState(false);
  const drawer=useId();
  const toggle=useRef<HTMLButtonElement>(null);
  const items=useRef<HTMLElement>(null);
  useLayoutEffect(()=>{
    // Limit scrolling to this list. A deep link should never pull the
    // article or the entire page down to the highlighted line.
    const list=items.current;
    const selected=list?.querySelector<HTMLElement>('[aria-current="page"]');
    if(!list||!selected||!selected.getClientRects().length)return;
    const view=list.getBoundingClientRect(),row=selected.getBoundingClientRect();
    if(row.top<view.top||row.bottom>view.bottom){
      list.scrollTop+=row.top-view.top-(view.height-row.height)*.45;
    }
  },[current,open,short]);
  const label=(short ? '展开' : '收起') + title;
  function close(){
    if(toggle.current?.getClientRects().length) {
      setOpen(false);
      toggle.current.focus({preventScroll:true});
    }
  }
  const glyph=<span className="reading-nav__crest"><DirectoryGlyph name={kind==='dtree'?'library':'code'}/></span>;
  return (
    <aside className={kind+' reading-nav'} data-mini={short||undefined} data-open={open||undefined}
      aria-label={title} onKeyDown={e=>{
        if(e.key==='Escape'&&!e.defaultPrevented&&open){close();e.preventDefault()}
      }}>
      <button type="button" ref={toggle} className="reading-nav__disclose" aria-controls={drawer}
        aria-expanded={open} onClick={()=>setOpen(!open)}>
        {glyph}<b>{title}</b><span>{current}</span>
        <Icon name={open?'chevron-down':'chevron-right'} size={16}/>
      </button>
      <div className="reading-nav__mast">
        {glyph}
        <div><h2>{title}</h2><div className="reading-nav__summary">{summary}</div></div>
        <button className="reading-nav__resize" aria-label={label} title={label} type="button"
          aria-expanded={!short} aria-controls={drawer} onClick={()=>setShort(!short)}>
          <DirectoryGlyph name="fold"/>
        </button>
      </div>
      <div className="reading-nav__body" id={drawer}>
        {tools}
        <nav ref={items} aria-label={title+'条目'} className="reading-nav__items">{children(close)}</nav>
      </div>
    </aside>
  );
}
