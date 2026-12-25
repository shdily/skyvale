shader_type spatial;
// Painterly shader pipeline adapted from Small Magic v2.2.1 (MIT, Copyright (c) 2026 Patch) for Skyvale.
render_mode blend_mix, depth_draw_never, cull_front, unshaded, fog_disabled;

#include "res://shaders/painterly_air.gdshaderinc"

// 1:1 port of Small Magic v2.2.1 `painterly/windStone.ts:45-63` (MIT) 鈥?the
// windward cloister's cloud-bank finish. Two stacked scales of banks below the
// observatory taper into a cool base instead of a full-screen haze, and the
// projected upper profile catches the sun in three bands.
//
// Kept as its own shader rather than a branch inside painterly_solid.gdshader:
// Godot's fragment() forbids `return`, so an early-out would need the whole
// 160-line masonry body wrapped in an else, which is a poor trade for one finish.
uniform vec3 tint : source_color = vec3(0.62, 0.74, 0.88);

varying vec3 v_bank_world;
varying vec3 v_bank_normal;
varying vec3 v_sphere;

void vertex() {
	v_bank_normal = MODEL_NORMAL_MATRIX * NORMAL;
	// Interpolate 3-D directions, not polar angles. Adjacent triangles share
	// a continuous field even at the poles and across the azimuth seam.
	float radius = sqrt(max(0.0, 1.0 - UV.y * UV.y));
	v_sphere = vec3(sin(UV.x) * radius, UV.y, cos(UV.x) * radius);
	v_bank_world = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	vec3 curved = normalize(v_sphere);
	vec3 shade_n = normalize(mix(curved, normalize(v_bank_normal), 0.57));
	vec2 q = v_bank_world.xz * vec2(0.19, 0.11) + v_bank_world.y * 0.145;
	float billow = aNoise(q) + 0.39 * aNoise(q * 3.1);
	float reach = dot(shade_n, u_sun_dir) * 0.56 + shade_n.y * 0.39 + (billow - 0.66) * 0.18;
	float light = 0.48 * smoothstep(-0.47, -0.04, reach)
		+ 0.37 * smoothstep(-0.09, 0.27, reach)
		+ 0.23 * smoothstep(0.29, 0.64, reach);
	vec3 view_ray = normalize(CAMERA_POSITION_WORLD - v_bank_world);
	float facing = pow(1.0 - abs(dot(shade_n, view_ray)), 3.0);
	vec3 dark = cloudSky() * vec3(0.32, 0.47, 0.68) + vec3(0.08, 0.07, 0.13);
	vec3 top = cloudSky() * vec3(0.41, 0.62, 0.85) + cloudSun() * (0.34 + 0.42 * light);
	vec3 result = mix(dark, top, 0.25 + 0.66 * light) + facing * cloudSun() * 0.20 * light;
	result *= 0.86 + 0.09 * billow + 0.06 * curved.y;
	result *= mix(vec3(1.0), tint, 0.35);

	ALBEDO = air(result, v_bank_world, CAMERA_POSITION_WORLD);
	// The flattened shell has steep geometric normals at its lip. Measure
	// opacity on the generating sphere, before stretching into an ellipsoid.
	vec3 local_ray = normalize(view_ray * vec3(0.72, 2.15, 1.0));
	float fringe = dot(curved, local_ray) + 0.28 * (billow - 0.67);
	ALPHA = smoothstep(0.20, 1.04, fringe) * (0.38 + 0.23 * light);
}