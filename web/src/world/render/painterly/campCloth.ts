import * as THREE from 'three';
import { painterlyAir } from './air';
import { shadowed } from './paint';

// Keep the pennants in the awning batch. Their second UV interval stays
// attached to the fabric as the lower hem curls in the meadow wind.
export function campPennant() {
  const panel = new THREE.PlaneGeometry(1.10, 1.85, 12, 8);
  const { position, uv } = panel.attributes;
  for (let i = 0; i < position.count; i++) {
    const u = uv.getX(i), v = uv.getY(i);
    const fold = Math.sin(14 * u + v * .74);
    position.setY(i, position.getY(i) - (1-v) * (.34 - .68 * Math.abs(u-.5)));
    position.setZ(i, (.035 + .04 * (1-v)) * fold);
    uv.setX(i, u + 2);
  }
  panel.computeVertexNormals();
  return panel;
}

export function campCloth(dye: string) {
  const varyings = 'varying vec2 vFabric; varying vec3 vWorld;';
  const cloth = shadowed(painterlyAir(), {
    key: 'camp-cloth', side: THREE.DoubleSide,
    vertexPars: varyings,
    vertex: /* glsl */ `
      vec3 transformed = position;
      vFabric = uv;
      if (uv.x > 1.5) {
        float drop = 1. - uv.y;
        float wave = sin(2.45*uNow + 1.68*position.x - 4.3*drop);
        transformed.xz += drop*drop*uWind.z*(.14+.105*wave)*uWind.xy;
        transformed.z += drop*(.07+.044*wave)*sin(11.*uv.x + wave);
      }
      vWorld = (modelMatrix * vec4(transformed, 1.)).xyz;`,
    fragmentPars: varyings,
    fragment: /* glsl */ `
      vec3 face = normalize(cross(dFdx(vWorld),dFdy(vWorld)));
      float px = clamp(.62*length(fwidth(vFabric)),.001,.16);
      vec3 gold = vec3(.99,.64,.225);
      vec3 base = diffuseColor.rgb;
      float thread;
      if (vFabric.x > 1.5) {
        vec2 p = vec2(vFabric.x-2.5, vFabric.y);
        float x = abs(p.x), y = abs(p.y-.548)*1.78;
        float hem = min(.5-x,1.72*min(p.y,1.-p.y));
        float piping = min(abs(hem-.047)-.015,abs(hem-.092)-.006);
        float star = max(x,.79*y) + 2.24*min(x,.79*y);
        float orbit = abs(length(vec2(x,y))-.268)-.015;
        float petal = abs(star-.343)-.046;
        float jewel = x + .62*y;
        float bead = x + abs(p.y-.219)*1.2 - .074;
        float line = min(min(piping,bead),min(orbit,petal));
        thread = 1.-smoothstep(-px,px,min(line,abs(jewel-.114)-.019));
        base *= (.85+.57*p.y) * (1.+.17*cos(14.*p.x+.74*p.y));
        base = mix(base,vec3(.055,.53,.58),1.-smoothstep(.085-px,.085+px,jewel));
      } else {
        float repeatX = abs(fract(vFabric.x*9.)-.5);
        float border = abs(vFabric.y-.095);
        thread = 1.-smoothstep(.019-px,.019+px,border);
        base *= .74 + .60*smoothstep(.11,.29,repeatX);
      }
      float sun = sunReach();
      // Light passes through the dyed linen. Backlit gilding stays warm.
      float beam = (.27+.73*abs(dot(face,uSun))) * sun;
      vec3 pigment = mix(base,gold,thread);
      vec3 col = lit(pigment,beam,.84) + pigment*lamps(vWorld);
      col += gold*thread*cloudSun()*.14;
      gl_FragColor = vec4(air(col,vWorld),1.);`,
  });
  cloth.color.set(dye);
  return cloth;
}
