shader_type spatial;
// Painterly shader pipeline adapted from Small Magic v2.2.1 (MIT, Copyright (c) 2026 Patch) for Skyvale.
render_mode blend_mix, depth_draw_never, cull_disabled, unshaded, fog_disabled;

// Fade the decal with alpha so HDR tonemapping cannot turn a white multiplier into a grey disc.
// Strictly ascending smoothstep(0.18, 0.96, r) inverted so ALBEDO reaches exact vec3(1.0) (100% invisible)
// well before quad edges — ZERO hard oval rims, ZERO UFO shadow discs on bright or dark floors!
uniform vec3 shadow_tint : source_color = vec3(0.32, 0.36, 0.52);
uniform float opacity : hint_range(0.0, 1.0) = 0.34;
uniform float sharpness : hint_range(1.2, 6.0) = 3.5;
uniform float depth_bias : hint_range(0.0, 0.08) = 0.018;

void vertex() {
	vec3 w_pos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	vec3 to_cam = normalize(CAMERA_POSITION_WORLD - w_pos + vec3(0.0001));
	vec3 w_biased = w_pos + vec3(0.0, depth_bias * 0.5, 0.0) + to_cam * depth_bias;
	VERTEX = (inverse(MODEL_MATRIX) * vec4(w_biased, 1.0)).xyz;
}

void fragment() {
	vec2 p = (UV - 0.5) * 2.0;
	float r2 = dot(p, p);
	if (r2 >= 1.0) {
		discard;
	}
	float r = sqrt(r2);
	float edge_fade = 1.0 - smoothstep(0.18, 0.96, r);
	float radial = exp(-r2 * sharpness) * edge_fade * edge_fade;
	float mask = clamp(radial * opacity, 0.0, 0.72);
	ALBEDO = shadow_tint;
	ALPHA = mask;
}
