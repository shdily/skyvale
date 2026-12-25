import * as THREE from 'three';

const length = 18.4;

/** Half-sections of a transom-stern hull, in metres from the ship's origin. */
function section(u: number, angle: number) {
  const stern = 1 - THREE.MathUtils.smoothstep(u, 0, 0.36);
  const beam = 2.65 * Math.sin(Math.PI * u) ** 0.76 + 1.32 * stern;
  const sheer = (u - 0.48) ** 2 * 5.8 + Math.max(0, 0.28 - u) * 3.8;
  const cosine = Math.cos(angle);
  return new THREE.Vector3((u - 0.5) * length, -0.60 + (1 - cosine) * (2.65 + sheer * 0.72),
    beam * Math.sin(angle) * (0.85 + 0.25 * cosine));
}

/** Each course runs on the same stations as the shell. Both sheer rails and
 * the cambered deck meet the hull even at its narrow bow and raised stern. */
export function createGalleonHull(compact: boolean) {
  const stations = compact ? 18 : 32;
  function loft(rows: number, vertex: (u: number, v: number) => THREE.Vector3, reverse = false) {
    const positions: number[] = [], uv: number[] = [], indices: number[] = [];
    for (let i = 0; i <= stations; i++) {
      for (let j = 0; j <= rows; j++) {
        const u = i / stations, v = j / rows;
        const p = vertex(u, v);
        positions.push(p.x, p.y, p.z);
        uv.push(u * 4, v * 2);
        if (i === stations || j === rows) continue;
        const a = i * (rows + 1) + j, b = a + rows + 1;
        if (reverse) indices.push(a, a + 1, b, a + 1, b + 1, b);
        else indices.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return geometry;
  }
  const shell = loft(12, (u, v) => section(u, (v - 0.5) * Math.PI));
  const deckRows = 6;
  const deck = loft(deckRows, (u, v) => {
    const p = section(u, Math.PI / 2);
    p.y += 0.07 * (1 - (2 * v - 1) ** 2) * Math.min(p.z, 1);
    p.z *= 2 * v - 1;
    return p;
  }, true);
  const transom = loft(1, (u, v) => {
    const p = section(0, (u - 0.5) * Math.PI);
    p.y = THREE.MathUtils.lerp(p.y, section(0, Math.PI / 2).y, v);
    return p;
  });
  // Register the transom boards with the last station. The shell UV
  // runs from the keel to the rail on each side. A plain 0..2 up the
  // transom would mirror the gilded gunwale below the waterline.
  const stern = transom.attributes.position;
  const crown = section(0, Math.PI/2).y;
  for (let i=0; i<stern.count; i++) {
    const cosine = THREE.MathUtils.clamp((crown-stern.getY(i))/(crown+.60), 0, 1);
    transom.attributes.uv.setXY(i, stern.getZ(i)*4/length, 1+2*Math.acos(cosine)/Math.PI);
  }
  // All fastenings land on the actual polygonal sheer, including on the
  // coarser hull. Sampling the analytic curve would leave gaps at the bow.
  const edgeAt = (x: number, side: number) => {
    const at = THREE.MathUtils.clamp(x / length + 0.5, 0, 1) * stations;
    const start = Math.min(Math.floor(at), stations - 1);
    const row = start * (deckRows + 1) + (side < 0 ? 0 : deckRows);
    const edge = deck.getAttribute('position');
    return new THREE.Vector3().fromBufferAttribute(edge, row)
      .lerp(new THREE.Vector3().fromBufferAttribute(edge, row + deckRows + 1), at - start);
  };

  const rails = [];
  const railHeight = 0.54;
  for (const side of [-1, 1]) {
    for (const [angle, radius, lift] of [[1.21, 0.07, 0], [Math.PI / 2, 0.105, 0], [Math.PI / 2, 0.07, railHeight]]) {
      rails.push(loft(8, (u, v) => {
        const p = section(u, angle * side);
        const round = v * Math.PI * 2;
        p.z += side * (0.025 + Math.cos(round) * radius) * Math.min(1, (1 - u) * 38);
        p.y += lift + Math.sin(round) * radius;
        return p;
      }, side < 0));
    }
  }
  return { shell, deck, transom, rails, edgeAt, railHeight };
}
