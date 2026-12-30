import { HALLS, type Hall } from '../strongholdSites';

// Project the real window and lamp positions onto the masonry. Only a room
// containing the fragment pays for the lighting. No extra screen-space pass.
const paneColor = {
  quay: 'vec3(1.18,.52,.13)',
  orrery: 'vec3(.17,.78,1.07)',
  tempest: 'vec3(.52,.29,1.12)',
};
const n=(v:number)=>v.toFixed(4);
function lightCall(h:Hall) {
  const basis=h.east ? 'vec3(-q.z,q.y,q.x), vec3(-normal.z,normal.y,normal.x)' : 'q, normal';
  const w=h.halfW-h.wall, d=h.halfD-h.wall;
  return `
    q = world-vec3(${n(h.x)},${n(h.floor)},${n(h.z)});
    if (all(lessThanEqual(abs(q.xz),vec2(${n((h.east?d:w)+.08)},${n((h.east?w:d)+.08)})))
        && q.y>-.16 && q.y<${n(h.height+.02)}) {
      hallFill = vaultLight(${basis}, fill, direct,
        vec4(${n(w)},${n(d)},${n(h.aisles)},${n(h.door)}),
        vec4(${n(2*d/h.bays)},${n(h.table)},${n(h.height)},${n(h.bays)}),
        ${paneColor[h.id]});
    }`;
}

export const HALL_LIGHT = /* glsl */ `
vec3 vaultLight(vec3 p, vec3 face, vec3 ambient, inout float direct, vec4 plan, vec4 detail, vec3 glass) {
  float pitch=detail.x;
  float bay=clamp(floor((p.z+plan.y)/pitch),0.,detail.w-1.);
  float v=p.z+plan.y-(bay+.5)*pitch;
  float x=abs(p.x), side=p.x>=0.?1.:-1.;
  float front=max(0.,plan.y-p.z), rear=max(0.,plan.y+p.z);
  float wall=max(0.,plan.x-x);
  // Ambient occlusion at the springing, pilasters, plinths and rear wall.
  float baseDistance=length(vec2(x-plan.z,v));
  float post=1.-smoothstep(.43,1.58,baseDistance);
  float foot=1.-smoothstep(.04,1.41,p.y);
  float corner=1.-smoothstep(0.,.94,min(wall,rear));
  float ao=1.-.48*foot*max(corner,post);
  float door=(1.-smoothstep(plan.w-.26,plan.w+.72+.14*front,x))
    * (1.-smoothstep(.0,9.5,front)) * (1.-smoothstep(3.4,6.3,p.y));
  direct*=door;
  vec3 color=ambient*(vec3(.46,.51,.64)+.48*door);
  color+=vec3(.083,.104,.172)*(.4+.6*max(0.,face.y));
  // A pool of lamplight wraps around each pair of stone shafts.
  vec3 lamp=vec3(side*plan.z-p.x,2.18-p.y,.71-v);
  float lampFall=1./(1.+dot(lamp,lamp)*1.34);
  color+=vec3(1.88,.84,.25)*lampFall*(.33+.91*max(0.,dot(face,normalize(lamp+vec3(.0001)))));
  // Stained glass throws a broken band inward, interrupted by the centre bar
  // and the columns. Its width softens with distance from the jamb.
  float soft=.07+.066*wall;
  float pane=abs(v-.29*wall);
  float stripe=(1.-smoothstep(.193*pitch-soft,.193*pitch+soft,pane))
    *(.38+.62*smoothstep(.02,.08+soft,pane));
  float incidence=max(0.,face.y*.76+side*face.x*.61);
  float wash=(.16+.91*stripe)*incidence*(1.-.65*post)
    *(1.-smoothstep(0.,plan.x+.38,wall))*(1.-smoothstep(2.2,6.5,p.y));
  vec3 back=vec3(-p.x,detail.z*.49-p.y,-rear);
  float fromGlass=max(0.,dot(face,normalize(back+vec3(.0001))));
  float backFall=(1.-smoothstep(.7,8.,rear))*(1.-smoothstep(1.1,6.2,x));
  color+=glass*(wash+backFall*(.18+.55*fromGlass));
  // A low projection from the end window repeats its rosette on the
  // flagstones. The mullions stay soft and the light stops at the piers.
  vec2 rose=vec2(p.x,(rear-2.55)*.75);
  float radius=length(rose);
  float petals=abs(cos(4.*atan(rose.x,rose.y+.0001)));
  float tracery=smoothstep(.08,.21,petals) * smoothstep(.05,.15,abs(radius-1.25));
  float pool=(1.-smoothstep(1.35,2.15,radius))*(.23+.77*tracery);
  color+=glass*pool*max(0.,face.y)*foot*.81;
  vec3 relic=vec3(-p.x,2.1-p.y,detail.y-p.z);
  float falloff=1./(1.+.44*dot(relic,relic));
  color+=glass*falloff*(.27+1.46*max(0.,dot(face,normalize(relic+vec3(.0001)))));
  float shadow=1.-smoothstep(1.,2.37,length(relic.xz));
  return color*ao*(1.-shadow*foot*.59);
}

vec3 hallLight(vec3 world, vec3 normal, vec3 fill, inout float direct) {
  vec3 hallFill = fill;
  vec3 q = vec3(0.);
  ${HALLS.map(lightCall).reduceRight((next,room)=>room+' else {'+next+'\n    }')}
  return hallFill;
}
`;
