import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { relicPaint } from './painterly/relic';

type Face = 'cavern' | 'waterfall' | 'illusion' | 'ruins';

/** A hanging ward attaches to each jamb, independently of the revolving
 * hours and the veil. Dimensions are local to the arch above the paving. */
export function portalSeal(face: Face, jewel: THREE.Material) {
  const [reach, y, rays] = ({
    cavern: [3.11,3.45,8],
    waterfall: [3.01,3.22,5],
    illusion: [3.21,3.60,6],
    ruins: [3.51,4.45,12],
  } as const)[face];
  const seal = new THREE.Group();
  seal.name = 'portal-seal';
  seal.position.set(0,y,.42);
  const bronze = relicPaint('bronze','#d29446','#94551d',.28);
  const inlay = relicPaint('enamel','#14425a','#0c373d',.24);
  const ivory = relicPaint('bronze','#fff0b5','#ffba42',.52);
  const buckets = new Map<THREE.Material,THREE.BufferGeometry[]>();

  function add(mat: THREE.Material, g: THREE.BufferGeometry, x=0, h=0, z=0) {
    g.translate(x,h,z);
    const parts = buckets.get(mat) ?? [];
    parts.push(g.index ? g.toNonIndexed() : g);
    if (g.index) g.dispose();
    buckets.set(mat,parts);
  }
  function ring(r:number, wire:number, z:number, mat=bronze) {
    add(mat,new THREE.TorusGeometry(r,wire,6,40),0,0,z);
  }
  function plate(r:number, depth:number, z:number, mat:THREE.Material) {
    add(mat,new THREE.CylinderGeometry(r,r,depth,32).rotateX(Math.PI/2),0,0,z);
  }
  // Two shallow catenaries. Keep the anchor heads proud of the masonry
  // and alternate the plane of the oval links through both eyes.
  for (const side of [-1,1]) {
    add(bronze,new THREE.CylinderGeometry(.16,.23,.51,8).rotateX(Math.PI/2),side*reach,.39,-.18);
    add(jewel,new THREE.OctahedronGeometry(.113),side*reach,.39,.119);
    const count = Math.round((reach-.82)/.205);
    for (let i=0; i<count; i++) {
      const t = (i+.5)/count;
      const x = .82+(reach-.82)*t;
      const h = .39*t-.53*t*(1-t);
      const tilt = Math.atan2(side*(1.06*t-.14),reach-.82);
      const link = new THREE.TorusGeometry(.098,.023,5,12)
        .scale(1.35,.79,1).rotateX(i%2 ? 1.03 : -.34).rotateZ(tilt);
      add(bronze,link,side*x,h,0);
    }
    add(bronze,new THREE.TorusGeometry(.11,.033,6,16),side*.82,0,0);
  }
  plate(.802,.138,0,bronze);
  plate(.751,.074,.081,inlay);
  ring(.785,.048,.075);
  ring(.688,.014,.126,ivory);
  for(let i=0; i<rays; i++) {
    const a = 2*Math.PI*i/rays;
    const s = Math.sin(a), c = Math.cos(a);
    const crown = i===0;
    add(bronze,new THREE.OctahedronGeometry(1).scale(.095,crown ? .206 : .116,.055).rotateZ(-a),
      .781*s,.781*c,.116);
    add(jewel,new THREE.OctahedronGeometry(crown ? .069 : .047),.792*s,.792*c,.169);
  }

  // A closed bow, a chamfered case, and a contrasting inset keyway.
  add(ivory,new THREE.TorusGeometry(.228,.063,8,24,Math.PI),0,.187,.177);
  for(const side of [-1,1]) add(ivory,new THREE.CylinderGeometry(.063,.063,.16,8),side*.228,.124,.177);
  const box = new THREE.Shape();
  box.moveTo(-.34,.075);
  box.lineTo(.34,.075);
  box.lineTo(.34,-.28);
  box.lineTo(0,-.465);
  box.lineTo(-.34,-.28);
  box.closePath();
  add(ivory,new THREE.ExtrudeGeometry(box,{depth:.087,bevelSegments:1,bevelSize:.024,bevelThickness:.02}),0,0,.148);
  add(inlay,new THREE.CircleGeometry(.092,20),0,-.109,.257);
  add(inlay,new THREE.CylinderGeometry(.038,.073,.157,8).scale(1,1,.055),0,-.239,.26);

  for(const [material, parts] of buckets) {
    const mesh = new THREE.Mesh(mergeGeometries(parts),material);
    mesh.receiveShadow = true;
    seal.add(mesh);
    for(const part of parts) part.dispose();
  }
  return seal;
}
