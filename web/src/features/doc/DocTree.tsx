import { ReadingNav, DirectoryGlyph } from '@/ui/ReadingNav';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Icon } from '@/ui/components';
import { cx } from '@/shared/utils';
import { ATLAS_STAGES } from '@/features/atlas/atlasData';
import type { AtlasChapter, AtlasConcept } from '@/shared/atlas';
import { useGameState } from '@/app/studyProgress';

/**
 * 阅读器左栏课程树：
 * 1. 搜索框 + 完成进度摘要；
 * 2. 精确按 activeChapterId 高亮单章（修复 3.1/3.2 与 3.4/3.5 同亮 Bug）；
 * 3. 已掌握章节显示绿色对勾徽标。
 */

export interface DocTreeProps {
  activeConceptId: string | null;
  activeChapterId: string | null;
  onOpenConcept: (concept: AtlasConcept) => void;
  onOpenChapter: (chapter: AtlasChapter) => void;
  onOpenOverview: () => void;
  overviewActive: boolean;
}

export function DocTree({
  activeConceptId,
  activeChapterId,
  onOpenChapter,
  onOpenOverview,
  overviewActive,
}: DocTreeProps) {
  const game = useGameState();
  const [query, setQuery] = useState('');
  const [fold, setFold] = useState<Record<number, boolean>>({});
  const [filterFold, setFilterFold] = useState<Record<number, boolean>>({});
  const input = useRef<HTMLInputElement>(null);
  const directoryId = useId();
  const keyword = query.trim().toLowerCase();
  const current = (ch:AtlasChapter) => activeChapterId
    ? ch.id===activeChapterId : activeConceptId!==null&&ch.conceptId===activeConceptId;
  const stage=ATLAS_STAGES.find(file=>file.chapters.some(current));
  const chapter=stage?.chapters.find(current);
  const count=ATLAS_STAGES.reduce((sum,file)=>sum+file.chapters.length,0);
  const doneCount=ATLAS_STAGES.reduce((sum,file)=>sum+file.chapters.filter(ch=>game.completed[ch.id]).length,0);
  const matches = useMemo(() => ATLAS_STAGES.map(file => {
    const chapters=keyword?file.chapters.filter(ch=>{
      const concept=file.concepts.find(item=>item.id===ch.conceptId);
      return [ch.id,ch.title,ch.oneLiner,file.stage.name,concept?.title,concept?.oneLiner]
        .join(' ').toLowerCase().includes(keyword);
    }):file.chapters;
    return {file,chapters};
  }).filter(({chapters})=>chapters.length),[keyword]);
  const found=matches.reduce((n,file)=>n+file.chapters.length,0);
  const collapsed=(id:number)=> keyword ? !!filterFold[id] : fold[id]??(id!==stage?.stage.id);
  const allOpen=matches.every(({file})=>!collapsed(file.stage.id));
  const setClosed=keyword ? setFilterFold : setFold;

  function search(text:string){
    setQuery(text);
    setFilterFold({});
  }
  // Keep the selected chapter visible on history navigation, including
  // pairs that share one concept. Leave other study groups as the reader set them.
  const selection=chapter?.id, stageId=stage?.stage.id;
  useEffect(()=>{
    if(stageId!==undefined)setFold(prev=>prev[stageId] ? {...prev,[stageId]:false} : prev);
  },[selection,stageId]);

  function clear(){
    search('');
    input.current?.focus({preventScroll:true});
  }
  return (
    <ReadingNav kind="dtree" title="课程目录" current={chapter ? chapter.id+' '+chapter.title : '学习总览'}
      summary={<><b>{doneCount}</b> / {count} 章已掌握</>}
      tools={<div className="dtree__tools">
        <div className="dtree__meter" role="progressbar" aria-label="图鉴进度" aria-valuemax={count}
          aria-valuenow={doneCount}>
          {ATLAS_STAGES.map(file=><span key={file.stage.id} style={{flex:file.chapters.length}}>
            <i style={{width:100*file.chapters.filter(ch=>game.completed[ch.id]).length/file.chapters.length+'%'}}/>
          </span>)}
        </div>
        <div className="dtree__search" role="search">
          <Icon name="search" size={16} />
          <input ref={input} value={query} onChange={e=>search(e.target.value)}
            type="search" placeholder="搜索章节或概念" aria-label="搜索文档"
            onKeyDown={e=>{
              if(e.nativeEvent.isComposing)return;
              if(e.key==='Escape'&&query){e.preventDefault();clear()}
            }}/>
          {query&&<button type="button" aria-label="清空搜索" onClick={clear}><Icon name="close" size={14}/></button>}
        </div>
        <div className="dtree__actions">
          {keyword ? <span role="status">匹配 {found} 章</span> :
            <button type="button" aria-current={overviewActive?'page':undefined} onClick={onOpenOverview}>
              <Icon name="book" size={15}/> 学习总览
            </button>}
          {found>0 && <button type="button" onClick={()=>{
            const values=Object.fromEntries(matches.map(({file})=>[file.stage.id,allOpen]));
            setClosed(prev=>({...prev,...values}));
          }}>{allOpen?'全部收起':'全部展开'}</button>}
        </div>
      </div>}>
      {close=><>
        {matches.map(({file,chapters})=>{
          const {id,name}=file.stage;
          const visible=!collapsed(id);
          const listId=directoryId+'-stage-'+id;
          const learned=file.chapters.filter(ch=>game.completed[ch.id]).length;
          return <section key={id} className="dtree__folder" data-stage={id}>
            <button className="dtree__folder-head" type="button" aria-expanded={visible}
              aria-controls={listId} onClick={()=>setClosed(prev=>({...prev,[id]:visible}))}>
              <span className="dtree__stage-mark">
                <DirectoryGlyph name={id===1?'ideas':id===2?'layers':'graph'}/>
              </span>
              <span>第 {id} 阶 · {name}</span>
              <small aria-label={'已掌握 '+learned+' 章'}>{learned}/{file.chapters.length}</small>
              <Icon name={visible?'chevron-down':'chevron-right'} size={14}/>
            </button>
            <ul hidden={!visible} id={listId}>
              {chapters.map(ch=>{
                const done=!!game.completed[ch.id], active=current(ch);
                const live=ch.labStatus==='interactive';
                return <li key={ch.id}>
                  <button type="button" className={cx('dtree__leaf',active&&'is-active',done&&'is-done')}
                    aria-current={active?'page':undefined}
                    title={ch.id+' '+ch.title+(done?' · 已掌握':'')+(live?' · 3D 演示':'')}
                    onClick={()=>{
                      if(keyword)search('');
                      close();
                      onOpenChapter(ch);
                    }}>
                    <span className="dtree__number">{ch.id}</span>
                    <span className="dtree__leaf-label">{ch.title}</span>
                    {done?<span aria-label="已掌握" className="dtree__learned" role="img">
                      <Icon name="check" size={12}/></span>:live&&
                      <span className="dtree__live" role="img" aria-label="3D 演示">
                        <DirectoryGlyph name="lab"/>
                      </span>}
                  </button>
                </li>;
              })}
            </ul>
          </section>;
        })}
        {!found&&<div className="dtree__empty">
          <p>没有找到相关章节</p>
          <button type="button" onClick={clear}>查看全部章节</button>
        </div>}
      </>}
    </ReadingNav>
  );
}
