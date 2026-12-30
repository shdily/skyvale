import { MathUtils, Vector4 } from 'three';

// A single clock and uniform drive both skinned detail levels through a fade.
// Orthographic portraits and reduced-motion mode always show the open iris.
export class HdGaze {
  readonly state = new Vector4(0, 0, 0, 1);
  private time: number;

  constructor(seed: number) {
    this.time = ((seed * .61803398875) % 1) * 2.3;
  }

  advance(dt: number, clip: string, phase: number, still: boolean) {
    const q = this.state;
    if (still) {
      q.set(0, 0, 0, 1);
      return;
    }
    const t = this.time += dt;
    const ease = MathUtils.smoothstep;
    // Quick lid closure, softer release. Two slightly different intervals
    // keep the lids independent of the gait and breathing cycles.
    const b = t % 8.47;
    const d = b < 5.1 ? b - 3.22 : b - 7.94;
    const blink = ease(d, -.078, 0) * (1 - ease(d, .016, .13));
    const hit = clip === 'hit' ? 1 - ease(Math.abs(phase - .18), .02, .25) : 0;
    const focus = clip === 'attack' || clip === 'charge' || clip === 'run';
    const shift = focus ? 0 : .5 + .5 * Math.sin(t * 1.46);
    const gain = -Math.expm1(-dt * 16);
    const look = clip === 'pet' || clip === 'interact' ? .15 : .055 * Math.sin(t * 2.04);
    q.x += (.13 * shift * Math.tanh(4 * Math.sin(t * 1.07)) - q.x) * gain;
    q.y += (look - q.y) * gain;
    q.z = Math.max(blink, hit);
  }
}

// Paint directly in the shell's tangent chart. No eye cards, material pass,
// extra texture sample or camera-facing socket. Both eyes share screen-right.
// The third coordinate rejects the hidden rear hemisphere of the sphere.
export const hdCornea = /* glsl */ `
varying vec4 vHdCornea;
uniform vec4 uHdGaze;
vec3 corneaPaint(vec3 shaded, vec3 base, float night) {
  // Uniform branch keeps unpainted actors out of the derivative path.
  if (uHdGaze.w < .5) return shaded;
  vec2 uv = vHdCornea.xy * 8.;
  float px = clamp(max(fwidth(uv.x), fwidth(uv.y)), .012, .65);
  if (abs(vHdCornea.w) < .5) return shaded;
  vec2 p = uv - uHdGaze.xy;
  float side = sign(vHdCornea.w);
  p.x += .057 * side;
  float front = smoothstep(.07,.35,vHdCornea.z);
  float dist = length(p * vec2(.84, .95));
  float edge = smoothstep(1.02-.5*px, 1.29+.5*px, dist);
  float dark = 1.-smoothstep(.56-px*.55,.61+px*.55,length(p*vec2(1.18,.87)));
  vec3 ink = vec3(.004,.011,.026);
  vec3 hue = mix(base, shaded, .62);
  // A cool limbal ring surrounds the original albedo. The lower crescent
  // catches transmitted daylight without crushing the navy pupil to black.
  float crescent = (1.-smoothstep(-.75,.19,p.y)) * (1.-edge);
  vec3 iris = hue * (.68 + .64*crescent + .29*(1.-smoothstep(.52,.82,dist)));
  iris += (.10 + .24*crescent) * base;
  iris = mix(iris, mix(ink, shaded, .24), edge);
  vec3 lens = mix(iris, ink * (.8 + .28*max(0.,-p.y)), dark);
  float glint = 1.-smoothstep(.17-px*.40,.20+px*.40,length(p-vec2(-.22,.34)));
  float pin = 1.-smoothstep(.066-px*.28,.103+px*.28,length(p-vec2(.26,-.16)));
  lens += vec3(.96,1.,1.04) * (glint + .44*pin) * (1.-.58*night) * (1.-smoothstep(.28,.68,px));
  vec3 colour = mix(shaded, lens, front);
  // The eyelid sweeps down across the cornea. Blend the rim into the fur
  // instead of shrinking the iris or dragging it through the lower lid.
  float shut = uHdGaze.z;
  float seam = -.20 + .10*uv.x*uv.x + .16*uv.x*side;
  float y = uv.y - seam;
  float aperture = (1.-shut) * (y > 0. ? 2.7 : 2.);
  float cover = smoothstep(aperture-.5*px,aperture+.5*px+.01,abs(y)+.23*shut);
  vec3 lid = mix(shaded, vec3(dot(shaded,vec3(.26,.61,.13))) * vec3(.75,1.,1.24),.68);
  lid = mix(lid,ink,.92*(1.-smoothstep(.06,.16+.5*px,abs(y))));
  return mix(colour,lid,cover*smoothstep(.03,.31,shut));
}
`;
