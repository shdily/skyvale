shader_type spatial;
// Painterly shader pipeline adapted from Small Magic v2.2.1 (MIT, Copyright (c) 2026 Patch) for Skyvale.
render_mode blend_mix, depth_draw_never, cull_disabled, unshaded, fog_disabled;

#include "res://shaders/painterly_air.gdshaderinc"

// Phase 5A Upgraded 1:1 Port of Small Magic `grottoCascade.ts` (`gardenRills` + `sheet`):
// Silky translucent silver-white & turquoise-jade waterfall ribbons with smooth flow sway (zero kinks!),
// fine anti-aliased aerated filaments, luminous lip froth, and soft misty plunge-pool fade-out!
uniform sampler2D flow_noise_tex : filter_linear_mipmap, repeat_enable;
uniform bool plunge = false;
uniform bool curtain = false;
uniform float fall_height : hint_range(2.0, 64.0) = 12.0;
uniform float flow_speed : hint_range(0.2, 4.0) = 1.15;
uniform float base_opacity : hint_range(0.15, 1.0) = 0.90;

varying vec2 v_uv;
varying vec3 v_world;
varying float v_seed;

float flowHash2(vec2 p) {
	vec3 q = fract(p.xyx * 0.1031);
	q += dot(q, q.yzx + 33.33);
	return fract((q.x + q.y) * q.z);
}

float flowNoise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(
		mix(flowHash2(i), flowHash2(i + vec2(1.0, 0.0)), f.x),
		mix(flowHash2(i + vec2(0.0, 1.0)), flowHash2(i + vec2(1.0, 1.0)), f.x),
		f.y
	);
}

void vertex() {
	// Smooth low-frequency ribbon breath along NORMAL (never creates jagged horizontal kinks on 16-segment curves!)
	vec3 w0 = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	float seed = 0.28 * sin(w0.x * 0.42 + w0.z * 0.21);
	float arch_env = sin(clamp(UV.y, 0.0, 1.0) * 3.14159);
	float sway = 0.024 * sin(UV.y * 4.5 - TIME * 2.2 + seed) * arch_env;
	vec3 p = VERTEX + NORMAL * sway;
	v_world = (MODEL_MATRIX * vec4(p, 1.0)).xyz;
	v_uv = UV;
	v_seed = seed;
	VERTEX = p;
}

void fragment() {
	// Gravity-accelerated falling silk parcel (`y = g*t^2 / 2`)
	float down = clamp(v_uv.y, 0.0, 1.0);
	float t = sqrt(0.16 + 2.0 * fall_height * down / 9.81) - TIME * flow_speed + v_seed;

	// Gentle fluid shear across the silk veil
	float bend = 0.048 * sin(t * 7.5 + down * 3.2) + 0.026 * sin(t * 13.0 + v_seed);
	float lane = v_uv.x + bend * (plunge ? 0.37+0.55*down : 1.0);

	// Dual-scale smooth painterly water threads
	float streamlet = flowNoise(vec2(lane * 3.4 + v_seed, t * 4.2));
	float plume = flowNoise(vec2(lane * 8.5 + v_seed * 1.3, t * 9.8));
	float fine = flowNoise(vec2(lane * 16.0 - v_seed, t * 15.5));

	// Ultra-soft Gaussian lateral ribbon fade so zero hard polygon edges ever appear
	float edge = abs(lane - 0.5);
	float soft_edge = pow(clamp(1.0 - smoothstep(0.14, 0.49, edge + 0.14 * (plume - 0.5)), 0.0, 1.0), 1.25);

	float strands = smoothstep(0.28, 0.78, streamlet * 0.65 + plume * 0.25 + fine * 0.10);

	// Anti-aliased luminous aerated white silk filaments
	float fil_coord = lane * (curtain ? 12.0 : 7.2) + v_seed;
	if (curtain) {
		float silk = flowNoise(vec2(31.0 * lane + v_seed, t * 3.5));
		strands = mix(strands, smoothstep(0.24, 0.74, silk), 0.32);
	}
	float cell = floor(fil_coord);
	float center = 0.26 + 0.48 * flowHash2(vec2(cell, 7.3));
	float dist = abs(fract(fil_coord) - center);
	float aa = clamp(fwidth(fil_coord) * 0.65, 0.01, 0.18);
	float line = 1.0 - smoothstep(0.035, 0.11 + aa, dist);
	float dash = flowNoise(vec2(cell * 0.73, t * 4.6 + cell * 0.31));

	// Translucent jade-teal core -> glowing aquamarine body -> frothy silver-white silk streaks
	vec3 col = mix(vec3(0.035, 0.34, 0.39), vec3(0.62, 0.93, 0.91), strands);
	col += vec3(0.28, 0.34, 0.34) * smoothstep(0.62, 0.85, plume) * strands;
	col = mix(col, vec3(0.94, 1.03, 0.99), line * smoothstep(0.42, 0.68, dash) * 0.78);

	// Soft crest lip foam at top + billowing silver-aqua plunge mist at bottom + sun-backlit subsurface spray glow!
	float crest_fade = smoothstep(0.0, 0.075, down);
	float crest_foam = (1.0 - smoothstep(0.0, 0.14, down)) * (0.55 + 0.45 * streamlet);
	float foot_mist_glow = smoothstep(0.70, 0.94, down) * (0.45 + 0.55 * plume);
	float foot_fade = 1.0 - smoothstep(0.84, 1.0, down + (plume - 0.5) * 0.08);
	if (plunge) {
		float spray = smoothstep(0.69,0.96,down+0.12*(fine-0.5));
		float air_gap = smoothstep(0.21,0.73,plume+0.56*(fine-0.5));
		float cords = flowNoise(vec2(lane*27.0+0.35*streamlet,t*2.35));
		soft_edge = mix(soft_edge,1.0-smoothstep(0.30,0.50,edge+(plume-0.5)*0.17),0.62);
		strands *= 0.63+0.58*air_gap;
		col = mix(col,vec3(0.08,0.43,0.57),0.37*(1.0-air_gap));
		col += vec3(0.32,0.33,0.27)*smoothstep(0.57,0.87,cords)*air_gap;
		foot_mist_glow = max(foot_mist_glow,spray);
		foot_fade = 1.0 - smoothstep(0.963,1.032,down+0.04*(fine-0.5));
	}
	vec3 sun_n = normalize(u_sun_dir + vec3(0.0001));
	float spray_back = pow(max(dot(normalize(v_world - CAMERA_POSITION_WORLD), sun_n), 0.0), 2.6);
	vec3 sun_spray = mix(vec3(0.84, 1.0, 0.98), clamp(cloudSun(), vec3(0.45), vec3(1.35)) * vec3(0.95, 1.0, 0.98), 0.34);
	col = mix(col, sun_spray, clamp(crest_foam * 0.52 + foot_mist_glow * 0.72, 0.0, 0.88));
	col += sun_spray * spray_back * (0.14 + 0.28 * foot_mist_glow + 0.18 * (1.0 - strands)) * soft_edge;

	float alpha = soft_edge * (0.24 + 0.66 * strands + foot_mist_glow * 0.22) * crest_fade * foot_fade * base_opacity;
	if (alpha < 0.012) {
		discard;
	}

	ALBEDO = painterly_tone_display(air(col, v_world, CAMERA_POSITION_WORLD), SCREEN_UV);
	ALPHA = clamp(alpha, 0.0, 0.92);
}
