import { lazy, Suspense, useLayoutEffect, useRef, useSyncExternalStore, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import { allowPortraitPresentation } from '../ui/fullscreenPlay';
import { useTouchAction } from '../ui/useTouchAction';
import { PinkSession, type Activity } from './pinkSession';
import type { PinkHost } from './season';
import { burstNames, BALL, CANAL, CAROUSEL, EAST, HALL_GATE, MOON, PALACE, POST, THRONE, WEST,
  bouquets, DANCE, DRUM, FOUNTAIN, GATE, PRINCE, shops, sites, trail, wishes, type WindowDates } from './pinkRules';
import { PinkGames } from './PinkGames';
import './pinkEpisode.css';

const Camera=lazy(()=>import('./PinkCamera').then(m=>({default:m.PinkCamera})));
const gifts=['玫瑰花束','兔子花灯','金糖燕','甜心花糕','彩绸风车','星月魔杖','暖茶杯','丝带礼盒'];
const lamps=['玫粉 · 把花期留给相逢','青碧 · 让远行的人平安','琥珀金 · 把暖意带回家'];
const letters=['下一场初雪，想和你踩出两行脚印。','一整座城的灯，只有这一盏寄给你。','愿一年后的我们，还记得今晚的风。'];
const Craft=lazy(()=>import('./PinkCraft').then(m=>({default:m.PinkCraft})));
const Card=lazy(()=>import('./PinkCard').then(m=>({default:m.PinkCard})));


const actions=['挑一朵花','写下心愿','画一只糖燕','和伙伴分花糕','编一条花绳','收下花钿','喝一盏暖茶','寄给来年的我'];
const marks=['花','灯','燕','糕','绳','钿','茶','信'];
type SessionProps={s:PinkSession};

function Seal({type=0}:{type?:number}){
  return <svg className="pe-seal" viewBox="-24 -24 48 48" aria-hidden="true">
    {type===0&&<>
      {[0,72,144,216,288].map(a=><path key={a} transform={'rotate('+a+')'} fill="#ff89a2" stroke="#ffe2a0" strokeWidth="1.3"
        d="M0 0C-4-1-16-11-7-19Q-3-22 0-18Q3-22 7-19C16-11 4-1 0 0Z"/>)}
      <circle r="5" fill="#fff5b2" stroke="#cb6639" strokeWidth="2"/>
    </>}
    {type===1&&<path fill="#ffd478" stroke="#fff1bf" strokeWidth="1.2" d="M0-21 5-7 21-7 9 3 13 19 0 9-13 19-9 3-21-7-5-7Z"/>}
    {type===2&&<path fill="#ff819b" stroke="#ffd9bf" strokeWidth="2" d="M0 18C-5 12-22 3-19-10Q-14-23 0-12Q14-23 19-10C22 3 5 12 0 18Z"/>}
    {type===3&&<g fill="none" stroke="#fecb72" strokeWidth="2" strokeLinecap="round">
      {[-18,-12,-6,0,6,12,18].map(x=><path key={x} d={'M0 4Q'+x+' -29 '+x+' '+(20-Math.abs(x)*.7)}/>)}
    </g>}
    {type===4&&<g stroke="#ffdf95" strokeWidth="1.4" fill="#f49398">
      <path d="M-17 10-22-10-10-3 0-17 10-3 22-10 17 10Z"/><path d="M-17 15H17" strokeWidth="4"/>
      <path d="M0-6 5 1 0 7-5 1Z" fill="#fff5ba"/>
    </g>}
  </svg>;
}
function Tap({act,...props}:ComponentPropsWithoutRef<'button'>&{act:()=>void}){
  const events=useTouchAction(act,props.disabled);
  return <button type="button" {...props} {...events}/>;
}
function Sheet({s,kicker,title,children}:{s:PinkSession;kicker:string;title:string;children:ReactNode}){
  const ref=useRef<HTMLDialogElement>(null);
  useLayoutEffect(()=>{
    const dlg=ref.current!;
    dlg.showModal();
    return ()=>dlg.close();
  },[]);
  return <dialog ref={ref} className="pe-paper" aria-label={title} data-pink-panel={s.panel}
    onCancel={e=>{e.preventDefault();s.close();}}>
    <div className="pe-page">
      <Tap className="pe-close" aria-label="关闭" data-pink-close="" act={s.close}>×</Tap>
      <header><Seal type={s.p.crowned?4:0}/><div><small>{kicker}</small><h2>{title}</h2></div></header>
      {s.panel==='book'?<div className="pe-book-body">{children}</div>:children}
    </div>
  </dialog>;
}
function Keepsakes({s}:SessionProps){
  if(!s.p.stamps)return null;
  return <>
    <h3>随身花礼</h3>
    <div className="pe-row pe-row--small">
      {gifts.map((name,i)=>!!(s.p.stamps&(1<<i))&&<Tap key={name}
        data-pink-gift={i} aria-pressed={s.held===i} act={()=>s.hold(i)}>{s.held===i?'收起 · ':''}{name}</Tap>)}
    </div>
  </>;
}
function Book({s}:SessionProps){
  const {p}=s;
  const pin=(i:number,done=false)=><Tap key={i} data-pink-pin={i} act={()=>s.pin(i)}>
    {i===PRINCE&&p.crowned?'王子 · 再会':sites[i].name}{done&&' ✓'}</Tap>;
  if(s.hall)return <Sheet s={s} kicker="星穹舞厅　·　双星之约" title={s.stars===7?'两只天鹅，一颗心':'星光藏在两侧回廊'}>
    <p>舞池正中留着第一支舞。拾级登上西廊和东廊，各点亮一颗星种。三道光相遇，抬头就能看见它们为你画出的图案。</p>
    <div className="pe-row">
      {pin(BALL,p.danced)}{pin(THRONE)}{pin(WEST,!!(s.stars&1))}{pin(EAST,!!(s.stars&2))}
      {pin(HALL_GATE)}
    </div>
    <Keepsakes s={s}/>
  </Sheet>;
  return <Sheet s={s} kicker={'绯愿王城　·　花印 '+s.count+' / 8'} title="新年花市游园册">
    <p>{p.crowned?'穿过长阶后方的金门，王子为你留了一支舞。到水庭放灯、邮局寄信，还会有一对特别的访客。':
      s.ready?'加冕条件已齐！绕过月泉，沿长街走到星冠长阶见王子为你加冕。':
      '挑花、许愿并陪艺人合一次鼓，或集齐全部 8 枚花印，即可在星冠长阶由王子为你加冕。'}</p>
    <div className="pe-stamps">
      {shops.map(({name},i)=><Tap key={name} data-pink-pin={i} data-stamped={!!(p.stamps&(1<<i))} act={()=>s.pin(i)}>
        <i>{marks[i]}</i><span>{name}</span>
      </Tap>)}
    </div>
    <div className="pe-row pe-row--small">
      {pin(DRUM,p.cheered)}{pin(DANCE,p.cheered)}{pin(FOUNTAIN,p.blessed)}{pin(PRINCE,p.crowned)}
      {pin(CANAL,p.river!=null)}{pin(POST,p.letter!=null)}{pin(CAROUSEL)}{pin(MOON)}
      {pin(PALACE,p.danced)}{pin(GATE)}
    </div>
    <p className="pe-note">{s.secret?'月泉与八铺花印相合，烟花可三连放。':'点一枚印记，让金羽为你指路。到达后点相机，寻找隐藏机位。'}</p>
    <Keepsakes s={s}/>
  </Sheet>;
}
function Visit({s}:SessionProps){
  const n=s.visited,{p}=s,shop=shops[n];
  const btn=(label:string)=> <Tap className="pe-primary" data-pink-confirm="" act={()=>s.visit()}>{label}</Tap>;
  if(shop){
    const choices=n===0?bouquets:n===1?wishes:null;
    return <Sheet s={s} kicker={shop.name+'　·　'+(p.stamps&(1<<n)?'已盖印':'花印待收')} title={shop.host}>
      <p>{shop.hint}</p>
      {choices?<div className="pe-choices">{choices.map((label,i)=><Tap key={label} act={()=>s.visit(i)} data-pink-option={i}
        aria-pressed={(n===0?p.flower:p.wish)===i}><Seal type={n===0?0:i+1}/>{label}</Tap>)}</div>:btn(actions[n])}
    </Sheet>;
  }
  if(n===CANAL||n===POST){
    const river=n===CANAL;
    return <Sheet s={s} kicker={river?'鸳梦水庭　·　花灯逐水':'星光邮局　·　纸翼传情'}
      title={river?'选一盏灯，送上银河':'寄给今夜的他'}>
      <p>{river?'灯漂过莲花，天上的星星也会跟着亮起来。':'写一句想说的话。把信折成纸鹤，借一点风送到他身边。'}</p>
      <div className="pe-choices">
        {(river?lamps:letters).map((label,i)=><Tap key={label} act={()=>s.visit(i)} data-pink-option={i}
          aria-pressed={(river?p.river:p.letter)===i}><Seal type={river?i:2}/>{label}</Tap>)}
      </div>
    </Sheet>;
  }
  if(n===CAROUSEL||n===MOON){
    const moon=n===MOON;
    return <Sheet s={s} kicker="星光花园　·　留影" title={sites[n].name}>
      <p>{moon?(p.crowned?'“我想把这一刻留得久一点。可以和你一起入镜吗？”':
        '弯月给两人留了位置。戴上星冠再回来，王子会与你并肩入镜。'):'白马绕着灯影跑了一圈，又回到你身边。试着换个镜头，寻找最喜欢的一匹。'}</p>
      {btn(moon&&p.crowned?'与王子合影':'找个好角度')}
    </Sheet>;
  }
  if(n===PALACE||n===HALL_GATE)return <Sheet s={s} kicker="王宫金门　·　星光请柬" title={sites[n].name}>
    <p>{n===HALL_GATE?'窗外是热闹的花市，露台上还能看烟花。':p.crowned?'“公主殿下，新年的第一支舞可以留给我吗？”':'门环上少了一颗星。长阶下的王子好像知道它在哪里。'}</p>
    {btn(n===HALL_GATE?'回到花市':p.crowned?'走进舞厅':'去见王子')}
  </Sheet>;
  if(n===BALL)return <Sheet s={s} kicker="星穹舞厅　·　祈年" title="请你跳一支舞">
    <p>{s.stars===7?'“你看，两只天鹅终于相遇了。再跳一支舞好吗？”':'“你只管把手交给我。等我们转过一圈，脚下的花就会盛开。”'}</p>
    {btn(p.danced?'再舞一曲':'轻轻牵起他的手')}
  </Sheet>;
  if(n===WEST||n===EAST)return <Sheet s={s} kicker="星穹舞厅　·　回廊" title={sites[n].name}>
    <p>{n===WEST?'窗边有一枚月白的羽毛。把它捧在手心，能听见水庭的涟漪。':'金色羽毛碰了碰你的指尖，星河里有一只天鹅在等它。'}</p>
    {btn(n===WEST?'点亮月白羽':'点亮金星羽')}
  </Sheet>;
  if(n===THRONE)return <Sheet s={s} kicker="星穹舞厅　·　留影" title="双星王座">
    <p>{s.stars===7?'“我想把你许愿的那颗星，和今晚一起珍藏。”':'“站在这里，正好能看见身后的两顶王冠。”'}</p>{btn('与王子合影')}
  </Sheet>;
  if(n===PRINCE){
    const nextNeed=p.flower<0?0:p.wish<0?1:DRUM;
    const missingHint=p.flower<0
      ?'“花签铺还留着今晚的花。挑一朵花、写下愿望，再陪艺人合一次鼓（或集齐八枚花印），我会在这里为你戴上星冠。”'
      :p.wish<0
      ?`“你的${bouquets[p.flower]}真好看。街边灯彩铺正等着你的愿望，写下心愿并合一次鼓（或集齐八枚花印），我会在这里为你戴上星冠。”`
      :`“你的${bouquets[p.flower]}与愿望我都收到了！再去「流星三彩」或「双绸应鼓」陪艺人合一次鼓，或集齐其余花印（当前 ${s.count}/8），我便立刻为你戴上星冠。”`;
    const missingAction=p.flower<0?'去花签铺':p.wish<0?'去灯彩铺':'去流星三彩合鼓';
    return <Sheet s={s} kicker="星冠长阶　·　新年之约" title="王子 · 祈年">
      {s.ready?<><p>“花灯从海岸飘到这里，我一眼就认出了你的{bouquets[p.flower]}。你写的是「{wishes[p.wish]}」。愿这句话，从今晚起慢慢成真。”</p>
        {p.letter!=null&&<p>“我收到你的信了。『{letters[p.letter]}』我会记得的。”</p>}
        <p>“我可以为你戴上这顶星冠吗？”</p>{btn(p.crowned?'重温加冕':'轻轻点头')}</>:
        <><p>{missingHint}</p>
          <div className="pe-row">
            <Tap act={s.close}>回到花市</Tap>
            <Tap className="pe-primary" act={()=>s.pin(nextNeed)}>{missingAction}</Tap>
          </div></>}
    </Sheet>;
  }
  if(n===FOUNTAIN)return <Sheet s={s} kicker="水中花　·　隐藏花印" title="月泉的回声">
    <p>{p.stamps&32?'泉水映出半朵金色花钿。把手里的那一半贴近水面，听听月亮会说什么。':'银白的水纹里，有半朵细细的花。发饰铺的小葵似乎也戴着一朵。'}</p>
    {btn(p.stamps&32?'合上倒影':'去找小葵')}
  </Sheet>;
  return <Sheet s={s} kicker="花市百戏　·　合鼓" title={sites[n].name}>
    <p>{n===DRUM?'“接住了！这回换你掌鼓。最后一声响起的时候，我们一起向整条街谢幕。”':'“你来打鼓，我来舞绸。让两匹彩绸像春燕一样穿过灯火，飞进新年。”'}</p>
    {btn('接过鼓槌')}
  </Sheet>;
}
function PanelBody({s}:SessionProps) {
  const {panel,p}=s;
  switch(panel){
    case 'letter':return <Sheet s={s} kicker="元旦花笺　·　一" title="海风捎来一封信">
      <p>“致拾到这片金羽的旅人”</p>
      <p>“我把一个秘密分成了三份。第一份在你手里，第二份落进了海里。沿港口木栈桥往南走，能听见三枚贝壳在轻唱。”</p>
      <Tap className="pe-primary" data-pink-read="" act={s.readLetter}>收好金羽</Tap>
    </Sheet>;
    case 'guide':return <Sheet s={s} kicker={'元旦花笺　·　已寻到 '+p.clues+' / 3'} title={p.clues===3?'重返花门':trail[s.step].name}>
      <p>{p.clues===3?'集市东街的花结已经绽开。沿着金羽回去，就能找到那扇隐门。':trail[s.step].hint}</p>
      <div className="pe-row">
        <Tap act={s.close}>自己走过去</Tap>
        <Tap className="pe-primary" data-pink-follow="" act={s.follow}>随金羽前往</Tap>
      </div>
    </Sheet>;
    case 'ticket':return <Sheet s={s} kicker="三封花笺　·　隐门已开" title="绯愿王城的请柬">
      <p>五瓣的花结化作一扇门。门后，绯红的塔尖浮出云海。灯笼次第亮起，有人在长街尽头等你。</p>
      <Tap className="pe-primary" data-pink-enter="" act={s.enter}>携伙伴穿过花门</Tap>
    </Sheet>;
    case 'loading':return <Sheet s={s} kicker="绯愿王城　·　入城" title="长街正在点灯">
      <progress value={s.loading} max="100" aria-label="入城进度"/>
      <p className="pe-note">花签、灯彩、街头百戏，金羽会带你找到第一家小铺。</p>
      <Tap data-pink-cancel="" act={s.close}>留在门外</Tap>
    </Sheet>;
    case 'error':return <Sheet s={s} kicker="花门" title="这一阵风有些大">
      <p>花门暂时没能打开，请柬已留在原处。稍后可以再试。</p><Tap act={s.close}>回到集市</Tap>
    </Sheet>;
    case 'leave':return <Sheet s={s} kicker="花门　·　归途" title="回到集市东街？">
      <p>王冠和花印会为你保留。活动期间，可以从同一扇花门再来。</p>
      <div className="pe-row"><Tap act={s.close}>再逛一会</Tap><Tap data-pink-leave="" className="pe-primary" act={s.leave}>离开王城</Tap></div>
    </Sheet>;
    case 'book':return <Book s={s}/>;
    case 'visit':return <Visit s={s}/>;
    case 'card':return <Card {...p} year={s.year} onClose={s.close}/>;
    default:{
      if(!panel)return null;
      const game:Activity=panel;
      const props={reduced:s.reduced,onClose:s.close,onDone:()=>s.completed(game)};
      return game==='weave'||game==='sugar'?<Craft game={game} {...props}/>:<PinkGames game={game} beat={s.beat} {...props}/>;
    }
  }
}
function Direction({s}:SessionProps){
  const point=s.inside?sites[s.goal]:trail[s.step];
  if(!point)return null;
  return <Tap data-pink-guide="" className="pe-bearing" act={()=>s.open(s.inside?'book':'guide')}>
    <span ref={e=>{s.arrow=e;}}><svg viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <path d="m14 1 9 24-9-6-9 6z" fill="#fff1ae" stroke="#f9ba66" strokeWidth="1.1"/><path d="M14 1v18l9 6z" fill="#ee8259"/>
    </svg></span>
    <b>{s.inside||s.p.clues<3?point.name:'集市花门'}</b>
    <small ref={e=>{s.meters=e;}}/>
  </Tap>;
}
function ShellSeal({n}:{n:number}){
  if(n<4)return <Seal type={n}/>;
  if(n===10)return <Seal type={4}/>;
  return <svg className="pe-seal" viewBox="0 0 32 32" fill="#ff91b6" stroke="#ffe4ad" strokeWidth="1.4" strokeLinejoin="round" aria-hidden>
    {n===4&&<>
      <path d="M16 17C-4-11 2 18 8 17C-1 26 10 31 16 19C22 31 33 26 24 17C30 18 36-11 16 17Z"/>
      <path d="M12 7Q16 10 16 14Q17 10 20 7M16 13V24" fill="none"/>
    </>}
    {n===5&&<>
      {[0,45,90,135,180,225,270,315].map(rotation=><ellipse cx="16" cy="9.6" rx="4" ry="7" key={rotation}
        transform={'rotate('+rotation+' 16 16)'}/>)}
      <circle fill="#ffe1ac" cx="16" cy="16" r="5"/>
    </>}
    {n===6&&<g transform="rotate(-28 16 16)">
      <circle fill="#91d8ff" cx="16" cy="16" r="9"/>
      <ellipse cx="16" cy="16" rx="15" ry="3" fill="none"/>
    </g>}
    {n===7&&<><path d="M13 25C-11 11 7 2 12 10C18 2 33 13 13 25Z"/>
      <path d="M20 29C0 18 14 9 20 16C26 9 40 18 20 29Z" fill="#fca971"/></>}
    {n===8&&<g strokeLinecap="round">
      <path d="M4 17Q14 1 24 8L22 3L26 6L31 5L28 10L29 14L24 12L20 15L21 11Q13 8 4 17Z"/>
      <path d="M18 15Q8 15 6 27M22 16Q15 21 16 29M27 18V23" fill="none"/>
    </g>}
    {n===9&&<>
      <path fill="#ffeede" d="M10 13C4-6 16-1 15 12H18C17-2 29-5 22 13C35 33-2 33 10 13Z"/>
      <path stroke="#691f59" d="M13 18v2m7-2v2"/><path stroke="#e93680" d="m15 21 1.5 1L18 21"/>
    </>}
    {n===11&&<g fill="none" strokeWidth="3" strokeLinecap="round">
      {['#ff7696','#ffcb59','#8ff6da','#abd8fd'].map((c,i)=><path key={c} stroke={c}
        d={'M'+(2+i*3.5)+' 23 a'+(14-3.5*i)+' '+(14-3.5*i)+' 0 0 1 '+(28-i*7)+' 0'}/>)}
    </g>}
  </svg>;
}
function FireDesk({s}:SessionProps){
  const offset=4*s.page;
  return <>
    <div className="pe-city">
      <Tap data-pink-day="" aria-pressed={s.daytime} act={s.light}>{s.daytime?'转夜晚':'转白天'}</Tap>
      <Tap data-pink-cycle="" act={s.cycle}>换一组 {s.page+1}/3</Tap>
    </div>
    <div className="pe-tools">
      <Tap data-pink-quiet="" act={s.toggleHud}>清屏</Tap>
      <Tap data-pink-skip="" act={s.skip}>回长街</Tap>
    </div>
    <div className="pe-fire" role="group" aria-label="烟火台">
      {burstNames.slice(offset,offset+4).map((name,j)=>{
        const i=offset+j;
        return <Tap data-pink-shell={i} aria-pressed={i===s.selected} key={name} act={()=>s.pick(i)}>
          <ShellSeal n={i}/><span>{name}</span>{!!(s.p.lit&(1<<i))&&<i aria-label="已燃放">✓</i>}
        </Tap>;
      })}
      {s.secret&&<Tap data-pink-triple="" aria-pressed={s.triple} act={s.toggle}>三连</Tap>}
      <Tap data-pink-fire="" className="pe-launch" act={s.shoot}>点火</Tap>
    </div>
    <Suspense fallback={null}>
      <Camera capture={s.snapshotCamera} name="烟火台" year={s.year}/>
    </Suspense>
  </>;
}
function PhotoDesk({s}:SessionProps){
  const name=sites[s.visited]?.name??(s.hall?'星穹舞厅':'绯愿王城');
  const constellation=(s.visited===WEST||s.visited===EAST||s.visited===BALL)&&s.stars>0;
  return <>
    <div className="pe-city">
      <Tap data-pink-skip="" act={s.skip}>继续逛</Tap>
      <Tap data-pink-lens="" act={s.zoom}>{s.closeLens?'全景':constellation?'仰望星图':'近景'}</Tap>
    </div>
    <div className="pe-tools">
      <Tap data-pink-quiet="" act={s.toggleHud}>清屏</Tap>
      <Tap data-pink-pose="" act={s.pose}>招手</Tap>
      {s.p.stamps!==0&&<Tap data-pink-next-gift="" act={s.nextGift}>
        {gifts[s.held]??'花礼'}
      </Tap>}
    </div>
    <Suspense fallback={null}>
      <Camera capture={s.snapshotCamera} name={name} year={s.year} onLeave={s.skip}/>
    </Suspense>
  </>;
}
function Header({s}:SessionProps){
  if(s.quiet)return <Tap className="pe-restore" data-pink-quiet="" aria-label="轻触恢复操作" act={s.toggleHud}/>;
  if(s.show==='waltz')return <>
    <div className="pe-tools">
      <Tap data-pink-skip="" act={s.skip}>结束舞步</Tap>
      <Tap data-pink-quiet="" act={s.toggleHud}>清屏</Tap>
    </div>
  </>;
  if(s.show==='view')return <PhotoDesk s={s}/>;
  if(s.show==='crown'||s.show==='arrival')return <>
    <div className="pe-film">
      <small>{s.show==='crown'?'愿你的愿望，在今晚开花':'元旦限定　·　云上花城'}</small>
      <strong>{s.show==='crown'?'为你加冕':'绯愿王城'}</strong>
    </div>
    <Tap className="pe-skip" data-pink-skip="" act={s.skip}>跳过</Tap>
  </>;

  if(s.show==='sky')return <FireDesk s={s}/>;
  const at=s.near;
  return <>
    {s.inside&&<>
      <div className="pe-city">
        <Tap data-pink-book="" act={()=>s.open('book')}><Seal type={s.p.crowned?4:0}/><span>{s.hall?'舞会笺':<>花市册 <b>{s.count}/8</b></>}</span></Tap>
        {s.p.crowned&&<Tap data-pink-postcard="" act={()=>s.open('card')}>贺笺</Tap>}
      </div>
      <div className="pe-tools">
        <Tap data-pink-view="" aria-label="实景拍照" act={s.watch}>
          <svg width="24" height="22" viewBox="0 0 28 24" fill="none" stroke="#ffe0a6" strokeWidth="1.7" aria-hidden>
            <path d="M3 6h5l2-3h8l2 3h5a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Z"/>
            <circle cx="14" cy="13.5" r="5"/><path d="M21 9h3"/>
          </svg>
        </Tap>
        {s.hall?<Tap data-pink-court="" act={s.returnCourt}>回花市</Tap>:
          s.p.crowned&&<Tap data-pink-sky="" act={s.sky}>烟火台</Tap>}
        <Tap data-pink-back="" act={()=>s.open('leave')}>出城</Tap>
      </div>
    </>}
    <Direction s={s}/>
    {at>=0&&<Tap className="pe-interact" data-pink-at={at} act={s.interact}>
      <Seal type={s.inside&&at===PRINCE?4:0}/>
      {s.inside?(at===GATE?'返回集市':at===PRINCE?'与王子交谈':sites[at].name):['拾起花笺','听一听贝灯','编好花结','推开花门'][at]}
    </Tap>}
  </>;
}
function Episode({s}:SessionProps){
  useSyncExternalStore(s.subscribe,s.revision);
  const portrait=s.inside&&s.visible&&!s.panel&&(s.show==='sky'||s.show==='view');
  useLayoutEffect(()=>portrait?allowPortraitPresentation():undefined,[portrait]);
  if(!s.visible&&!s.panel)return null;
  return <div className="pink-event" data-pink-zone={s.inside?'court':'field'} data-pink-step={s.p.clues} data-pink-show={s.show}
    data-pink-room={s.hall?'hall':s.inside?'market':undefined} data-pink-stars={s.stars||undefined}
    data-pink-daylight={s.inside&&(s.show!=='sky'||s.daytime)||undefined} data-pink-crowned={s.p.crowned||undefined} data-pink-reduced={s.reduced||undefined}>
    {!s.panel&&<Header s={s}/>}
    {!s.quiet&&s.countdown>0&&<div className="pe-midnight" role="timer">跨年倒数　{s.countdown}</div>}
    {!s.panel&&!s.quiet&&s.message&&<div className="pe-toast" role="status">{s.message}</div>}
    {s.panel&&<Suspense fallback={<Sheet s={s} kicker="花市" title="正在展开花笺"><Tap act={s.close}>稍后再看</Tap></Sheet>}>
      <PanelBody key={s.panel} s={s}/>
    </Suspense>}
  </div>;
}
export function createEpisode(host:PinkHost,dates:WindowDates){
  const session=new PinkSession(host,dates);
  return {session,hud:<Episode s={session}/>};
}
