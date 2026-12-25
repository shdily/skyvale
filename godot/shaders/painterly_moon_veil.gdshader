shader_type spatial;
// Painterly shader pipeline adapted from Small Magic v2.2.1 (MIT, Copyright (c) 2026 Patch) for Skyvale.
render_mode unshaded, cull_disabled, blend_add, depth_draw_never, fog_disabled;

varying float phase;
varying float distance_m;

void vertex() {
	phase = MODEL_MATRIX[3].z * 0.77;
	distance_m = length(MODEL_MATRIX[3].xyz - CAMERA_POSITION_WORLD);
}

void fragment() {
	float x = UV.x * 2.0 - 1.0;
	float y = 1.0 - UV.y;
	float h = y + 0.36 * abs(x);
	float gate = (1.0 - smoothstep(0.72, 1.0, abs(x))) * (1.0 - smoothstep(0.78, 1.0, h));
	float t = phase + TIME * 0.19;
	float ribbon = x * 14.0 + 0.43 * sin(5.0 * x + t + y) + y * 0.84;
	float silk = pow(0.5 + 0.5 * cos(ribbon + t), 5.0);
	float trail = pow(0.5 + 0.5 * sin(2.4 * ribbon - 0.8 * t), 11.0);
	float haze = 1.0 - smoothstep(0.08, 0.46, y);
	float opening = mix(0.38, 1.0, smoothstep(0.07, 0.4, abs(x)));
	float veil = gate * smoothstep(0.0, 0.08, y) * opening;
	ALBEDO = mix(vec3(0.19, 0.67, 0.94), vec3(0.49, 0.26, 0.85), y);
	ALPHA = veil * (0.045 + haze * 0.11 + silk * 0.145 + trail * 0.04) * smoothstep(6.0, 12.0, distance_m);
}
