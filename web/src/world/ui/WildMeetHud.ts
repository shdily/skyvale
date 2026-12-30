import type { Camera, Vector3 } from 'three';
import type { RoamingPets } from '../render/RoamingPets';
import { expandedSpeciesById } from '../rpg/petStats';
import { RARITY_LABELS } from '../rpg/petIV';
import './WildMeet.css';

type ControlBounds=Pick<DOMRectReadOnly,'left'|'top'|'right'|'bottom'>;
const controls='.world__interact-prompt,.adventure-controls button,.world__companion-actions button,'+
  '.world__hud-actions button,.world__objective-actions button,.world__mission-bearing,.world__radar-head,.world__climb';

/** The label is anchored at its bottom centre. Only move it if the measured
 * hit area would cross a control. The reticle stays on the projected body. */
export function placeWildLabel(width:number,height:number,headX:number,headY:number,
    badgeWidth:number,badgeHeight:number,buttons:readonly ControlBounds[],out={x:0,y:0}):{x:number;y:number} {
  const half=Math.ceil(badgeWidth/2),h=Math.ceil(badgeHeight),gap=8;
  const edge=Math.min(Math.floor(width/2),half+gap);
  const top=Math.min(height-gap,h+gap);
  const margin=Math.min(Math.floor(width/2),Math.max(95,edge));
  const x0=Math.round(Math.max(margin,Math.min(width-margin,headX)));
  const y0=Math.round(Math.min(height-gap,Math.max(top,69,Math.min(height-40,headY))));
  out.x=x0;out.y=y0;
  // A nearest free point lies on a horizontal or vertical control edge
  // (or at their intersection). Include the original point first, so the
  // usual unobstructed case only checks the cached rectangles once.
  let best=Infinity;
  for(let i=-1;i<buttons.length*2;i++) {
    const x=i<0 ? x0 : i%2===0
      ? Math.floor(buttons[i>>1].left)-half-gap : Math.ceil(buttons[i>>1].right)+half+gap;
    if(x<edge||x>width-edge)continue;
    const dx=x-x0;
    if(dx*dx>=best)continue;
    for(let j=-1;j<buttons.length*2;j++) {
      const y=j<0 ? y0 : j%2===0
        ? Math.floor(buttons[j>>1].top)-gap : Math.ceil(buttons[j>>1].bottom)+h+gap;
      if(y<top||y>height-gap)continue;
      // Prefer moving up, away from the creature's face.
      const dy=y-y0,cost=dx*dx+dy*dy*(dy>0?2:1);
      if(cost>=best)continue;
      let blocked=false;
      for(const b of buttons) {
        if(x+half+gap>b.left && x-half-gap<b.right && y+gap>b.top && y-h-gap<b.bottom) {
          blocked=true;
          break;
        }
      }
      if(blocked)continue;
      out.x=x;out.y=y;
      if(!cost)return out;
      best=cost;
    }
  }
  // On a crowded split screen there may be no gap between the peripheral
  // controls. Keep the primary interaction (first rectangle) accessible.
  if(best===Infinity && buttons.length>1)
    return placeWildLabel(width,height,headX,headY,badgeWidth,badgeHeight,[buttons[0]],out);
  return out;
}

/** The scene owns this single projected label. No per-pet React roots,
 * textures, renderer or frame callback are required. */
export class WildMeetHud {
  private readonly layer=document.createElement('div');
  private readonly badge=document.createElement('div');
  private readonly name=document.createElement('button');
  private readonly level=document.createElement('span');
  private readonly species=document.createElement('span');
  private readonly quiet=document.createElement('button');
  private readonly reticle=document.createElement('i');
  private readonly note=document.createElement('span');
  private readonly pets:RoamingPets;
  private readonly camera:Camera;
  private readonly onSneak:(sneaking:boolean)=>void;
  private readonly resize?:ResizeObserver;
  private readonly changes?:MutationObserver;
  private readonly buttons:ControlBounds[]=[];
  private readonly anchor={x:0,y:0};
  private prompt:Element|null=null;
  private dirty=true;
  private headX=0;
  private headY=0;
  private badgeWidth=0;
  private badgeHeight=0;
  private width=0;
  private height=0;
  private target='';
  private lastSeed=-1;
  private left=NaN;
  private top=NaN;
  private aimX=NaN;
  private aimY=NaN;

  constructor(pets:RoamingPets,camera:Camera,canvas:HTMLCanvasElement,onSneak:(sneaking:boolean)=>void) {
    this.pets=pets;
    this.camera=camera;
    this.onSneak=onSneak;
    const host=canvas.closest('.world')??canvas.parentElement;
    if(!host)return;
    this.layer.className='wild-meet-hud';
    this.layer.hidden=true;
    this.badge.className='wild-meet-hud__label';
    this.name.className='wild-meet-hud__lock';
    this.name.type=this.quiet.type='button';
    this.name.setAttribute('aria-pressed','false');
    this.level.className='wild-meet-hud__level';
    this.name.append(this.species,this.level);
    this.quiet.className='wild-meet-hud__quiet';
    this.quiet.textContent='潜行';
    this.quiet.setAttribute('aria-pressed','false');
    this.reticle.className='wild-meet-hud__aim';
    this.reticle.setAttribute('aria-hidden','true');
    this.note.className='wild-meet-hud__note';
    this.badge.append(this.name,this.quiet,this.note);
    this.layer.append(this.badge,this.reticle);
    host.append(this.layer);
    this.name.addEventListener('click',this.toggleLock);
    this.quiet.addEventListener('click',this.toggleSneaking);
    this.width=host.clientWidth;
    this.height=host.clientHeight;
    if(typeof ResizeObserver!=='undefined'){
      this.resize=new ResizeObserver(entries=>{
        for(const entry of entries) if(entry.target===host) {
          this.width=entry.contentRect.width;
          this.height=entry.contentRect.height;
        }
        // ResizeObserver runs after layout and before paint. Read the controls
        // here, then write the final transform, including on the first sighting.
        if (!this.target || !this.width || !this.height) return;
        this.measure();
        this.positionBadge();
      });
      this.resize.observe(host);
      this.resize.observe(this.badge);
      this.resize.observe(this.note);
    } else if(typeof window!=='undefined') {
      window.addEventListener('resize',this.resizeFallback);
    }
    if(typeof MutationObserver!=='undefined') {
      // React mounts the interaction button after the first label frame.
      // Ignore HUD counters, player motion and our own transforms.
      this.changes=new MutationObserver(records=>{
        if(!this.target)return;
        for(const record of records) {
          if(this.layer.contains(record.target))continue;
          for(const list of [record.addedNodes,record.removedNodes]) {
            for(const node of list) if(node.nodeType===1) {
              this.invalidate();
              return;
            }
          }
        }
      });
    }
  }

  private resizeFallback=()=>{
    const host=this.layer.parentElement;
    if(!host)return;
    this.width=host.clientWidth;
    this.height=host.clientHeight;
    this.dirty=true;
  };

  private invalidate() {
    this.dirty=true;
    // The prompt may mount while a badge resize is already pending. Subscribe
    // before layout, never from the resize delivery of a deeper element.
    const prompt=this.layer.parentElement?.querySelector('.world__interact-prompt')??null;
    if(this.prompt!==prompt) {
      if(this.prompt)this.resize?.unobserve(this.prompt);
      this.prompt=prompt;
      if(prompt)this.resize?.observe(prompt);
    }
    // A new prompt or a different species can have the same dimensions.
    // Reobserve this one badge to request a fresh layout sample even then.
    if (this.resize) {
      this.resize.unobserve(this.badge);
      this.resize.observe(this.badge);
    }
  }

  private measure() {
    const host=this.layer.parentElement;
    if(!host)return;
    const frame=this.layer.getBoundingClientRect();
    const badge=this.badge.getBoundingClientRect(),note=this.note.getBoundingClientRect();
    this.badgeWidth=Math.max(badge.width,note.width);
    this.badgeHeight=badge.height+note.height;
    this.buttons.length=0;
    for(const button of host.querySelectorAll(controls)) {
      const r=button.getBoundingClientRect();
      if(!r.width||!r.height||r.right<=frame.left||r.left>=frame.right||
        r.bottom<=frame.top||r.top>=frame.bottom)continue;
      const css=getComputedStyle(button);
      if(css.visibility==='hidden'||css.pointerEvents==='none')continue;
      const bounds={left:r.left-frame.left,top:r.top-frame.top,right:r.right-frame.left,bottom:r.bottom-frame.top};
      if(button===this.prompt)this.buttons.unshift(bounds);
      else this.buttons.push(bounds);
    }
    this.dirty=false;
  }

  private toggleLock=()=>{
    if(!this.target)return;
    if(this.pets.setLock(this.pets.lockedId ? undefined : this.target))this.refresh();
  };

  private toggleSneaking=()=>{
    if(!this.target)return;
    this.sneak(!this.pets.sneaking);
    this.refresh();
  };

  private sneak(active:boolean) {
    if(this.pets.sneaking===active)return;
    this.pets.setSneaking(active);
    this.onSneak(active);
  }

  private refresh() {
    this.invalidate();
    const locked=!!this.pets.lockedId;
    this.name.setAttribute('aria-pressed',String(locked));
    this.quiet.setAttribute('aria-pressed',String(this.pets.sneaking));
    this.quiet.textContent=this.pets.sneaking?'起身':'潜行';
    this.quiet.title=this.pets.sneaking?'起身并恢复步速':'放轻脚步，观察野生精灵';
    this.reticle.hidden=!locked;
    this.note.hidden=!this.pets.sneaking;
    this.name.title=locked?'解除锁定':'锁定这只精灵';
    this.name.setAttribute('aria-label',(locked?'解除锁定':'锁定')+this.species.textContent+'，'+this.level.textContent);
  }

  private clear() {
    if(!this.target)return;
    this.layer.hidden=true;
    this.target='';
    this.changes?.disconnect();
    if(this.prompt)this.resize?.unobserve(this.prompt);
    this.prompt=null;
    this.pets.setLock();
    this.sneak(false);
  }

  update(feet:Vector3,enabled:boolean):void {
    if(!enabled||!this.width||!this.height){this.clear();return;}
    const sight=this.pets.observe(feet,this.camera);
    if(!sight){this.clear();return;}
    const {spot,individual,head,body}=sight;
    if(this.target!==spot.id||this.lastSeed!==individual.seed){
      if(!this.target && this.layer.parentElement)
        this.changes?.observe(this.layer.parentElement,{subtree:true,childList:true});
      this.target=spot.id;
      this.lastSeed=individual.seed;
      const def=expandedSpeciesById(individual.speciesId)!;
      const label=(individual.shiny?'✦ 异色 ':'')+def.name;
      this.species.textContent=label;
      this.level.textContent='Lv.'+individual.level;
      this.note.textContent=RARITY_LABELS[def.rarity]+' · '+def.element+'系 · '+spot.placeName;
      this.layer.dataset.spot=spot.id;
      this.layer.dataset.species=individual.speciesId;
      this.layer.dataset.shiny=String(!!individual.shiny);
      this.layer.hidden=false;
      this.refresh();
    }
    this.headX=head.x;
    this.headY=head.y;
    if(this.dirty && !this.resize)this.measure();
    if(!this.dirty)this.positionBadge();
    if(!this.reticle.hidden){
      const cx=Math.round((1+body.x)*this.width*.5),cy=Math.round((1-body.y)*this.height*.5);
      if(cx!==this.aimX||cy!==this.aimY){
        this.aimX=cx;this.aimY=cy;
        this.reticle.style.transform='translate('+cx+'px,'+cy+'px) translate(-50%,-50%)';
      }
    }
  }

  private positionBadge() {
    const {x,y}=placeWildLabel(this.width,this.height,(1+this.headX)*this.width*.5,(1-this.headY)*this.height*.5-7,
      this.badgeWidth,this.badgeHeight,this.buttons,this.anchor);
    if(x!==this.left||y!==this.top){
      this.left=x;this.top=y;
      this.badge.style.transform='translate('+x+'px,'+y+'px) translate(-50%,-100%)';
    }
  }

  dispose() {
    this.clear();
    if(!this.resize && typeof window!=='undefined')window.removeEventListener('resize',this.resizeFallback);
    this.resize?.disconnect();
    this.changes?.disconnect();
    this.name.removeEventListener('click',this.toggleLock);
    this.quiet.removeEventListener('click',this.toggleSneaking);
    this.layer.remove();
  }
}
