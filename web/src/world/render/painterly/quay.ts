// Layout in world metres. Alternate pairs of pilings carry the lanterns.
export const QUAY_POSTS = {
  first: -82.5, stride: 5.4, count: 10, lampY: 2.62, lampSpan: 1.94, axis: 10,
};

export const GATE_LAMP = {x:-134.65, y:4.87, z:QUAY_POSTS.axis};

// Each pair goes dark by half the distance to its neighbours. Evaluate
// only the closest pair, including when drawing the planar reflection.
export const QUAY_LIGHT = /* glsl */ `
vec3 quayLight(vec3 world, vec3 face) {
  if (world.x > -82.0 || world.x < -137.0 || abs(world.z-${QUAY_POSTS.axis.toFixed(1)}) > 7.5
      || world.y > 8.1) return vec3(0.0);
  float spacing = ${QUAY_POSTS.stride};
  float index = clamp(floor((${QUAY_POSTS.first}-world.x)/(2.0*spacing)),0.0,${(QUAY_POSTS.count/2-1).toFixed(1)});
  vec3 post = vec3(${QUAY_POSTS.first}-(2.0*index+1.0)*spacing, ${QUAY_POSTS.lampY}, ${QUAY_POSTS.axis.toFixed(1)});
  float sum = 0.0;
  for (int i=0;i<2;i++) {
    vec3 delta = post - world;
    delta.z += i==0 ? -${QUAY_POSTS.lampSpan} : ${QUAY_POSTS.lampSpan};
    float d = length(delta)/spacing;
    float incidence = max(dot(face,delta)/max(length(delta),0.001),0.0);
    sum += (0.12+0.88*incidence)*(1.0-smoothstep(0.64,1.0,d))/(1.0+7.0*d*d);
  }
  // The recessed gate receives little of the last lamp pair. Inside
  // the arch its own pendant illuminates the door, lintel and threshold.
  if (world.x < -130. && abs(world.z-10.)<3.5) {
    vec3 reach = vec3(${GATE_LAMP.x},${GATE_LAMP.y},${GATE_LAMP.z.toFixed(1)}) - world;
    float dist = length(reach);
    float incidence = max(dot(face,reach)/max(.001,dist),0.);
    float aperture = 1.-smoothstep(2.42,3.35,abs(reach.z));
    float range = 1.-smoothstep(3.5,5.65,dist);
    sum += 2.28 * range * aperture * (.15+.85*incidence)/(1.+.41*dist*dist);
  }
  return vec3(1.78,0.64,0.15)*sum;
}
`;
