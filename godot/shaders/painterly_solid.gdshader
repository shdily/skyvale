shader_type spatial;
// Painterly shader pipeline adapted from Small Magic v2.2.1 (MIT, Copyright (c) 2026 Patch) for Skyvale.
render_mode blend_mix, depth_draw_opaque, cull_back, ambient_light_disabled;

#include "res://shaders/painterly_air.gdshaderinc"

// Phase 5A Upgraded 1:1 Port of Small Magic `paint.ts` (SOLID_LIGHT) + `gorgeBeds.ts`
// Fixes Defect 2B: Waterfall Grotto dark karst cliffs now show crisp chiseled polyhedral blocks,
// warm bevel edge catchlights, deep indigo crevices & vibrant emerald moss ledges even in cavern light!
uniform sampler2D brush_voronoi_tex : filter_linear_mipmap, repeat_enable;
uniform sampler2D albedo_tex : source_color, filter_linear_mipmap, repeat_enable;
uniform sampler2D wall_albedo_tex : source_color, filter_linear_mipmap, repeat_enable;
uniform bool use_albedo_tex = false;
uniform bool use_dual_masonry = false;

uniform vec3 tint : source_color = vec3(0.86, 0.83, 0.77);
uniform float moss_amount : hint_range(0.0, 1.0) = 0.25;
uniform bool is_rock = false;
uniform bool is_wood = false;
uniform bool use_gorge_beds = false;
uniform bool gorge_layered = true;
uniform float pool_level = -9999.0;
uniform float brush_scale : hint_range(0.02, 2.0) = 0.18;
uniform float seam_strength : hint_range(0.0, 1.0) = 0.42;
uniform float bevel_strength : hint_range(0.0, 1.0) = 0.24;
uniform bool use_vertex_color = false;

varying vec3 v_world_pos;
varying vec3 v_world_normal;
varying vec4 v_vert_color;
// windStone.ts:12-33 — cloth class for per-vertex motion. 0-6 static masonry,
// 7 banner, 8 sail, 9+ glass. Godot exposes mesh attributes as COLOR/UV/VERTEX
// only here, so the class travels as a uniform (one material per cloth group)
// instead of a per-vertex attribute; meshes that never set it stay static.
uniform float a_brush = 0.0;

// Unparametrized Mikkelsen surface-gradient micro-brushwork normal perturbation (zero tangent dependency!)
vec3 solid_perturb_normal(vec3 n, vec3 world_pos, float height_val, float strength) {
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
	if (g_len > 2.0) {
		scaled *= 2.0 / g_len;
	}
	return normalize(n - scaled * strength);
}

void vertex() {
	vec3 moved = VERTEX;
	// windStone.ts:22-33 — aBrush selects per-vertex cloth motion. Banners (7) sway
	// on a slow breeze, sails (8) fold from their trailing edge, glass (9+) ripples.
	// Without this the WindCity banners and sails were rigid geometry.
	if (a_brush > 6.5 && a_brush < 7.5) {
		float breeze = sin(TIME * 0.085 + VERTEX.y * 0.083);
		moved.x += 1.7 * breeze;
		moved.z += 0.55 * cos(TIME * 0.12 + VERTEX.x * 0.038);
	} else if (a_brush > 7.5 && a_brush < 8.5) {
		float fold = TIME * 2.7 + VERTEX.x * 1.13 + VERTEX.y * 3.7;
		float tail = UV.y * UV.y;
		moved.x += tail * (0.42 + 0.23 * sin(fold));
		moved.z += tail * (0.14 + 0.34 * cos(fold * 0.89));
	} else if (a_brush > 8.5) {
		moved.x += UV.y * 0.039 * sin(TIME * 2.0 + VERTEX.z + VERTEX.y);
	}
	v_world_pos = (MODEL_MATRIX * vec4(moved, 1.0)).xyz;
	v_world_normal = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
	v_vert_color = COLOR;
}

void fragment() {
	vec3 wn = normalize(v_world_normal);
	vec3 base_tint = (use_vertex_color || use_gorge_beds) ? (tint * v_vert_color.rgb) : tint;


	vec3 an = abs(wn);
	vec2 uv_p;
	bool is_horizontal = (an.y >= an.x && an.y >= an.z);
	if (an.x >= an.y && an.x >= an.z) {
		uv_p = v_world_pos.zy * brush_scale;
	} else if (an.z >= an.x && an.z >= an.y) {
		uv_p = v_world_pos.xy * brush_scale;
	} else {
		uv_p = v_world_pos.xz * brush_scale;
	}

	vec3 alb;
	float brush_b = 0.5;
	float rock_bevel_hi = 0.0;
	float relief_h = 0.0;
	float cam_dist = length(CAMERA_POSITION_WORLD - v_world_pos);
	float relief_fade = 1.0 - smoothstep(14.0, 62.0, cam_dist);

	if (use_gorge_beds) {
		// Phase 5A Art-Critic Refined Painted Mossy Karst Value Planes (`grotto-bank-1080p.png` — ZERO harsh Voronoi wire outlines!)
		vec3 fn = paintedFaceNormal(v_world_pos, wn);
		float footprint = max(length(dFdx(v_world_pos)), length(dFdy(v_world_pos)));

		vec2 rock_uv = uv_p * vec2(0.72, 0.56);
		vec3 vor_m = texture(brush_voronoi_tex, rock_uv).rgb;
		vec3 vor_f = texture(brush_voronoi_tex, rock_uv * 2.15 + vec2(0.33, 0.61)).rgb;
		brush_b = vor_m.b;

		// Soft broad painted stone value planes with subtle warm-ochre vs cool-slate mineral drift
		float block_v = clamp(vor_m.r * 0.68 + vor_f.r * 0.32, 0.0, 1.0);
		float mineral_shift = aNoise(v_world_pos.xz * 0.09 + vec2(v_world_pos.y * 0.11, 3.7));
		vec3 plane_tint = mix(vec3(0.84, 0.92, 1.02), vec3(1.14, 1.05, 0.90), smoothstep(0.24, 0.78, mineral_shift));
		vec3 faceted = base_tint * plane_tint * mix(0.74, 1.24, smoothstep(0.14, 0.86, block_v)) * (0.90 + 0.20 * vor_m.b);

		// Soft painterly rock edge highlight & gentle gouache crevice shadow (no sharp wire outlines!)
		float edge_d = min(vor_m.g, 0.46 + vor_f.g * 0.78);
		vec2 grad = vec2(dFdx(edge_d), dFdy(edge_d));
		float bevel_band = 1.0 - smoothstep(0.03, 0.30, edge_d);
		float bevel_sign = clamp((grad.x + grad.y) * 14.0, -1.0, 1.0);
		faceted *= 1.0 + bevel_band * bevel_sign * 0.16;
		rock_bevel_hi = bevel_band * max(bevel_sign, 0.0) * 0.08;

		float seam = 1.0 - smoothstep(0.015, 0.105, edge_d);
		faceted = mix(faceted, base_tint * vec3(0.42, 0.48, 0.58), seam * 0.42);

		if (gorge_layered) {
			vec3 layered_col = gorgeBed(v_world_pos, fn, base_tint, footprint);
			alb = mix(faceted, layered_col, 0.44);
		} else {
			alb = faceted;
		}

		// Waterline damp mineral darkening when pool_level is active
		if (pool_level > -9000.0) {
			float splash = smoothstep(pool_level - 0.15, pool_level + 0.85, v_world_pos.y + 0.18 * aNoise(v_world_pos.xz * 2.2));
			alb *= mix(vec3(0.54, 0.68, 0.72), vec3(1.0), splash);
		}
		wn = normalize(mix(wn, fn, 0.55));
		relief_h = block_v * 0.35 + vor_m.b * 0.25 - seam * 0.28;
	} else if (use_albedo_tex) {
		vec3 tex_col;
		if (use_dual_masonry && !is_horizontal) {
			tex_col = texture(wall_albedo_tex, uv_p).rgb;
		} else {
			tex_col = texture(albedo_tex, uv_p).rgb;
		}
		float macro_v = 0.91 + 0.18 * aNoise(v_world_pos.xz * 0.09 + vec2(v_world_pos.y * 0.07, 3.1));
		alb = tex_col * base_tint * macro_v;
		brush_b = aNoise(uv_p * 3.2);
		relief_h = dot(tex_col, vec3(0.299, 0.587, 0.114)) * 0.50 + brush_b * 0.20;
	} else if (is_rock) {
		vec2 rock_uv = vec2(uv_p.x * 0.85, uv_p.y * 0.68);
		vec3 vor = texture(brush_voronoi_tex, rock_uv).rgb;
		brush_b = vor.b;
		float mineral_w = aNoise(v_world_pos.xz * 0.08 + vec2(v_world_pos.y * 0.09, 2.4));
		vec3 rock_var = mix(vec3(0.86, 0.92, 1.0), vec3(1.12, 1.04, 0.92), smoothstep(0.25, 0.78, mineral_w));
		alb = base_tint * rock_var * mix(0.76, 1.20, smoothstep(0.14, 0.86, vor.r)) * (0.90 + 0.20 * vor.b);
		vec2 edge_grad = vec2(dFdx(vor.g), dFdy(vor.g));
		float bevel_band = 1.0 - smoothstep(0.03, 0.30, vor.g);
		float bevel_dir = clamp((edge_grad.x + edge_grad.y) * 14.0, -1.0, 1.0);
		alb *= 1.0 + bevel_band * bevel_dir * 0.16;
		rock_bevel_hi = bevel_band * max(bevel_dir, 0.0) * 0.07;
		float seam = 1.0 - smoothstep(0.015, 0.105, vor.g);
		alb = mix(alb, base_tint * vec3(0.44, 0.50, 0.62), seam * 0.42);
		relief_h = vor.r * 0.35 + vor.b * 0.25 - seam * 0.25;
	} else {
		uv_p.y *= 0.65;
		vec3 vor = texture(brush_voronoi_tex, uv_p).rgb;
		brush_b = vor.b;
		alb = base_tint * (0.90 + 0.18 * vor.r) * (0.92 + 0.16 * vor.b);
		vec2 edge_grad = vec2(dFdx(vor.g), dFdy(vor.g));
		float bevel_band = 1.0 - smoothstep(0.03, 0.26, vor.g);
		float bevel_dir = clamp((edge_grad.x + edge_grad.y) * 12.0, -1.0, 1.0);
		alb *= 1.0 + bevel_band * bevel_dir * (bevel_strength * 0.72);
		float seam = (1.0 - smoothstep(0.015, 0.075, vor.g)) * (seam_strength * 0.68);
		alb = mix(alb, base_tint * vec3(0.56, 0.54, 0.62), seam);
		relief_h = vor.r * 0.28 + vor.b * 0.22;
	}

	// Lush vibrant emerald moss draping over upward-facing rock/masonry ledges (`grotto-bank-1080p.png`!)
	if (moss_amount > 0.005) {
		float moss_noise = aNoise(v_world_pos.xz * 0.65 + vec2(v_world_pos.y * 0.35, 4.2));
		float moss_mask = moss_amount * smoothstep(0.24, 0.68, wn.y + (moss_noise - 0.5) * 0.80);
		vec3 moss_deep = vec3(0.045, 0.30, 0.125);
		vec3 moss_lit = vec3(0.28, 0.62, 0.095);
		vec3 moss_col = mix(moss_deep, moss_lit, brush_b) * 0.98;
		alb = mix(alb, moss_col, clamp(moss_mask, 0.0, 1.0));
	}

	if (u_frost > 0.005) {
		float frost_n = aNoise(v_world_pos.xz * 0.9 + vec2(11.3, 2.7));
		float f_mask = u_frost * smoothstep(-0.1, 0.62, wn.y + (frost_n - 0.5) * 0.65) * 0.85;
		alb = mix(alb, PAINTER_FROST, clamp(f_mask, 0.0, 1.0));
	}

	alb *= mix(1.0, 0.80, u_wetness * 0.70);

	// Subtle tactile micro-brushwork normal perturbation (safely mapped to view space, zero wire shimmer!)
	vec3 wn_pert = solid_perturb_normal(wn, v_world_pos, relief_h, 0.14 * relief_fade);
	NORMAL = normalize((VIEW_MATRIX * vec4(wn_pert, 0.0)).xyz);

	ALBEDO = alb;
	ROUGHNESS = mix(is_wood ? 0.72 : 0.92, 0.24, u_wetness);
	SPECULAR = mix(0.0, 0.48, u_wetness);

	// Crisp sculpted face shading so karst cliffs show dramatic chisel relief even in dimly lit caverns!
	float sky_f = 0.40 + 0.60 * (wn.y * 0.5 + 0.5);
	vec3 sky_amb;
	if (is_rock || use_gorge_beds) {
		float face_sculpt = 0.78 + 0.44 * clamp(dot(wn, normalize(vec3(0.45, 0.72, 0.52))) * 0.5 + 0.5, 0.0, 1.0);
		sky_amb = alb * stoneSkyFill(wn) * face_sculpt + vec3(0.22, 0.26, 0.28) * rock_bevel_hi;
	} else if (is_wood) {
		vec3 warm_wood_floor = vec3(0.165, 0.112, 0.068) * (0.65 + 0.35 * (wn.y * 0.5 + 0.5));
		sky_amb = lit(alb, 0.0, sky_f) + alb * warm_wood_floor;
	} else {
		sky_amb = lit(alb, 0.0, sky_f);
	}
	EMISSION = sky_amb;
	FOG = air_fog(v_world_pos, CAMERA_POSITION_WORLD);
}

void light() {
	float ndotl = dot(NORMAL, LIGHT);
	if (LIGHT_IS_DIRECTIONAL) {
		float sun = smoothstep(-0.05, 0.5, ndotl) * ATTENUATION;
		DIFFUSE_LIGHT += ALBEDO * cloudSun() * sun;
		if (u_wetness > 0.05) {
			vec3 h = normalize(LIGHT + VIEW);
			float spec = pow(max(dot(NORMAL, h), 0.0), 42.0) * u_wetness * 0.45 * ATTENUATION;
			SPECULAR_LIGHT += cloudSun() * spec;
		}
	} else {
		float w = (0.45 + 0.55 * max(ndotl, 0.0)) * ATTENUATION;
		DIFFUSE_LIGHT += ALBEDO * (LIGHT_COLOR / PI) * w * 1.15;
	}
}
