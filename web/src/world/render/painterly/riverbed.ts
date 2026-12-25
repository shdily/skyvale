import * as THREE from 'three';

// Periodic gravel cells supply pigment and occlusion to the existing water
// shaders. Both samples share the same stone boundaries, including the seam
// across the tile. No change to pool depth, flow, foam or shore geometry.
function gravelMaps() {
  const size = 256, cells = 17;
  const color = new Uint8Array(size * size * 4);
  const relief = new Uint8Array(color.length);
  const random = (x: number, z: number, seed: number) => {
    let h = (x + cells) % cells + cells * ((z + cells) % cells) + seed * 311;
    h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
    h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const palette = [[122,114,99], [115,121,122], [138,128,109], [103,101,97], [151,139,113]];
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const x = i * cells / size, z = j * cells / size;
    let nearest = Infinity, next = Infinity, dx = 0, dz = 0, tint = 0;
    for (let v = Math.floor(z)-1; v <= Math.floor(z)+1; v++) {
      for (let u = Math.floor(x)-1; u <= Math.floor(x)+1; u++) {
        const a = x-u-0.15-0.7*random(u,v,1);
        const b = z-v-0.15-0.7*random(u,v,2);
        const distance = a*a+b*b;
        if (distance < nearest) {
          next = nearest;
          nearest = distance;
          dx = a;
          dz = b;
          tint = random(u,v,3);
        } else next = Math.min(next,distance);
      }
    }
    const k = (j*size+i)*4;
    const stone = THREE.MathUtils.smoothstep(Math.sqrt(next)-Math.sqrt(nearest),0.01,0.21);
    const grain = random(i%cells,j%cells,4)-0.5;
    const pigment = palette[Math.floor(tint*palette.length)];
    const light = (0.68+0.32*stone)*(1-0.13*dx-0.18*dz)+grain*0.07;
    for (let c=0;c<3;c++) color[k+c] = pigment[c]*light;
    color[k+3] = 255;
    relief[k] = 128+dx*64;
    relief[k+1] = 128+dz*64;
    relief[k+2] = 176+grain*36;
    relief[k+3] = 154+stone*101;
  }
  return [color,relief].map(bytes => {
    const texture = new THREE.DataTexture(bytes,size,size);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.anisotropy = 8;
    texture.needsUpdate = true;
    return texture;
  });
}

export class PaintedRiverbed {
  readonly color: THREE.DataTexture;
  readonly relief: THREE.DataTexture;
  readonly ready = { value: 1 };
  constructor() {
    [this.color,this.relief] = gravelMaps();
    this.color.colorSpace = THREE.SRGBColorSpace;
  }
  dispose() {
    this.color.dispose();
    this.relief.dispose();
  }
}
