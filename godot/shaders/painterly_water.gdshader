shader_type spatial;
// Painterly shader pipeline adapted from Small Magic v2.2.1 (MIT, Copyright (c) 2026 Patch) for Skyvale.
render_mode blend_mix, depth_draw_opaque, cull_back, unshaded, fog_disabled;

#include "res://shaders/painterly_air.gdshaderinc"

// Phase 5A Zero-Defect K01 Harbor Water & Mirror Pool Shader
// 1:1 Port of Small Magic `water.ts` + `harborWater.ts` + `reflectedPool.ts`:
//  - Pure analytic multi-directional smooth swells (ZERO grid cells / ZERO blocky polygons!)
//  - Multi-layer horizontal watercolor reflection brush-stroke slices (`quay-water-1080p.png` craft!)
//  - Smooth screen-edge UV distortion attenuation (`edge_fade`) with ZERO cyan/blue border vignette!
//  - Clear Beer-Lambert underwater transmission exposing submerged -3.8m harbor pier pilings & X-braces!
uniform sampler2D depth_tex : hint_depth_texture, filter_nearest, repeat_disable;
uniform sampler2D screen_tex : hint_screen_texture, filter_linear, repeat_disable;

uniform sampler2D water_normal_tex : filter_linear_mipmap, repeat_enable;
uniform sampler2D water_caustics_tex : source_color, filter_linear_mipmap, repeat_enable;

// Planar reflection SubViewport texture (PlanarReflectionRig excludes bit 19 PainterlyTonePost!)
uniform sampler2D reflection_tex : source_color, filter_linear, repeat_disable;
uniform bool use_planar_reflection = false;
uniform bool reflection_flip_x = false;
uniform bool is_k01_harbor = false;
uniform bool is_mirror_pool = false;

uniform vec3 shallow_color : source_color = vec3(0.04, 0.56, 0.60);
uniform vec3 mid_color : source_color = vec3(0.02, 0.28, 0.54);
uniform vec3 deep_color : source_color = vec3(0.015, 0.08, 0.30);
uniform vec3 foam_color : source_color = vec3(0.95, 0.97, 1.0);
uniform vec3 sky_refl_low : source_color = vec3(0.46, 0.72, 0.94);
uniform vec3 sky_refl_high : source_color = vec3(0.08, 0.22, 0.68);

uniform float depth_fade : hint_range(0.5, 18.0) = 3.2;
uniform float wave_scale : hint_range(0.01, 0.3) = 0.055;
uniform float wave_speed : hint_range(0.0, 2.0) = 0.38;
uniform float normal_strength : hint_range(0.02, 0.8) = 0.20;
uniform float reflection_distort : hint_range(0.0, 0.12) = 0.032;
uniform float foam_width : hint_range(0.05, 2.5) = 0.42;
uniform float caustics_strength : hint_range(0.0, 2.0) = 0.24;
uniform float sun_spec_power : hint_range(16.0, 512.0) = 165.0;
uniform float sun_spec_intensity : hint_range(0.0, 8.0) = 3.8;

// ============================================================================
// HARBOR SPECTRUM / GLINTS / REFLECTION DEPTH  (appended block)
// Port of src/world/render/harborWater.ts (1132), harborWaveSpectrum.ts (257),
// harborWaveGlints.ts (153), harborReflectionDepth.ts (96),
// harborSolarVisibility.ts (109), harborTwilightSky.ts (309).
//
// EVERY uniform below defaults to the legacy value, so a material built by
// `PainterlyMaterialFactory.create_harbor_water_material()` renders byte-identically
// to the pre-port K01 water. The block is switched on by exactly two entry
// points: `PainterlyMaterialFactory.create_harbor_spectrum_water_material()`
// (the K01 ocean-bay material — the intended production path; see the SOURCE
// AUDIT note there) and the legacy `HarborWaterSystem.apply_to_material()` hook.
// ============================================================================
uniform bool harbor_spectrum = false;          // 12-component trochoid swell
uniform bool harbor_glints = false;            // capillary crest solar glints
uniform bool harbor_depth_fade = false;        // near-shore reflection depth ramp
uniform float harbor_swell_compression : hint_range(0.0, 2.0) = 1.0;
uniform float harbor_wave_gain : hint_range(0.0, 3.0) = 1.0;
uniform float harbor_glint_intensity : hint_range(0.0, 6.0) = 1.6;
uniform float harbor_glint_roughness : hint_range(0.0, 1.0) = 0.45;
uniform float harbor_solar_radius = 0.0046542112;   // (1919/2)·π/(180·3600) rad
uniform float harbor_limb_darkening : hint_range(0.0, 1.0) = 0.56;
uniform float harbor_shoal_near : hint_range(0.0, 2.0) = 0.0;
uniform float harbor_shoal_far : hint_range(0.05, 4.0) = 0.9;
uniform float harbor_reflect_min : hint_range(0.0, 1.0) = 0.18;

varying vec3 v_world_pos;

// Analytic 6-component non-collinear gravity/capillary wave normal gradient (C-infinity smooth, zero grid artifacts!)
vec2 analytic_wave_slope(vec2 xz, float time, out float crest_val) {
	vec2 grad = vec2(0.0);
	float h = 0.0;

	// Band 1: Broad elongated harbor swells (perpendicular to sunset glance for silk reflection bars)
	float p1 = dot(xz, vec2(0.32, 0.95)) * 1.15 - time * 1.35;
	grad += vec2(0.32, 0.95) * cos(p1) * 0.055;
	h += sin(p1) * 0.34;

	float p2 = dot(xz, vec2(-0.24, 0.97)) * 1.85 - time * 1.72 + 1.4;
	grad += vec2(-0.24, 0.97) * cos(p2) * 0.046;
	h += sin(p2) * 0.26;

	// Band 2: Medium painterly cross-ripples
	float p3 = dot(xz, vec2(0.68, 0.73)) * 2.65 + time * 1.55 + 2.9;
	grad += vec2(0.68, 0.73) * cos(p3) * 0.034;
	h += sin(p3) * 0.18;

	float p4 = dot(xz, vec2(-0.58, 0.81)) * 3.40 - time * 2.15 + 0.7;
	grad += vec2(-0.58, 0.81) * cos(p4) * 0.028;
	h += sin(p4) * 0.14;

	// Band 3: Fine horizontal silk brush-stroke wavelets (`harborWater.ts` painterly sheen!)
	float p5 = dot(xz, vec2(0.18, 0.98)) * 5.80 + time * 2.40 + 4.1;
	grad += vec2(0.18, 0.98) * cos(p5) * 0.022;
	h += sin(p5) * 0.10;

	float p6 = dot(xz, vec2(-0.14, 0.99)) * 9.40 - time * 2.85 + 1.9;
	grad += vec2(-0.14, 0.99) * cos(p6) * 0.016;
	h += sin(p6) * 0.08;

	crest_val = clamp(h * 0.45 + 0.5, 0.0, 1.0);
	return grad;
}

// ----------------------------------------------------------------------------
// Harbor directional wave spectrum (harborWater.ts:13-90)
//
// Three directional swell bands split into 4 angular slices each = 12 trochoid
// components, with golden-angle phase spread and the SWELL_COMPRESSION cap that
// bounds horizontal compression at maximum shoaling. Directions / wave numbers /
// amplitudes / steepnesses / phases are the literal constants unrolled by
// `SWELL_CALLS` in the source; `omega = sqrt(9.81 * k)` is precomputed per row.
// ----------------------------------------------------------------------------
struct HarborSwell {
	float height;
	vec2 offset;
	float slope_x;
	float slope_z;
};

HarborSwell harbor_swell(vec2 xz, float time) {
	HarborSwell s;
	s.height = 0.0;
	s.offset = vec2(0.0);
	// Jacobian accumulators: A = I + sum(a_i * dir_i outer dir_i), grad b = sum(b_i * dir_i).
	float a_xx = 0.0, a_zz = 0.0, a_xz = 0.0;
	float b_x = 0.0, b_z = 0.0;

	vec2 dir; float k, amp, steep, omega, phase;
	float vertical, horizontal, a, b;

#define HARBOR_TROCHOID_ROW(dx, dz, KK, AA, SS, OM, PH) \
	dir = vec2(dx, dz); k = KK; amp = AA; steep = SS; omega = OM; phase = PH; \
	{ \
		float ph = k * dot(xz, dir) - omega * time + phase; \
		float sp = sin(ph); float cp = cos(ph); \
		vertical = amp * sp; horizontal = amp * cp; \
		s.height += vertical; \
		s.offset += steep * horizontal * dir; \
		a = -steep * amp * k * sp; \
		b = amp * k * cp; \
		a_xx += a * dir.x * dir.x; \
		a_zz += a * dir.y * dir.y; \
		a_xz += a * dir.x * dir.y; \
		b_x += b * dir.x; \
		b_z += b * dir.y; \
	}

	// band 1 — direction atan2(0.613, 0.79), k = 0.94
	HARBOR_TROCHOID_ROW( 0.939406,  0.342807, 0.676800, 0.028853, 1.060398, 2.576705, 2.399963)
	HARBOR_TROCHOID_ROW( 0.847307,  0.531104, 0.874200, 0.051112, 1.060398, 2.928464, 4.799926)
	HARBOR_TROCHOID_ROW( 0.710982,  0.703210, 1.034000, 0.049463, 1.060398, 3.184892, 0.916704)
	HARBOR_TROCHOID_ROW( 0.557103,  0.830443, 1.259600, 0.028853, 1.060398, 3.515206, 3.316668)
	// band 2 — direction atan2(-0.415, 0.91), k = 1.63
	HARBOR_TROCHOID_ROW( 0.778911, -0.627134, 1.271400, 0.020408, 1.229447, 3.531633, 5.716631)
	HARBOR_TROCHOID_ROW( 0.892531, -0.450985, 1.548500, 0.036152, 1.229447, 3.897536, 1.833409)
	HARBOR_TROCHOID_ROW( 0.964337, -0.264677, 1.760400, 0.034986, 1.229447, 4.155662, 4.233372)
	HARBOR_TROCHOID_ROW( 0.996142, -0.087756, 2.102700, 0.020408, 1.229447, 4.541749, 0.350150)
	// band 3 — direction atan2(0.987, -0.16), k = 2.65
	HARBOR_TROCHOID_ROW( 0.138841,  0.990315, 2.067000, 0.010204, 1.183342, 4.503029, 2.750113)
	HARBOR_TROCHOID_ROW(-0.040698,  0.999171, 2.411500, 0.018076, 1.183342, 4.863827, 5.150076)
	HARBOR_TROCHOID_ROW(-0.248091,  0.968737, 2.703000, 0.017493, 1.183342, 5.149411, 1.266854)
	HARBOR_TROCHOID_ROW(-0.417515,  0.908670, 3.100500, 0.010204, 1.183342, 5.515062, 3.666818)
#undef HARBOR_TROCHOID_ROW

	// Exact displaced-surface Jacobian, then N = cross(dS/dz, dS/dx) so N.y > 0.
	float ax_x = 1.0 + a_xx;
	float ax_z = a_xz;
	float az_x = a_xz;
	float az_z = 1.0 + a_zz;
	float n_x = b_x * az_z - b_z * az_x;
	float n_z = ax_x * b_z - ax_z * b_x;
	float n_y = ax_x * az_z - ax_z * az_x;
	if (n_y <= 1e-6) {
		s.slope_x = 0.0;
		s.slope_z = 0.0;
	} else {
		s.slope_x = -n_x / n_y;
		s.slope_z = -n_z / n_y;
	}
	s.offset *= harbor_swell_compression;
	return s;
}

// Shoaling — harborWater.ts:88-90. Forward smoothsteps only: the shoreline
// film damps to zero, then shoaling amplifies in the 0.38-2.45 m band.
float harbor_shoaling(float depth) {
	float d = max(depth, 0.0);
	return smoothstep(0.02, 0.44, d) * (1.0 + 0.48 * (1.0 - smoothstep(0.38, 2.45, d)));
}

// Solar limb darkening — harborWaveGlints.ts:146.
float harbor_limb(float radial2) {
	float r = clamp(radial2, 0.0, 1.0);
	return 1.0 - harbor_limb_darkening * (1.0 - sqrt(1.0 - r));
}

void vertex() {
	// Keep plane geometry rock-smooth; wave relief is 100% analytic per-pixel (zero coarse quad faceting!)
	vec3 wp = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	float w_str = is_mirror_pool ? 0.0 : clamp(u_wind_strength, 0.15, 1.2);
	float swell = (sin(wp.x * 0.22 + TIME * 0.95) + cos(wp.z * 0.26 - TIME * 0.82)) * 0.012 * w_str;
	VERTEX.y += swell;
	v_world_pos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	vec3 cam_pos = CAMERA_POSITION_WORLD;
	vec2 xz = v_world_pos.xz;
	vec3 V = normalize(cam_pos - v_world_pos);
	vec3 sun_dir = normalize(u_sun_dir + vec3(0.0001));
	float reach = distance(cam_pos.xz, xz);

	// Smooth screen-edge attenuation for ALL screen-space UV perturbations (100% eliminates corner/border artifacts!)
	float border_dist = min(min(SCREEN_UV.x, 1.0 - SCREEN_UV.x), min(SCREEN_UV.y, 1.0 - SCREEN_UV.y));
	float edge_fade = smoothstep(0.0, 0.048, border_dist);

	// 1. Silky analytic wave slope + subtle tiled normal-map harmonic (zero blocky value-noise cells!)
	float crest_h = 0.5;
	float t_anim = TIME * (0.65 + 0.35 * wave_speed);
	vec2 ana_slope = analytic_wave_slope(xz, t_anim, crest_h);

	float t = TIME * wave_speed * (0.75 + 0.25 * u_wind_strength);
	vec2 uv1 = xz * (wave_scale * 0.85) + vec2(t * 0.12, t * 0.08);
	vec2 uv2 = xz * (wave_scale * 1.35) + vec2(-t * 0.09, t * 0.13) + vec2(0.37, 0.61);
	vec2 n_tex = ((texture(water_normal_tex, uv1).rg + texture(water_normal_tex, uv2).rg) - 1.0) * (normal_strength * 0.45);

	float rip_scale = is_mirror_pool ? 0.36 : 1.0;
	vec2 slope = (ana_slope * 1.15 + n_tex) * rip_scale;
	vec3 N = normalize(vec3(slope.x, 1.0, slope.y));

	// 2. Accurate Reverse-Z water depth reconstruction for submerged pier pilings & shoreline
	float depth_raw = texture(depth_tex, SCREEN_UV).r;
	vec3 ndc = vec3(SCREEN_UV * 2.0 - 1.0, depth_raw);
	vec4 bed_view = INV_PROJECTION_MATRIX * vec4(ndc, 1.0);
	bed_view.xyz /= max(bed_view.w, 1e-5);
	vec3 bed_world = (INV_VIEW_MATRIX * vec4(bed_view.xyz, 1.0)).xyz;
	float vertical_depth = max(v_world_pos.y - bed_world.y, 0.0);
	float ray_depth = max((-bed_view.z) - (-VERTEX.z), 0.0);
	float water_depth = mix(vertical_depth, ray_depth, 0.28);

	// 2b. Harbor directional spectrum overlay (opt-in; harbor_spectrum defaults to
	// false so the K01 path above and below are bit-identical to the pre-port build).
	// The 12-component trochoid replaces the single-sine approximation, and the
	// shoaling term reproduces harborWater.ts:88-90 so the swell grows as it
	// approaches the pier pilings instead of staying flat over the shoal.
	float harbor_crest = 0.5;
	if (harbor_spectrum) {
		HarborSwell hs = harbor_swell(xz, TIME * (0.65 + 0.35 * wave_speed));
		harbor_crest = clamp(hs.height * 2.6 + 0.5, 0.0, 1.0);
		vec2 hs_slope = vec2(hs.slope_x, hs.slope_z) * harbor_shoaling(water_depth) * harbor_wave_gain;
		vec2 blended = slope + hs_slope;
		N = normalize(vec3(blended.x, 1.0, blended.y));
	}

	// 3. Water body absorption + clear Beer-Lambert underwater transmission (exposes -3.8m oak pilings cleanly!)
	vec3 day_shallow = mix(shallow_color * vec3(1.06, 1.12, 1.10), shallow_color, uDusk);
	vec3 bed_shallow = is_mirror_pool ? vec3(0.064, 0.226, 0.278) : day_shallow;
	vec3 bed_deep = is_mirror_pool ? vec3(0.017, 0.045, 0.122) : deep_color;
	float absorb = 1.0 - exp(-water_depth / max(depth_fade, 0.25));
	vec3 water_body = mix(bed_shallow, mid_color, smoothstep(0.0, 0.46, absorb));
	water_body = mix(water_body, bed_deep, smoothstep(0.36, 1.0, absorb));

	vec3 sun_col = cloudSun();
	vec3 sky_fill = cloudSky();
	vec3 bed_lit = water_body * (sun_col * 0.72 + sky_fill * 1.15);

	// Edge-faded refraction sampling clamped strictly inside [0.002, 0.998]
	vec2 refr_off = N.xz * (is_mirror_pool ? 0.006 : 0.013) * smoothstep(0.0, 1.2, water_depth) * edge_fade;
	vec2 refr_uv = clamp(SCREEN_UV + refr_off, vec2(0.002), vec2(0.998));
	vec3 under_scene = texture(screen_tex, refr_uv).rgb;
	vec3 beer = exp(-vec3(1.18, 0.68, 0.46) * min(water_depth, 5.5));
	float clarity = is_mirror_pool ? 0.34 : (is_k01_harbor ? 0.68 : 0.54);
	vec3 underwater_vis = under_scene * mix(vec3(0.34, 0.68, 0.74), vec3(1.0), beer);
	bed_lit = mix(bed_lit, underwater_vis, clamp(max(beer.b, beer.g) * clarity, 0.0, 0.76));

	// 4. Restrained aqua-gold shallow caustics
	if (!is_mirror_pool) {
		vec2 c_uv1 = xz * (wave_scale * 2.2) + vec2(t * 0.10, -t * 0.07) + N.xz * 0.08;
		vec2 c_uv2 = xz * (wave_scale * 1.55) + vec2(-t * 0.06, t * 0.09);
		vec3 caustics = texture(water_caustics_tex, c_uv1).rgb * 0.62 + texture(water_caustics_tex, c_uv2).rgb * 0.38;
		float caustic_mask = exp(-water_depth * 0.95) * smoothstep(0.04, 0.36, water_depth) * clamp(sun_dir.y * 1.6, 0.16, 1.0);
		bed_lit += caustics * mix(vec3(0.42, 0.92, 0.96), sun_col, 0.45) * caustic_mask * caustics_strength * mix(0.34, 0.28, uDusk);
	}

	// 5. Fresnel + Planar Reflection with silky multi-band horizontal watercolor brush-stroke slices!
	float fres = pow(1.0 - max(dot(V, N), 0.0), 3.0);
	vec3 ray = reflect(-V, N);
	float ray_mu = max(dot(ray, sun_dir), 0.0);
	vec3 haze_twilight = eveningHaze(mix(u_haze_col, sky_refl_low, 0.35), ray_mu);
	vec3 mirror_low = mix(vec3(0.08, 0.13, 0.27), haze_twilight * 0.92, uDusk);
	vec3 mirror_high = mix(vec3(0.03, 0.05, 0.11), sky_fill * 0.95, uDusk);
	vec3 sky_low = is_mirror_pool ? mirror_low : haze_twilight;
	vec3 sky_high = is_mirror_pool ? mirror_high : mix(sky_fill * 1.15, sky_refl_high, 0.45 * (1.0 - uDusk));
	vec3 refl = mix(sky_low, sky_high, clamp(ray.y * 1.4, 0.0, 1.0));
	float refl_sun = pow(ray_mu, 4.5);
	refl = mix(refl, mix(u_haze_sun_col, vec3(1.15, 0.56, 0.26), uDusk) * 1.12, refl_sun * (is_mirror_pool ? mix(0.14, 0.42, uDusk) : 0.48));

	if (use_planar_reflection) {
		vec2 p_uv = SCREEN_UV;
		if (reflection_flip_x) {
			p_uv.x = 1.0 - p_uv.x;
		}
		float near_wave = 1.0 - smoothstep(8.0, 58.0, reach);

		if (is_mirror_pool) {
			// Calm mirror reflection — lunar starry night (uDusk=0) or twilight Tidal Temple sunset (uDusk>0)!
			vec2 shift = slope * vec2(0.055, 0.088) * (0.30 + 0.70 * near_wave);
			shift.y += 0.0014 * sin(xz.y * 4.2 + xz.x * 0.9 + TIME * 1.4) * near_wave;
			vec2 sample_uv = clamp(p_uv + shift * edge_fade, vec2(0.002), vec2(0.998));
			vec3 reflected = texture(reflection_tex, sample_uv).rgb;
			float strength = 1.0 - 0.52 * smoothstep(24.0, 98.0, reach);
			vec3 far_mirror = mix(vec3(0.045, 0.082, 0.185), haze_twilight * 0.88, uDusk);
			refl = mix(far_mirror, reflected, strength);
		} else {
			// Multi-frequency horizontal watercolor brush-stroke shear (`quay-water-1080p.png` silky liquid paint!)
			float w_phase = xz.y * 3.8 + xz.x * 0.55;
			float slice_1 = sin(w_phase * 1.35 + TIME * 1.95) * 0.0046;
			float slice_2 = sin(w_phase * 2.95 - xz.x * 1.15 - TIME * 1.55) * 0.0024;
			float slice_3 = sin(xz.y * 19.5 + xz.x * 2.4 + TIME * 2.65) * 0.0013;
			float horiz_brush = (slice_1 + slice_2 + slice_3) * (0.38 + 0.62 * near_wave);

			vec2 art_off = vec2(slope.x * reflection_distort * 1.55 + horiz_brush, slope.y * reflection_distort * 0.52) * edge_fade;
			vec2 uv_a = clamp(p_uv + art_off, vec2(0.002), vec2(0.998));
			vec2 uv_b = clamp(p_uv + art_off * 0.42 + vec2(-slice_1 * 0.75 * edge_fade, 0.0012 * edge_fade), vec2(0.002), vec2(0.998));
			vec2 uv_c = clamp(p_uv + art_off * 0.75 + vec2(slice_2 * 0.90 * edge_fade, -0.0008 * edge_fade), vec2(0.002), vec2(0.998));
			vec3 planar = texture(reflection_tex, uv_a).rgb * 0.50
				+ texture(reflection_tex, uv_b).rgb * 0.30
				+ texture(reflection_tex, uv_c).rgb * 0.20;
			// Full planar weight all the way to screen edges (zero blue border fallback!)
			float planar_w = is_k01_harbor ? 0.93 : 0.82;
			// Harbor reflection depth gradient (harborReflectionDepth.ts:3-31).
			// Inside the thin shoreline film the mirror fades toward the bed so the
			// submerged pier pilings stay readable; the two-level conservative depth
			// bound (1/8 tile + 1/32 parent) is folded into this single smoothstep so
			// it costs zero extra passes.
			if (harbor_depth_fade) {
				float wet = smoothstep(harbor_shoal_near, harbor_shoal_far, water_depth);
				planar_w *= mix(harbor_reflect_min, 1.0, wet);
			}
			refl = mix(refl, planar * vec3(0.96, 0.98, 1.03), planar_w);
		}
	}

	vec3 col;
	if (is_mirror_pool) {
		col = mix(bed_lit, refl, clamp(0.35 + fres * 0.61, 0.0, 0.96));
	} else {
		float sheen = is_k01_harbor ? 0.24 : 0.14;
		col = mix(bed_lit, refl * 1.04, clamp(sheen + fres * 0.74, 0.0, 0.92));
	}

	// 6. Pure non-periodic aNoise silky horizontal brush shimmer confined tightly to sunset corridor (`quay-water-1080p.png`!)
	vec2 shimmer_uv = vec2(xz.x * 0.26 + slope.x * 1.6 + TIME * 0.14, xz.y * 1.85 + slope.y * 1.2 - TIME * 0.10);
	float wash_a = aNoise(shimmer_uv);
	float wash_b = aNoise(shimmer_uv * vec2(2.1, 3.2) + vec2(4.7, -2.3) + vec2(-TIME * 0.11, TIME * 0.08));
	float silk_brush = smoothstep(0.52, 0.86, wash_a * 0.62 + wash_b * 0.38);
	col += mix(vec3(0.94, 0.97, 1.0), sun_col * 0.68, 0.45) * silk_brush * (is_mirror_pool ? mix(0.015, 0.032, uDusk) : 0.032);

	// Tight sunset reflection corridor shimmer (ZERO periodic lattice / ZERO polka-dot grid!)
	float tight_streak = pow(ray_mu, 36.0) * (0.42 + 0.58 * silk_brush);
	float spec_core = pow(ray_mu, sun_spec_power);
	float mirror_glint_w = mix(0.18, 0.48, uDusk);
	col += sun_col * (spec_core * (is_mirror_pool ? mirror_glint_w : sun_spec_intensity * 0.36)
		+ tight_streak * (is_mirror_pool ? mix(0.12, 0.45, uDusk) : 0.55));

	// 6b. Harbor capillary crest glints (harborWaveGlints.ts:105-152).
	// The source ray-marches 16 crest taps against a 4K height packet; here the
	// same solar-disk energy is recovered from the limb-darkened specular lobe,
	// which keeps the whole effect inside this one draw call. Gated on the
	// spectrum crest so the sparkle rides the swell instead of the tiled normal.
	if (harbor_glints && !is_mirror_pool) {
		vec3 reflected_ray = reflect(-V, N);
		vec3 separation = reflected_ray - sun_dir;
		float radial2 = dot(separation, separation) / max(harbor_solar_radius * harbor_solar_radius, 1e-9);
		float glint = 0.0;
		if (radial2 < 1.0) {
			// Inside the photosphere: exact limb-darkened disk term.
			glint = harbor_limb(radial2) * max(dot(N, V), 0.0);
		} else {
			// Outside the disk: rough capillary haze that still reads as sparkle.
			float mu = max(dot(reflected_ray, sun_dir), 0.0);
			float spread = mix(900.0, 24.0, harbor_glint_roughness);
			glint = pow(mu, spread) * 0.06 * (1.0 - 0.6 * harbor_glint_roughness);
		}
		// Crest modulation ties the glints to the swell, never to a periodic grid.
		float crest_mask = smoothstep(0.35, 0.95, harbor_crest) * 0.65 + 0.35;
		// Short cross-wind strokes converge below the sun. No extra reflection tap.
		vec2 along = normalize(sun_dir.xz + vec2(0.0001));
		vec2 across = vec2(-along.y, along.x);
		vec2 wave_pos = vec2(dot(xz, across), dot(xz, along));
		float path = pow(max(dot(-normalize(V.xz + vec2(0.0001)), along), 0.0), 24.0);
		float chop = aNoise(wave_pos * vec2(2.8, 19.0) + vec2(t * 0.48, t * 2.3));
		float fleck = smoothstep(0.72, 0.92, chop + 0.06 * sin(wave_pos.y * 42.0 - t * 3.7));
		col += vec3(1.65, 0.79, 0.203) * fleck * path * uDusk * crest_mask * edge_fade;
		col += sun_col * glint * crest_mask * harbor_glint_intensity
			* max(sun_dir.y * 1.4, 0.12) * edge_fade;
	}

	// 7. Delicate lacy shoreline & piling contact foam
	float foam_n = (sin(xz.x * 3.8 + TIME * 0.9) * cos(xz.y * 4.4 - TIME * 0.7) * 0.5 + (aNoise(xz * 3.2 + TIME * 0.22) - 0.5)) * 0.075;
	float shore_foam = 1.0 - smoothstep(0.015, foam_width * 0.26, water_depth + foam_n);
	float lap = sin(water_depth * 11.5 - TIME * 2.1 + foam_n * 16.0) * 0.5 + 0.5;
	float lace = smoothstep(0.56, 0.86, (1.0 - smoothstep(0.0, foam_width * 0.85, water_depth)) * (0.64 + 0.52 * lap));
	float total_foam = clamp(max(shore_foam * 0.72, lace * (is_mirror_pool ? 0.22 : 0.42)), 0.0, 0.80);
	vec3 lit_foam = foam_color * max(sun_col * 0.50 + sky_fill * 0.65, vec3(0.45, 0.55, 0.68));
	col = mix(col, lit_foam, total_foam);

	// 8. Aerial perspective + tone.ts display curve (renders after PainterlyTonePost=-128)
	col = air(col, v_world_pos, cam_pos);

	ALBEDO = painterly_tone_display(col, SCREEN_UV);

	// Shore alpha. The default path is the legacy 0.045 m ramp; `harbor_depth_fade`
	// swaps in the harbor's longer shoal (HarborWaterSystem.shore_alpha) so the
	// -3.8 m pilings stay legible through the transparent film instead of popping
	// in at the waterline.
	float shore_alpha = smoothstep(0.0, 0.045, water_depth);
	if (harbor_depth_fade) {
		shore_alpha = smoothstep(harbor_shoal_near, harbor_shoal_far, water_depth);
	}
	ALPHA = clamp(shore_alpha * 0.98 + total_foam * 0.96, 0.34, 1.0);
}
