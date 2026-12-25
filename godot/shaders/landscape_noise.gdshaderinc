// Compact value noise in small local coordinates for mobile shaders.
vec2 seed2(vec2 cell) {
	vec3 v = fract(cell.xyx * vec3(0.1031, 0.11369, 0.13787));
	v += dot(v, v.yzx + 31.32);
	return fract((v.xx + v.yz) * v.zy);
}
float wash(vec2 p) {
	vec2 i = floor(p);
	vec2 u = fract(p);
	u = u * u * (3.0 - 2.0 * u);
	return mix(mix(seed2(i).x, seed2(i + vec2(1,0)).x, u.x),
			mix(seed2(i + vec2(0,1)).x, seed2(i + 1.0).x, u.x), u.y);
}
