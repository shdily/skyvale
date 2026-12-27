import * as THREE from 'three';

// Shared by the preview and field. UVs of rigid sculptures are free to carry
// surface properties. The soft key, sky bounce and strip light cost one pass.
export const studioLight = /* glsl */ `
vec3 studioLight(vec3 dye, vec3 n, vec3 viewDir, vec3 key, vec2 surface) {
  float finish = floor(.5 - surface.x);
  float skin = float(finish == 1.);
  float silk = float(finish == 2.);
  float jewel = float(finish == 3.);
  float iris = float(finish == 4.);
  float fabric = float(finish == 5.);
  float hide = float(finish == 6.);
  float face = clamp(dot(n, viewDir), 0., 1.);
  float sun = dot(n,key);
  float light = smoothstep(-.36,.94,sun);
  float side = max(dot(n, normalize(viewDir + key)), 0.);
  float rim = pow(1. - face, 2.35);
  vec3 shade = mix(vec3(.19,.213,.303),vec3(.386,.271,.273),skin);
  vec3 bounce = mix(vec3(.14,.088,.055), vec3(.064,.119,.21), n.y*.5+.5);
  vec3 indirect = shade + bounce * (.64+.36*face);
  vec3 col = dye * (mix(indirect,vec3(1.37,1.238,1.10),light) + .057*face);
  // Broad wrapping light through the thin skin of cheeks and ears.
  col += dye * skin * vec3(.144,.053,.023) * (1.-light)*smoothstep(-.71,.5,sun);
  // The edge of a lock catches a broad warm light. A much tighter lobe on
  // glass and metal keeps the polished trim distinct from woven fabric.
  vec3 reflection = mix(vec3(1.,.83,.66),vec3(.66,.87,1.),smoothstep(.1,.9,n.y));
  float glint = mix(.022,.11,silk) * pow(side, mix(14.,36.,silk));
  glint += .069*hide*pow(side,22.);
  // Fine microfibres pick up the softbox close to the camera. Stop
  // resolving individual strands before they shimmer at walking distance.
  float fade = 1. - smoothstep(.002,.014,fwidth(surface.y));
  float weave = sin(surface.y*622.)*.037 + cos(surface.y*377.)*.019;
  float grain = fade * weave;
  float twill = fade * sin(surface.y*1971.) * cos(surface.y*143.) * .058;
  col *= 1. + grain*(fabric + silk*.73) + (fabric+hide)*twill;
  col += fabric * (dye+.036)*(.23*rim+.074*side*side);
  glint += (.32*jewel + .105*iris) * pow(side,85.);
  float band = 1. - smoothstep(.015,.23,abs(n.y-.43-.06*sin(surface.y*27.)));
  col += reflection * (glint + silk*(.052+grain*.19)*band*face);
  col += rim * (.16+.84*smoothstep(-.35,.63,n.y-.23*sun)) * (reflection*.185 + dye*.53);
  float edge = clamp(dot(n,normalize(vec3(.95,.64,-.4))),0.,1.);
  col += (vec3(1.,.8,.46)+dye)*.455*pow(edge,5.);
  return col;
}
`;

// A single shadow caster only for the portrait stage. No extra render passes in the world.
export function lightPortrait(renderer: THREE.WebGLRenderer, stage: THREE.Scene) {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.VSMShadowMap;
  const key = new THREE.DirectionalLight(0xffefd9, 1);
  key.position.set(2.9, 5.1, 3.7);
  key.target.position.set(0, 1.22, 0);
  key.castShadow = true;
  key.shadow.mapSize.set(1536, 1536);
  Object.assign(key.shadow.camera, { left:-1.4, right:1.4, bottom:-1.42, top:1.42, near:3.3, far:8.8 });
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.normalBias = .003;
  key.shadow.bias = -.00026;
  key.shadow.radius = 6;
  key.shadow.blurSamples = 8;
  stage.add(key, key.target);
  return () => key.dispose();
}

export function studioPaint(source: THREE.MeshLambertMaterial) {
  const paint = new THREE.MeshLambertMaterial({
    color: source.color, side: source.side, vertexColors: source.vertexColors,
    transparent: source.transparent, opacity: source.opacity, map: source.map,
    emissive: source.emissive, emissiveIntensity: source.emissiveIntensity,
  });
  paint.onBeforeCompile = shader => {
    const varying = 'varying vec2 vSurface;\n';
    shader.vertexShader = varying + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nvSurface=uv;');
    shader.fragmentShader = varying + studioLight + shader.fragmentShader.replace('#include <shadowmap_pars_fragment>',
      '#include <shadowmap_pars_fragment>\n#include <shadowmask_pars_fragment>').replace('#include <opaque_fragment>', `
      outgoingLight = studioLight(diffuseColor.rgb,normal,vec3(0.,0.,1.),
        normalize(vec3(.78,1.05,1.)),vSurface);
      outgoingLight *= mix(vec3(.58,.53,.57),vec3(1.),getShadowMask());
      outgoingLight += totalEmissiveRadiance;
      #include <opaque_fragment>
    `);
  };
  return paint;
}

// Use identical materials for the live preview and the baked picker portraits.
export function dressPortrait(group: THREE.Group, materials: Map<THREE.Material, THREE.MeshLambertMaterial>) {
  group.traverse(node => {
    if (!(node instanceof THREE.Mesh && node.material instanceof THREE.MeshLambertMaterial)) return;
    const source = node.material;
    let paint = materials.get(source);
    if (!paint) {
      paint = studioPaint(source);
      materials.set(source, paint);
    }
    node.material = paint;
    node.receiveShadow = node.castShadow;
  });
  const lamp = group.getObjectByName('inner-orbit')?.parent;
  if (lamp) lamp.visible = false;
}
