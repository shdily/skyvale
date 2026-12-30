const plates = new Map<string,{image:HTMLImageElement; pixels:number}>();
export function fieldBrush(key:string) {
  return plates.get(key);
}
export function releaseAtlasBrushes() {
  for(const {image} of plates.values()) URL.revokeObjectURL(image.src);
  plates.clear();
}

// Snapshot only static artwork and washes. The labels, hit areas, selected
// state and geometry stay responsive, independent of artwork preparation.
export async function prepareAtlasBrushes(source: SVGSVGElement, signal: AbortSignal) {
  const scale = window.devicePixelRatio || 1;
  if (signal.aborted || scale>4 || !HTMLCanvasElement.prototype.toBlob) return;
  // A seal fits in 56 CSS pixels. Only the playtest wardrobe displays
  // larger emblems, up to 74% of a 112px portrait.
  let pixels = Math.ceil(Math.max(128,56*scale));
  const canvas = document.createElement('canvas');
  canvas.width=canvas.height=pixels;
  const ctx = canvas.getContext('2d',{willReadFrequently:true});
  if (!ctx) return;
  const serializer = new XMLSerializer();
  const defs = serializer.serializeToString(source.querySelector('defs')!);
  try {
    const publishPlate = async (kind:string) => {
      const plate = await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/png'));
      if (!plate || signal.aborted) return;
      const ready = new Image();
      const bitmap = URL.createObjectURL(plate);
      let retained=false;
      try {
        ready.src=bitmap;
        await ready.decode();
        if (signal.aborted) return;
        plates.set(kind,{image:ready,pixels});
        retained=true;
      } finally { if(!retained) URL.revokeObjectURL(bitmap); }
    };
    // A single normalized ellipse stretches to each label's farthest side.
    // Fade to the last ink at zero alpha, avoiding dark Canvas fringes.
    const washes = [
      ['label', .16, '#fffeecda', .65, '#fffbe6a1'],
      ['highlight', .18, '#ffe1a0', .62, '#fff4c8cf'],
    ] as const;
    for (const [kind,inner,center,outer,edge] of washes) {
      if (signal.aborted) return;
      ctx.clearRect(0,0,pixels,pixels);
      const r = pixels/2;
      const wash = ctx.createRadialGradient(r,r,0,r,r,r);
      wash.addColorStop(inner,center);
      wash.addColorStop(outer,edge);
      wash.addColorStop(1,edge.slice(0,7)+'00');
      ctx.fillStyle=wash;
      ctx.fillRect(0,0,pixels,pixels);
      await publishPlate(kind);
    }
    if (source.querySelector('[data-rim^="desk-"]')) {
      // The same soft light is tinted by each card's live colour. One
      // transparent brush per shape avoids a gradient shader per portrait.
      const shine = [
        ['crest',.35,.18,.65,'#fff6ccaf','#fff6cc00'],
        ['portrait',.4,.25,1,'#fffeec','#fff7dc00'],
      ] as const;
      for (const [kind,x,y,stop,light,edge] of shine) {
        if(signal.aborted)return;
        ctx.clearRect(0,0,pixels,pixels);
        const radius=pixels*stop*Math.hypot(1-x,1-y);
        const glow=ctx.createRadialGradient(x*pixels,y*pixels,0,x*pixels,y*pixels,radius);
        glow.addColorStop(0,light);
        if (kind==='portrait') glow.addColorStop(.55,'#fff7dc96');
        glow.addColorStop(1,edge);
        ctx.fillStyle=glow;
        ctx.fillRect(0,0,pixels,pixels);
        await publishPlate(kind);
      }
    }
    for (const sample of source.querySelectorAll<SVGGElement>('g[data-rim]')) {
      if (signal.aborted) return;
      const kind = sample.dataset.rim!;
      const desk = kind.startsWith('desk-');
      const target = Math.ceil(Math.max(128,(desk?84:56)*scale));
      if (pixels!==target) canvas.width=canvas.height=pixels=target;
      const xml = '<svg xmlns="http://www.w3.org/2000/svg" width="'+pixels+'" height="'+pixels+'" viewBox="0 0 64 64">'+
        defs+serializer.serializeToString(sample)+'</svg>';
      const vector = new Image();
      const url = URL.createObjectURL(new Blob([xml],{type:'image/svg+xml'}));
      try {
        vector.src=url;
        await vector.decode();
        if (signal.aborted) return;
        ctx.clearRect(0,0,pixels,pixels);
        ctx.drawImage(vector,0,0);
        // Engines that omit referenced gradients can silently draw a
        // transparent image. In that case keep the live SVG for this rim.
        if (desk) {
          // Hollow symbols may have a transparent centre. Check a strip
          // through the art for at least one opaque coloured pixel.
          const band=ctx.getImageData(0,pixels>>1,pixels,1).data;
          let found=false;
          for(let i=0;i<band.length;i+=4) {
            if(band[i+3]===255 && (band[i]|band[i+1]|band[i+2])) { found=true;break; }
          }
          if(!found)continue;
        } else {
          const center=ctx.getImageData(pixels>>1,pixels>>1,1,1).data;
          if (center[3]!==255 || !(center[0]|center[1]|center[2])) continue;
        }
      } finally { URL.revokeObjectURL(url); }
      await publishPlate(kind);
    }
  } finally { canvas.width=canvas.height=0; }
}
