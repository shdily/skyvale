import { WATER_LEVEL } from './waterSurface';

/** Sea-level aerosol transport shared by surfaces and their planar reflections. */
export const HARBOR_ATMOSPHERE_GLSL = /* glsl */ `
  vec3 scatterHarborAir(vec3 radiance, vec3 eye, vec3 point, vec3 sunDir, vec3 sun, float warmth) {
    float coast = smoothstep(53.0, 72.0, -eye.x) * (1.0 - smoothstep(310.0, 400.0, -eye.x));
    float bay = smoothstep(-150.0, -102.0, eye.z) * (1.0 - smoothstep(52.0, 96.0, eye.z));
    float strength = coast * bay * smoothstep(0.72, 0.92, warmth) * (1.0 - smoothstep(28.0, 64.0, eye.y));
    if (strength < 0.001) return radiance;

    const float seaLevel = ${WATER_LEVEL};
    vec3 segment = point - eye;
    float distance = length(segment);
    if (distance < 1.0) return radiance;
    vec3 direction = segment / distance;
    float start = 0.0;
    if (eye.y < seaLevel && direction.y > 0.001) start = (seaLevel - eye.y) / direction.y;
    if (eye.y > seaLevel && direction.y < -0.001) {
      distance = min(distance, (seaLevel - eye.y) / direction.y);
    }
    float stride = max(0.0, min(distance, 380.0) - start) / 6.0;
    float phaseCos = clamp(dot(direction, sunDir), -1.0, 1.0);
    float g = 0.72;
    float forward = (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * phaseCos, 1.5);
    vec3 incident = vec3(0.16, 0.24, 0.36) + sun * min(0.48, forward * 0.037);
    vec3 transmittance = vec3(1.0);
    vec3 inScatter = vec3(0.0);
    for (int i = 0; i < 6; i++) {
      vec3 p = eye + direction * (start + (float(i) + 0.5) * stride);
      float altitude = max(0.0, p.y - seaLevel);
      float west = smoothstep(63.0, 94.0, -p.x) * (1.0 - smoothstep(310.0, 400.0, -p.x));
      float bank = smoothstep(-153.0, -103.0, p.z) * (1.0 - smoothstep(53.0, 101.0, p.z));
      float seaSpray = 0.0036 * exp(-altitude / 6.0);
      float coastalHaze = 0.0012 * exp(-altitude / 36.0);
      float extinction = (seaSpray + coastalHaze) * west * bank * stride * strength;
      vec3 stepTransmission = exp(-extinction * vec3(0.90, 1.0, 1.13));
      inScatter += transmittance * (1.0 - stepTransmission) * incident;
      transmittance *= stepTransmission;
    }
    return radiance * transmittance + inScatter;
  }
`;
