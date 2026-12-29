// CPU reference for the linear display transform in lightKernels.ts.
// The range limits are measured about Rec.709 luminance, never per channel.
export function displayPigment([r,g,b], amount=1) {
  const smooth=(a,b,x)=>{
    const t=Math.min(1,Math.max(0,(x-a)/(b-a)));
    return t*t*(3-2*t);
  };
  const l=.2126*r+.7152*g+.0722*b, lo=Math.min(r,g,b), hi=Math.max(r,g,b);
  const room=Math.min(lo/(l-lo+.00001),(1-hi)/(hi-l+.00001));
  const restore=Math.min(.34,.96*room);
  const chroma=hi-lo;
  const body=smooth(.006,.087,l)*(1-smooth(.61,.986,l));
  const pigment=smooth(.008,.056,chroma)*body;
  const warm=smooth(.014,.095,r-b)*(1-smooth(.047,.155,Math.abs(g-b-.43*(r-b))));
  const weak=1-smooth(.28,.94,chroma/(hi+.0001));
  const gain=amount*pigment*(.13+.58*weak)*(1-.74*warm);
  const extra=Math.min(gain,Math.max(0,.96*room-restore));
  const peak=hi+(hi-l)*(restore+extra);
  const lift=Math.min(.094*amount*pigment*(1-.7*warm),Math.max(0,(.991-peak)/(peak+.001)));
  return [r,g,b].map((c,i)=>Math.min(1,Math.max(0,
    (c+(c-l)*(restore+extra))*(1+lift)+[.001,.002,.004][i]*(1-smooth(0,.22,l)))));
}
