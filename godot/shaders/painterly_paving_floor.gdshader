shader_type spatial;
// Painterly shader pipeline adapted from Small Magic v2.2.1 (MIT, Copyright (c) 2026 Patch) for Skyvale.
render_mode blend_mix, depth_draw_opaque, cull_back, ambient_light_disabled;

#include "res://shaders/painterly_air.gdshaderinc"

// ==============================================================================
// Qinglan Chronicles — 1:1 Three.js Painterly Paving & Architectural Floor Shader
// Golden Sources (read-only):
//   CampPaving.ts, AdventureCommons.ts, PortalPaving.ts,
//   painterly/masonry.ts, cutStone.ts, relief.ts, lodgePaint.ts,
//   windStone.ts, tideCourt.ts, mirrorCauseway.ts, strongholdHalls.ts
//
// paving_mode:
//   0 = Town Irregular Flagstones   (CampPaving / AdventureCommons / wechat-ground.png)
//   1 = Castle Hall Inlaid Ashlar   (strongholdHalls.ts / cutStone floor / masonry inlay)
//   2 = Portal & Sanctuary Mosaic   (PortalPaving.ts / tideCourt.ts / astrolabe)
//   3 = Sky City Carved Ivory       (windStone.ts ivory limestone + sky-blue glazed trim)
//   4 = Harbor & Bridge Cobblestone (quay / rainBridge hand-dressed damp granite cobbles)
//
// Vertex Attribute Contract (backwards-compatible with standard Box/Cylinder/Plane meshes!):
//   COLOR.rgb  = per-stone / per-part pigment tint & shadeProfile course/bevel value
//   COLOR.a    = paving-vs-meadow edge blend weight (1.0 = solid stone, 0.0 = outer apron meadow)
//   CUSTOM0.x  = part_kind:
//                  0.0 = procedural paving deck (driven by paving_mode)
//                  1.0 = physical 3D beveled flagstone / stepping stone slab
//                  2.0 = physical dressed perimeter kerb / stepped riser
//                  3.0 = recessed brushed bronze / gilt inlay channel or medallion
//                  4.0 = glazed ceramic / slate / turquoise rune inlay accent
//   CUSTOM0.y  = per-block deterministic stone_seed (0.0..1.0)
//   CUSTOM0.z  = local scale / radial hint
//   CUSTOM0.w  = 1.0 when CUSTOM0 is populated (0.0 on generic Godot primitives)
// ==============================================================================

uniform int paving_mode = 0;
uniform bool bellwind_banks = false;
uniform bool sunlit_court = false;
varying vec3 v_lit_fill;
uniform vec3 stone_tint : source_color = vec3(0.86, 0.81, 0.71);
uniform vec3 mortar_tint : source_color = vec3(0.36, 0.34, 0.31);
uniform vec3 inlay_tint : source_color = vec3(0.20, 0.35, 0.42);
uniform vec3 brass_tint : source_color = vec3(0.87, 0.65, 0.31);

uniform float moss_amount : hint_range(0.0, 1.0) = 0.25;
uniform float wetness : hint_range(0.0, 1.0) = 0.0;
uniform float edge_softness : hint_range(0.0, 1.0) = 0.38;
uniform float pattern_scale : hint_range(0.25, 3.0) = 1.0;
uniform float inlay_strength : hint_range(0.0, 1.0) = 0.65;
uniform float sheen_strength : hint_range(0.0, 1.5) = 0.35;
uniform float waterline = -9999.0;
uniform float mosaic_radius : hint_range(2.0, 48.0) = 12.0;
uniform bool use_vertex_color = true;
// Periodic limestone data. RG stores the tangent slope, B the quarry
// pigment, A the mineral beds. Read as linear data, including the mips.
uniform sampler2D quarry : repeat_enable, filter_linear_mipmap_anisotropic;

varying vec3 v_world;
varying vec3 v_local;
varying vec3 v_normal;
varying vec4 v_vert_color;
varying flat vec4 v_part_data;
varying float v_metal_mask;
varying float v_sheen_mask;
varying float v_wet_mask;

// ------------------------------------------------------------------------------
// Analytical anti-aliased line / stroke helpers (ZERO inverted smoothstep UB!)
// Exact port of relief.ts `reliefLine`, tideCourt.ts `courtStroke`, windStone.ts `vein`.
// ------------------------------------------------------------------------------
float paving_stroke(float dist, float half_w, float px) {
	float p = max(px, 0.0005);
	float hw = max(half_w, 0.0005);
	float lo = max(0.0, hw - p * 0.55);
	float hi = max(lo + 0.0005, hw + p * 0.55);
	return (1.0 - smoothstep(lo, hi, abs(dist))) * min(1.0, (hw * 2.0 + 0.004) / p);
}

float paving_repeat(float t) {
	return abs(fract(t + 0.5) - 0.5);
}

float paving_vein(float coord, float w, float fp_in) {
	float fp = max(0.0005, fp_in);
	float lo = max(0.0, w - 0.40 * fp);
	float hi = max(lo + 0.0005, w + 0.52 * fp);
	return (1.0 - smoothstep(lo, hi, abs(coord))) * min(1.0, (2.0 * w + 0.006) / fp);
}

vec2 p_hash22(vec2 p) {
	vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
	q += dot(q, q.yzx + 33.33);
	return fract((q.xx + q.yz) * q.zy);
}

// 2D Irregular Flagstone Voronoi with exact perpendicular bisector distance to joint
void flagstone_cells(vec2 p, float jitter, out float edge_d, out float cell_seed, out vec2 edge_dir) {
	vec2 n = floor(p);
	vec2 f = fract(p);
	vec2 mg = vec2(0.0);
	vec2 mr = vec2(0.0);
	float md = 8.0;

	for (int j = -1; j <= 1; j++) {
		for (int i = -1; i <= 1; i++) {
			vec2 g = vec2(float(i), float(j));
			vec2 o = 0.5 + (p_hash22(n + g) - 0.5) * jitter;
			vec2 r = g + o - f;
			float d = dot(r, r);
			if (d < md) {
				md = d;
				mr = r;
				mg = g;
			}
		}
	}

	float min_edge = 8.0;
	vec2 best_dir = vec2(0.0, 1.0);
	for (int j = -1; j <= 1; j++) {
		for (int i = -1; i <= 1; i++) {
			vec2 g = mg + vec2(float(i), float(j));
			vec2 o = 0.5 + (p_hash22(n + g) - 0.5) * jitter;
			vec2 r = g + o - f;
			vec2 dr = r - mr;
			float dr2 = dot(dr, dr);
			if (dr2 > 1e-5) {
				vec2 dn = dr * inversesqrt(dr2);
				float d = dot(0.5 * (mr + r), dn);
				if (d < min_edge) {
					min_edge = d;
					best_dir = dn;
				}
			}
		}
	}

	edge_d = max(min_edge, 0.0);
	cell_seed = aHash(n + mg + vec2(11.3, 27.9));
	edge_dir = best_dir;
}

// Unparametrized Mikkelsen surface-gradient normal perturbation for crisp chamfer catchlights
// Evaluates screen-space derivatives uniformly before any gating to guarantee zero quad artifacts!
vec3 paving_perturb_normal(vec3 n, vec3 world_pos, float height_val, float strength) {
	vec3 dpdx = dFdx(world_pos);
	vec3 dpdy = dFdy(world_pos);
	float dhdx = dFdx(height_val);
	float dhdy = dFdy(height_val);
	if (strength <= 0.0005) {
		return n;
	}
	vec3 r1 = cross(dpdy, n);
	vec3 r2 = cross(n, dpdx);
	float det = dot(dpdx, r1);
	float abs_det = abs(det);
	if (abs_det < 1e-7) {
		return n;
	}
	vec3 surf_grad = sign(det) * (dhdx * r1 + dhdy * r2);
	vec3 scaled = surf_grad / max(abs_det, 1e-5);
	float g_len = length(scaled);
	if (g_len > 1.85) {
		scaled *= 1.85 / g_len;
	}
	return normalize(n - scaled * strength);
}

void vertex() {
	v_world = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	v_local = VERTEX;
	v_normal = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
	v_vert_color = COLOR;
	if (CUSTOM0.w > 0.5) {
		v_part_data = CUSTOM0;
	} else {
		v_part_data = vec4(0.0, 0.45, 0.0, 0.0);
	}
}

void fragment() {
	vec3 wn = normalize(v_normal);
	vec3 an = abs(wn);
	vec3 V = normalize(CAMERA_POSITION_WORLD - v_world);
	vec3 sun_dir = normalize(u_sun_dir + vec3(0.0001));
	float cam_dist = length(CAMERA_POSITION_WORLD - v_world);
	float relief_fade = 1.0 - smoothstep(10.0, 48.0, cam_dist);
	float detail_fade = 1.0 - smoothstep(22.0, 88.0, cam_dist);

	vec2 tri_coord = an.y > max(an.x, an.z)
		? v_world.xz
		: vec2(an.x > an.z ? v_world.z : v_world.x, v_world.y);

	// Precompute ALL screen-space derivatives in uniform control flow (zero Mobile GPU quad-seam spikes!)
	float px_world = max(0.0015, 0.65 * (length(dFdx(v_world.xz)) + length(dFdy(v_world.xz))));
	vec2 uv_fw = max(fwidth(UV), vec2(0.0015));
	float uv_px_max = max(uv_fw.x, uv_fw.y);
	float local_x_px = max(0.001, fwidth(v_local.x / 3.06));
	vec2 mosaic_p = v_local.xz * (12.0 / max(mosaic_radius, 2.0)) * pattern_scale;
	float mosaic_px = max(0.002, 0.70 * (length(dFdx(mosaic_p)) + length(dFdy(mosaic_p))));
	float r_loc_all = length(v_local.xz);
	float r_loc_px = max(0.002, fwidth(r_loc_all));
	vec2 rot_p_all = mat2(vec2(0.7071, 0.7071), vec2(-0.7071, 0.7071)) * v_world.xz * (0.68 * pattern_scale);
	vec2 rot_fw_all = max(fwidth(rot_p_all), vec2(0.0005));

	vec3 v_rgb = use_vertex_color ? v_vert_color.rgb : vec3(1.0);
	float edge_alpha = use_vertex_color ? v_vert_color.a : 1.0;

	float part_kind = v_part_data.x;
	float part_seed = v_part_data.y;
	vec2 bed_uv = mat2(vec2(0.951,0.309),vec2(-0.309,0.951))*tri_coord;
	vec4 bed = texture(quarry,bed_uv*0.295+part_seed*vec2(1.51,2.48));
	vec4 strata = texture(quarry,vec2(-bed_uv.y,bed_uv.x)*0.164+part_seed);
	float mottling = bed.b*0.68+strata.b*0.32-0.53;
	float erosion = clamp(0.62*bed.a + 0.38*strata.a,0.0,1.0);

	// Calm painterly broad wash (NO high-frequency static!)
	float broad_wash = aNoise(v_world.xz * 0.22 + vec2(3.7, -6.1));
	float brush_soft = aNoise(tri_coord * vec2(1.45, 2.35) + vec2(broad_wash * 0.45, part_seed * 7.3));

	vec3 alb = stone_tint * v_rgb;
	vec3 extra_emiss = vec3(0.0);
	float metal = 0.0;
	float rough = 0.86;
	float spec = 0.12;
	float sheen_w = 0.0;
	float relief_h = 0.0;
	float joint_mask = 0.0;

	if (part_kind > 2.5 && part_kind < 3.5) {
		// ----------------------------------------------------------------------
		// Physical Recessed Brushed Bronze / Gilt Inlay Channel & Medallion
		// Exact port of masonry.ts (vLook < -1.5) & tideCourt.ts brass
		// ----------------------------------------------------------------------
		float brushed = aNoise(tri_coord * vec2(3.2, 11.5) + vec2(part_seed * 5.1, 1.3));
		vec3 dark_bronze = brass_tint * vec3(0.50, 0.36, 0.24);
		vec3 lit_bronze = brass_tint * vec3(1.16, 1.06, 0.86);
		alb = mix(dark_bronze, lit_bronze, 0.28 + 0.52 * brushed + 0.14 * part_seed) * v_rgb;

		// Subtle recessed dark hairline bordering the brass inlay channel
		float hairline = paving_stroke(min(UV.x, 1.0 - UV.x), 0.045, max(uv_fw.x, 0.002));
		alb *= 1.0 - 0.38 * hairline * detail_fade;

		// Subtle warm patina in corners
		float pat = smoothstep(0.62, 0.88, aNoise(v_world.xz * 1.4 + part_seed * 9.0));
		alb = mix(alb, alb * vec3(0.62, 0.78, 0.74), pat * 0.22);

		metal = 0.84;
		rough = 0.28;
		spec = 0.76;
		sheen_w = 0.85;
		relief_h = brushed * 0.18 - hairline * 0.35;
	} else if (part_kind > 3.5) {
		// ----------------------------------------------------------------------
		// Physical Glazed Ceramic / Slate / Turquoise Inlay Trim Accent
		// Exact port of masonry.ts glazed stone, windStone.ts ceramic & cavern-bridge inlay
		// ----------------------------------------------------------------------
		vec2 ink = tri_coord * vec2(2.2, 5.4) + vec2(part_seed * 4.3, 2.1);
		float glaze_wash = aNoise(ink + 0.19 * aNoise(ink.yx));
		alb = inlay_tint * v_rgb * (0.86 + 0.20 * glaze_wash + 0.08 * part_seed);

		float edge_u = min(min(UV.x, 1.0 - UV.x), min(UV.y, 1.0 - UV.y));
		float rim = paving_stroke(edge_u - 0.045, 0.025, max(uv_px_max, 0.002));
		alb += inlay_tint * rim * 0.24 * detail_fade;

		// Subtle luminous turquoise accent in portal/sanctuary mode (cavern-bridge / tideCourt)
		if (paving_mode == 2) {
			extra_emiss = inlay_tint * (0.14 + 0.10 * glaze_wash);
		}
		metal = 0.18;
		rough = 0.30;
		spec = 0.52;
		sheen_w = 0.55;
		relief_h = glaze_wash * 0.16 + rim * 0.22;
	} else if (part_kind > 0.5 && part_kind < 2.5) {
		// ----------------------------------------------------------------------
		// Physical 3D Beveled Flagstone (1.0) & Dressed Perimeter Kerb / Riser (2.0)
		// Exact port of AdventureCommons.ts `shadeProfile` + `cutStone.ts` flags + `masonry.ts:75` lip
		// ----------------------------------------------------------------------
		bool is_kerb = (part_kind > 1.5);
		float tone_shift = (part_seed - 0.5);
		vec3 warm_cool = vec3(1.0 + tone_shift * 0.12, 1.0 + tone_shift * 0.07, 1.0 - tone_shift * 0.08);
		float val_var = mix(0.91, 1.095, part_seed);

		// Mode-authentic stone hue harmony on physical stones
		vec3 base_s = stone_tint * v_rgb * val_var * warm_cool;
		if (paving_mode == 3) {
			// Luminous Sky City carved ivory limestone
			base_s = mix(base_s, base_s * vec3(1.06, 1.05, 1.02), 0.55);
		} else if (paving_mode == 4) {
			// Weathered harbor warm-slate granite
			base_s *= mix(vec3(0.92, 0.90, 0.94), vec3(1.04, 0.98, 0.90), part_seed);
		}

		// Tactile hand-chiseled limestone brushwork & subtle mineral grain on foreground 3D flagstones (zero plain flat slabs!)
		float chisel_wash = clamp(0.48+mottling,0.0,1.0);
		float fine_pore = bed.b;
		base_s *= 0.98 + 0.085*(broad_wash-0.5) + 0.08*(brush_soft-0.5);
		// Real 3D chamfer catchlight: angled bevel facets catch crisp warm sunlight & cool underside contrast!
		float bevel_band = smoothstep(0.16, 0.45, wn.y) * (1.0 - smoothstep(0.76, 0.98, wn.y));
		float sun_dot = dot(wn, sun_dir);
		base_s *= 1.0 + bevel_band * (0.12 + 0.25 * max(sun_dot, 0.0) - 0.10 * max(-sun_dot, 0.0));

		// Dressed-stone rim catchlight & seated-edge crease around top slab perimeter (UV = [0..1] on cap face)
		vec2 uv_edge = min(UV, 1.0 - UV);
		float uv_d = min(uv_edge.x, uv_edge.y);
		float uv_px = max(0.002, uv_px_max);
		float arris_hi = smoothstep(0.025, 0.095, uv_d) * (1.0 - smoothstep(0.095, 0.21, uv_d)) * step(0.85, wn.y);
		float nick = 0.036 * smoothstep(0.57, 0.84, fine_pore) * (1.0 - smoothstep(0.008, 0.044, px_world));
		float cap_rim_ao = (1.0 - smoothstep(0.0, 0.027 + nick, uv_d)) * step(0.85, wn.y);
		float side_base = (1.0 - smoothstep(0.0, 0.62, UV.y)) * (1.0 - smoothstep(0.42, 0.86, wn.y));

		// Masonry upper arris lip on kerbs (`masonry.ts:75`)
		if (is_kerb) {
			float lip = paving_stroke(UV.y - 0.84, 0.032, uv_px) * (1.0 - smoothstep(0.65, 0.92, wn.y));
			base_s += vec3(0.115, 0.088, 0.054) * lip * detail_fade;
		}
		base_s *= 1.0 + arris_hi * 0.052 * detail_fade;
		if (bellwind_banks && !is_kerb && wn.y>0.95) {
			// A worn double chisel mark and a small lozenge in the corners.
			vec2 corner = uv_edge*vec2(1.18,0.9);
			float cut = min(min(corner.x,corner.y),(corner.x+corner.y-0.051)*0.707);
			float px = max(0.0015,uv_px);
			float loss = smoothstep(0.19,0.54,erosion)*detail_fade;
			float trim = paving_stroke(cut-0.043,0.005,px);
			float bright = paving_stroke(cut-0.052,0.004,px);
			vec2 lozenge = abs(corner-vec2(0.090));
			float pin = lozenge.x+lozenge.y;
			float star = 1.0-smoothstep(0.021,0.029+px,pin);
			base_s *= 1.0+loss*(bright*0.17-trim*0.29-0.27*star);
			base_s = mix(base_s,brass_tint*0.85,loss*0.46*(1.0-smoothstep(0.012,0.018+px,pin)));
		}
		// Deep grounding contact-seam AO where flagstone/kerb seats solidly into mortar & turf
		base_s = mix(base_s, mortar_tint * 0.75, max(side_base * 0.58, cap_rim_ao * 0.22));

		// Subtle muted olive-lichen moss tucked sparingly in lower kerb crevices (never neon green!)
		if (moss_amount > 0.005) {
			float moss_n = aNoise(v_world.xz * 0.95 + vec2(part_seed * 6.0, 2.3));
			float moss_zone = max(side_base * 0.72, (1.0 - smoothstep(0.0, 0.09, uv_d)) * step(0.6, wn.y) * 0.40);
			float m_mask = clamp(moss_amount * moss_zone * smoothstep(0.56, 0.86, moss_n) * 0.78, 0.0, 0.52);
			vec3 moss_col = mix(vec3(0.18, 0.25, 0.14), vec3(0.28, 0.34, 0.18), aNoise(v_world.xz * 2.4));
			base_s = mix(base_s, moss_col, m_mask);
		}

		alb = base_s;
		rough = (paving_mode == 1 || paving_mode == 3) ? 0.58 : 0.82;
		spec = (paving_mode == 1 || paving_mode == 3) ? 0.34 : 0.14;
		sheen_w = (paving_mode == 1) ? 0.32 * sheen_strength : 0.14 * sheen_strength;
		relief_h = brush_soft * 0.26 + chisel_wash * 0.22 + arris_hi * 0.34 - side_base * 0.36;
	} else {
		// ----------------------------------------------------------------------
		// Procedural Hand-Chiseled Paving Deck (`part_kind == 0.0`) — 5 Modes
		// ----------------------------------------------------------------------
		if (paving_mode == 0) {
			// ==================================================================
			// MODE 0: Town Irregular Flagstones (`CampPaving` / `wechat-ground.png`)
			// Warm cream-sandstone & golden-ochre irregular polygonal flagstones,
			// cool-blue/mossy-green mortar crevices & sunlit chamfer catchlights!
			// ==================================================================
			vec2 p_uv = v_world.xz * (1.14 * pattern_scale);
			// Gentle domain warp for hand-quarried organic flagstone edges (zero jaggedness!)
			vec2 warp = vec2(
				aNoise(p_uv * 0.48 + vec2(1.7, 5.3)) - 0.5,
				aNoise(p_uv * 0.48 + vec2(9.1, -3.4)) - 0.5
			) * 0.16;
			float edge_d;
			float c_seed;
			vec2 edge_dir;
			flagstone_cells(p_uv + warp, 0.66, edge_d, c_seed, edge_dir);

			// Crisp dressed hand-laid flagstone joints (refined narrow seam, zero thick green gridlines!)
			float px_c = max(0.002, px_world * 1.14 * pattern_scale);
			float joint_w = 0.009 + 0.009*smoothstep(0.54,0.77,erosion);
			float j_lo = max(0.0, joint_w - px_c * 0.55);
			float j_hi = max(j_lo + 0.001, joint_w + px_c * 0.70);
			joint_mask = (1.0 - smoothstep(j_lo, j_hi, edge_d)) * min(1.0, 0.043 / max(px_c, 0.001));

			// Individual per-stone warm cream travertine / sunlit sandstone / soft pearl-slate variation
			vec3 cream_s = stone_tint * vec3(1.07, 1.04, 0.97);
			vec3 ochre_s = stone_tint * vec3(1.01, 0.92, 0.80);
			vec3 cool_s  = stone_tint * vec3(0.86, 0.87, 0.89);
			vec3 slab_col = mix(ochre_s, cream_s, smoothstep(0.16, 0.84, c_seed));
			slab_col = mix(slab_col, cool_s, smoothstep(0.62, 0.94, fract(c_seed * 3.7)) * 0.42);
			slab_col *= v_rgb * mix(0.87, 1.10, fract(c_seed * 2.13));

			// Calm painterly brush wash inside each flagstone (zero noisy TV static!)
			float slab_wash = aNoise(p_uv * vec2(1.9, 2.7) + vec2(c_seed * 17.0, c_seed * 9.0));
			slab_col *= 0.93 + 0.13 * smoothstep(0.30, 0.70, slab_wash) + 0.05 * (broad_wash - 0.5);

			// Directional sunlit chamfer catchlight along beveled flagstone edge!
			float chamfer_zone = smoothstep(0.012, 0.048, edge_d) * (1.0 - smoothstep(0.048, 0.116, edge_d));
			vec2 sun_xz = normalize(sun_dir.xz + vec2(0.0001));
			float bevel_lit = dot(-edge_dir, sun_xz);
			slab_col *= 1.0 + chamfer_zone * (0.22 * bevel_lit + 0.035) * detail_fade;
			slab_col *= 1.0 - 0.18*(1.0-smoothstep(0.0,0.066,edge_d));
			slab_col += vec3(0.125,0.089,0.043)*paving_stroke(edge_d-0.024,0.006,px_c)*max(bevel_lit,0.0)*detail_fade;

			// Recessed mineral stone mortar: warm weathered umber & cool slate-taupe shadow + sparse natural lichen pockets
			vec3 crevice = mix(mortar_tint * vec3(0.74, 0.70, 0.65), vec3(0.30, 0.26, 0.22), 0.48);
			if (moss_amount > 0.005) {
				float m_patch = smoothstep(0.58, 0.88, aNoise(v_world.xz * 0.72 + vec2(4.2, -7.1)));
				vec3 m_col = mix(vec3(0.18, 0.25, 0.14), vec3(0.28, 0.34, 0.18), aNoise(v_world.xz * 2.2));
				crevice = mix(crevice, m_col, clamp(moss_amount * m_patch * 0.68, 0.0, 0.46));
				// Subtle organic lichen whisper only where moss pockets occur
				float creep = (1.0 - smoothstep(0.02, 0.10, edge_d)) * m_patch * moss_amount * 0.28;
				slab_col = mix(slab_col, m_col, clamp(creep, 0.0, 0.32));
			}

			crevice = mix(crevice,slab_col*0.61,0.36);
			alb = mix(slab_col, crevice, joint_mask);
			if (bellwind_banks) {
				vec2 q = abs(v_local.xz);
				float lane = max(min(q.x,q.y)-1.305,abs(max(q.x,q.y)-7.455)-3.26);
				float bedding = 1.0-smoothstep(-0.018,0.018+px_world,lane);
				float border = paving_stroke(lane-0.103,0.011,px_world);
				vec3 bedding_col = mix(stone_tint*vec3(0.51,0.48,0.45),mortar_tint,0.20);
				alb = mix(alb,bedding_col*(0.94+0.19*erosion),bedding);
				alb *= 1.0 - 0.33*border;
				alb += vec3(0.115,0.071,0.028)*paving_stroke(lane-0.121,0.008,px_world)*detail_fade;
			}
			rough = 0.84;
			spec = 0.12;
			sheen_w = 0.14 * sheen_strength;
			relief_h = smoothstep(0.025, 0.12, edge_d) * 0.55 + slab_wash * 0.16;
		} else if (paving_mode == 1) {
			// ==================================================================
			// MODE 1: Castle Hall Inlaid Ashlar & Marble (`strongholdHalls.ts` + `cutStone.ts`)
			// Calm honed sandstone & slate running-bond floor slabs with recessed
			// brass/gold geometric inlays, subtle marble veining & sky sheen!
			// ==================================================================
			vec2 block = vec2(1.53, 1.02) / max(pattern_scale, 0.25);
			vec2 c_grid = tri_coord / block;
			float row = floor(c_grid.y);
			c_grid.x += 0.5 * mod(row, 2.0) + 0.18 * aHash(vec2(row, 3.0));
			vec2 f = fract(c_grid);
			vec2 edges = min(f, 1.0 - f) * block;
			float joint = min(edges.x, edges.y);
			float seed = aHash(floor(c_grid) + vec2(7.0, 13.0));

			vec3 slab = stone_tint * v_rgb * mix(0.86, 1.09, seed);
			// Calm diagonal honed marble / sandstone veining (smooth, zero static!)
			float vein_wave = aNoise(tri_coord * vec2(1.15, 2.10) + vec2(seed * 19.0, broad_wash * 1.4));
			slab *= 0.93 + 0.14 * smoothstep(0.32, 0.68, vein_wave);

			// Alternate subtle honed slate/ochre diamond lozenge inlays (`cutStone.ts:70-80`)
			float brass_mask = 0.0;
			if (an.y > 0.72 && inlay_strength > 0.01) {
				vec2 panel = f - 0.5;
				float lozenge = abs(panel.x) * 1.32 + abs(panel.y);
				float has_inlay = step(0.42, seed) * inlay_strength;
				float loz_fill = (1.0 - smoothstep(0.30, 0.34, lozenge)) * has_inlay;
				float loz_rim = paving_stroke(lozenge - 0.33, 0.022, max(0.002, px_world * 0.9)) * has_inlay;
				vec3 slate_in = mix(inlay_tint, stone_tint * vec3(0.76, 0.70, 0.62), smoothstep(0.55, 0.85, seed));
				slab = mix(slab, slate_in * (0.90 + 0.16 * seed), loz_fill * 0.68);
				// Recessed brushed brass geometric inlay thread along lozenge frame & course borders
				float grid_brass = paving_stroke(abs(fract(v_local.x / 3.06 + 0.5) - 0.5), 0.010, local_x_px) * 0.55;
				brass_mask = clamp(max(loz_rim * 0.88, grid_brass * inlay_strength), 0.0, 1.0) * detail_fade;
				slab = mix(slab, brass_tint * (0.92 + 0.16 * vein_wave), brass_mask);
			}

			// Crisp recessed architectural joint + subtle sunlit chamfer lip
			joint_mask = paving_stroke(joint, 0.020, px_world);
			float chamfer_hi = paving_stroke(joint - 0.048, 0.026, px_world) * detail_fade;
			slab = mix(slab, mortar_tint * 0.62, joint_mask * 0.68);
			slab *= 1.0 + chamfer_hi * 0.10;

			alb = slab;
			metal = brass_mask * 0.82;
			rough = mix(0.48, 0.24, brass_mask);
			spec = mix(0.36, 0.76, brass_mask);
			sheen_w = mix(0.42 * sheen_strength, 0.88, brass_mask) * (1.0 - joint_mask * 0.85);
			relief_h = smoothstep(0.0, 0.055, joint) * 0.45 + vein_wave * 0.14 + brass_mask * 0.12;
		} else if (paving_mode == 2) {
			// ==================================================================
			// MODE 2: Portal & Sanctuary Concentric Mosaic (`PortalPaving` / `tideCourt.ts`)
			// Radial cut-stone wedges + carved stone rings + bronze/turquoise rune inlays!
			// ==================================================================
			vec2 p = mosaic_p;
			float r = max(0.001, length(p));
			float px = mosaic_px;
			float a = atan(p.y, p.x + 0.00001);
			float tau = 6.2831853;

			float ring_step = 1.15;
			float row = floor(r / ring_step);
			float blocks = max(6.0, 6.0 * floor(row * 0.75 + 1.0));
			float cell = (a / tau + 0.5) * blocks + 0.5 * mod(row, 2.0);
			float seed = aHash(vec2(row, mod(floor(cell), blocks)));
			float radial = fract(r / ring_step) * ring_step;
			float along = (fract(cell) - 0.5) * tau * r / blocks;
			float joint = min(min(radial, ring_step - radial), (tau * r * 0.5) / blocks - abs(along));
			if (r < ring_step * 0.96) {
				joint = ring_step - r;
				seed = 0.46;
			}

			float fleck = aNoise(p * vec2(1.2, 2.8) + aNoise(p * 0.55));
			vec3 slate_c = stone_tint * vec3(0.68, 0.74, 0.80);
			vec3 sand_c  = stone_tint * vec3(1.06, 1.01, 0.92);
			vec3 stone = mix(slate_c, sand_c, 0.22 + 0.62 * seed) * v_rgb;
			stone *= 0.92 + 0.12 * smoothstep(0.38, 0.58, fleck) + 0.06 * (broad_wash - 0.5);

			// Carved concentric stone ring borders (`tideCourt.ts:39-40`)
			float border = min(abs(r - 4.6), abs(r - 9.8));
			float band_w = 0.34;
			float band_lo = max(0.0, band_w - px * 0.5);
			float band_hi = max(band_lo + 0.002, band_w + px * 0.7);
			stone = mix(stone, stone * vec3(0.62, 0.74, 0.84), (1.0 - smoothstep(band_lo, band_hi, border)) * 0.65);

			// Crisp bevel catchlight + recessed dark stone joint (`tideCourt.ts:41`)
			float j_hi = paving_stroke(joint - 0.062, 0.036, px);
			joint_mask = paving_stroke(joint, 0.024, px);
			stone *= 1.0 + 0.16 * j_hi * detail_fade - 0.56 * joint_mask;

			// 6-point bronze compass spears + subtle turquoise/bronze rune ring inlays
			float brass_mask = 0.0;
			float rune_mask = 0.0;
			if (an.y > 0.75 && inlay_strength > 0.01) {
				float fold = mod(a + tau / 12.0, tau / 6.0) - tau / 12.0;
				vec2 ray = vec2(cos(fold), abs(sin(fold))) * r;
				float spear = max(ray.y - 0.22 * (4.35 - ray.x), 1.18 - ray.x);
				float diamond = abs(r - 9.8) + abs(sin(a * 12.0)) * 0.95;
				float wave = r - 7.2 - 0.34 * sin(6.0 * a) - 0.09 * sin(18.0 * a);
				float ring_lines = min(min(abs(border - 0.30), abs(r - 1.18)), abs(r - 11.2));
				float inset = min(ring_lines - 0.048, min(spear, diamond - 0.22));

				float i_lo = -0.020 - px * 0.5;
				float i_hi = max(i_lo + 0.002, px * 0.5);
				brass_mask = (1.0 - smoothstep(i_lo, i_hi, inset)) * inlay_strength * detail_fade;
				float groove = paving_stroke(inset, 0.042, px) * inlay_strength;
				vec3 brass_c = mix(brass_tint * 0.54, brass_tint * 1.16, 0.24 + 0.48 * fleck + 0.24 * step(0.0, fold));
				stone *= 1.0 - 0.54 * groove;
				stone = mix(stone, brass_c, brass_mask);

				// Recessed turquoise/enamel rune channel (`tideCourt.ts:52` + `cutStone.ts` enamel)
				float wave_ch = paving_stroke(wave, 0.095, px) * inlay_strength;
				rune_mask = clamp(paving_stroke(wave, 0.042, px) + (1.0 - smoothstep(0.08, 0.14 + px, diamond)) * 0.72, 0.0, 1.0) * inlay_strength * detail_fade;
				stone = mix(stone, vec3(0.06, 0.14, 0.18), wave_ch * 0.85);
				stone = mix(stone, inlay_tint * 1.25, rune_mask * 0.80);
				extra_emiss = inlay_tint * rune_mask * 0.28;
			}

			alb = stone;
			metal = brass_mask * 0.84;
			rough = mix(0.68, 0.24, max(brass_mask, rune_mask * 0.5));
			spec = mix(0.24, 0.76, brass_mask);
			sheen_w = mix(0.28 * sheen_strength, 0.86, brass_mask);
			relief_h = smoothstep(0.0, 0.05, joint) * 0.42 + brass_mask * 0.16 - rune_mask * 0.18;
		} else if (paving_mode == 3) {
			// ==================================================================
			// MODE 3: Sky City Carved Ivory Paving (`windStone.ts`)
			// Luminous warm ivory carved limestone with 45-deg diamond ashlar,
			// delicate sky-blue glazed trim borders & ZERO noisy static!
			// ==================================================================
			vec2 rot_p = rot_p_all;
			float seam = max(paving_vein(paving_repeat(rot_p.x), 0.015, rot_fw_all.x), paving_vein(paving_repeat(rot_p.y), 0.015, rot_fw_all.y));
			float inset = max(paving_vein(paving_repeat(rot_p.x - 0.052), 0.012, rot_fw_all.x), paving_vein(paving_repeat(rot_p.y - 0.052), 0.012, rot_fw_all.y));
			float checker = mod(dot(floor(rot_p), vec2(1.0)), 2.0);
			float c_seed = aHash(floor(rot_p) + vec2(3.1, 8.7));

			vec3 ivory = stone_tint * v_rgb * mix(vec3(0.96, 0.94, 0.90), vec3(1.04, 1.02, 0.98), 0.35 + 0.45 * checker + 0.20 * c_seed);
			float smooth_grain = aNoise(rot_p * 1.6 + vec2(broad_wash * 0.35));
			ivory *= 0.94 + 0.09 * smooth_grain;
			ivory *= 1.0 - 0.34 * seam + 0.11 * inset * detail_fade;

			// Delicate sky-blue glazed ceramic courtyard border bands & hairline gilt inlay
			float glaze_mask = 0.0;
			float gilt_mask = 0.0;
			if (an.y > 0.72 && inlay_strength > 0.01) {
				float band_r = abs(fract(r_loc_all / 4.2 + 0.5) - 0.5) * 4.2;
				glaze_mask = paving_stroke(band_r, 0.12, r_loc_px) * inlay_strength * detail_fade;
				gilt_mask = paving_stroke(abs(band_r) - 0.15, 0.022, r_loc_px) * inlay_strength * detail_fade;
				vec3 sky_glaze = mix(vec3(0.18, 0.52, 0.74), vec3(0.36, 0.74, 0.90), 0.35 + 0.45 * smooth_grain);
				ivory = mix(ivory, sky_glaze, glaze_mask * 0.86);
				ivory = mix(ivory, brass_tint * 1.15, gilt_mask * 0.88);
			}

			joint_mask = seam;
			alb = ivory;
			metal = gilt_mask * 0.82;
			rough = mix(0.56, 0.20, max(glaze_mask, gilt_mask));
			spec = mix(0.32, 0.72, max(glaze_mask, gilt_mask));
			sheen_w = mix(0.36 * sheen_strength, 0.78, max(glaze_mask, gilt_mask));
			relief_h = (1.0 - seam) * 0.35 + inset * 0.22 + smooth_grain * 0.10;
		} else {
			// ==================================================================
			// MODE 4: Harbor & Bridge Cobblestone (`quay` / `rainBridge` / `masonry.ts`)
			// Hand-dressed weathered warm granite cobbles, damp-joint darkening,
			// sand/moss in mortar grooves & crisp sunset specular sheen!
			// ==================================================================
			vec2 cob_size = vec2(0.72, 0.46) / max(pattern_scale, 0.25);
			vec2 p_cob = tri_coord / cob_size;
			// Organic hand-laid course wobble so granite cobbles never look sterile
			float row = floor(p_cob.y);
			p_cob.x += 0.5 * mod(row, 2.0) + 0.28 * aHash(vec2(row, 5.1));
			vec2 jitter_uv = vec2(
				aNoise(tri_coord * 1.35 + vec2(2.3, 7.1)) - 0.5,
				aNoise(tri_coord * 1.35 + vec2(-4.8, 3.7)) - 0.5
			) * 0.12;
			vec2 c_pos = p_cob + jitter_uv;
			vec2 id = floor(c_pos);
			vec2 f = fract(c_pos);
			// Rounded hand-dressed cobble pillow profile (softly chamfered corners!)
			vec2 from_center = abs(f - 0.5) * 2.0;
			vec2 corner_q = max(from_center - vec2(0.68, 0.62), vec2(0.0));
			float rounded_edge = 1.0 - (length(corner_q / vec2(0.32, 0.38)) * 0.32 + max(from_center.x, from_center.y) * 0.68);
			float joint_m = max(rounded_edge, 0.0) * min(cob_size.x, cob_size.y) * 0.5;
			float seed = aHash(id + vec2(17.0, 9.0));

			float px_cob = max(0.002, px_world);
			joint_mask = (1.0 - smoothstep(max(0.0, 0.026 - px_cob * 0.5), max(0.028, 0.036 + px_cob * 0.65), joint_m))
				* min(1.0, 0.14 / max(px_cob, 0.001));

			// Weathered warm granite & coastal sandstone cobble palette
			vec3 gran_warm = stone_tint * vec3(1.04, 0.96, 0.87);
			vec3 gran_cool = stone_tint * vec3(0.80, 0.82, 0.88);
			vec3 cob_col = mix(gran_cool, gran_warm, smoothstep(0.15, 0.85, seed)) * v_rgb;
			cob_col *= mix(0.84, 1.12, fract(seed * 3.17));
			float cob_crown = smoothstep(0.02, 0.16, joint_m);
			cob_col *= 0.90 + 0.16 * cob_crown + 0.07 * (brush_soft - 0.5);

			// Recessed damp mortar grooves with subtle coastal sand & green moss
			vec3 groove_col = mortar_tint * vec3(0.62, 0.64, 0.68);
			float sand_n = aNoise(v_world.xz * 1.4 + vec2(5.1, -2.9));
			groove_col = mix(groove_col, vec3(0.56, 0.47, 0.34), smoothstep(0.50, 0.82, sand_n) * 0.42);
			if (moss_amount > 0.005) {
				float m_n = smoothstep(0.54, 0.84, aNoise(v_world.xz * 1.15 + vec2(-3.2, 6.4)));
				vec3 m_col = mix(vec3(0.18, 0.25, 0.14), vec3(0.28, 0.34, 0.18), aNoise(v_world.xz * 2.6));
				groove_col = mix(groove_col, m_col, clamp(moss_amount * m_n * 0.65, 0.0, 0.48));
			}

			alb = mix(cob_col, groove_col, joint_mask);
			rough = mix(0.76, 0.92, joint_mask);
			spec = mix(0.24, 0.08, joint_mask);
			sheen_w = (0.34 * sheen_strength + 0.25) * (1.0 - joint_mask * 0.80);
			relief_h = cob_crown * 0.58 + brush_soft * 0.14;
		}
	}

	// --------------------------------------------------------------------------
	// Keep pigment and slope independent. Differentiating high-frequency
	// procedural grain produces quad-shaped highlights on shallow views.
	float stone_face = (part_kind < 2.5 && paving_mode != 2) ? smoothstep(0.68,0.97,wn.y) : 0.0;
	float polish = (1.0-smoothstep(0.019,0.094,px_world))*stone_face;
	vec3 quarry_tint = mix(vec3(0.79,0.84,0.94),vec3(1.19,1.13,1.02),erosion);
	alb *= mix(vec3(1.0),quarry_tint*(1.0+0.99*mottling),polish);
	rough = clamp(rough-0.26*mottling*polish,0.14,1.0);

	// Feathered Organic Grass-Edge & Earth Apron Blend (`edge_softness` + `COLOR.a`)
	// Melts town/camp/courtyard paving seamlessly into sunlit meadow grass & earth!
	// --------------------------------------------------------------------------
	if (edge_softness > 0.005 && edge_alpha < 0.995) {
		float edge_noise = aNoise(v_world.xz * 1.35 + vec2(7.3, -4.1)) * 0.65
			+ aNoise(v_world.xz * 3.10 + vec2(-2.9, 5.8)) * 0.35;
		float jitter_w = 0.28 * edge_softness;
		float blend_t = smoothstep(0.10, 0.92, edge_alpha + (edge_noise - 0.5) * jitter_w * 2.2);
		vec3 m_root;
		vec3 m_tip;
		meadow(v_world.xz, m_root, m_tip);
		vec3 earth_edge = mix(vec3(0.45, 0.36, 0.24), vec3(0.58, 0.49, 0.34), broad_wash);
		float grass_tuft = smoothstep(0.16, 0.64, (1.0 - blend_t) + (edge_noise - 0.42) * 0.68);
		vec3 ground_blend = mix(earth_edge, mix(m_root * 1.32, m_tip * 0.92, 0.76), grass_tuft * (0.55 + 0.45 * clamp(moss_amount + 0.42, 0.0, 1.0)));
		alb = mix(ground_blend, alb, blend_t);
		metal *= blend_t;
		sheen_w *= blend_t;
		rough = mix(0.92, rough, blend_t);
	}

	// --------------------------------------------------------------------------
	// Dampness, Harbor Waterline Band & Weather Wetness (`rainBridge` / `cutStone`)
	// --------------------------------------------------------------------------
	float w_eff = clamp(max(wetness, u_wetness), 0.0, 1.0);
	if (waterline > -9000.0) {
		float wl_t = smoothstep(waterline - 0.16, waterline + 0.30, v_world.y + 0.08 * aNoise(v_world.xz * 2.6));
		alb = mix(alb * vec3(0.50, 0.62, 0.60), alb, wl_t);
		w_eff = max(w_eff, (1.0 - wl_t) * 0.88);
	}

	float puddle_mask = 0.0;
	if (w_eff > 0.01) {
		float p_noise = aNoise(v_world.xz * 0.42 + vec2(3.1, -4.7)) * 0.65 + aNoise(v_world.xz * 1.35) * 0.35;
		puddle_mask = smoothstep(0.46, 0.68, p_noise + joint_mask * 0.25) * smoothstep(0.65, 0.92, wn.y) * w_eff;
		alb *= mix(vec3(1.0), vec3(0.66, 0.72, 0.78), w_eff * 0.65);
		alb *= mix(vec3(1.0), vec3(0.76, 0.82, 0.88), puddle_mask * 0.55);
		rough = mix(rough, mix(0.24, 0.07, puddle_mask), w_eff * 0.88);
		spec = mix(spec, 0.82, max(w_eff * 0.65, puddle_mask));
	}

	// Frost dusting in snow weather
	if (u_frost > 0.005) {
		float f_mask = u_frost * smoothstep(0.20, 0.74, wn.y + (aNoise(v_world.xz * 0.85) - 0.5) * 0.52) * 0.76;
		alb = mix(alb, PAINTER_FROST, clamp(f_mask, 0.0, 1.0));
	}

	// Subtle Mikkelsen bevel micro-relief normal perturbation (distance-faded, zero static!)
	float pert_strength = (part_kind > 0.5 ? 0.13 : 0.14) * relief_fade * (1.0 - puddle_mask * 0.82);
	vec3 wn_pert = paving_perturb_normal(wn, v_world, relief_h, pert_strength*mix(1.0,0.17,stone_face));
	vec2 slope = (bed.rg-0.5)*0.46 + vec2(strata.g-0.5,0.5-strata.r)*0.23;
	wn_pert = normalize(wn_pert+vec3(slope.x,0.0,slope.y)*polish*(1.0-puddle_mask));
	NORMAL = normalize((VIEW_MATRIX * vec4(wn_pert, 0.0)).xyz);

	// Subtle honed marble / sky-city / damp sky Fresnel reflection sheen
	float grazing = 1.0 - max(dot(wn_pert, V), 0.0);
	float fres = pow(grazing, 3.0);
	vec3 refl_ray = reflect(-V, wn_pert);
	float r_mu = max(dot(refl_ray, sun_dir), 0.0);
	vec3 sky_env = mix(eveningHaze(u_haze_col, r_mu), cloudSky() * 1.15, clamp(refl_ray.y * 1.4, 0.0, 1.0));
	sky_env = mix(sky_env, u_haze_sun_col * 1.05, pow(r_mu, 5.0) * 0.45);
	float env_w = clamp(sheen_w * (0.04 + 0.18 * fres) + w_eff * (0.08 + 0.34 * fres) + puddle_mask * (0.20 + 0.52 * fres), 0.0, 0.72);

	if (bellwind_banks) {
		vec2 p = vec2(abs(v_world.x), v_world.z);
		// Match the bends in WorldChunk._append_bellwind_banks. Keep the
		// additional trigonometry local to the planted entrance.
		float south = 2.0;
		if (p.x < 6.0 && abs(p.y - 21.70) < 3.4) {
			float along = (p.y - 21.70) / 2.82;
			float side = sign(v_world.x);
			float phase = along * 5.4 + side * 1.75;
			float center = 3.92 + 0.235 * sin(phase) + 0.098 * sin(phase * 2.45);
			float radius = 1.19 + 0.18 * sin(phase * 1.72 - side);
			south = length(vec2((p.x - center) / radius, along));
		}
		float north = length((p - vec2(5.75,8.12)) / vec2(2.48,1.34));
		float edge = min(south, north) + (aNoise(v_world.xz * 5.0) - 0.5) * (south < north ? 0.20 : 0.12);
		float bank = 1.0 - smoothstep(0.91, 1.16, edge+0.42*mottling);
		float shade = 1.0-smoothstep(0.80,1.31,edge+0.28*mottling);
		alb *= vec3(1.0)-vec3(0.36,0.29,0.24)*shade;
		vec3 root;
		vec3 tip;
		meadow(v_world.xz, root, tip);
		alb = mix(alb, mix(root, tip, 0.24 + 0.44 * aNoise(p * vec2(4.1,6.7))), bank);
		sheen_w *= 1.0 - bank;
	}
	ALBEDO = alb;
	METALLIC = metal;
	ROUGHNESS = clamp(rough, 0.06, 0.96);
	SPECULAR = clamp(spec, 0.0, 0.92);

	// Exact Small Magic stoneSkyFill hemisphere (cool sky shadows + subtle grass ground bounce)
	vec3 sky_fill = stoneSkyFill(wn_pert);
	vec3 amb = alb * sky_fill;
	vec3 fill = mix(amb, sky_env, env_w);
	// Move only the warm portion of exterior bounce into the shadowed
	// directional pass. Directly lit paving retains its original energy.
	v_lit_fill = (bellwind_banks || sunlit_court) ? fill * vec3(0.58, 0.48, 0.28) : vec3(0.0);
	EMISSION = fill - v_lit_fill + extra_emiss;
	FOG = air_fog(v_world, CAMERA_POSITION_WORLD);

	v_metal_mask = metal;
	v_sheen_mask = max(sheen_w, w_eff * 0.75);
	v_wet_mask = max(w_eff, puddle_mask);
}

void light() {
	float ndotl = dot(NORMAL, LIGHT);
	if (LIGHT_IS_DIRECTIONAL) {
		float sun = smoothstep(-0.05, 0.50, ndotl) * ATTENUATION;
		// Cool only the umbra. Leave sky fill and fully lit paving unchanged.
		float shade = 1.0 - smoothstep(0.08, 0.82, ATTENUATION);
		DIFFUSE_LIGHT += v_lit_fill * (1.0 - shade);
		DIFFUSE_LIGHT += ALBEDO * (cloudSun() * sun * (1.0 - v_wet_mask * 0.18)
			- vec3(0.105, 0.078, 0.022) * shade);

		float s_w = clamp(v_sheen_mask + v_metal_mask * 0.85, 0.0, 1.5);
		if (s_w > 0.04) {
			vec3 h = normalize(LIGHT + VIEW);
			float ndoth = max(dot(NORMAL, h), 0.0);
			float lobe = pow(ndoth, mix(24.0, 72.0, max(v_metal_mask, v_wet_mask))) * 0.38;
			vec3 s_tint = mix(vec3(1.0, 0.96, 0.88), vec3(1.0, 0.76, 0.36), v_metal_mask);
			SPECULAR_LIGHT += s_tint * cloudSun() * lobe * s_w * sun;
		}
	} else {
		// Warm castle sconce / town lantern / harbor lamp fill + bronze & damp stone catchlight
		float w = (0.44 + 0.56 * max(ndotl, 0.0)) * ATTENUATION;
		DIFFUSE_LIGHT += ALBEDO * (LIGHT_COLOR / PI) * w * 1.18;
		float s_w = clamp(v_metal_mask * 0.95 + v_wet_mask * 0.85 + v_sheen_mask * 0.35, 0.0, 1.4);
		if (s_w > 0.06) {
			vec3 h = normalize(LIGHT + VIEW);
			float ndoth = max(dot(NORMAL, h), 0.0);
			float p_spec = pow(ndoth, mix(22.0, 56.0, max(v_metal_mask, v_wet_mask))) * 0.58 * s_w * ATTENUATION;
			SPECULAR_LIGHT += (LIGHT_COLOR / PI) * p_spec;
		}
	}
}
