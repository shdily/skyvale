shader_type spatial;
// Painterly shader pipeline adapted from Small Magic v2.2.1 (MIT, Copyright (c) 2026 Patch) for Skyvale.
render_mode blend_mix, depth_draw_opaque, cull_disabled, ambient_light_disabled;

#include "res://shaders/painterly_common.gdshaderinc"

// Supports BOTH layered alpha-cutout painterly leaf-cluster cards (from @asset-craft's new painterly trees!)
// AND volumetric tree crowns with two-tier warm sunlit crown + deep blue-emerald/indigo inner AO.
uniform sampler2D leaf_tex : filter_linear_mipmap, repeat_disable;
uniform sampler2D albedo_tex : source_color, filter_linear_mipmap, repeat_disable;
uniform bool use_leaf_texture = false;
uniform bool use_albedo_tex = false;
uniform float alpha_scissor : hint_range(0.05, 0.95) = 0.42;

uniform vec3 light_color : source_color = vec3(0.58, 0.86, 0.28);
uniform vec3 shadow_color : source_color = vec3(0.11, 0.38, 0.36);
uniform vec3 inner_ao_tint : source_color = vec3(0.05, 0.20, 0.32);
uniform float translucency : hint_range(0.0, 1.5) = 0.86;
uniform float edge_glow : hint_range(0.0, 1.0) = 0.36;
uniform float wind_amp : hint_range(0.0, 0.6) = 0.14;
uniform float wind_freq : hint_range(0.2, 4.0) = 1.65;

varying vec3 v_world_pos;
varying vec3 v_world_normal;
varying float v_local_height;
varying float v_leaf_thin;

vec3 foliage_perturb_normal(vec3 n, vec3 world_pos, float height_val, float strength) {
	if (strength <= 0.0005) {
		return n;
	}
	vec3 dpdx = dFdx(world_pos);
	vec3 dpdy = dFdy(world_pos);
	vec3 r1 = cross(dpdy, n);
	vec3 r2 = cross(n, dpdx);
	float det = dot(dpdx, r1);
	float abs_det = abs(det);
	if (abs_det < 1e-7) {
		return n;
	}
	vec3 surf_grad = sign(det) * (dFdx(height_val) * r1 + dFdy(height_val) * r2);
	vec3 scaled = surf_grad / max(abs_det, 1e-5);
	float g_len = length(scaled);
	if (g_len > 1.8) {
		scaled *= 1.8 / g_len;
	}
	return normalize(n - scaled * strength);
}

void vertex() {
	vec3 wp = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	float phase = dot(wp.xz, vec2(0.45, 0.37)) + wp.y * 0.32;
	float w_str = max(u_wind_strength, 0.15);
	float sway_x = sin(TIME * wind_freq + phase) * wind_amp * w_str;
	float sway_z = cos(TIME * (wind_freq * 0.82) + phase * 1.17) * wind_amp * 0.78 * w_str;
	float flutter = sin(TIME * (wind_freq * 2.4) + VERTEX.x * 4.0 + VERTEX.z * 3.5) * (wind_amp * 0.22) * w_str;

	VERTEX.x += sway_x + flutter;
	VERTEX.z += sway_z;
	VERTEX.y += flutter * 0.35;

	v_world_pos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	v_world_normal = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
	v_local_height = VERTEX.y;
}

void fragment() {
	vec3 wn = normalize(v_world_normal);
	if (!FRONT_FACING) {
		wn = -wn;
	}

	float dab_lit;
	float dab_var;
	float dab_ao;
	vec3 tex_rgb = vec3(1.0);

	if (use_albedo_tex) {
		vec4 card = texture(albedo_tex, UV);
		ALPHA = card.a;
		ALPHA_SCISSOR_THRESHOLD = alpha_scissor;
		tex_rgb = card.rgb;
		float luma = dot(card.rgb, vec3(0.299, 0.587, 0.114));
		dab_lit = clamp(0.35 + luma * 0.65, 0.0, 1.0);
		dab_var = p_noise2(v_world_pos.xz * 1.8 + vec2(v_world_pos.y, 3.1));
		dab_ao = clamp(0.45 + 0.55 * smoothstep(-0.45, 0.70, wn.y), 0.0, 1.0);
	} else if (use_leaf_texture) {
		vec4 leaf = texture(leaf_tex, UV);
		ALPHA = leaf.a;
		ALPHA_SCISSOR_THRESHOLD = alpha_scissor;
		dab_lit = leaf.r;
		dab_var = leaf.g;
		dab_ao = leaf.b;
	} else {
		float n_macro = p_noise2(v_world_pos.xz * 0.95 + vec2(v_world_pos.y * 0.65, 2.3));
		float n_dab = p_noise2(v_world_pos.xz * 2.35 - vec2(v_world_pos.y * 1.25, 7.1));
		dab_lit = clamp(0.45 + 0.38 * n_macro + 0.22 * n_dab, 0.0, 1.0);
		dab_var = n_dab;
		dab_ao = clamp(0.48 + 0.52 * smoothstep(-0.45, 0.70, wn.y), 0.0, 1.0);
	}

	// Two-tier painterly crown shading (supports transferred spherical normals from leaf-card canopies!)
	float crown_up = clamp(wn.y * 0.5 + 0.5, 0.0, 1.0);
	vec3 sun_n = normalize(u_sun_dir + vec3(0.0001));
	float sun_bias = clamp(dot(wn, sun_n) * 0.5 + 0.5, 0.0, 1.0);

	vec3 alb;
	if (use_albedo_tex) {
		// Preserve hand-painted leaf card hue (golden autumn / emerald / sakura!) while adding rich 2-tier crown volume
		vec3 cool_tint = mix(vec3(0.44, 0.58, 0.76), vec3(1.06, 1.04, 0.94), smoothstep(0.18, 0.86, crown_up * 0.55 + sun_bias * 0.45));
		alb = tex_rgb * cool_tint;
	} else {
		float tier1 = smoothstep(0.10, 0.56, crown_up * 0.65 + dab_ao * 0.35);
		float tier2 = smoothstep(0.44, 0.88, crown_up * 0.45 + sun_bias * 0.35 + dab_lit * 0.30);
		alb = mix(inner_ao_tint, shadow_color, tier1);
		alb = mix(alb, light_color, tier2);
		alb *= mix(vec3(0.90, 0.96, 1.04), vec3(1.10, 1.04, 0.90), dab_var);
	}

	vec3 V = normalize(CAMERA_POSITION_WORLD - v_world_pos);
	float rim = pow(1.0 - max(dot(wn, V), 0.0), 2.4);
	vec3 rim_col = use_albedo_tex ? (tex_rgb * 1.24) : (light_color * 1.18);
	alb = mix(alb, rim_col, rim * edge_glow * (0.35 + 0.65 * crown_up));

	if (u_frost > 0.005) {
		float f_mask = u_frost * smoothstep(0.20, 0.80, crown_up) * 0.78;
		alb = mix(alb, painterly_frost_color(), clamp(f_mask, 0.0, 1.0));
	}

	// Crisp micro-brushwork normal perturbation on near/mid foliage cards (zero extra texture reads!)
	float cam_dist = length(CAMERA_POSITION_WORLD - v_world_pos);
	float relief_fade = 1.0 - smoothstep(10.0, 48.0, cam_dist);
	vec3 wn_pert = foliage_perturb_normal(wn, v_world_pos, dab_var * 0.65 + dab_lit * 0.35, 0.11 * relief_fade);
	NORMAL = normalize((VIEW_MATRIX * vec4(wn_pert, 0.0)).xyz);
	v_leaf_thin = clamp(1.0 - dab_ao * 0.55 + rim * 0.45, 0.35, 1.35);

	ALBEDO = alb;
	ROUGHNESS = 0.88;
	SPECULAR = 0.08;

	// Rich cool blue-emerald sky shadow bounce (never flat black undersides!)
	float sky_f = 0.40 + 0.60 * crown_up;
	EMISSION = painterly_lit(alb, 0.0, sky_f);

	FOG = painterly_air_fog(v_world_pos, CAMERA_POSITION_WORLD);
}

void light() {
	vec3 n = NORMAL;
	float ndotl = dot(n, LIGHT);
	float wrapped = smoothstep(-0.26, 0.52, ndotl) * ATTENUATION;

	if (LIGHT_IS_DIRECTIONAL) {
		vec3 s_col = painterly_sun_col();
		DIFFUSE_LIGHT += ALBEDO * s_col * wrapped;
		float back_dot = pow(max(dot(-VIEW, LIGHT), 0.0), 2.5);
		float rim_dot = pow(1.0 - max(dot(n, VIEW), 0.0), 2.6) * smoothstep(-0.25, 0.55, ndotl);
		float sss = (back_dot * 0.78 + rim_dot * 0.52) * translucency * v_leaf_thin * (0.40 + 0.60 * ATTENUATION);
		vec3 sss_tint = use_albedo_tex ? (ALBEDO * vec3(1.08, 1.04, 0.82)) : (light_color * vec3(1.08, 1.02, 0.78));
		DIFFUSE_LIGHT += sss_tint * s_col * sss * 0.68;
	} else {
		DIFFUSE_LIGHT += ALBEDO * (LIGHT_COLOR / PI) * wrapped;
	}
}
