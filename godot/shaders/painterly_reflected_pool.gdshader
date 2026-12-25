shader_type spatial;
// Painterly shader pipeline adapted from Small Magic v2.2.1 (MIT, Copyright (c) 2026 Patch) for Skyvale.
render_mode blend_mix, depth_draw_opaque, cull_back, unshaded, fog_disabled;

#include "res://shaders/painterly_air.gdshaderinc"

// Qinglan Chronicles — 1:1 port of `reflectedPool.ts` (PaintedLunarPool / PaintedGrottoLagoon).
// Source (read-only): src/world/render/painterly/reflectedPool.ts (137 lines),
//   with water body from painterly/water.ts `PAINTED_WATER` (PAINTED_REFLECTION branch),
//   lunar bed from painterly/mirrorCauseway.ts `LUNAR_BED`, grotto bed SDF from reflectedPool.ts:35-47.
// The pool samples a half-resolution mirrored SubViewport produced by PlanarReflectionRig's
// LOCAL pool mode (`create_local_pool_reflection`). Sampling uses the SCREEN_UV mirrored-camera
// trick already proven in painterly_water.gdshader: the mirrored camera shares the main projection,
// so SCREEN_UV maps 1:1 onto the reflection buffer (X flipped when reflection_flip_x = true).

uniform sampler2D reflection_tex : source_color, filter_linear, repeat_disable;
uniform bool use_planar_reflection = false;
uniform bool reflection_flip_x = false;
uniform bool grotto_mode = false;

// water.ts PAINTED_REFLECTION palette (lunar pool defaults; grotto overrides via factory)
uniform vec3 shallow_color : source_color = vec3(0.0784, 0.5137, 0.5647); // #478390 / grotto #238786
uniform vec3 deep_color : source_color = vec3(0.1373, 0.2353, 0.3843);    // #233c62 / grotto #082d43
uniform vec3 deep_ink : source_color = vec3(0.045, 0.082, 0.185);         // reflectedPool.ts far fallback

// Grotto court SDF (reflectedPool.ts GROTTO_COURTS / GROTTO_HALF_WIDTH / GROTTO_RADIUS)
uniform float half_width = 17.65;
uniform float quay_radius = 1.42;
uniform vec4 courts[4];        // x = court centre z, y = half-depth extent, z = unused, w = active
uniform vec4 rill_impacts[4];  // xy = impact centre (pool-local xz), z = fade radius, w = active

// Lunar bays SDF (mirrorCauseway.ts `bays`) + pool radius for the rim fade
uniform vec4 lunar_bays[5];    // x = bay centre z, y = half span z, z = half width x, w = active
uniform float pool_radius = 125.0;
uniform float lunar_depth = 0.135; // LUNAR_LEVEL(-0.065) - bedTop(-0.20)
// World XZ of the pool centre: court/rill/bay uniforms are pool-local (source-faithful),
// the fragment works in pool-local space so placement never re-bakes the constants.
uniform vec2 pool_center_xz = vec2(0.0);

varying vec3 v_pool_world;

// reflectedPool.ts:36-39 quayDistance (rounded-rectangle quay SDF)
float quay_distance(vec2 p, float extent) {
	vec2 d = abs(p) - vec2(half_width, extent) + vec2(quay_radius);
	return length(max(d, vec2(0.0))) + min(max(d.x, d.y), 0.0) - quay_radius;
}

// reflectedPool.ts:40-47 courtDepth — min over active courts, mapped to water depth
float court_depth(vec2 p) {
	float d = 100.0;
	for (int i = 0; i < 4; i++) {
		if (courts[i].w > 0.5) {
			d = min(d, quay_distance(p - vec2(0.0, courts[i].x), courts[i].y));
		}
	}
	return mix(0.065, 2.6, smoothstep(-0.12, 3.2, d));
}

// mirrorCauseway.ts:19-24 lunarShore — min over active bays
float lunar_shore(vec2 p) {
	float edge = 1000.0;
	for (int i = 0; i < 5; i++) {
		if (lunar_bays[i].w > 0.5) {
			edge = min(edge, max(abs(p.x) - lunar_bays[i].z, abs(p.y - lunar_bays[i].x) - lunar_bays[i].y));
		}
	}
	return edge;
}

// mirrorCauseway.ts:25-34 lunarBed — running-bond flagstone cells with seam darkening
vec3 lunar_bed(vec2 p, float depth) {
	vec2 cell = p / vec2(1.43, 0.98);
	vec2 pixel = max(fwidth(cell), vec2(0.0001));
	cell.x += 0.5 * mod(floor(cell.y), 2.0);
	vec2 seam = abs(fract(cell + 0.5) - 0.5);
	vec2 joint = 1.0 - smoothstep(vec2(0.0), vec2(0.028) + pixel, seam);
	float cut = max(joint.x, joint.y) * (1.0 - smoothstep(0.04, 0.19, max(pixel.x, pixel.y)));
	float tint = 0.90 + 0.16 * aHash(floor(cell));
	return mix(shallow_color * tint * (1.0 - 0.46 * cut), deep_color, smoothstep(0.10, 0.78, depth));
}

// water.ts paintWater wave field (r1/r2 wash noise + analytic slope already folded into `slope`)
void fragment() {
	vec3 cam_pos = CAMERA_POSITION_WORLD;
	vec2 p = v_pool_world.xz - pool_center_xz;
	vec3 V = normalize(cam_pos - v_pool_world);
	float reach = distance(cam_pos.xz, p + pool_center_xz);

	// Calm pool ripples: three silky non-periodic bands (source pool is nearly still)
	float t = TIME * 0.42;
	vec2 f = p * vec2(0.55, 1.6) + vec2(t * 0.85, 0.0);
	float r1 = aNoise(f);
	float r2 = aNoise(f * 2.3 + 9.0 - vec2(t * 0.5, 0.0));
	vec2 slope = vec2((r1 - 0.5) * 0.22, (r2 - 0.5) * 0.22);
	vec3 N = normalize(vec3(slope.x, 1.0, slope.y));

	// --- Bed depth & pigment (PAINTED_WATER core) ---
	float depth;
	if (grotto_mode) {
		depth = court_depth(p);
	} else {
		float edge = lunar_shore(p);
		depth = mix(lunar_depth, 3.0, smoothstep(0.0, 3.8, edge));
	}
	vec3 bed = mix(shallow_color, deep_color, smoothstep(0.0, 0.6, depth));
	vec3 sun_col = cloudSun();
	vec3 sky_fill = cloudSky();
	vec3 bed_lit = bed * (sun_col * 0.72 + sky_fill * 1.15);

	// --- Reflection (reflectedInk, reflectedPool.ts:74-90) ---
	float fres = pow(1.0 - max(dot(V, N), 0.0), 3.0);
	vec3 ray = reflect(-V, N);
	vec3 refl;
	if (use_planar_reflection) {
		vec2 p_uv = SCREEN_UV;
		if (reflection_flip_x) {
			p_uv.x = 1.0 - p_uv.x;
		}
		float near_wave = 1.0 - smoothstep(8.0, 55.0, reach);
		vec2 texel = 1.0 / vec2(textureSize(reflection_tex, 0));
		// Taper distortion before the ripple leaves the buffer: last texels give way to water.
		vec2 margin = min(p_uv, 1.0 - p_uv) - texel;
		float border = min(margin.x, margin.y);
		vec2 shift = slope * vec2(0.068, 0.105) * (0.30 + 0.70 * near_wave);
		shift.y += 0.0016 * sin(slope.y * 5.0 + slope.x * 1.4) * near_wave;
		if (!grotto_mode) {
			float ripple = sin(p.y * 12.0 + r1 * 5.0 + TIME * 1.36);
			shift = shift * 0.48 + vec2(0.0012, 0.0026) * ripple * near_wave;
		}
		vec2 sample_uv = p_uv + shift * smoothstep(0.0, 0.035, border);
		vec3 reflected = texture(reflection_tex, clamp(sample_uv, texel, 1.0 - texel)).rgb;
		float valid = smoothstep(0.0, 0.022, border);
		float strength = 1.0 - (grotto_mode ? 0.78 : 0.37) * smoothstep(16.0, 86.0, reach);
		refl = mix(deep_ink, reflected, valid * strength);
	} else {
		// Fallback: analytic sky gradient (mirror pool palette, painterly_water.ts:159-163)
		vec3 sky_low = mix(vec3(0.08, 0.13, 0.27), eveningHaze(u_haze_col, max(dot(ray, normalize(u_sun_dir)), 0.0)) * 0.92, uDusk);
		vec3 sky_high = mix(vec3(0.03, 0.05, 0.11), sky_fill * 0.95, uDusk);
		refl = mix(sky_low, sky_high, clamp(ray.y * 1.4, 0.0, 1.0));
	}

	// PAINTED_REFLECTION final mix (water.ts:69-72): grazing rays read architecture, blue-green bed shows at feet
	vec3 col = mix(bed_lit, refl, clamp(0.35 + fres * 0.61, 0.0, 0.96));

	if (grotto_mode) {
		// reflectedPool.ts:99-113 — break the reflection in the rills' impact zones with curling foam
		for (int i = 0; i < 4; i++) {
			if (rill_impacts[i].w > 0.5) {
				vec2 jet = p - rill_impacts[i].xy;
				float jet_reach = length(jet * vec2(1.0, 0.58));
				float radius = max(rill_impacts[i].z, 0.5);
				if (jet_reach < radius) {
					float swell = aNoise(2.5 * p - vec2(-TIME * 0.92, TIME * 0.5));
					float lace = aNoise(8.4 * p + vec2(TIME * 1.86, TIME * 0.81));
					float dist = jet_reach + 0.36 * (swell - 0.5) + 0.12 * (lace - 0.5);
					float curl = sin(dist * 10.0 - TIME * 5.0);
					float impact = 1.0 - smoothstep(0.33, 1.64, dist * (radius / 4.2));
					float foam = smoothstep(0.27, 0.75, lace * 0.58 + swell * 0.42 + curl * 0.14);
					float wave = smoothstep(0.78, 0.99, curl) * smoothstep(0.2, 0.8, swell);
					float rim = 1.0 - smoothstep(1.05, radius * 0.98, jet_reach);
					col = mix(col, vec3(0.026, 0.36, 0.41), rim * 0.29 + impact * 0.55);
					col = mix(col, vec3(0.67, 0.96, 0.92), min(0.94, impact * (0.34 + 0.69 * foam) + rim * wave * 0.53));
				}
			}
		}
	} else {
		// reflectedPool.ts:119-125 — shallow wet sheet lets flagstones show through near the ledges
		float edge = lunar_shore(p);
		vec2 refract_xz = p + 0.023 * sin(p.yx * 3.0 + vec2(TIME, -TIME));
		float wet = (1.0 - smoothstep(0.0, 0.62, edge)) * (1.0 - smoothstep(12.0, 56.0, reach));
		col = mix(col, lunar_bed(refract_xz, depth), 0.32 * wet);
		// Deep-ink rim fade at the outer pool edge (source: smoothstep(94,123,length(p)) on r=125 pool)
		col = mix(col, deep_ink, smoothstep(pool_radius - 31.0, pool_radius - 2.0, length(p)));
	}

	// water.ts:73-76 — sparkle + shoreline lace foam at the bed contact.
	// Grotto note: the source's 6.5 cm court sheet would read as white blob noise at
	// Godot's scale, so the court lace is attenuated to a glint here; the rill impact
	// foam above (and the cell's plunge-foam mesh) carry the actual spray.
	col += vec3(1.0) * smoothstep(0.6, 0.74, r1 * 0.6 + r2 * 0.4) * 0.07;
	float foam_n = (aNoise(p * 3.2 + TIME * 0.22) - 0.5) * 0.06;
	float foam = 1.0 - smoothstep(0.02, 0.09, depth + foam_n);
	col = mix(col, vec3(1.25), foam * (grotto_mode ? 0.22 : 0.75));

	// water.ts:74 sun glint along the reflected sun direction
	col += sun_col * smoothstep(0.93, 0.97, aNoise(p * vec2(3.0, 9.0) + vec2(TIME * 1.1, TIME * 0.3)))
		* pow(max(dot(ray, normalize(u_sun_dir)), 0.0), 6.0) * 5.0;

	col = air(col, v_pool_world, cam_pos);
	ALBEDO = painterly_tone_display(col, SCREEN_UV);
	ALPHA = 1.0;
}

void vertex() {
	v_pool_world = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}