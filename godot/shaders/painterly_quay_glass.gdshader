shader_type spatial;
// Painterly shader pipeline adapted from Small Magic v2.2.1 (MIT, Copyright (c) 2026 Patch) for Skyvale.
render_mode unshaded, cull_disabled;

// The kits use packed UV islands. Grade each pane in its own model space
// so the warmth follows the cabin even when the boat rolls.
uniform int glass_kind = 0;
varying vec3 pane;

void vertex() {
	pane = VERTEX;
}

void fragment() {
	float y = (pane.y - 2.62) / 0.24;
	float x = 0.0;
	if (glass_kind == 0) {
		y = (pane.y - 3.015) / 0.255;
		x = (abs(pane.x) - 0.80) / 0.42;
		if (pane.y > 3.30) {
			y = (pane.y - 3.82) / 0.50;
			x = (pane.z - 3.75) / 1.075;
		}
	} else if (glass_kind == 1) {
		y = pane.y > 3.9 ? (pane.y - 5.15) / 0.525 : (pane.y - 2.05) / 0.61;
		x = abs(pane.x) > 3.4 ? (abs(pane.z - 0.2) - 1.25) / 0.54 : (abs(pane.x) - 2.25) / 0.54;
	}
	float pool = 1.0 - smoothstep(0.15, 1.38, length(vec2(x * 0.75, y + 0.16)));
	vec3 amber = mix(vec3(0.55, 0.104, 0.024), vec3(1.82, 0.81, 0.18), pool);
	ALBEDO = amber * (0.81 + 0.19 * smoothstep(-1.0, 0.52, -y));
}
