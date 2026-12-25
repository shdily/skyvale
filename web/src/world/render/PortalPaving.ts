import * as THREE from 'three';

// Both the walk surface and the visible profile use the same 24-sided steps.
// Their shallow bevels fit the normal walking grade, even at high frame rates.
const SIDES = 24;
const HALF_FACE = Math.PI / SIDES;
const TIERS = [
  { outer: 6.02, inner: 5.78, bottom: -.04, top: .19 },
  { outer: 5.52, inner: 5.31, bottom: .19, top: .39 },
  { outer: 5.01, inner: 4.80, bottom: .39, top: .59 },
];

export const DAIS_HEIGHT = TIERS[TIERS.length - 1].top;

export function buildTideDais(root: THREE.Group, stone: THREE.Material, dial: THREE.Material) {
  TIERS.forEach(({ outer, inner, bottom, top }, i) => {
    const geometry = new THREE.CylinderGeometry(inner, outer, top - bottom, SIDES);
    const tread = new THREE.Mesh(geometry, top === DAIS_HEIGHT ? dial : stone);
    tread.position.y = (top + bottom) * .5;
    tread.name = 'portal-floor-dais-' + i;
    tread.receiveShadow = true;
    root.add(tread);
  });
}

function tideHeight(x: number, z: number) {
  const angle = THREE.MathUtils.euclideanModulo(Math.atan2(x, z), 2 * HALF_FACE) - HALF_FACE;
  const r = Math.hypot(x, z) * Math.cos(angle) / Math.cos(HALF_FACE);
  for (const tier of TIERS) {
    if (r > tier.outer) return tier.bottom;
    if (r > tier.inner) return THREE.MathUtils.lerp(tier.bottom, tier.top,
      (tier.outer - r) / (tier.outer - tier.inner));
  }
  return DAIS_HEIGHT;
}


// Mirror Falls slopes across the arch. Extend the retaining stone below the
// downhill bank, keeping the canyon height field and water meshes intact.
const BANK = { halfX: 4, halfZ: 1.43, z: .18, height: 1.06, slope: 1.18, run: 7 };
export function buildFallsLanding(root: THREE.Group, stone: THREE.Material, bronze: THREE.Material) {
  const { halfX, halfZ, z, height, slope, run } = BANK;
  const drop = run * slope;
  const geometry = new THREE.BoxGeometry(halfX * 2, drop, halfZ * 2);
  const points = geometry.attributes.position;
  for (let i = 0; i < points.count; i++) {
    if (points.getY(i) > 0) continue;
    points.setX(i, Math.sign(points.getX(i)) * (halfX + run));
    points.setZ(i, Math.sign(points.getZ(i)) * (halfZ + run));
  }
  geometry.computeVertexNormals();
  const bank = new THREE.Mesh(geometry, stone);
  bank.position.set(0, height - drop / 2, z);
  bank.name = 'portal-floor-bank';
  bank.receiveShadow = true;
  const deck = new THREE.Group();
  deck.position.y = height;
  root.add(bank, deck);

  // Fit the wet band between the jambs. The original circular plane extended
  // past the paving into open air on the downhill side.
  const pool = new THREE.Mesh(
    new THREE.PlaneGeometry(4.18, .86),
    new THREE.MeshBasicMaterial({ color: '#34b8bb', transparent: true, opacity: .38, depthWrite: false }),
  );
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(0, .012, -.2);
  deck.add(pool);
  for (const side of [-1, 1]) {
    const lip = new THREE.Mesh(new THREE.BoxGeometry(4.24, .034, .068), bronze);
    lip.position.set(0, .01, -.2 + side * .43);
    deck.add(lip);
  }
  return deck;
}

type Slab = {
  x: number; z: number; halfW: number; halfD: number; cos: number; sin: number; y: number;
};

export class PortalPaving {
  readonly clearings: { x: number; z: number; radius: number }[] = [];
  private readonly slabs: Slab[] = [];
  private dais?: { x: number; z: number; y: number; yaw: number };

  private bank?: { x: number; z: number; y: number; cos: number; sin: number };

  registerBank(root: THREE.Group) {
    const { x, y, z } = root.position;
    this.bank = { x, y, z, cos: Math.cos(root.rotation.y), sin: Math.sin(root.rotation.y) };
    for (const at of [-3, -1, 1, 3]) {
      const p = root.localToWorld(new THREE.Vector3(at, 0, BANK.z));
      this.clearings.push({ x: p.x, z: p.z, radius: 1.78 });
    }
  }

  registerDais(root: THREE.Group) {
    const { x, y, z } = root.position;
    this.dais = { x, y, z, yaw: root.rotation.y };
    this.clearings.push({ x, z, radius: TIERS[0].outer });
  }

  registerSlab(root: THREE.Group, slab: THREE.Mesh<THREE.BoxGeometry>) {
    const { x, y, z } = root.localToWorld(slab.position.clone());
    const { width, depth, height } = slab.geometry.parameters;
    const yaw = root.rotation.y + slab.rotation.y;
    this.clearings.push({ x, z, radius: Math.hypot(width, depth) / 2 });
    this.slabs.push({ x, z, halfW: width / 2, halfD: depth / 2, cos: Math.cos(yaw), sin: Math.sin(yaw), y: y + height / 2 });
  }

  standingHeight(x: number, z: number, ground: number) {
    const bank = this.bank;
    if (bank && Math.abs(x - bank.x) < 15 && Math.abs(z - bank.z) < 15) {
      const dx = x - bank.x, dz = z - bank.z;
      const u = Math.abs(dx * bank.cos - dz * bank.sin) - BANK.halfX;
      const v = Math.abs(dx * bank.sin + dz * bank.cos - BANK.z) - BANK.halfZ;
      const run = Math.max(0, u, v);
      if (run <= BANK.run) ground = Math.max(ground, bank.y + BANK.height - run * BANK.slope);
    }
    const dais = this.dais;
    if (dais && Math.abs(x - dais.x) < 6.1 && Math.abs(z - dais.z) < 6.1) {
      const dx = x - dais.x, dz = z - dais.z;
      const c = Math.cos(dais.yaw), s = Math.sin(dais.yaw);
      ground = Math.max(ground, dais.y + tideHeight(dx * c - dz * s, dx * s + dz * c));
    }
    for (const slab of this.slabs) {
      const dx = x - slab.x, dz = z - slab.z;
      if (Math.abs(dx) > 2 || Math.abs(dz) > 2) continue;
      const ex = Math.abs(slab.cos * dx - slab.sin * dz) - slab.halfW;
      const ez = Math.abs(slab.sin * dx + slab.cos * dz) - slab.halfD;
      // Let the leading foot climb before the centre of the rig crosses the lip.
      const edge = Math.max(0, ex, ez);
      if (edge <= .18) ground = Math.max(ground, slab.y - edge);
    }
    return ground;
  }
}
