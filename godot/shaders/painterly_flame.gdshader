shader_type spatial;
// Painterly shader pipeline adapted from Small Magic v2.2.1 (MIT, Copyright (c) 2026 Patch) for Skyvale.
render_mode blend_mix, depth_draw_never, cull_disabled, unshaded, fog_disabled;

#include "res://shaders/painterly_air.gdshaderinc"

// 1:1 Port of Small Magic v2.2.1 `painterly/brazierFire.ts` (MIT) to Godot 4.8 Mobile.
// `fireCol(hot)` HDR core (>1.0) drives `PainterlyTonePost`'s highlight bleed for luminous brazier fire!
uniform bool flip_uv_y = false;
uniform float flame_speed : hint_range(1.0, 10.0) = 4.2;
uniform float sway_amp : hint_range(0.0, 0.30) = 0.085;
uniform float heat_boost : hint_range(0.5, 2.5) = 1.0;

varying vec2 v_uv;
varying vec3 v_world;
varying vec3 v_rest;
varying float v_seed;

vec3 fireCol(float hot) {
	vec3 c = mix(vec3(0.6, 0.03, 0.0), vec3(1.0, 0.24, 0.02), smoothstep(0.0, 0.32, hot));
	c = mix(c, vec3(1.0, 0.6, 0.1), smoothstep(0.28, 0.62, hot));
	c = mix(c, vec3(1.0, 0.92, 0.6), smoothstep(0.62, 0.98, hot));
	return c * (1.0 + 1.6 * hot * hot) * heat_boost;
}

void vertex() {
	float y = flip_uv_y ? clamp(1.0 - UV.y, 0.0, 1.0) : clamp(UV.y, 0.0, 1.0);
	vec3 origin = MODEL_MATRIX[3].xyz;
	float seed = fract(sin(dot(origin.xz, vec2(12.9898, 78.233))) * 43758.5453);
	v_rest = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;

	float t = TIME * flame_speed + seed * 19.0;
	float sway_x = sin(t + y * 5.6) * sway_amp * y * y;
	float sway_z = cos(t * 0.87 + y * 4.8 + 1.3) * sway_amp * 0.85 * y * y;
	float breathe = 1.0 + sin(t * 1.45 + 0.7) * 0.10 * y;

	vec3 p = VERTEX;
	p.x = p.x * breathe + sway_x;
	p.z = p.z * breathe + sway_z;
	p.y *= 1.0 + sin(t * 1.9 + seed * 6.0) * 0.08 * y;

	// Wind lean increasing quadratically toward flame tip (`brazierFire.ts`)
	vec3 w = (MODEL_MATRIX * vec4(p, 1.0)).xyz;
	w.xz += uWind.xy * uWind.z * 0.24 * y * y;
	VERTEX = (inverse(MODEL_MATRIX) * vec4(w, 1.0)).xyz;

	v_world = w;
	v_uv = vec2(UV.x * 2.0 - 1.0, y);
	v_seed = seed;
}

void fragment() {
	float y = v_uv.y;
	vec3 q = v_rest;

	// Exact `brazierFire.ts` swaying tongues, ragged upward licks, and leaping flame scraps
	vec2 p = q.xz + (vec2(
		aNoise(vec2(q.x * 0.7 + q.z * 0.5, q.y * 0.8 - TIME * 1.6)),
		aNoise(vec2(q.z * 0.7 - q.x * 0.5 + 9.0, q.y * 0.8 - TIME * 1.6))
	) - 0.5) * 0.8 * y;

	float tn = aNoise3(vec3(p * 2.2, TIME * 0.9 + v_seed * 7.0)) * 0.6
		+ aNoise3(vec3(p * 5.5 + 7.0, TIME * 1.8)) * 0.4;
	float top = min(0.28 + 1.45 * tn * tn, 1.0);

	float lick = aNoise3(vec3(p.x * 2.6, q.y * 2.3 - TIME * 3.6, p.y * 2.6)) * 0.6
		+ aNoise3(vec3(p.x * 6.5, q.y * 5.2 - TIME * 6.0, p.y * 6.5)) * 0.4;

	float d = (top - y) + (lick - 0.5) * 0.60 * (0.35 + y);
	float side = 1.0 - smoothstep(0.45, 1.0, abs(v_uv.x));
	d = d * side - (1.0 - side) * 0.35;
	float a = smoothstep(0.0, 0.055, d);

	// Detached leaping sparks/scraps of flame rising above the tongue
	float scrap = smoothstep(0.72, 0.82, lick) * step(0.0, -d) * (1.0 - smoothstep(0.0, 0.28, -d)) * side;

	float streak = aNoise3(vec3(p.x * 8.0, q.y * 1.4 - TIME * 4.5, p.y * 8.0));
	float hot = clamp(smoothstep(0.0, 0.52, d) * (1.0 - 0.52 * y) + (streak - 0.5) * 0.32, 0.0, 1.0) * a + scrap * 0.35;

	// Painterly 3-tone cel banding inside the flame body (`brazierFire.ts` tongueMaterial)
	float aa = fwidth(hot) * 1.2 + 0.008;
	float tone = 0.17 + 0.33 * smoothstep(0.32 - aa, 0.32 + aa, hot) + 0.36 * smoothstep(0.62 - aa, 0.62 + aa, hot);

	float alpha = max(a, scrap) * smoothstep(0.0, 0.10, y + (lick - 0.5) * 0.08);
	if (alpha < 0.02) {
		discard;
	}

	ALBEDO = painterly_tone_display(fireCol(tone), SCREEN_UV);
	ALPHA = alpha * 0.92;
}
