shader_type spatial;
// Painterly shader pipeline adapted from Small Magic v2.2.1 (MIT, Copyright (c) 2026 Patch) for Skyvale.
render_mode blend_add, depth_draw_never, cull_disabled, unshaded, fog_disabled;

#include "res://shaders/painterly_common.gdshaderinc"

// Soft additive diagonal volumetric godray shaft (cavern-bridge-1080p.png & mirror-bank-1080p.png).
// Smoothly fades at top, bottom, lateral borders, and grazing view angles -> ZERO hard quad edges!
uniform vec4 tint_color : source_color = vec4(0.28, 0.92, 0.95, 0.24);
uniform float ray_speed : hint_range(0.0, 2.0) = 0.22;
uniform float ray_streaks : hint_range(1.0, 10.0) = 3.5;
uniform float edge_softness : hint_range(0.5, 4.0) = 1.65;

varying vec3 v_world_pos;
varying vec3 v_world_normal;

void vertex() {
	v_world_pos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	v_world_normal = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
}

void fragment() {
	vec3 wn = normalize(v_world_normal);
	if (!FRONT_FACING) {
		wn = -wn;
	}
	vec3 V = normalize(CAMERA_POSITION_WORLD - v_world_pos);

	// Soft bell-curve lateral fade & gentle top-to-bottom atmospheric dissipation
	float lat_fade = sin(clamp(UV.x, 0.0, 1.0) * 3.14159265);
	lat_fade = pow(max(lat_fade, 0.0), 0.68);
	// CylinderMesh reserves the lower half of its atlas for the end caps.
	float shaft_height = clamp(UV.y * 2.0, 0.0, 1.0);
	float vert_fade = smoothstep(0.0, 0.18, shaft_height) * (1.0 - smoothstep(0.44, 1.0, shaft_height));

	// Grazing-angle fade prevents thin edge-on polygon cards from showing sharp lines!
	float facing = abs(dot(wn, V));
	float view_fade = smoothstep(0.0, 0.42, facing) * pow(max(facing, 0.001), edge_softness * 0.40);
	// Distance fade when camera walks right through a shaft
	float cam_dist = length(v_world_pos - CAMERA_POSITION_WORLD);
	float near_fade = smoothstep(1.2, 4.5, cam_dist);

	// Subtle drifting silky volumetric light beams & floating luminous motes
	float t = TIME * ray_speed;
	float beam_a = 0.65 + 0.35 * sin(UV.x * ray_streaks * 6.2831 + t * 1.4);
	float beam_b = p_noise2(vec2(UV.x * ray_streaks * 1.8 + t * 0.25, UV.y * 1.6 - t * 0.35));
	vec2 dust = UV * vec2(56.0, 48.0) + vec2(0.25, 0.64) * t;
	float mote = (1.0 - smoothstep(0.015, 0.085, length(fract(dust) - 0.5)))
		* smoothstep(0.70, 0.95, p_noise2(floor(dust))) * 1.35;

	float intensity = (beam_a * 0.62 + beam_b * 0.38 + mote) * lat_fade * vert_fade * view_fade * near_fade;
	float alpha = clamp(intensity * tint_color.a, 0.0, 0.65);

	// Additive blending already multiplies by alpha. Applying it twice erased the shafts.
	ALBEDO = tint_color.rgb;
	ALPHA = alpha;
}
