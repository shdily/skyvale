shader_type spatial;
// Painterly shader pipeline adapted from Small Magic v2.2.1 (MIT, Copyright (c) 2026 Patch) for Skyvale.
render_mode cull_front, depth_draw_opaque, unshaded;

// 1:1 port of Small Magic v2.2.1 `render/caveSeams.ts:131-196` caveOculus (MIT).
// The dawn cavern's skylight: a stratified rock dome pierced by an opening that
// reveals drifting cloud, a sunlit anvil and a higher silver streak. The port had
// no seam/oculus/lock counterpart at all (PARTIAL_AUDIT.md item 43), so the cavern
// ceiling was plain geometry.
//
// `cull_front` mirrors the source's THREE.BackSide — the dome is viewed from inside.

varying vec3 v_dome;

void vertex() {
	v_dome = VERTEX;
}

float grain(vec2 p) {
	vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1087, 0.0973));
	q += dot(q, q.yzx + 33.33);
	return fract((q.x + q.y) * q.z);
}

float wash(vec2 p) {
	vec2 f = fract(p);
	vec2 i = floor(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(mix(grain(i), grain(i + vec2(1.0, 0.0)), f.x),
		mix(grain(i + vec2(0.0, 1.0)), grain(i + vec2(1.0, 1.0)), f.x), f.y);
}

void fragment() {
	vec2 p = v_dome.xz;
	float blue = smoothstep(-8.0, 33.0, v_dome.y);
	vec3 col = mix(vec3(0.004, 0.010, 0.021), vec3(0.016, 0.046, 0.074), blue);

	if (v_dome.y > 6.0) {
		// Source rotates by mat2(.89,.456,-.456,.89) — a fixed ~27.2deg shear-rotation.
		// Godot's mat2() takes two vec2 columns, so build the rotation explicitly.
		const vec2 ROT_A = vec2(0.89, 0.456);
		const vec2 ROT_B = vec2(-0.456, 0.89);
		vec2 q = vec2(dot(ROT_A, p), dot(ROT_B, p));
		float shelf = wash(q * vec2(0.21, 0.46));
		float fracture = wash(q * vec2(0.38, 1.62));
		float stone = fracture * 0.29 + shelf * 0.71;
		float radius = length(p) + 1.4 * stone - 0.68;
		float rim = 1.0 - smoothstep(7.82, 16.2, radius);
		float strata = fract(radius * 0.48 + stone * 1.53);
		float band = smoothstep(0.78, 0.93, strata) - smoothstep(0.95, 1.0, strata);
		col *= 0.62 + 0.46 * shelf + 0.13 * fracture + 0.25 * band;
		col += vec3(0.032, 0.088, 0.108) * rim * (0.72 + stone + 0.36 * band);

		if (radius < 8.2) {
			// Sunlit anvil plus a higher, thinner streak crossing the opening at
			// different velocities. Neither layer covers the cave masonry.
			vec2 wind = q * vec2(0.21, 0.32) + vec2(-0.016, 0.004) * TIME;
			float mass = wash(wind) + 0.24 * wash(2.41 * wind) + 0.085 * wash(6.81 * wind)
				- 0.029 * q.y + 0.021 * q.x;
			float cloud = smoothstep(0.597, 0.639, mass);
			float fringe = cloud * (1.0 - smoothstep(0.652, 0.75, mass));
			float silver = wash(q * vec2(0.17, 0.99) + vec2(-0.041 * TIME, 6.0));
			float glow = smoothstep(-4.0, 8.0, q.x + 0.29 * q.y);
			vec3 sky = mix(vec3(0.032, 0.213, 0.632), vec3(0.18, 0.686, 1.24),
				smoothstep(-6.0, 4.0, q.y));
			sky += vec3(0.15, 0.16, 0.18) * smoothstep(0.56, 0.84, silver);
			vec3 bellow = mix(vec3(0.31, 0.59, 0.91), vec3(1.1, 1.24, 1.33),
				smoothstep(0.16, 0.8, silver));
			bellow += vec3(0.74, 0.41, 0.16) * fringe;
			sky = mix(sky, bellow, cloud) + glow * glow * vec3(1.21, 0.67, 0.23);
			col = mix(col, sky, 1.0 - smoothstep(8.05, 8.2, radius));
		}
	}

	ALBEDO = col;
}