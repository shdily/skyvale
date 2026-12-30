type PrintJob = {
  expose?: (canvas:HTMLCanvasElement) => void;
  cancel: () => void;
};

// The deadline covers both waiting for the next render and a stalled PNG encoder.
function print(signal:AbortSignal, queue:(job:Required<PrintJob>)=>void):Promise<Blob> {
  return new Promise((resolve,reject)=>{
    let finished=false;
    function finish(blob:Blob|null) {
      if (finished) return;
      finished=true;
      window.clearTimeout(timer);
      signal.removeEventListener('abort',cancel);
      if (blob?.size && blob.type==='image/png') resolve(blob);
      else reject(new Error('Photo unavailable'));
    }
    const cancel=()=>finish(null);
    const timer=window.setTimeout(cancel,6000);
    if (signal.aborted) return cancel();
    signal.addEventListener('abort',cancel);
    try {
      queue({cancel,expose(canvas) {
        if (finished || !canvas.width || !canvas.height) return cancel();
        try { canvas.toBlob(finish,'image/png'); }
        catch { cancel(); }
      }});
    } catch { cancel(); }
  });
}

export class PinkSnapshot {
  private job?:PrintJob;
  private disposed=false;

  take(signal:AbortSignal):Promise<Blob> {
    if (signal.aborted || this.job || this.disposed) return Promise.reject(new Error('Camera unavailable'));
    return print(signal,job=>{this.job=job;}).finally(()=>{this.job=undefined;});
  }

  // Call synchronously after the final draw. toBlob snapshots the drawing buffer
  // before presentation, even though PNG encoding and delivery are asynchronous.
  afterFrame(canvas:HTMLCanvasElement) {
    const job=this.job;
    if (!job?.expose) return;
    const expose=job.expose;
    job.expose=undefined;
    expose(canvas);
  }

  dispose() {
    this.disposed=true;
    this.job?.cancel();
  }
}

// Add a mat outside the native pixels. The original file stays available, even
// when a device cannot allocate a second canvas large enough for the border.
export function framePhoto(image:HTMLImageElement, name:string, year:number, signal:AbortSignal) {
  return print(signal,job=>{
    const w=image.naturalWidth,h=image.naturalHeight;
    if (!w || !h) return job.cancel();
    const paper=document.createElement('canvas');
    try {
      const edge=Math.max(4,Math.round(Math.min(w,h)*.047));
      const width=paper.width=w+edge*2;
      const height=paper.height=h+edge*3;
      const ctx=paper.getContext('2d');
      if (!ctx) return job.cancel();
      const plum=ctx.createLinearGradient(0,0,width,height);
      plum.addColorStop(0,'#531934');
      plum.addColorStop(.48,'#a83753');
      plum.addColorStop(1,'#41132a');
      ctx.fillStyle=plum;
      ctx.fillRect(0,0,width,height);
      const gold=ctx.createLinearGradient(0,0,width,0);
      ['#db9246','#fff6bc','#e1a253','#ffefad','#c78038','#fff6cd','#e7aa5c']
        .forEach((tone,i)=>gold.addColorStop(i/6,tone));
      ctx.strokeStyle=gold;
      ctx.fillStyle=gold;
      ctx.lineWidth=Math.max(1,edge*.05);
      ctx.strokeRect(.24*edge,.24*edge,width-.48*edge,height-.48*edge);
      ctx.fillRect(.9*edge,.9*edge,w+.2*edge,h+.2*edge);
      ctx.drawImage(image,edge,edge,w,h);

      // Scale the engraved rosettes and paired laurel leaves with the short edge.
      const ornament=(x:number,y:number,dx:number,dy:number)=>{
        ctx.save();
        ctx.translate(x,y);
        ctx.scale(edge*dx,edge*dy);
        ctx.fillStyle='#fcd786';
        for (let axis=0;axis<2;axis++) {
          for (let i=0;i<3;i++) {
            ctx.beginPath();
            ctx.ellipse(.55+i*.34,0,.19-i*.023,.07,.48*(i%2?1:-1),0,Math.PI*2);
            ctx.fill();
          }
          ctx.rotate(Math.PI/2);
        }
        ctx.fillStyle='#ffcd77';
        for (let i=0;i<6;i++) {
          ctx.rotate(Math.PI/3);
          ctx.beginPath();
          ctx.ellipse(.23,0,.18,.105,0,0,Math.PI*2);
          ctx.fill();
        }
        ctx.fillStyle='#fff9d1';
        ctx.beginPath();
        ctx.arc(0,0,.14,0,2*Math.PI);
        ctx.fill();
        ctx.restore();
      };
      for (const side of [1,-1]) {
        const x=side>0 ? .55*edge : width-.55*edge;
        ornament(x,.55*edge,side,1);
        ornament(x,height-.55*edge,side,-1);
      }
      const baseline=height-edge;
      ctx.font='600 '+edge*.7+'px "Songti SC","Noto Serif SC",SimSun,serif';
      ctx.textAlign='center';
      ctx.textBaseline='middle';
      const title=year+'  ·  '+name;
      const gap=Math.min(width*.31,ctx.measureText(title).width*.5)+edge*.55;
      ctx.fillText(title,width/2,baseline,width*.62);
      for (const side of [1,-1]) {
        ctx.fillRect(width/2+side*gap,baseline,side*(width/2-gap-edge*2),ctx.lineWidth);
        ctx.beginPath();
        ctx.arc(width/2+side*gap,baseline,.1*edge,0,2*Math.PI);
        ctx.fill();
      }
      job.expose(paper);
    } finally {
      // The encoder owns a copy as soon as toBlob returns.
      paper.width=paper.height=0;
    }
  });
}
