shader_type spatial;
// Painterly shader pipeline adapted from Small Magic v2.2.1 (MIT, Copyright (c) 2026 Patch) for Skyvale.
render_mode blend_mix, depth_draw_opaque, cull_disabled, ambient_light_disabled;

#include "res://shaders/painterly_air.gdshaderinc"
#include "res://shaders/windward_valley.gdshaderinc"

// Phase 5A Refined 1:1 Port of Small Magic `painterly/crowns.ts` + `cherry.ts`:
//  - Multi-petal delicate blossom clusters for `is_cherry` (eliminates chunky round pink stars!)
//  - Scalloped leafy silhouette breakup for `kind == 2` interior underpaint (eliminates round blobs!)
//  - Tightened near-camera `CROWN_VIEW` size cap so foreground trees read airy & hand-painted!
uniform bool is_cherry = false;
// Four variations per row. R/G are paint weights, independent of biome tint.
uniform sampler2D canopy_strokes : filter_linear_mipmap, repeat_disable;
uniform vec3 tint_override : source_color = vec3(1.0, 1.0, 1.0);
uniform float frost_response : hint_range(0.0, 1.0) = 1.0;

varying vec2 v_c;
varying flat vec4 v_dab;
varying flat vec3 v_crown;
varying flat vec3 v_centre;
varying flat vec4 v_colour;

void vertex() {
	vec3 w_centre = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	vec3 tree_up = normalize(MODEL_MATRIX[1].xyz);
	v_crown = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
	v_c = UV;

	float turn = CUSTOM0.x;
	float d_seed = CUSTOM0.y;
	float d_kind = CUSTOM0.z;
	float d_sway = CUSTOM0.w;

	// Small Magic gusting wind sway on each brush dab
	float w_str = max(uWind.z, u_wind_strength * 0.55);
	float d_gust = aNoise(w_centre.xz * 0.05 - uWind.xy * TIME * 0.85);
	vec3 sway_off = vec3(0.0);
	sway_off.xz = uWind.xy * w_str * d_sway * (0.05 + 0.28 * d_gust * d_gust)
		* (0.6 + 0.4 * sin(TIME * 1.3 + w_centre.y * 0.7 + d_seed * 6.0));
	sway_off.y = d_sway * 0.03 * sin(TIME * 2.1 + d_seed * 40.0) * w_str;
	w_centre += sway_off;
	v_centre = w_centre;

	// Snow deposit weight passed in v_dab.w for winter spruce sprays
	float snow_w = 0.0;
	if (!is_cherry && d_kind > 0.5 && u_frost > 0.001) {
		float lee = 0.5 - 0.5 * dot(v_crown.xz, uWind.xy);
		snow_w = clamp(u_frost * (0.45 + 0.55 * d_seed) * (0.79 + 0.43 * lee), 0.0, 1.0);
	}

	// Billboard angle aligned with tree vertical axis in view space
	float a = turn + d_sway * 0.16 * sin(TIME * 1.7 + d_seed * 30.0) * w_str;
	vec2 up_v = (VIEW_MATRIX * vec4(tree_up, 0.0)).xy;
	if (dot(up_v, up_v) > 1e-4) {
		a += atan(-up_v.x, up_v.y);
	}
	if (!is_cherry && d_kind > 0.5) {
		vec3 arm = v_crown - tree_up * dot(v_crown, tree_up);
		float bearing = (VIEW_MATRIX * vec4(arm, 0.0)).x;
		if (d_kind < 1.5) {
			a -= 0.85 * bearing;
		} else if (d_kind > 2.5) {
			a -= 0.43 * bearing;
		}
	}

	vec2 scale_xy = vec2(length(MODEL_MATRIX[0].xyz), length(MODEL_MATRIX[1].xyz));
	vec2 o = UV * UV2 * scale_xy;

	// Refined near-camera size cap (CROWN_VIEW): keeps close-up branches airy & crisp, full size in ortho shadow pass
	vec4 mv_pos = VIEW_MATRIX * vec4(w_centre, 1.0);
	if (PROJECTION_MATRIX[3][3] < 0.5) {
		float depth = max(0.0, -mv_pos.z);
		float projected = max(abs(o.x), abs(o.y)) * abs(PROJECTION_MATRIX[1][1]);
		float cap = depth * mix(0.048, 0.195, smoothstep(1.2, 5.2, depth));
		o *= mix(min(1.0, cap / max(0.0001, projected)), 1.0, smoothstep(5.2, 7.8, depth));
	}

	vec2 across = vec2(cos(a), sin(a));
	vec2 off2 = across * o.x + vec2(-across.y, across.x) * o.y;

	vec3 cam_right = normalize(INV_VIEW_MATRIX[0].xyz);
	vec3 cam_up = normalize(INV_VIEW_MATRIX[1].xyz);
	vec3 w_final = w_centre + cam_right * off2.x + cam_up * off2.y;

	VERTEX = (inverse(MODEL_MATRIX) * vec4(w_final, 1.0)).xyz;
	v_dab = vec4(across.y, d_seed, d_kind, snow_w);
	v_colour = COLOR;
}

void fragment() {
	if (is_cherry) {
		// Phase 5A Delicate Multi-Blossom Sakura Cluster (3 overlapping petite 5-petal blossoms per dab!)
		float seed = fract(v_dab.y);
		float best_r = 2.0;
		float best_tone = 0.0;
		float best_stamen = 0.0;
		int count = (v_dab.z > 1.5) ? 4 : 3;
		for (int i = 0; i < 4; i++) {
			if (i >= count) {
				break;
			}
			float fi = float(i);
			vec3 h = fract(sin(vec3(
				fi * 17.31 + seed * 89.7,
				fi * 63.17 + seed * 41.9,
				fi * 29.83 + seed * 19.3
			)) * 43758.5453);
			vec2 c_off = (h.xy - 0.5) * (v_dab.z > 1.5 ? 0.96 : 0.82);
			vec2 q = v_c - c_off;
			float sc = (v_dab.z > 1.5 ? 0.48 : 0.54) + 0.16 * h.z;
			float ang = atan(q.y, q.x + 0.00001) + h.z * 6.28318;
			// Delicate notched 5-petal cherry blossom profile
			float petals = cos(5.0 * ang) * 0.19 - abs(sin(2.5 * ang)) * 0.07;
			float r = (length(q) / sc) * (1.14 + petals);
			if (r < best_r) {
				best_r = r;
				best_tone = (h.z - 0.5) * 0.24 + (q.y / sc) * 0.14;
				best_stamen = 1.0 - smoothstep(0.05, 0.28, r);
			}
		}

		float aa = min(0.52, fwidth(best_r)) + 0.0001;
		float coverage = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, best_r);
		if (coverage < 0.42) {
			discard;
		}
		vec3 to_moon = normalize(vec3(-0.14, 0.34, -0.93));
		float facing = dot(v_crown, to_moon);
		// Rich luminous petal depth: deep violet-orchid inner core -> blush rose -> translucent pearl rim
		float rim_lift = smoothstep(0.45, 0.95, best_r) * 0.10;
		float key = v_colour.a + 0.12 * facing + best_tone + rim_lift;
		vec3 col = mix(vec3(0.135, 0.063, 0.306), vec3(0.65, 0.143, 0.491), smoothstep(0.17, 0.50, key));
		col = mix(col, vec3(1.31, 0.521, 0.885), smoothstep(0.40, 0.70, key));
		col = mix(col, vec3(1.68, 0.98, 1.28), smoothstep(0.70, 0.98, key));
		col *= mix(vec3(1.0), v_colour.rgb, 0.28);
		col += vec3(0.28, 0.133, 0.055) * best_stamen * (1.0 - step(0.5, v_dab.z));

		// Subtle translucent backlit petal glow when catching moon/sunset rays behind the canopy!
		vec3 sun_n = normalize(u_sun_dir + vec3(0.0001));
		float petal_back = pow(max(dot(normalize(v_centre - CAMERA_POSITION_WORLD), sun_n), 0.0), 2.8);
		float petal_rim = smoothstep(0.32, 0.94, best_r);
		col += vec3(0.42, 0.20, 0.34) * petal_back * petal_rim * (0.55 + 0.45 * v_colour.a);

		ALBEDO = col;
		ROUGHNESS = 1.0;
		SPECULAR = 0.0;
		EMISSION = col;
		FOG = valley_air(v_centre, CAMERA_POSITION_WORLD);
	} else {
		// Exact `crowns.ts` analytic brush dab shapes with refined scalloped interior mass
		vec2 dP = v_c;
		float dSeed = fract(v_dab.y);
		float dK = v_dab.z;
		float row = dK < 0.5 ? 0.0 : (dK < 1.5 ? 1.0 : (dK > 2.5 ? 2.0 : 3.0));
		float flip = fract(dSeed*13.1) > 0.5 ? 1.0 : -1.0;
		vec2 brush_uv = dP * vec2(flip, 1.0) * 0.5 + 0.5;
		vec2 tile = vec2(floor(dSeed*4.0), row);
		// Limit the footprint to one cell even on distant mountainsides.
		vec2 footprint = fwidth(brush_uv);
		float fade = smoothstep(0.025,0.22,max(footprint.x,footprint.y));
		vec4 paint = texture(canopy_strokes, (tile+clamp(brush_uv,vec2(0.012),vec2(0.988)))*0.25);
		float coverage = paint.a;
		float dR = clamp(1.0-paint.g*0.86,0.0,1.0);
		float dTone = (paint.r - 0.47) * (3.2 - 1.3*fade);
		float crest = dP.y;
		float mantle = 2.0;
		if (dK > 0.5 && dK < 1.5 && v_dab.w > 0.001) {
			float ca = sqrt(max(0.0, 1.0 - v_dab.x * v_dab.x));
			vec2 twig = vec2(ca * dP.x - v_dab.x * dP.y, ca * dP.y + v_dab.x * dP.x);
			float scallop = fract(dSeed * 15.71);
			float x = twig.x + (dSeed - 0.5) * 0.29;
			float crust = twig.y + (0.19 + 0.28 * scallop) * x * x - 0.075
				+ 0.039 * sin(x * 13.0 + dSeed * 52.0) + (dSeed - 0.5) * 0.19 * x;
			float rad = 0.16 + (0.29 + 0.39 * scallop) * v_dab.w;
			float thick = 0.045 + (0.108 + 0.16 * dSeed) * v_dab.w;
			float shelf = length(vec2(x / rad, crust / thick));
			float cap = length(vec2((x + rad * (dSeed - 0.5) * 1.5) / (0.5 * rad), (crust - 0.12 * scallop) / (0.82 * thick)));
			mantle = min(shelf, cap);
			crest = crust - 0.04 * scallop;
			coverage = max(coverage, (1.0 - smoothstep(0.82,1.10,mantle)) * smoothstep(0.14, 0.63, v_dab.w));
		}
		if (coverage < mix(0.43,0.25,fade)) {
			discard;
		}

		float inner = v_colour.a;
		float sky = (0.3 + 0.7 * (v_crown.y * 0.5 + 0.5)) * inner;
		vec3 pigment = v_colour.rgb;
		if (distance(tint_override, vec3(1.0)) > 0.002) {
			pigment = tint_override * dot(pigment, vec3(0.2126, 0.7152, 0.0722));
		}
		float edge_shade = smoothstep(0.31, 1.09, dR);
		float crown_light = 0.5 + 0.5 * dP.y;
		vec3 albedo = pigment * (1.0 + 0.23 * dTone + 0.11 * crown_light - 0.08 * edge_shade);
		albedo += (0.09 + 0.13 * inner) * crown_light * mix(pigment, vec3(0.37,0.52,0.17), 0.29);

		if (u_frost > 0.001 && frost_response > 0.001) {
			vec3 snow_tint = PAINTER_FROST;
			float dust = smoothstep(-0.24, 0.53, v_crown.y + 0.36 * (dSeed - 0.5));
			float cap = (0.12 + 0.84 * dust) * (0.36 + 0.64 * inner);
			if (v_dab.w > 0.0) {
				float rim = smoothstep(-0.078, 0.085, crest);
				float snow = smoothstep(0.14, 0.78, v_dab.w) * (0.87 + 0.13 * dSeed);
				float pillow = 1.0 - smoothstep(0.75, 1.04, mantle);
				float mass = dK > 2.5 ? 0.57 * rim : 0.075 * rim + pillow * (0.62 + 0.37 * rim);
				albedo *= mix(vec3(1.0), vec3(0.59, 0.75, 0.82), u_frost);
				cap = min(1.0, snow * mass * (0.90 + 0.16 * inner));
				snow_tint = mix(vec3(0.26, 0.41, 0.64), vec3(0.92, 0.967, 1.0), rim);
				albedo *= 1.0 - 0.33 * snow * (1.0 - rim) * smoothstep(-0.5, -0.15, crest);
			} else {
				if (dK > 1.5) {
					cap *= 0.025 + 0.21 * smoothstep(-0.46, 0.29, dP.y + 0.38 * (dSeed - 0.5));
				}
				cap *= u_frost;
			}
			albedo = mix(albedo, snow_tint, frost_response * cap);
		}

		ALBEDO = albedo;
		ROUGHNESS = 1.0;
		SPECULAR = 0.0;

		float back = pow(max(dot(normalize(v_centre - CAMERA_POSITION_WORLD), normalize(u_sun_dir + vec3(0.0001))), 0.0), 3.0);
		float leaf_rim = (dK < 0.5) ? smoothstep(0.42, 0.95, dR) * 0.28 : 0.0;
		vec3 emiss = lit(albedo, 0.0, sky);
		emiss += albedo * cloudSun() * vec3(1.0, 0.93, 0.34) * back * (inner * inner * 0.9 + leaf_rim * inner);
		EMISSION = emiss;
		FOG = valley_air(v_centre, CAMERA_POSITION_WORLD);
	}
}

void light() {
	if (is_cherry) {
		if (!LIGHT_IS_DIRECTIONAL) {
			float w = 0.39 * ATTENUATION;
			DIFFUSE_LIGHT += ALBEDO * (LIGHT_COLOR / PI) * w;
		}
	} else {
		float inner = v_colour.a;
		if (LIGHT_IS_DIRECTIONAL) {
			float facing = smoothstep(-0.45, 0.7, dot(NORMAL, LIGHT));
			float sun = facing * mix(0.5, 1.0, ATTENUATION) * (0.35 + 0.65 * inner);
			DIFFUSE_LIGHT += ALBEDO * cloudSun() * sun;
		} else {
			float w = (0.45 + 0.55 * max(dot(NORMAL, LIGHT), 0.0)) * ATTENUATION;
			DIFFUSE_LIGHT += ALBEDO * (LIGHT_COLOR / PI) * w;
		}
	}
}
