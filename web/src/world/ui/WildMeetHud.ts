import type { Camera, Vector3 } from 'three';
import type { RoamingPets } from '../render/RoamingPets';
import { expandedSpeciesById } from '../rpg/petStats';
import { RARITY_LABELS } from '../rpg/petIV';
import './WildMeet.css';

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
        this.width=entries[0].contentRect.width;
        this.height=entries[0].contentRect.height;
      });
      this.resize.observe(host);
    }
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
    this.pets.setLock();
    this.sneak(false);
  }

  update(feet:Vector3,enabled:boolean):void {
    if(!enabled||!this.width||!this.height){this.clear();return;}
    const sight=this.pets.observe(feet,this.camera);
    if(!sight){this.clear();return;}
    const {spot,individual,head,body}=sight;
    if(this.target!==spot.id||this.lastSeed!==individual.seed){
      this.target=spot.id;
      this.lastSeed=individual.seed;
      const def=expandedSpeciesById(spot.speciesId)!;
      const label=(individual.shiny?'✦ 异色 ':'')+def.name;
      this.species.textContent=label;
      this.level.textContent='Lv.'+individual.level;
      this.note.textContent=RARITY_LABELS[def.rarity]+' · '+def.element+'系 · '+spot.placeName;
      this.layer.dataset.spot=spot.id;
      this.layer.dataset.shiny=String(!!individual.shiny);
      this.layer.hidden=false;
      this.refresh();
    }
    const x=Math.round(Math.max(95,Math.min(this.width-95,(1+head.x)*this.width*.5)));
    const y=Math.round(Math.max(69,Math.min(this.height-40,(1-head.y)*this.height*.5-7)));
    if(x!==this.left||y!==this.top){
      this.left=x;this.top=y;
      this.badge.style.transform='translate('+x+'px,'+y+'px) translate(-50%,-100%)';
    }
    if(!this.reticle.hidden){
      const cx=Math.round((1+body.x)*this.width*.5),cy=Math.round((1-body.y)*this.height*.5);
      if(cx!==this.aimX||cy!==this.aimY){
        this.aimX=cx;this.aimY=cy;
        this.reticle.style.transform='translate('+cx+'px,'+cy+'px) translate(-50%,-50%)';
      }
    }
  }

  dispose() {
    this.clear();
    this.resize?.disconnect();
    this.name.removeEventListener('click',this.toggleLock);
    this.quiet.removeEventListener('click',this.toggleSneaking);
    this.layer.remove();
  }
}
