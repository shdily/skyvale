import * as THREE from 'three';

type Finish = 'enamel' | 'metal' | 'glass' | 'signal' | 'stone' | 'cloth' | 'rubber';

/** Interactive diagrams use their own lamps, not the outdoor day/night cycle.
 * Local strokes move with the signal carriers and the flag. */
export function studyPaint(finish: Finish, options: THREE.MeshLambertMaterialParameters) {
  const paint = new THREE.MeshLambertMaterial(options);
  if (finish === 'glass' && paint.transparent) paint.depthWrite = false;
  paint.customProgramCacheKey = () => 'study-' + finish;
  paint.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 studyPoint;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nstudyPoint = transformed;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 studyPoint;')
      .replace('#include <opaque_fragment>', `
        vec3 view = normalize(vViewPosition);
        float facing = abs(dot(view,normal));
        float px = clamp(fwidth(facing), .004, .24);
        float edge = 1. - smoothstep(.08, .19 + px, facing);
        float wash = dot(normal,normalize(vec3(-.46,.79,.42)));
        float band = smoothstep(.20 - px, .27 + px, wash);
        float streak = dot(studyPoint,vec3(4.,39.,7.));
        float visibleStroke = 1. - smoothstep(.36,1.9,fwidth(streak));
        float stroke = visibleStroke * sin(streak + .65*sin(streak*.47));
        vec3 base = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;
        vec3 pigment = diffuseColor.rgb;
        // Cool diffuse return from the desk keeps shadow planes readable.
        base += pigment * vec3(.19,.26,.32) + vec3(.009,.017,.024);
        vec3 shade = base * vec3(.73,.84,.96) + pigment * .095;
        vec3 litFace = base * vec3(1.06,1.02,.94) + pigment * .12;
        vec3 surface = mix(shade,litFace,band);
        ${finish === 'metal' ? `
          float line = 1. - smoothstep(.035,.09+px,abs(wash-.64));
          surface = surface * (.83+.05*stroke) + pigment * (.26*line + .34*edge);
          surface += vec3(.19,.17,.12)*line;
        ` : finish === 'glass' ? `
          float bevel = pow(1.-facing,3.);
          surface = mix(surface*.74,vec3(.73,.93,1.),bevel);
          diffuseColor.a = min(1.,diffuseColor.a * (1.+1.54*bevel));
        ` : finish === 'signal' ? `
          surface = mix(surface,pigment,.24) + vec3(.10,.13,.14)*edge;
        ` : finish === 'cloth' ? `
          surface *= .94 + .07 * stroke + .05*sin(studyPoint.x*12.);
        ` : finish === 'stone' ? `
          surface *= .98 + .025 * stroke;
        ` : finish === 'rubber' ? `
          surface = base*.78 + pigment*.09;
        ` : `
          surface *= 1. + .035 * stroke;
          surface += pigment * .14 * smoothstep(.69,.74+px,wash);
        `}
        outgoingLight = surface * (1.-.22*edge) + totalEmissiveRadiance;
        #include <opaque_fragment>`);
  };
  return paint;
}
