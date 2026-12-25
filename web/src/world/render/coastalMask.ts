/** Continuous coastal mask for the grass map and the rendered ground. */
export function harborRockExposure(x: number, z: number): number {
  if (x > -133 || z > 138 || z < -236) return 0;
  const smoothstep = (v:number, low:number, high:number) => {
    if(v <= low) return 0;
    if(v >= high) return 1;
    const t=(v-low)/(high-low);
    return t*t*(3-2*t);
  };
  if (z < -48) {
    const north = smoothstep(-x, 148, 182) * smoothstep(-z, 98, 119) * (1 - smoothstep(-z, 192, 236));
    const stack = 1 - smoothstep(Math.hypot((x+186)/24, (z+82)/19), 0.84, 1.32);
    const skerries = smoothstep(-x, 191, 212) * (1 - smoothstep(-x, 280, 318))
      * smoothstep(-z, 52, 65) * (1 - smoothstep(-z, 115, 130));
    return Math.max(north, stack, skerries);
  }
  return smoothstep(-x, 133, 148) * (1 - smoothstep(-x, 232, 272))
    * smoothstep(z, 42, 54) * (1 - smoothstep(z, 108, 138));
}
