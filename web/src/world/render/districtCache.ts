import { districtPacketSteps, type DistrictKind, type DistrictPacket } from './districtPacket';
import { STREAM_BUDGET_MS } from '../../scene3d/manager/FrameStream';

// A returning flyer covers the extra 65 m in 2.62 s. Only the producer
// runs this early. The 65 m assembly and 70 m eviction boundaries stay put.
const REQUEST_AHEAD=130;
export const DISTRICT_TIMEOUT_MS=8000;

/**
 * CPU-only data for one district. Never hold on to an evicted mesh, its
 * material, or renderer resources. A live request owns one transferable
 * packet up to first use. Replays are weak so a low-memory browser may
 * reclaim the entire source, including during the player's first visit.
 */
export class DistrictCache {
  private remembered?: WeakRef<DistrictPacket>;
  private ready?: DistrictPacket;
  private worker?: Worker;
  private expires=0;
  private attempted=false;
  private previous=Infinity;
  private returning=false;
  private producer?: Generator<void,void>;
  private prepared=false;

  constructor(private readonly kind:DistrictKind) {}

  /** The same producer as the worker, for hosts without a worker or stream. */
  private *produce(compact:boolean,packed:boolean) {
    const {packet}=yield* districtPacketSteps(this.kind,compact,packed);
    this.ready=packet;
  }
  prepare(compact:boolean,packed:boolean) {
    if(!this.prepared) {
      this.producer??=this.produce(compact,packed);
      if(!this.producer.next().done) return false;
      this.producer=undefined;
      this.prepared=true;
    }
    return true;
  }

  remember(packet:DistrictPacket) {
    if(typeof WeakRef!=='undefined') this.remembered=new WeakRef(packet);
  }
  private stop() {
    this.worker?.terminate();
    this.worker=undefined;
  }
  private request(compact:boolean,packed:boolean) {
    this.attempted=true;
    if(typeof Worker==='undefined') return;
    try {
      const worker=new Worker(new URL('./district.worker.ts',import.meta.url),{type:'module'});
      this.worker=worker;
      this.expires=performance.now()+DISTRICT_TIMEOUT_MS;
      worker.onmessage=({data}:MessageEvent<DistrictPacket>)=>{
        if(worker!==this.worker)return;
        if(data.kind===this.kind)this.ready=data;
        this.stop();
      };
      worker.onerror=event=>{
        event.preventDefault();
        if(worker===this.worker)this.stop();
      };
      worker.onmessageerror=()=>{if(worker===this.worker)this.stop();};
      worker.postMessage({kind:this.kind,compact,packed});
    } catch { this.stop(); }
  }

  evicted(margin:number) {
    this.returning=true;
    this.previous=margin;
    this.attempted=false;
    this.prepared=false;
  }

  /** No background request on departure, on a warp, or while the previous
   * source is still usable. Cancel abandoned work before releasing a page. */
  approach(margin:number,compact:boolean,packed:boolean) {
    if(!this.returning)return false;
    const closing=margin<this.previous;
    const leaving=margin>this.previous;
    this.previous=margin;
    if(this.worker && performance.now()>=this.expires)this.stop();
    if(margin>REQUEST_AHEAD || (leaving && margin>70)) {
      this.stop();
      this.producer?.return();
      this.producer=undefined;
      this.prepared=false;
      this.ready=undefined;
      this.attempted=false;
    } else if(margin>0 && !this.ready && !this.remembered?.deref()) {
      if(closing && !this.attempted)this.request(compact,packed);
      if(this.attempted && !this.worker) {
        // No worker, a refused worker, or a timeout after memory pressure.
        // Use the full return lead. Charge the producer INSTEAD of the
        // consumer this tick, even if the final data just became available.
        const deadline=performance.now()+STREAM_BUDGET_MS;
        while(!this.prepare(compact,packed) && performance.now()<deadline) { /* bounded slice */ }
        return true;
      }
    }
    return false;
  }
  get waiting() { return !!this.worker; }

  take() {
    // Teleports have no lead time and must never wait for asynchronous work.
    this.stop();
    if(this.producer) {
      while(!this.producer.next().done) { /* resume the unfinished local build */ }
      this.producer=undefined;
      this.prepared=true;
    }
    const packet=this.ready ?? this.remembered?.deref();
    this.ready=undefined;
    if(packet)this.remember(packet);
    return packet;
  }

  dispose() {
    this.stop();
    this.producer?.return();
    this.producer=undefined;
    this.ready=undefined;
    this.remembered=undefined;
  }
}
