import type { ReactElement } from 'react';
import type { WorldRefs } from '../WorldPage';
import type { AdventureAudio } from '../adventureAudio';
import { openAt, readDates, type WindowDates } from './pinkRules';
import type { PinkSession } from './pinkSession';

export interface PinkHost {
  world:WorldRefs;
  audio:AdventureAudio;
  preview:boolean;
  available:()=>boolean;
  reduced:()=>boolean;
  outdoor:(visible:boolean)=>void;
  reset:()=>void;
  focus:()=>void;
  display:(inside:boolean,locked:boolean)=>void;
  install:(session:PinkSession|null,hud:ReactElement|null)=>void;
}

export function openDreamSeason(host:PinkHost):Promise<PinkSession> {
  const now=Date.now();
  const peak=Date.parse('2027-01-01T00:00:00+08:00');
  const fallback:WindowDates={
    start:Math.min(now-86400000,peak-86400000),
    peak,
    end:Math.max(now+86400000*365,peak+86400000),
  };
  return import('./PinkEpisode').then(({createEpisode})=>{
    const episode=createEpisode(host,fallback);
    host.install(episode.session,episode.hud);
    return episode.session;
  });
}

// Both the calendar and the manual switch are deployment data. No stage
// dependency is fetched here. A failed refresh keeps the last valid window
// only until its absolute closing time.
export function watchSeason(host:PinkHost) {
  let dates:WindowDates|null=null,session:PinkSession|null=null;
  let stopped=false,pending=false;
  const request=new AbortController();
  function close() {
    if(!session)return;
    session.dispose();
    session=null;
    host.install(null,null);
  }
  async function sync() {
    if(stopped || pending)return;
    pending=true;
    try{
      let next=dates;
      try{
        const r=await fetch(new URL('events/new-year.json',document.baseURI),{
          cache:'no-store',credentials:'same-origin',signal:request.signal,
        });
        if(stopped)return;
        if(r.status===404 || r.status===410)next=null;
        else if(r.ok)next=readDates(await r.json().catch(()=>null));
      }catch{ /* allow offline play until the scheduled close */ }
      if(stopped)return;
      if(!openAt(next,Date.now()) || (dates && dates.peak!==next?.peak))close();
      dates=next;
      if(!next||!openAt(next,Date.now()))return;
      if(session)session.setDates(next);
      else {
        const {createEpisode}=await import('./PinkEpisode');
        if(stopped || !openAt(next,Date.now()))return;
        const episode=createEpisode(host,next);
        session=episode.session;
        host.install(session,episode.hud);
      }
    }catch{
      // The ordinary world remains available after an interrupted chunk fetch.
    }finally{pending=false;}
  }
  function tick(){
    if(stopped)return;
    const now=Date.now();
    if(session && !openAt(dates,now))close();
    else if(!session && dates && now>=dates.start && now-1000<dates.start)void sync();
    else session?.clock(now);
  }
  function refresh(){
    if(!document.hidden){tick();void sync();}
  }
  const refreshId=window.setInterval(refresh,45000);
  const clockId=window.setInterval(tick,500);
  document.addEventListener('visibilitychange',refresh);
  void sync();
  return ()=>{
    stopped=true;
    request.abort();
    window.clearInterval(refreshId);
    window.clearInterval(clockId);
    document.removeEventListener('visibilitychange',refresh);
    close();
  };
}
