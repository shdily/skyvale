shader_type spatial;
// Painterly shader pipeline adapted from Small Magic v2.2.1 (MIT, Copyright (c) 2026 Patch) for Skyvale.
render_mode blend_mix, depth_draw_opaque, cull_disabled, ambient_light_disabled;

#include "res://shaders/painterly_common.gdshaderinc"

// Baked 512x512 RGBA tapered painterly grass tuft mask & root-to-tip gradient.
uniform sampler2D grass_tex : source_color, filter_linear_mipmap, repeat_disable;
uniform bool use_blade_texture = true;
uniform bool invert_uv_y = true;
uniform float alpha_scissor : hint_range(0.05, 0.95) = 0.42;

uniform float max_distance : hint_range(20.0, 180.0) = 90.0;
uniform float fade_range : hint_range(4.0, 40.0) = 18.0;
uniform float wind_amp : hint_range(0.0, 0.8) = 0.28;
uniform float trample_radius : hint_range(0.4, 4.0) = 1.65;
uniform float trample_strength : hint_range(0.0, 1.5) = 0.85;
uniform float backlight_strength : hint_range(0.0, 1.5) = 0.82;
uniform float dapple_strength : hint_range(0.0, 1.0) = 0.78;

varying vec3 v_world_pos;
varying float v_height;
varying float v_gust;
varying vec4 v_custom;

void vertex() {
	vec3 inst_origin = MODEL_MATRIX[3].xyz;
	float h = invert_uv_y ? clamp(1.0 - UV.y, 0.0, 1.0) : clamp(UV.y, 0.0, 1.0);

	// Distance fade in vertex stage (smooth shrink to zero -> zero pop & zero distant overdraw)
	float cam_dist = length(inst_origin - CAMERA_POSITION_WORLD);
	float dist_scale = 1.0 - smoothstep(max_distance - fade_range, max_distance, cam_dist);
	VERTEX *= dist_scale;

	// Rolling painterly meadow wind wave across world XZ
	float wind_str = max(u_wind_strength, 0.15);
	float phase = dot(inst_origin.xz, vec2(0.18, 0.13)) + INSTANCE_CUSTOM.g * 6.2831;
	float gust = sin(TIME * 2.0 + phase) * 0.65 + sin(TIME * 3.6 + phase * 1.7 + inst_origin.x * 0.34) * 0.35;
	vec3 world_offset = vec3(gust * 0.88, -abs(gust) * 0.18, gust * 0.47) * (h * h * wind_amp * wind_str * dist_scale);

	// Player trampling push-away using global u_player_pos
	vec2 to_blade = inst_origin.xz - u_player_pos.xz;
	float p_dist = length(to_blade);
	float y_diff = abs(inst_origin.y - u_player_pos.y);
	if (p_dist < trample_radius && y_diff < 2.8) {
		float push = (1.0 - smoothstep(0.15, max(trample_radius, 0.16), p_dist)) * (1.0 - smoothstep(1.6, 2.8, y_diff)) * trample_strength * h;
		vec2 push_dir = (p_dist > 0.001) ? (to_blade / p_dist) : vec2(1.0, 0.0);
		world_offset.xz += push_dir * push * 0.95;
		world_offset.y -= push * 0.55;
	}

	VERTEX += (inverse(MODEL_MATRIX) * vec4(world_offset, 0.0)).xyz;
	// Velvety meadow upward normal so blades shade as a cohesive painted sea of grass
	NORMAL = normalize((inverse(MODEL_MATRIX) * vec4(vec3(0.0, 1.0, 0.0), 0.0)).xyz);

	v_world_pos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	v_height = h;
	v_gust = gust;
	v_custom = INSTANCE_CUSTOM;
}

void fragment() {
	vec3 tex_tint = vec3(1.0);
	if (use_blade_texture) {
		vec4 tex = texture(grass_tex, UV);
		ALPHA = tex.a;
		ALPHA_SCISSOR_THRESHOLD = alpha_scissor;
		tex_tint = mix(vec3(1.0), tex.rgb * 1.18, 0.46);
	}

	// Root-to-tip luminous emerald-to-chartreuse gradient harmonized with painterly_meadow_flora & terrain
	vec3 root_col;
	vec3 tip_col;
	painterly_meadow_palette(v_world_pos.xz, root_col, tip_col);
	vec3 alb = mix(root_col * vec3(1.12, 1.18, 1.08), tip_col * vec3(1.08, 1.08, 0.90), smoothstep(0.04, 0.86, v_height)) * tex_tint;
	alb = mix(alb, alb * vec3(1.10, 1.08, 0.86) + vec3(0.024, 0.038, 0.006), smoothstep(0.55, 1.0, v_height) * 0.38);

	// Subtle sunlit breeze crest shimmer across swaying grass tips
	float crest = smoothstep(0.15, 0.95, v_gust * 0.5 + 0.5) * smoothstep(0.42, 1.0, v_height);
	alb *= 1.0 + crest * 0.16;

	// INSTANCE_CUSTOM vibrant meadow wildflowers (r > 0.5 marks flower tuft; b picks 5-hue blossom)
	float flower_flag = smoothstep(0.48, 0.62, v_custom.r);
	float petal_boost = 0.0;
	if (flower_flag > 0.01) {
		float h_sel = v_custom.b;
		vec3 c_gold = vec3(1.0, 0.84, 0.20);     // Sunlit buttercup
		vec3 c_cream = vec3(1.0, 0.97, 0.86);    // Meadow daisy
		vec3 c_blue = vec3(0.42, 0.74, 1.0);     // Qinglan sky bluebell
		vec3 c_sakura = vec3(1.0, 0.58, 0.78);   // Blossom coral-pink
		vec3 c_lavender = vec3(0.76, 0.58, 1.0); // Wild lavender

		vec3 petal = mix(c_gold, c_cream, smoothstep(0.12, 0.30, h_sel));
		petal = mix(petal, c_blue, smoothstep(0.36, 0.54, h_sel));
		petal = mix(petal, c_sakura, smoothstep(0.60, 0.78, h_sel));
		petal = mix(petal, c_lavender, smoothstep(0.82, 0.96, h_sel));

		float tip_mask = smoothstep(0.48, 0.84, v_height) * flower_flag;
		alb = mix(alb, petal, tip_mask);
		petal_boost = tip_mask;
	}

	// Subtle per-instance warmth/value variation
	alb *= 0.90 + 0.20 * v_custom.g;

	// Frost tip dusting in winter/frosty weather
	if (u_frost > 0.005) {
		alb = mix(alb, painterly_frost_color(), u_frost * smoothstep(0.35, 0.95, v_height) * 0.72);
	}

	ALBEDO = alb;
	ROUGHNESS = 0.86;
	SPECULAR = 0.10;

	// Cool emerald-sky bounce at roots rising to bright sunlit tips (+ crisp wildflower glow lift)
	float sky_f = 0.38 + 0.62 * v_height;
	EMISSION = painterly_lit(alb, 0.0, sky_f) + alb * petal_boost * 0.16;

	// Directional aerial perspective haze
	FOG = painterly_air_fog(v_world_pos, CAMERA_POSITION_WORLD);
}

void light() {
	float ndotl = dot(NORMAL, LIGHT);
	float sun_f = soft_toon_ramp(ndotl) * ATTENUATION;
	if (LIGHT_IS_DIRECTIONAL) {
		vec3 s_col = painterly_sun_col();
		float dapple = mix(1.0, painterly_dapple(v_world_pos.xz, TIME), dapple_strength);
		DIFFUSE_LIGHT += ALBEDO * s_col * sun_f * dapple;
		// Luminous golden-chartreuse meadow backlight rim glow when facing into the sun
		float back = pow(max(dot(-VIEW, LIGHT), 0.0), 2.2) * v_height * backlight_strength;
		float rim = pow(1.0 - abs(dot(NORMAL, VIEW)), 2.2) * 0.32 * v_height * backlight_strength;
		DIFFUSE_LIGHT += ALBEDO * s_col * vec3(0.94, 1.06, 0.36) * (back + rim) * (0.38 + 0.62 * ATTENUATION);
	} else {
		DIFFUSE_LIGHT += ALBEDO * (LIGHT_COLOR / PI) * sun_f;
	}
}
