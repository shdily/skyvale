shader_type spatial;
// Painterly shader pipeline adapted from Small Magic v2.2.1 (MIT, Copyright (c) 2026 Patch) for Skyvale.
render_mode cull_back, specular_disabled;
#include "res://shaders/painterly_air.gdshaderinc"
varying vec3 world_point;

void vertex() {
	world_point = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	vec2 p = world_point.xz;
	float field = aNoise(p * 0.42);
	float patch = aNoise(p * vec2(1.4, 2.2) + 2.4 * field);
	vec2 stroke_uv = mat2(vec2(0.81, 0.59), vec2(-0.59, 0.81)) * p;
	float stroke = aNoise(stroke_uv * vec2(3.7, 11.5) + patch * 2.0);
	float coverage = 1.0 - smoothstep(0.055, 0.31, length(fwidth(p)));
	vec3 meadow = mix(vec3(0.046, 0.215, 0.075), vec3(0.31, 0.565, 0.082),
		smoothstep(0.26, 0.72, field * 0.67 + patch * 0.33));
	meadow += vec3(0.21, 0.18, 0.028) * smoothstep(0.55, 0.76, stroke) * coverage;
	ALBEDO = meadow;
	ROUGHNESS = 1.0;
	EMISSION = lit(meadow, 0.0, 0.97) + meadow * 0.22;
	FOG = air_fog(world_point, CAMERA_POSITION_WORLD);
}

void light() {
	float key = smoothstep(-0.2, 0.84, dot(NORMAL, LIGHT));
	DIFFUSE_LIGHT += LIGHT_COLOR * ATTENUATION * key * 0.27;
}
