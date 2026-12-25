shader_type spatial;
// Painterly shader pipeline adapted from Small Magic v2.2.1 (MIT, Copyright (c) 2026 Patch) for Skyvale.
render_mode blend_mix, depth_draw_opaque, cull_back, ambient_light_disabled;

#include "res://shaders/painterly_air.gdshaderinc"

// 1:1 port of Small Magic v2.2.1 `painterly/relic.ts` (MIT) — the four painted-relic
// finishes. The port previously had no relic material at all (PARTIAL_AUDIT.md item 11,
// P1): relic data existed in WorldState.gd but nothing could paint it, so NPC bronze
// markers and relic props all fell back to plain solid materials.
//
// finish values mirror relic.ts:7-34 exactly:
//   0 = crystal  (faceted cut, sun-driven)
//   1 = lens     (key light + colder opposing reflection, flash band)
//   2 = bronze   (verdigris patina from 3D noise)
//   3 = enamel   (subtle mottling)
uniform int finish = 0;
uniform vec3 albedo_color : source_color = vec3(0.82, 0.68, 0.34);
uniform float light_mask_bias : hint_range(0.0, 1.0) = 0.5;

varying vec3 v_relic_world;
varying vec3 v_relic_local;
varying vec3 v_relic_normal;

void vertex() {
	v_relic_world = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	v_relic_local = VERTEX;
	v_relic_normal = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
}

void fragment() {
	vec3 alb = albedo_color;
	vec3 n = normalize(v_relic_normal);
	// `turn` in the source is the face's turn toward the sky; keep that meaning.
	float turn = clamp(n.y * 0.5 + 0.5, 0.0, 1.0);
	float light_mask = light_mask_bias;

	if (finish == 0) {
		// crystal: every facet catches the sun differently, so the cut reads even
		// without texture. No halo outside the cut.
		vec3 facet = normalize(cross(dFdx(v_relic_world), dFdy(v_relic_world)));
		float cut = smoothstep(0.35, 0.58, dot(facet, u_sun_dir) * 0.5 + 0.5);
		alb *= 0.74 + 0.26 * cut;
		light_mask = 0.48 + 0.29 * cut + 0.23 * smoothstep(0.52, 0.87, turn);
	} else if (finish == 1) {
		// lens: key light plus a colder opposing reflection identify each plane even
		// when the sun sits behind the coloured glass.
		vec3 face = normalize(cross(dFdx(v_relic_world), dFdy(v_relic_world)));
		vec3 sight = normalize(CAMERA_POSITION_WORLD - v_relic_world);
		float tilt = dot(face, normalize(vec3(-0.64, 0.71, 0.31)));
		float split = smoothstep(-0.18, 0.18, tilt);
		float rim = smoothstep(0.36, 0.83, turn);
		float band = abs(dot(reflect(-sight, face), normalize(vec3(0.43, 0.86, 0.3))));
		float flash = smoothstep(0.58, 0.67, band) * (1.0 - smoothstep(0.80, 0.91, band));
		alb *= mix(vec3(0.50, 0.46, 0.78), vec3(1.08, 1.12, 1.02), split);
		alb += vec3(0.62, 0.83, 0.93) * (0.43 * rim + 0.49 * flash);
		light_mask = 0.24 + 0.69 * split + 0.23 * flash + 0.37 * rim;
	} else if (finish == 2) {
		// bronze: verdigris blooms out of the 3D noise, brightest on up-facing faces.
		float patina = smoothstep(0.52, 0.76, aNoise3(v_relic_local * 3.8));
		alb = mix(alb, alb * vec3(0.47, 0.72, 0.62), patina * 0.78);
		alb *= 0.91 + 0.19 * smoothstep(0.65, 0.81, turn);
		light_mask = 0.6 + 0.4 * turn;
	} else {
		// enamel: faint mottling only.
		alb *= 0.86 + 0.14 * smoothstep(0.37, 0.63, aNoise3(v_relic_local * 2.4));
	}

	// LIGHT/ATTENUATION are only valid inside light(), so the sun term is
	// reconstructed here from the global sun direction the same way the other
	// painterly shaders do it in fragment().
	vec3 sun_n = normalize(u_sun_dir + vec3(0.0001));
	float sun = smoothstep(-0.05, 0.5, dot(n, sun_n));
	vec3 pigment = alb * (cloudSun() * sun * light_mask + cloudSky() * (0.42 + 0.58 * turn));
	pigment += alb * cloudSun() * pow(1.0 - abs(dot(n, normalize(VIEW))), 3.0) * 0.34;

	ALBEDO = pigment;
	ROUGHNESS = 0.34;
	SPECULAR = 0.42;
	EMISSION = pigment * 0.12;
	FOG = air_fog(v_relic_world, CAMERA_POSITION_WORLD);
}