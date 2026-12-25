shader_type spatial;
// Painterly shader pipeline adapted from Small Magic v2.2.1 (MIT, Copyright (c) 2026 Patch) for Skyvale.
render_mode blend_mix, depth_draw_opaque, cull_back, ambient_light_disabled;

#include "res://shaders/painterly_air.gdshaderinc"

// 1:1 port of Small Magic v2.2.1 `painterly/windStone.ts:69-118` (MIT) 鈥?the six
// masonry finishes the windward cloister batches its columns, courts and roof from:
//
//   0 kiln stone   1 mosaic   2 hammered brass   3 glazed roof
//   4 wind-cut shale   5 sail canvas
//
// The port had only the cloud-bank finish (ported separately as
// painterly_cloud_bank.gdshader); these six were absent
// (PARTIAL_AUDIT.md item 13, windStone 9-finish batch materials).
//
// `finish` mirrors the source's `vFinish` attribute; `tint` carries `vGlaze`.
uniform int finish = 0;
uniform vec3 tint : source_color = vec3(0.7412, 0.6667, 0.5608);
uniform float roughness_input : hint_range(0.0, 1.0) = 0.5;

varying vec3 v_court;
varying vec3 v_facet;
varying vec2 v_band;

void vertex() {
	v_court = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	v_facet = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
	v_band = UV;
}

// windStone.ts:35-41 鈥?a joint line whose width is normalised by the screen
// derivative so it stays legible at any distance.
float vein(float coordinate, float width) {
	float footprint = max(0.0001, fwidth(coordinate));
	return (1.0 - smoothstep(max(0.0, width - 0.4 * footprint),
		width + 0.52 * footprint, abs(coordinate)))
		* min(1.0, (2.0 * width + 0.006) / footprint);
}

float repeat_band(float t) {
	return abs(fract(t + 0.5) - 0.5);
}

void fragment() {
	vec3 stone_n = normalize(v_facet);
	vec3 view_ray = normalize(CAMERA_POSITION_WORLD - v_court);
	vec3 pigment = tint;
	vec2 st = v_band;
	float rough = roughness_input;
	float grain = aNoise(v_court.xz * 3.1 + v_court.y * 0.7);
	float edge = 1.0 - abs(dot(stone_n, view_ray));
	float sheen = 0.0;

	if (finish == 0) {
		// Kiln stone: running bond with a glazed highlight above each course.
		float bed = st.y / 0.68;
		float cross_joint = st.x / 1.37 + 0.5 * mod(floor(bed), 2.0);
		float joint = max(vein(repeat_band(bed), 0.022), vein(repeat_band(cross_joint), 0.012));
		float glaze = vein(repeat_band(bed - 0.055), 0.024);
		pigment *= 0.93 + 0.12 * rough + 0.09 * (grain - 0.5) - 0.39 * joint + 0.105 * glaze;
	} else if (finish == 1) {
		// Mosaic: 45-degree tiled floor with an inset keyline per tile.
		// Godot's mat2() takes two vec2 columns, so the source's rotation matrix
		// is applied as an explicit basis rather than mat2(a,b,c,d).
		const vec2 MOSAIC_U = vec2(0.7071, 0.7071);
		const vec2 MOSAIC_V = vec2(-0.7071, 0.7071);
		vec2 plane = v_court.xz * 0.72;
		vec2 tile = vec2(dot(MOSAIC_U, plane), dot(MOSAIC_V, plane));
		float seam = max(vein(repeat_band(tile.x), 0.012), vein(repeat_band(tile.y), 0.012));
		float inset = max(vein(repeat_band(tile.x - 0.047), 0.012), vein(repeat_band(tile.y - 0.047), 0.012));
		pigment *= 0.85 + 0.08 * rough + 0.11 * grain
			+ 0.048 * mod(dot(floor(tile), vec2(1.0)), 2.0)
			- 0.41 * seam + 0.11 * inset;
	} else if (finish == 2) {
		// Hammered brass: a tight specular lobe riding the facet normals.
		sheen = 0.11 * edge * edge
			+ 0.49 * pow(clamp(dot(reflect(-view_ray, stone_n), u_sun_dir), 0.0, 1.0), 26.0);
		pigment *= 0.91 + 0.13 * grain;
	} else if (finish == 3) {
		// Glazed roof: fluted laps running down the slope.
		float row = st.y / 0.46;
		float flute = st.x / 0.44 + 0.5 * floor(row);
		float lap = repeat_band(row - 0.095 * cos(flute * 6.28318));
		pigment *= 0.76 + 0.19 * grain + 0.18 * rough + 0.16 * fract(row)
			- 0.45 * max(vein(lap, 0.042), vein(repeat_band(flute), 0.025));
		sheen = 0.07 * edge * edge;
	} else if (finish == 4) {
		// Wind-cut shale: strata banded across world space with chipped edges.
		float strata = v_court.y * 0.44 + v_court.x * 0.093 + v_court.z * 0.047 + rough * 0.34;
		float chips = aNoise(v_court.xz * 2.0 + v_court.y * 0.5);
		pigment *= 0.71 + 0.20 * rough + 0.16 * chips
			+ 0.16 * smoothstep(0.25, 0.57, fract(strata))
			- 0.31 * vein(repeat_band(strata), 0.042);
	} else if (finish == 5) {
		// Sail canvas: woven ribs with a shallow seam every ninth metre.
		pigment *= 0.85 + 0.14 * grain + 0.07 * cos(st.y * 12.0)
			- 0.25 * vein(repeat_band(st.x * 0.9), 0.033);
	}

	float sun = smoothstep(-0.05, 0.5, dot(stone_n, normalize(u_sun_dir + vec3(0.0001))));
	vec3 col = pigment * (cloudSun() * sun + cloudSky() * (0.42 + 0.58 * stone_n.y));
	col += pigment * cloudSun() * sheen;

	ALBEDO = col;
	ROUGHNESS = mix(0.94, 0.22, sheen);
	SPECULAR = mix(0.16, 0.62, sheen);
	FOG = air_fog(v_court, CAMERA_POSITION_WORLD);
}