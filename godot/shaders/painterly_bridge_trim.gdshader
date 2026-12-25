shader_type spatial;
// Painterly shader pipeline adapted from Small Magic v2.2.1 (MIT, Copyright (c) 2026 Patch) for Skyvale.
render_mode blend_mix, depth_draw_opaque, cull_back, ambient_light_disabled;

#include "res://shaders/painterly_common.gdshaderinc"

// Phase 5A Art-Critic Refined Sandstone & Brushed-Gold Bridge Trim (`cavern-bridge-1080p.png`!):
// Wide warm carved sandstone casing + twin brushed-gold parapet rails + subtle recessed slate channel
// inlaid with discrete jewel-like cyan/gold diamonds (ZERO shiny black-cyan neon pipe look!).
uniform sampler2D stone_tex : source_color, filter_linear_mipmap, repeat_enable;

uniform vec3 sandstone_tint : source_color = vec3(0.80, 0.71, 0.58);
uniform vec3 gold_tint : source_color = vec3(0.88, 0.70, 0.36);
uniform vec3 channel_tint : source_color = vec3(0.24, 0.31, 0.36);
uniform vec3 glow_color : source_color = vec3(0.32, 0.94, 0.98);
uniform float glow_energy : hint_range(0.0, 4.0) = 0.95;
uniform float rune_repeat : hint_range(0.2, 4.0) = 0.55;

varying vec3 v_world_pos;
varying vec3 v_world_normal;

void vertex() {
	v_world_pos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	v_world_normal = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
}

void fragment() {
	vec3 wn = normalize(v_world_normal);
	// UV.x runs across width of trim strip [0..1]; u_lat = 0 at center, 1 at outer sandstone edges
	float u_lat = abs(UV.x - 0.5) * 2.0;
	float length_coord = (v_world_pos.x + v_world_pos.z) * rune_repeat;

	vec3 stone = texture(stone_tex, v_world_pos.xz * 0.24).rgb * sandstone_tint;
	float grain = 0.92 + 0.16 * p_noise2(v_world_pos.xz * 2.6 + vec2(v_world_pos.y * 1.4, 3.1));
	stone *= grain;

	// Wide warm sandstone borders (u_lat > 0.54) -> twin brushed-gold rails (0.28..0.54) -> narrow recessed stone channel (< 0.28)
	float in_channel = 1.0 - smoothstep(0.24, 0.30, u_lat);
	float inner_gold = smoothstep(0.26, 0.32, u_lat) * (1.0 - smoothstep(0.48, 0.54, u_lat));
	float outer_gold = smoothstep(0.80, 0.85, u_lat) * (1.0 - smoothstep(0.91, 0.95, u_lat));
	float gold_mask = clamp(inner_gold + outer_gold * 0.72, 0.0, 1.0);

	// Discrete carved diamond inlays recessed cleanly inside the center stone channel (NO continuous neon tube!)
	float cell_l = fract(length_coord) - 0.5;
	float diamond_d = abs(cell_l) * 1.75 + u_lat * 2.15;
	float diamond_bezel = (1.0 - smoothstep(0.26, 0.36, diamond_d)) * in_channel;
	float diamond_glow = (1.0 - smoothstep(0.15, 0.24, diamond_d)) * in_channel;
	// Subtle whisper-thin center hairline (<= 0.07) connecting diamonds without reading as a pipe
	float center_filament = (1.0 - smoothstep(0.015, 0.055, u_lat)) * 0.06 * in_channel;
	float pulse = 0.90 + 0.10 * sin(TIME * 1.9 + floor(length_coord) * 1.7);

	vec3 alb = mix(stone, channel_tint * grain, in_channel * 0.82);
	alb = mix(alb, gold_tint * (0.90 + 0.20 * grain), clamp(gold_mask + diamond_bezel * 0.85, 0.0, 1.0));
	alb = mix(alb, glow_color, clamp(diamond_glow + center_filament, 0.0, 0.92));

	ALBEDO = alb;
	ROUGHNESS = mix(0.84, 0.34, gold_mask + diamond_glow * 0.35);
	METALLIC = gold_mask * 0.42;
	SPECULAR = mix(0.14, 0.56, gold_mask);

	float sky_f = 0.44 + 0.56 * (wn.y * 0.5 + 0.5);
	vec3 sky_amb = painterly_lit(alb, 0.0, sky_f) + alb * vec3(0.08, 0.065, 0.045);
	vec3 rune_emiss = glow_color * (diamond_glow * 0.92 + center_filament * 0.45) * glow_energy * pulse;
	EMISSION = sky_amb + rune_emiss;

	FOG = painterly_air_fog(v_world_pos, CAMERA_POSITION_WORLD);
}

void light() {
	float ndotl = dot(NORMAL, LIGHT);
	float toon = soft_toon_ramp(ndotl) * ATTENUATION;
	if (LIGHT_IS_DIRECTIONAL) {
		DIFFUSE_LIGHT += ALBEDO * painterly_sun_col() * toon;
	} else {
		DIFFUSE_LIGHT += ALBEDO * (LIGHT_COLOR / PI) * toon * 1.20;
	}
}
