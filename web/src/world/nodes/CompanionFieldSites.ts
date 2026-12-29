import * as THREE from 'three';
import { disposeSubtree } from '@/scene3d/shared/studioKit';
import { sampleContinentHeight } from '@/world/render/macroTerrain';
import type { HeightAt } from '@/world/render/renderedGround';
import { FIELD_TRIALS, type FieldTrialDefinition, type FieldTrialRun } from '@/world/rpg/fieldTrials';
import { companionById } from '@/world/rpg/modelCompanions';
import { SEED_MELODY, WILD_HABITATS, type WildHabitat } from '@/world/rpg/wildHabitats';
import { seedChimes, rainCanopy, windDial } from './HabitatProps';
import { ModelCompanion } from './ModelCompanion';

function pigment(color: string) {
  return new THREE.MeshLambertMaterial({ color, flatShading: true });
}

function stoneCluster(positions: number[][], color: string, pointed = false): THREE.InstancedMesh {
  const geometry = pointed ? new THREE.ConeGeometry(1, 1, 5) : new THREE.IcosahedronGeometry(1, 0);
  const mesh = new THREE.InstancedMesh(geometry, pigment(color), positions.length);
  const pose = new THREE.Object3D();
  positions.forEach(([x, y, z, sx, sy, sz, tilt = 0], i) => {
    pose.position.set(x, y, z);
    pose.scale.set(sx, sy, sz);
    pose.rotation.set(0, i * 0.77, tilt);
    pose.updateMatrix();
    mesh.setMatrixAt(i, pose.matrix);
  });
  mesh.computeBoundingSphere();
  return mesh;
}

const BEACON_COLORS = { assist: '#dfa85c', guard: '#86bfa7', flight: '#a4cfe3' };
const BELL_QUIET = new THREE.Color('#966c47');
const BELL_CALL = new THREE.Color('#fff2a7').multiplyScalar(2.2);
const BELL_ANSWERED = new THREE.Color('#e7ba78');

function buildTrial(trial: FieldTrialDefinition) {
  const { x, z, endX, endZ, ability } = trial;
  const root = new THREE.Group();
  root.name = trial.id;
  const color = BEACON_COLORS[ability];
  const y = sampleContinentHeight(x, z);
  const endY = sampleContinentHeight(endX, endZ) - y;
  const dx = endX - x, dz = endZ - z;
  const length = Math.hypot(dx, dz);
  const heading = Math.atan2(dx, dz);
  root.position.set(x, y, z);
  root.rotation.y = heading;

  const marks: number[][] = [];
  for (const fraction of [0, 0.23, 0.78, 1]) {
    for (const side of [-1, 1]) {
      const sx = side * (fraction === 0 || fraction === 1 ? 1.4 : 0.7);
      const localZ = length * fraction;
      const wx = x + dx * fraction + sx * Math.cos(heading);
      const wz = z + dz * fraction - sx * Math.sin(heading);
      marks.push([sx, sampleContinentHeight(wx, wz) - y + 0.15, localZ, 0.36, 0.22, 0.58]);
    }
  }
  root.add(stoneCluster(marks, color));
  const startRing = new THREE.RingGeometry(1.24, 1.37, 28).rotateX(-Math.PI / 2);
  const rim = startRing.getAttribute('position');
  for (let i = 0; i < rim.count; i++) {
    const px = rim.getX(i), pz = rim.getZ(i);
    const wx = x + px * Math.cos(heading) + pz * Math.sin(heading);
    const wz = z - px * Math.sin(heading) + pz * Math.cos(heading);
    rim.setY(i, sampleContinentHeight(wx, wz) - y + 0.09);
  }
  root.add(new THREE.Mesh(startRing, new THREE.MeshBasicMaterial({ color })));

  const gateway = new THREE.Group();
  const midY = sampleContinentHeight(x + dx / 2, z + dz / 2) - y;
  gateway.position.set(0, midY, length * 0.5);
  if (ability === 'flight') {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(2.25, 0.15, 5, 30, Math.PI * 1.80), pigment(color));
    ring.rotation.z = -Math.PI * 0.4;
    ring.position.y = endY / 2 - midY + 5.2 + length * 0.06 + 0.9;
    gateway.add(ring);
  } else if (ability === 'guard') {
    const thorns = [];
    for (let i = -4; i <= 4; i++) {
      thorns.push([i * 0.52, 0.55, Math.sin(i) * 0.2, 0.24, 1.7 + Math.cos(i) * 0.4, 0.28, Math.sin(i + 1) * 0.43]);
    }
    gateway.add(stoneCluster(thorns, '#9b8163', true));
  } else {
    gateway.add(stoneCluster([
      [-1.10, 0.55, 0, 1.05, 0.85, 0.61], [0, 0.65, 0.12, 1.02, 1.30, 0.68],
      [1.15, 0.50, -0.15, 0.82, 0.91, 0.68], [0.32, 1.62, 0.03, 0.67, 0.54, 0.50],
    ], '#887b6b'));
  }
  root.add(gateway);
  const lantern = new THREE.Mesh(new THREE.OctahedronGeometry(0.44), new THREE.MeshBasicMaterial({ color }));
  lantern.position.set(0, endY + 1.12, length);
  root.add(lantern, stoneCluster([[0, endY + 0.20, length, 0.68, 0.36, 0.68]], '#a59475'));
  return { root, trial, gateway, lantern, endY, completed: false };
}

function buildHabitat(habitat: WildHabitat, ground: HeightAt) {
  const root = new THREE.Group();
  root.name = habitat.id;
  root.position.set(habitat.x, sampleContinentHeight(habitat.x, habitat.z), habitat.z);
  const nest: number[][] = [];
  for (let i = 0; i < 7; i++) {
    const angle = i * Math.PI * 2 / 7;
    const x = 1.55 * Math.cos(angle), z = 1.55 * Math.sin(angle);
    nest.push([x, sampleContinentHeight(habitat.x + x, habitat.z + z) - root.position.y + 0.13,
      z, 0.33, 0.22, 0.31]);
  }
  root.add(stoneCluster(nest, habitat.ability === 'flight' ? '#9da6ab' : '#948568'));
  const prop = new THREE.Group();
  let bells: THREE.InstancedMesh | undefined;
  let rain: THREE.LineSegments | undefined;
  if (habitat.ability === 'assist') {
    bells = seedChimes(prop);
  } else if (habitat.ability === 'guard') {
    prop.position.set(-.87,1.89,-.21);
    rainCanopy(prop);
    // One set of local rain strokes shows the downpour without a particle system.
    const strokes: number[] = [];
    for (let i = 0; i < 28; i++) {
      const x = -1.15 + ((i * 7) % 29) / 12, y = 0.62 + ((i * 13) % 29) / 10;
      const z = -0.7 + ((i * 5) % 13) / 11;
      strokes.push(x, y, z, x - 0.035, y - 0.20, z);
    }
    const drops = new THREE.BufferGeometry();
    drops.setAttribute('position', new THREE.Float32BufferAttribute(strokes, 3));
    rain = new THREE.LineSegments(drops, new THREE.LineBasicMaterial({ color: '#a8cdd0' }));
    root.add(rain);
  } else {
    prop.position.set(-1.39,1.63,0);
    windDial(root,prop);
  }
  const pet = new ModelCompanion();
  pet.setSpecies(companionById(habitat.petId));
  // A positive response lifts the body, while the paws and their shadow
  // still use the visible terrain beneath the jump.
  const footing = {
    lift: 0,
    sampleVisualGround: (x: number, z: number): number => ground(x, z) + footing.lift,
  };
  if (!pet.body.hover) pet.hd?.setGroundSampler(ground);
  const animal = new THREE.Group();
  animal.position.set(-0.9, -0.32, 0.35);
  animal.add(pet.group);
  root.add(animal, prop);
  return { root, habitat, pet, animal, footing, prop, bells, rain, melodyStep: -2, owned: false };
}

/** Only the local site's geometry and grounded animal need live updates. */
export class CompanionFieldSites {
  readonly group = new THREE.Group();
  private readonly trials = FIELD_TRIALS.map(buildTrial);
  private readonly habitats;
  private run: FieldTrialRun | null = null;
  private captureId: string | null = null;
  private progress = 0;
  private vaneAngle = 0;
  private practice: { lane: number; note: number; rain: number; feedback: number } | null = null;
  private gestureTime = 0;
  private umbrellaX = 0;
  private elapsed = 0;

  constructor(ground: HeightAt = sampleContinentHeight) {
    this.habitats = WILD_HABITATS.map(habitat => buildHabitat(habitat, ground));
    this.group.name = 'companion-field-sites';
    for (const site of [...this.trials, ...this.habitats]) {
      site.root.visible = false;
      this.group.add(site.root);
    }
  }

  sync(completed: Readonly<Partial<Record<string, boolean>>>, companions: Readonly<Partial<Record<string, number>>>): void {
    for (const site of this.trials) site.completed = Boolean(completed[site.trial.id]);
    for (const site of this.habitats) site.owned = Boolean(companions[site.habitat.petId]);
  }

  setCaptureProgress(id: string | null, progress: number, vaneAngle = 0): void {
    this.practice = null;
    this.gestureTime = this.umbrellaX = 0;
    this.captureId = id;
    this.progress = THREE.MathUtils.clamp(progress, 0, 1);
    this.vaneAngle = THREE.MathUtils.degToRad(vaneAngle);
  }

  respond(id:string, progress:number, angle:number, note:number, lane:number, rain:number, feedback:number) {
    this.captureId = id;
    this.vaneAngle = THREE.MathUtils.degToRad(angle);
    this.progress = progress;
    this.practice = {note,lane,rain,feedback};
    if (feedback) this.gestureTime = .48;
  }

  pickCaptureProp(raycaster: THREE.Raycaster): number | undefined {
    const site = this.habitats.find(({ habitat }) => habitat.id === this.captureId);
    if (!site?.root.visible) return;
    const hit = raycaster.intersectObject(site.bells ?? site.prop, true)[0];
    if (hit) return site.bells ? hit.instanceId : 0;
  }

  setRun(run: FieldTrialRun): void { this.run = run; }

  update(dt: number, x: number, z: number, reducedMotion: boolean): void {
    if (!reducedMotion) this.elapsed += dt;
    const beat = reducedMotion ? 0 : Math.sin(this.elapsed * 2.6);
    for (const site of this.trials) {
      const { trial, root } = site;
      const distance = (x - trial.x) ** 2 + (z - trial.z) ** 2;
      root.visible = distance < 75 ** 2;
      if (!root.visible) continue;
      const active = this.run?.id === trial.id;
      const stage = active ? this.run?.stage : null;
      const clear = active ? stage === 'crossed' || stage === 'finished' || (trial.ability === 'assist' && stage === 'armed') : site.completed;
      if (trial.ability !== 'flight') {
        const target = clear ? 0.10 : 1;
        site.gateway.scale.y = reducedMotion ? target : THREE.MathUtils.damp(site.gateway.scale.y, target, 12, dt);
      }
      site.lantern.position.y = site.endY + 1.12 + beat * 0.13;
      site.lantern.scale.setScalar((active || !site.completed) ? 1 : 0.55);
      if (!reducedMotion) site.lantern.rotation.y = this.elapsed;
    }
    this.gestureTime = Math.max(0,this.gestureTime-dt);
    for (const site of this.habitats) {
      const distance = (x - site.habitat.x) ** 2 + (z - site.habitat.z) ** 2;
      site.root.visible = distance < 58 ** 2;
      if (!site.root.visible) continue;
      const observing = this.captureId === site.habitat.id;
      const progress = observing ? this.progress : 0;
      const play = observing ? this.practice : null;
      const hop = !play || reducedMotion ? 0 : Math.sin(this.gestureTime/.48*Math.PI);
      // An approached animal stays where it can be studied; befriended ones continue to inhabit the clearing.
      site.animal.position.z = 0.35 + (observing ? progress * 0.5 : beat * (site.owned ? 0.10 : 0.24));
      site.animal.rotation.y = observing ? 0.18 : beat * 0.30;
      if (play && play.feedback < 0) site.animal.rotation.y += hop*.58;
      if (site.habitat.ability === 'flight') {
        // Leave wing clearance beside the narrow landscape control panel.
        site.animal.position.x = observing ? -1.23 : -.9;
        site.prop.rotation.y = 0;
        site.prop.rotation.z = observing ? this.vaneAngle : 0.6 + beat * 0.22;
        site.animal.position.y = -0.67 + progress * 0.65;
        site.animal.rotation.z = (1 - progress) * -0.18;
      }
      if (site.rain) {
        site.rain.visible = observing && progress < 1;
        site.rain.position.y = reducedMotion ? 0 : -(this.elapsed * 1.8 % 0.42);
        if (play) this.umbrellaX += ((play.lane-1)*.77 - this.umbrellaX) * (reducedMotion ? 1 : 1-Math.exp(-13*dt));
        const shift = play ? this.umbrellaX : 0;
        site.rain.position.x = play ? (play.rain-1)*.77 - .48 : 0;
        site.rain.scale.x = play ? .54 : 1;
        site.prop.position.x = -.87 + shift;
        site.prop.rotation.z = -shift*.16;
        site.prop.scale.set(progress > 0 || play ? 1.05 : .62,1,progress > 0 || play ? 1.05 : .62);
        site.animal.position.x = play ? -1.28+shift : -0.68 - Math.min(1, progress * 2) * .65;
        site.animal.position.y = -.97;
      }
      if (site.bells) {
        const step = play ? 10 + play.note : observing ? Math.round(progress * SEED_MELODY.length) : -1;
        if (step !== site.melodyStep) {
          site.melodyStep = step;
          for (let i = 0; i < SEED_MELODY.length; i++) {
            const order = SEED_MELODY.indexOf(i as (typeof SEED_MELODY)[number]);
            const color = order === step ? BELL_CALL : step < 0 || order < step ? BELL_ANSWERED : BELL_QUIET;
            site.bells.setColorAt(i, play ? (i === play.note ? BELL_CALL : BELL_QUIET) : color);
          }
          site.bells.instanceColor!.needsUpdate = true;
        }
        site.prop.rotation.z = beat * (0.025 + progress * 0.045);
        site.animal.position.y = -.32;
      }
      const lift = play && play.feedback > 0 ? .32 * hop : 0;
      if (site.pet.body.hover) {
        site.animal.position.y += lift;
      } else {
        // The offsets above place a hovering torso. Ground rigs are authored
        // from their feet, at the final world XZ of the current frame.
        site.animal.position.y = 0;
        site.footing.lift = lift;
      }
      site.pet.update(dt, false, reducedMotion, false, undefined, 0, site.footing);
    }
  }

  dispose(): void {
    for (const site of this.habitats) site.pet.dispose();
    disposeSubtree(this.group);
    this.group.removeFromParent();
  }
}
