shader_type spatial;
// Painterly shader pipeline adapted from Small Magic v2.2.1 (MIT, Copyright (c) 2026 Patch) for Skyvale.
render_mode blend_mix, depth_draw_opaque, cull_back, ambient_light_disabled;

#include "res://shaders/painterly_air.gdshaderinc"

// Phase 5B AAA Tidal Temple Shader — Warm Gilded Sandstone, Brushed Antique Bronze,
// Animated LoRA Low-Rank Gold-Violet Energy Flow Rings & Concentric Tide-Court Floor.
// Golden Sources (read-only): tideCrown.ts, tideMasonry.ts, painterly/tideCourt.ts, painterly/relic.ts.
// surface_mode:
//   0 = sandstone (warm gilded ancient sandstone masonry with brushed gold chamfer inlays)
//   1 = bronze    (brushed antique sanctuary bronze with crevices patina & sharp sunset glint)
//   2 = lora_ring (animated LoRA low-rank gold-violet energy flow gyro-rings)
//   3 = court     (concentric tideCourt.ts stone courses + 6-point brass compass + travelling tide mark)
uniform sampler2D brush_voronoi_tex : filter_linear_mipmap, repeat_enable;
uniform sampler2D ashlar_tex : source_color, filter_linear_mipmap, repeat_enable;

uniform int surface_mode = 0;
uniform vec3 stone_tint : source_color = vec3(0.84, 0.75, 0.62);
uniform vec3 bronze_tint : source_color = vec3(0.88, 0.67, 0.34);
uniform vec3 gold_energy_color : source_color = vec3(1.0, 0.79, 0.35);
uniform vec3 violet_energy_color : source_color = vec3(0.70, 0.45, 1.0);

uniform float flow_speed : hint_range(0.0, 6.0) = 1.35;
uniform float rank_intensity : hint_range(0.0, 2.5) = 1.25;
uniform float gilded_inlay : hint_range(0.0, 1.0) = 0.55;
uniform float bronze_sheen : hint_range(0.0, 1.5) = 0.85;
uniform float brush_relief : hint_range(0.0, 0.5) = 0.18;
uniform float waterline = -9999.0;
uniform float court_radius : hint_range(4.0, 48.0) = 24.0;
uniform bool use_vertex_color = true;

varying vec3 v_world;
varying vec3 v_local;
varying vec3 v_normal;
varying vec4 v_vert_color;
varying float v_metal_mask;

// Unparametrized Mikkelsen surface-gradient micro-brushwork normal perturbation (zero tangent dependency!)
vec3 tidal_perturb_normal(vec3 n, vec3 world_pos, float height_val, float strength) {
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
	if (g_len > 2.2) {
		scaled *= 2.2 / g_len;
	}
	return normalize(n - scaled * strength);
}

float court_stroke(float dist, float half_width, float px) {
	return (1.0 - smoothstep(max(0.0, half_width - px * 0.6), half_width + px * 0.6, abs(dist)))
		* min(1.0, (half_width * 2.0) / max(px, 0.0005));
}

void vertex() {
	v_world = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	v_local = VERTEX;
	v_normal = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
	v_vert_color = COLOR;
}

void fragment() {
	vec3 wn = normalize(v_normal);
	vec3 an = abs(wn);
	vec3 V = normalize(CAMERA_POSITION_WORLD - v_world);
	float cam_dist = length(CAMERA_POSITION_WORLD - v_world);
	float relief_fade = 1.0 - smoothstep(14.0, 68.0, cam_dist);

	vec2 tri_uv = an.y > max(an.x, an.z)
		? v_world.xz
		: vec2(an.x > an.z ? v_world.z : v_world.x, v_world.y);

	vec3 vcol = use_vertex_color ? v_vert_color.rgb : vec3(1.0);
	vec3 alb = stone_tint * vcol;
	vec3 extra_emiss = vec3(0.0);
	float metal = 0.0;
	float rough = 0.84;
	float spec = 0.14;
	float relief_h = 0.0;

	if (surface_mode == 2) {
		// ----------------------------------------------------------------------
		// Mode 2: Animated LoRA Low-Rank Gold-Violet Energy Flow Gyro-Rings
		// ----------------------------------------------------------------------
		float theta = atan(v_local.z, v_local.x + 0.00001);
		float tau = 6.2831853;
		float rad_xz = length(v_local.xz);
		float px_ang = max(fwidth(theta), 0.0015);

		// Brushed antique bronze alloy body with circumferential lathe grain
		float brushed = aNoise(vec2(theta * 14.0 + v_local.y * 6.0, rad_xz * 18.0));
		float patina = smoothstep(0.56, 0.82, aNoise3(v_local * 3.4 + vec3(2.1, 0.7, -1.3)));
		vec3 bronze_base = bronze_tint * vcol * (0.82 + 0.34 * brushed);
		bronze_base = mix(bronze_base, bronze_base * vec3(0.46, 0.52, 0.68), patina * 0.42);

		// Engraved astrolabe degree ticks (36 major + 72 minor) & central recessed low-rank energy channel
		float tick_36 = abs(fract((theta / tau + 0.5) * 36.0) - 0.5);
		float tick_72 = abs(fract((theta / tau + 0.5) * 72.0) - 0.5);
		float major_tick = 1.0 - smoothstep(0.04, 0.09 + px_ang * 1.5, tick_36);
		float minor_tick = (1.0 - smoothstep(0.03, 0.07 + px_ang * 2.0, tick_72)) * 0.55;
		float engrave = clamp(major_tick + minor_tick, 0.0, 1.0);

		// Recessed midline band around ring cross-section (works cleanly on both UV-mapped GLB & TorusMesh!)
		float band_y = abs(fract(UV.y * 2.0 + 0.25) - 0.5) * 2.0;
		float local_mid = abs(wn.y);
		float channel_dist = min(band_y, 1.0 - smoothstep(0.0, 0.48, local_mid));
		float rune_track = 1.0 - smoothstep(0.18, 0.46, channel_dist);
		float rim_bezel = smoothstep(0.38, 0.52, channel_dist) * (1.0 - smoothstep(0.58, 0.72, channel_dist));

		// Dual counter-propagating LoRA ΔW = B·A low-rank energy harmonics (gold + astral violet)
		float t_flow = TIME * flow_speed;
		float wave_a = 0.5 + 0.5 * sin(theta * 3.0 - t_flow * 2.15 + v_local.y * 2.4);
		float wave_b = 0.5 + 0.5 * sin(theta * 5.0 + t_flow * 1.65 - rad_xz * 1.8);
		float packet_g = pow(0.5 + 0.5 * cos(theta * 2.0 - t_flow * 1.40), 5.0);
		float packet_v = pow(0.5 + 0.5 * cos(theta * 3.0 + t_flow * 1.15 + 1.2), 4.0);
		float harmonic = clamp(wave_a * 0.52 + wave_b * 0.48, 0.0, 1.0);

		vec3 flow_col = mix(violet_energy_color, gold_energy_color, smoothstep(0.24, 0.78, wave_a * 0.65 + packet_g * 0.55 - packet_v * 0.25));
		float active_r = clamp(rank_intensity, 0.0, 2.5);
		float energy_gate = smoothstep(0.02, 0.30, active_r);
		float track_glow = rune_track * (0.38 + 0.62 * harmonic + 0.85 * packet_g + 0.45 * packet_v);
		float tick_glow = engrave * (0.32 + 0.68 * wave_b) * (0.55 + 0.45 * rune_track);

		// Dark twilight-indigo recessed enamel groove contrasting against molten gold/violet runes
		vec3 recess_col = vec3(0.08, 0.07, 0.16);
		alb = mix(bronze_base, recess_col, rune_track * 0.82);
		alb = mix(alb, bronze_base * 1.26, rim_bezel * 0.75);
		alb = mix(alb, flow_col, clamp((track_glow * 0.68 + tick_glow * 0.55) * energy_gate, 0.0, 0.92));

		// Chroma-preserving luminous low-rank energy emission + subtle twilight Fresnel aura
		float fres = pow(1.0 - max(dot(wn, V), 0.0), 2.6);
		float e_scale = (active_r / (1.0 + active_r * 0.28));
		vec3 aura_col = mix(violet_energy_color, gold_energy_color, 0.45 + 0.55 * wave_a);
		extra_emiss = flow_col * (track_glow * 0.88 + tick_glow * 0.52) * e_scale;
		extra_emiss += aura_col * fres * (0.24 + 0.36 * energy_gate) * max(e_scale, 0.25);

		metal = mix(0.86, 0.22, rune_track * energy_gate);
		rough = mix(0.28, 0.16, rune_track * energy_gate);
		spec = 0.78;
		relief_h = brushed * 0.35 - rune_track * 0.45 - engrave * 0.32 + rim_bezel * 0.28;
	} else if (surface_mode == 1) {
		// ----------------------------------------------------------------------
		// Mode 1: Brushed Antique Sanctuary Bronze (pilasters, braziers, capitals)
		// ----------------------------------------------------------------------
		vec3 vor = texture(brush_voronoi_tex, tri_uv * 0.38).rgb;
		float brush_grain = aNoise(vec2(tri_uv.x * 9.5, tri_uv.y * 2.4 + vor.b * 0.8));
		float patina = smoothstep(0.50, 0.78, aNoise3(v_world * 0.85 + vec3(vor.b)));
		vec3 base_b = bronze_tint * vcol * (0.80 + 0.32 * brush_grain) * (0.90 + 0.20 * vor.r);
		// Subtle antique verdigris-plum crevice patina (`relic.ts` bronze)
		alb = mix(base_b, base_b * vec3(0.46, 0.64, 0.60), patina * 0.46);
		float edge_hi = smoothstep(0.08, 0.24, vor.g) * (1.0 - smoothstep(0.24, 0.42, vor.g));
		alb += bronze_tint * edge_hi * 0.16;

		float fres = pow(1.0 - max(dot(wn, V), 0.0), 2.8);
		extra_emiss = mix(vec3(0.16, 0.10, 0.05), gold_energy_color * 0.22, uDusk) * fres * bronze_sheen;
		metal = 0.88;
		rough = 0.30;
		spec = 0.74;
		relief_h = brush_grain * 0.45 + vor.g * 0.35;
	} else if (surface_mode == 3) {
		// ----------------------------------------------------------------------
		// Mode 3: 1:1 Port of `painterly/tideCourt.ts` Concentric Courtyard Floor
		// ----------------------------------------------------------------------
		float scale_k = 24.0 / max(court_radius, 4.0);
		vec2 p = v_local.xz * scale_k;
		float r = max(0.001, length(p));
		float pixel = max(0.002, 0.7 * (length(dFdx(p)) + length(dFdy(p))));
		float a = atan(p.y, p.x + 0.00001);
		float tau = 6.2831853;

		float row = floor(r / 1.55);
		float blocks = max(6.0, 6.0 * floor(row * 0.75 + 1.0));
		float cell = (a / tau + 0.5) * blocks + 0.5 * mod(row, 2.0);
		float seed = aHash(vec2(row, mod(floor(cell), blocks)));
		float radial = fract(r / 1.55) * 1.55;
		float along = (fract(cell) - 0.5) * tau * r / blocks;
		float joint = min(min(radial, 1.55 - radial), (tau * r * 0.5) / blocks - abs(along));
		float fleck = aNoise(p * vec2(1.1, 3.5) + aNoise(p * 0.65));

		vec3 slate_c = vec3(0.31, 0.35, 0.40);
		vec3 sand_c = stone_tint * vcol * vec3(0.76, 0.72, 0.64);
		vec3 stone = mix(slate_c, sand_c, 0.22 + 0.58 * seed);
		stone *= 0.93 + 0.09 * smoothstep(0.42, 0.55, fleck) + 0.07 * aNoise(p * 0.55);

		float border = min(abs(r - 9.3), abs(r - 21.7));
		stone *= mix(vec3(1.0), vec3(0.48, 0.58, 0.72), 1.0 - smoothstep(0.55, 0.58 + pixel, border));
		float joint_hi = court_stroke(joint - 0.076, 0.046, pixel);
		float joint_lo = court_stroke(joint, 0.027, pixel);
		stone *= 1.0 + 0.17 * joint_hi - 0.58 * joint_lo;

		// 6-point brushed-brass compass spears, diamond inlays & undulating travelling tide mark
		float fold = mod(a + tau / 12.0, tau / 6.0) - tau / 12.0;
		vec2 ray = vec2(cos(fold), abs(sin(fold))) * r;
		float spear = max(ray.y - 0.23 * (8.95 - ray.x), 2.15 - ray.x);
		float diamond = abs(r - 21.7) + abs(sin(a * 12.0)) * 1.7;
		float ripple = r - 15.5 - 0.62 * sin(6.0 * a) - 0.16 * sin(18.0 * a);
		float lines = min(min(abs(border - 0.47), abs(r - 2.12)), abs(r - 24.15));
		float inset = min(lines - 0.068, min(spear, diamond - 0.39));

		vec3 brass = mix(bronze_tint * 0.45, bronze_tint * 1.15, 0.22 + 0.50 * fleck + 0.25 * step(0.0, fold));
		float brass_mask = 1.0 - smoothstep(-0.025 - pixel * 0.5, pixel * 0.5, inset);
		stone *= 1.0 - 0.60 * court_stroke(inset, 0.05, pixel);
		stone = mix(stone, brass, brass_mask);
		stone = mix(stone, vec3(0.08, 0.11, 0.17), court_stroke(ripple, 0.135, pixel));

		// Animated travelling gold-violet tide resonance ring
		float tide = pow(0.5 + 0.5 * cos(3.0 * a - TIME * flow_speed * 0.55), 7.0);
		float mark = court_stroke(ripple, 0.065, pixel) * (0.24 + tide * 0.78)
			+ (1.0 - smoothstep(0.16, 0.19 + pixel, diamond)) * 0.46;
		vec3 tide_col = mix(violet_energy_color, gold_energy_color, 0.35 + 0.65 * tide);
		extra_emiss = tide_col * mark * clamp(rank_intensity * 0.85, 0.25, 1.65);

		alb = stone;
		metal = brass_mask * 0.82;
		rough = mix(0.84, 0.26, brass_mask);
		spec = mix(0.12, 0.72, brass_mask);
		relief_h = fleck * 0.25 + brass_mask * 0.22 - joint_lo * 0.55;
	} else {
		// ----------------------------------------------------------------------
		// Mode 0: Warm Gilded Ancient Sandstone (`tideCrown.ts` + `tideMasonry.ts`)
		// ----------------------------------------------------------------------
		vec3 tex_ash = texture(ashlar_tex, tri_uv * 0.22).rgb;
		vec3 vor = texture(brush_voronoi_tex, tri_uv * 0.16).rgb;

		// Subtle horizontal Roman travertine sedimentary veining
		float vein_n = aNoise(vec2(tri_uv.x * 0.42, v_world.y * 1.45 + vor.b * 0.65));
		float travertine = 0.90 + 0.18 * smoothstep(0.28, 0.74, vein_n);

		// Dressed running-bond block courses with gilded architectural inlay fillets
		vec2 block_sz = an.y > 0.65 ? vec2(1.42, 1.12) : vec2(1.36, 0.64);
		vec2 g = tri_uv / block_sz;
		float row_i = floor(g.y);
		g.x += 0.5 * mod(row_i, 2.0) + 0.28 * aHash(vec2(row_i, 5.0));
		vec2 f = fract(g);
		vec2 edge_m = min(f, 1.0 - f) * block_sz;
		float joint = min(edge_m.x, edge_m.y);
		float b_seed = aHash(floor(g) + 11.0);

		vec3 warm_sand = stone_tint * vcol * mix(0.84, 1.12, b_seed) * travertine;
		vec3 dressed = mix(warm_sand, tex_ash * stone_tint * vcol * 1.14, 0.56);
		dressed *= 0.92 + 0.16 * vor.b;

		// Crisp recessed slate-plum bed joint + subtle sunlit chamfer highlight
		float joint_dark = 1.0 - smoothstep(0.0, 0.036, joint);
		float chamfer_hi = smoothstep(0.028, 0.062, joint) * (1.0 - smoothstep(0.062, 0.125, joint));
		dressed = mix(dressed, dressed * vec3(0.46, 0.44, 0.56), joint_dark * 0.62);
		dressed *= 1.0 + chamfer_hi * 0.09;

		// Subtle inlaid brushed antique-bronze frieze & cornice trim every 4th horizontal course!
		float course_band = abs(fract(v_world.y * 0.36 + 0.12) - 0.5);
		float frieze = (1.0 - smoothstep(0.015, 0.048, course_band)) * (1.0 - smoothstep(0.55, 0.85, an.y));
		float inlay_mask = clamp(frieze * gilded_inlay, 0.0, 1.0);
		vec3 gold_fillet = bronze_tint * (0.90 + 0.24 * vor.b);
		alb = mix(dressed, gold_fillet, inlay_mask);

		metal = inlay_mask * 0.78;
		rough = mix(0.86, 0.28, inlay_mask);
		spec = mix(0.14, 0.68, inlay_mask);
		relief_h = vor.b * 0.34 + vor.r * 0.22 - joint_dark * 0.48 + inlay_mask * 0.20;
	}

	// Optional waterline mineral damp band (when standing in tidal mirror pool!)
	if (waterline > -9000.0) {
		float wet_t = smoothstep(waterline - 0.15, waterline + 0.32, v_world.y + 0.08 * aNoise(v_world.xz * 2.8));
		alb = mix(alb * vec3(0.52, 0.58, 0.64), alb, wet_t);
		rough = mix(0.24, rough, wet_t);
	}

	alb *= mix(1.0, 0.84, u_wetness * 0.55);

	// Crisp micro-brushwork normal perturbation (safely converted to view-space NORMAL!)
	vec3 wn_pert = tidal_perturb_normal(wn, v_world, relief_h, brush_relief * relief_fade);
	NORMAL = normalize((VIEW_MATRIX * vec4(wn_pert, 0.0)).xyz);

	ALBEDO = alb;
	METALLIC = metal;
	ROUGHNESS = mix(rough, 0.22, u_wetness * 0.65);
	SPECULAR = mix(spec, 0.62, u_wetness * 0.5);

	// Rich twilight warm-vs-cool hemisphere bounce: cool lavender-indigo shadows + warm gilded floor bounce
	vec3 sky_amb = alb * stoneSkyFill(wn_pert);
	vec3 warm_hearth = alb * mix(vec3(0.08, 0.055, 0.03), vec3(0.18, 0.10, 0.045), uDusk) * (0.45 + 0.55 * (1.0 - max(wn_pert.y, 0.0)));
	EMISSION = sky_amb + warm_hearth + extra_emiss;

	FOG = air_fog(v_world, CAMERA_POSITION_WORLD);
	v_metal_mask = metal;
}

void light() {
	float ndotl = dot(NORMAL, LIGHT);
	if (LIGHT_IS_DIRECTIONAL) {
		float sun = smoothstep(-0.06, 0.48, ndotl) * ATTENUATION;
		DIFFUSE_LIGHT += ALBEDO * cloudSun() * sun;

		// Brushed antique-bronze & gilded-sandstone directional specular sheen (`joinery.ts` anti-aliased glint!)
		float sheen_w = clamp(v_metal_mask * bronze_sheen + 0.14 * (1.0 - v_metal_mask), 0.0, 1.5);
		if (sheen_w > 0.02) {
			vec3 h = normalize(LIGHT + VIEW);
			float ndoth = max(dot(NORMAL, h), 0.0);
			float broad_gold = pow(ndoth, mix(22.0, 38.0, v_metal_mask)) * 0.34;
			float band = dot(reflect(-VIEW, NORMAL), LIGHT);
			float aa = min(0.14, fwidth(band) + 0.008);
			float crisp = smoothstep(0.84 - aa, 0.93 + aa, band) * v_metal_mask * 0.95;
			vec3 spec_tint = mix(vec3(1.0, 0.88, 0.68), vec3(1.0, 0.68, 0.28), v_metal_mask);
			SPECULAR_LIGHT += spec_tint * cloudSun() * (broad_gold + crisp) * sheen_w * sun;
		}
	} else {
		// Rich brazier & twilight sanctuary lantern wrap lighting + warm bronze catchlight
		float w = (0.48 + 0.52 * max(ndotl, 0.0)) * ATTENUATION;
		DIFFUSE_LIGHT += ALBEDO * (LIGHT_COLOR / PI) * w * 1.32;
		if (v_metal_mask > 0.10) {
			vec3 h = normalize(LIGHT + VIEW);
			float p_spec = pow(max(dot(NORMAL, h), 0.0), 32.0) * v_metal_mask * bronze_sheen * ATTENUATION;
			SPECULAR_LIGHT += (LIGHT_COLOR / PI) * vec3(1.0, 0.78, 0.42) * p_spec * 0.95;
		}
	}
}
