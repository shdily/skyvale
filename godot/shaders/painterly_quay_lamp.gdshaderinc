// GENERATED FILE — do not edit by hand.
// Rendered from PainterlyQuay.gd glsl_source() by tools/emit_quay_lamp_include.gd.
// Re-run that script after changing PainterlyQuay constants.
//
// quay.ts:10-36 pier lantern rig. Contributes additively on top of the global
// air lighting, mirroring air.ts:275. Returns vec3(0.0) outside the pier window.


// Rebase a Godot pier position into the Three.js source frame before evaluating,
// mirroring PainterlyQuay.to_source_frame(). Without this the source constants
// (x in [-137,-82], z about 10) describe empty water on the rebased pier.
vec3 quayToSource(vec3 w) {
  vec3 axis = vec3(-0.9453, 0.0265, 0.3252);
  vec3 dir = normalize(axis);
  vec3 across = vec3(-dir.z, 0.0, dir.x);
  vec3 off = w - vec3(-80.0000, 1.5000, 48.2000);
  return vec3(-82.0 - dot(off, dir), off.y, dot(off, across) + 10.0);
}

vec3 quayLight(vec3 worldIn, vec3 face) {
  vec3 world = quayToSource(worldIn);
  if (world.x > -82.0 || world.x < -137.0 || abs(world.z-10.0) > 7.5
      || world.y > 8.1) return vec3(0.0);
  float spacing = 5.4000;
  float index = clamp(floor((-82.5000-world.x)/(2.0*spacing)),0.0,4.0);
  vec3 post = vec3(-82.5000-(2.0*index+1.0)*spacing, 2.6200, 10.0);
  float sum = 0.0;
  for (int i=0;i<2;i++) {
    vec3 delta = post - world;
    delta.z += i==0 ? -1.9400 : 1.9400;
    float d = length(delta)/spacing;
    float incidence = max(dot(face,delta)/max(length(delta),0.001),0.0);
    sum += (0.12+0.88*incidence)*(1.0-smoothstep(0.64,1.0,d))/(1.0+7.0*d*d);
  }
  if (world.x < -130.0 && abs(world.z-10.0)<3.5) {
    vec3 reach = vec3(-134.6500,4.8700,10.0) - world;
    float dist = length(reach);
    float incidence = max(dot(face,reach)/max(.001,dist),0.);
    float aperture = 1.-smoothstep(2.42,3.35,abs(reach.z));
    float range = 1.-smoothstep(3.5,5.65,dist);
    sum += 2.28 * range * aperture * (.15+.85*incidence)/(1.+.41*dist*dist);
  }
  return vec3(1.7800,0.6400,0.1500)*sum;
}

