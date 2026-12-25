shader_type spatial;
// Painterly shader pipeline adapted from Small Magic v2.2.1 (MIT, Copyright (c) 2026 Patch) for Skyvale.
render_mode blend_mix, depth_draw_opaque, cull_back, ambient_light_disabled;

#include "res://shaders/painterly_air.gdshaderinc"

// Phase 5B AAA Rain-Slicked Wet Stone & Shoreline Masonry Shader
// Golden Sources (read-only): rainBridge.ts, painterly/rainOak.ts, painterly/cutStone.ts, painterly/water.ts.
// Features:
//  - Dual-projection hand-painted cobble decks (horizontal) + ashlar stone bridge piers/breakwaters (vertical)
//  - Organic puddle darkening & glassy Fresnel sky/sunset/lantern specular reflections (0 extra passes!)
//  - Crisp micro-brushwork normal perturbation breaking specular highlights along stone chamfers
//  - Capillary waterline darkening & animated lacy shoreline surf foam edge where stone kisses water!
uniform sampler2D cobble_tex : source_color, filter_linear_mipmap, repeat_enable;
uniform sampler2D ashlar_tex : source_color, filter_linear_mipmap, repeat_enable;
uniform sampler2D brush_voronoi_tex : filter_linear_mipmap, repeat_enable;

uniform vec3 stone_tint : source_color = vec3(0.86, 0.85, 0.83);
uniform float wetness : hint_range(0.0, 1.0) = 0.78;
uniform float puddle_amount : hint_range(0.0, 1.0) = 0.62;
uniform float waterline = 0.0;
uniform float foam_strength : hint_range(0.0, 1.5) = 0.85;
uniform float moss_amount : hint_range(0.0, 1.0) = 0.24;
uniform float cobble_scale : hint_range(0.05, 1.0) = 0.24;
uniform float ashlar_scale : hint_range(0.05, 1.0) = 0.22;
uniform float brush_relief : hint_range(0.0, 0.5) = 0.20;
uniform bool use_vertex_color = true;

varying vec3 v_world;
varying vec3 v_normal;
varying vec4 v_vert_color;
varying float v_puddle;
varying float v_wet_film;

// Unparametrized Mikkelsen surface-gradient micro-brushwork normal perturbation (zero tangent dependency!)
vec3 wet_perturb_normal(vec3 n, vec3 world_pos, float height_val, float strength) {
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

void vertex() {
	v_world = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	v_normal = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
	v_vert_color = COLOR;
}

void fragment() {
	vec3 wn = normalize(v_normal);
	vec3 an = abs(wn);
	vec3 V = normalize(CAMERA_POSITION_WORLD - v_world);
	vec3 sun_dir = normalize(u_sun_dir + vec3(0.0001));
	float cam_dist = length(CAMERA_POSITION_WORLD - v_world);
	float relief_fade = 1.0 - smoothstep(12.0, 64.0, cam_dist);

	// 1. Dual-projection hand-painted cobble decks (horizontal) + dressed ashlar masonry (vertical piers/walls)
	vec2 horiz_uv = v_world.xz * cobble_scale;
	vec2 vert_uv = (an.x > an.z ? v_world.zy : v_world.xy) * ashlar_scale;
	float top_w = smoothstep(0.45, 0.78, an.y);

	vec3 cobble_col = texture(cobble_tex, horiz_uv).rgb;
	vec3 ashlar_col = texture(ashlar_tex, vert_uv).rgb;
	vec3 stone_tex = mix(ashlar_col, cobble_col, top_w);

	vec2 brush_uv = an.y > max(an.x, an.z) ? (v_world.xz * 0.17) : ((an.x > an.z ? v_world.zy : v_world.xy) * 0.17);
	vec3 vor = texture(brush_voronoi_tex, brush_uv).rgb;
	float macro_var = 0.90 + 0.20 * aNoise(v_world.xz * 0.085 + vec2(v_world.y * 0.09, 4.1));

	vec3 vcol = use_vertex_color ? v_vert_color.rgb : vec3(1.0);
	vec3 alb = stone_tex * stone_tint * vcol * macro_var * (0.93 + 0.14 * vor.b);

	// Estimate recessed cobble mortar joints from luminance depression for organic puddle pooling
	float tex_luma = dot(stone_tex, vec3(0.299, 0.587, 0.114));
	float joint_dip = clamp((0.76 - tex_luma) * 2.2, 0.0, 1.0);

	// 2. Emerald bridge/pier moss clinging to drier crevices & upper spandrel ledges
	float upper = smoothstep(0.08, 0.86, wn.y);
	float moss_mask = 0.0;
	if (moss_amount > 0.005) {
		float moss_n = aNoise(v_world.xz * 0.58 + vec2(v_world.y * 0.42, 6.7));
		float edge_moss = smoothstep(0.32, 0.74, moss_n + joint_dip * 0.32);
		moss_mask = clamp(moss_amount * edge_moss * (0.35 + 0.65 * upper), 0.0, 0.88);
	}

	// 3. Rain-slicked film & standing puddle basins (`rainOak.ts` film + pooling physics!)
	float w_eff = clamp(max(wetness, u_wetness), 0.0, 1.0);
	float up_deck = smoothstep(0.60, 0.92, wn.y);
	float pool_broad = aNoise(v_world.xz * 0.28 + vec2(2.7, -5.3));
	float pool_detail = aNoise(v_world.xz * 1.15 + vec2(-3.1, 8.4));
	float pool_field = pool_broad * 0.62 + pool_detail * 0.38 + joint_dip * 0.22;

	float puddle_lo = mix(0.86, 0.34, puddle_amount);
	float puddle_hi = puddle_lo + 0.14;
	float puddle_mask = smoothstep(puddle_lo, puddle_hi, pool_field) * up_deck * w_eff * (1.0 - moss_mask * 0.78);
	float wet_film = clamp(w_eff * (0.28 + 0.72 * upper) * (0.42 + 0.58 * pool_field) * (1.0 - moss_mask * 0.62), 0.0, 1.0);
	wet_film = max(wet_film, puddle_mask);

	// Apply moss (dampened cleanly where water pools)
	if (moss_mask > 0.005) {
		vec3 moss_col = mix(vec3(0.042, 0.26, 0.12), vec3(0.24, 0.54, 0.10), vor.b);
		alb = mix(alb, moss_col, moss_mask * (1.0 - puddle_mask * 0.80));
	}

	// Rich wet-stone darkening & saturation boost (rain-washed slate-blue shift in puddles!)
	alb *= mix(vec3(1.0), vec3(0.56, 0.64, 0.72), wet_film * 0.86);
	alb *= mix(vec3(1.0), vec3(0.74, 0.80, 0.88), puddle_mask * 0.75);

	// 4. Shoreline capillary damp zone & animated lacy surf foam edge along `waterline`
	float foam_mask = 0.0;
	if (waterline > -9000.0) {
		float h_above = v_world.y - waterline;
		float wave_osc = 0.055 * sin(v_world.x * 1.85 + v_world.z * 1.35 - TIME * 2.35)
			+ 0.030 * cos(v_world.x * 3.90 - v_world.z * 3.10 + TIME * 1.75);
		float h_wave = h_above - wave_osc;

		// Dark mineral-algae splash band climbing +0.78m up bridge piers & breakwater stone
		float splash_wet = 1.0 - smoothstep(-0.18, 0.78, h_wave + 0.14 * (aNoise(v_world.xz * 2.6) - 0.5));
		alb = mix(alb, alb * vec3(0.45, 0.56, 0.58), splash_wet * 0.82);
		wet_film = max(wet_film, splash_wet * 0.92);

		// Animated lacy white-aqua shoreline contact foam kissing the stone waterline
		if (foam_strength > 0.01 && abs(h_wave) < 0.45) {
			float band = exp(-pow((h_wave - 0.04) / 0.11, 2.0));
			float lace_a = aNoise(v_world.xz * 3.8 + vec2(TIME * 0.42, -TIME * 0.35));
			float lace_b = aNoise(v_world.xz * 9.2 - vec2(TIME * 0.65, TIME * 0.48));
			float foam_lace = smoothstep(0.32, 0.74, lace_a * 0.62 + lace_b * 0.38);
			float side_boost = 0.45 + 0.55 * (1.0 - up_deck * 0.45);
			foam_mask = clamp(band * (0.38 + 0.72 * foam_lace) * foam_strength * side_boost, 0.0, 0.88);
			vec3 lit_foam = vec3(0.92, 0.97, 1.0) * max(cloudSun() * 0.48 + cloudSky() * 0.72, vec3(0.46, 0.58, 0.72));
			alb = mix(alb, lit_foam, foam_mask);
			wet_film *= (1.0 - foam_mask * 0.85);
		}
	}

	if (u_frost > 0.005) {
		float f_mask = u_frost * smoothstep(0.18, 0.72, wn.y + (vor.b - 0.5) * 0.55) * 0.78 * (1.0 - puddle_mask * 0.5);
		alb = mix(alb, PAINTER_FROST, clamp(f_mask, 0.0, 1.0));
	}

	// 5. Tactile micro-brushwork normal perturbation on stone, smoothly flattening into glassy ripples on puddles!
	float relief_h = tex_luma * 0.62 + vor.b * 0.24 + vor.g * 0.18;
	vec3 stone_n = wet_perturb_normal(wn, v_world, relief_h, brush_relief * relief_fade * (1.0 - puddle_mask * 0.88));
	// Gentle breeze/rain capillary micro-ripples on standing water puddles
	vec2 rip = vec2(
		sin(v_world.x * 9.5 + v_world.z * 3.2 + TIME * 2.2),
		cos(v_world.z * 8.6 - v_world.x * 4.1 - TIME * 1.9)
	) * (0.016 * (0.45 + 0.55 * u_wetness) * relief_fade);
	vec3 puddle_n = normalize(vec3(rip.x, 1.0, rip.y));
	vec3 wn_final = normalize(mix(stone_n, puddle_n, puddle_mask));

	NORMAL = normalize((VIEW_MATRIX * vec4(wn_final, 0.0)).xyz);

	// 6. Analytic Fresnel sky/sunset puddle reflection (0 extra render passes!)
	float grazing = 1.0 - max(dot(wn_final, V), 0.0);
	float fres = pow(grazing, 3.0);
	vec3 refl_ray = reflect(-V, wn_final);
	float r_mu = max(dot(refl_ray, sun_dir), 0.0);
	vec3 sky_low = eveningHaze(mix(u_haze_col, vec3(0.48, 0.72, 0.94), 0.34), r_mu);
	vec3 sky_high = mix(cloudSky() * 1.18, vec3(0.14, 0.26, 0.62), 0.38 * (1.0 - uDusk));
	vec3 env_refl = mix(sky_low, sky_high, clamp(refl_ray.y * 1.35, 0.0, 1.0));
	env_refl = mix(env_refl, mix(u_haze_sun_col, vec3(1.18, 0.58, 0.28), uDusk) * 1.08, pow(r_mu, 5.5) * 0.55);

	float refl_w = clamp(wet_film * (0.10 + 0.42 * fres) + puddle_mask * (0.24 + 0.64 * fres), 0.0, 0.86) * (1.0 - foam_mask);

	ALBEDO = alb;
	ROUGHNESS = mix(mix(0.88, 0.26, wet_film), 0.06, puddle_mask);
	SPECULAR = mix(0.12, 0.85, max(wet_film * 0.65, puddle_mask));

	vec3 sky_amb = alb * stoneSkyFill(wn_final);
	EMISSION = mix(sky_amb, env_refl, refl_w) + alb * foam_mask * 0.14;
	FOG = air_fog(v_world, CAMERA_POSITION_WORLD);

	v_puddle = puddle_mask;
	v_wet_film = wet_film;
}

void light() {
	float ndotl = dot(NORMAL, LIGHT);
	if (LIGHT_IS_DIRECTIONAL) {
		float sun = smoothstep(-0.06, 0.48, ndotl) * ATTENUATION;
		DIFFUSE_LIGHT += ALBEDO * cloudSun() * sun * (1.0 - v_puddle * 0.32);

		// Dual-lobe wet-stone & puddle solar reflection
		if (v_wet_film > 0.04) {
			vec3 h = normalize(LIGHT + VIEW);
			float ndoth = max(dot(NORMAL, h), 0.0);
			float damp_lobe = pow(ndoth, 28.0) * v_wet_film * 0.38;
			float mirror_glint = pow(ndoth, 135.0) * v_puddle * 1.35;
			SPECULAR_LIGHT += cloudSun() * (damp_lobe + mirror_glint) * sun;
		}
	} else {
		// Warm bridge-lantern / lighthouse beacon diffuse wrap + wet puddle specular streak (`rainOak.ts:89-91`!)
		float w = (0.46 + 0.54 * max(ndotl, 0.0)) * ATTENUATION;
		DIFFUSE_LIGHT += ALBEDO * (LIGHT_COLOR / PI) * w * 1.24;
		if (v_wet_film > 0.04) {
			vec3 h = normalize(LIGHT + VIEW);
			float sheen = max(dot(NORMAL, h), 0.0);
			float shine = max(dot(reflect(-LIGHT, NORMAL), VIEW), 0.0);
			float lobe = (0.14 * pow(sheen, 14.0) + 0.52 * pow(shine, 32.0)) * v_wet_film
				+ 0.92 * pow(shine, 88.0) * v_puddle;
			SPECULAR_LIGHT += (LIGHT_COLOR / PI) * lobe * ATTENUATION;
		}
	}
}
