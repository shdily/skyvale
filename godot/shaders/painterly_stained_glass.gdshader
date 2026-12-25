shader_type spatial;
// Painterly shader pipeline adapted from Small Magic v2.2.1 (MIT, Copyright (c) 2026 Patch) for Skyvale.
render_mode blend_mix, depth_draw_never, cull_disabled, unshaded, fog_disabled;

#include "res://shaders/painterly_air.gdshaderinc"

// Qinglan Chronicles — 1:1 port of `roseWindow.ts:68-82` sanctum colored glass:
// translucent pigment panes carrying per-vertex pane tint, an analytic aNoise wash,
// sky+sun transmission (uSkyCol/uSunCol -> cloudSky()/cloudSky()), painterly air blend
// and the tone.ts display curve for transparent passes rendered after PainterlyTonePost.
// Source: src/world/render/painterly/roseWindow.ts (read-only reference).

varying vec3 v_glass_world;
varying vec2 v_glass_xy;
varying vec4 v_pane_color;

void vertex() {
	v_glass_world = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	v_glass_xy = VERTEX.xy;
	v_pane_color = COLOR;
}

void fragment() {
	// roseWindow.ts: wash = smoothstep(0.34, 0.68, aNoise(vGlass*0.81) + 0.12*aNoise(vGlass*3.1))
	float wash = smoothstep(0.34, 0.68, aNoise(v_glass_xy * 0.81) + 0.12 * aNoise(v_glass_xy * 3.1));
	vec3 pigment = v_pane_color.rgb * (0.82 + 0.34 * wash);
	vec3 sky = cloudSky();
	vec3 sun = cloudSun();
	// transmitted = pigment * (uSkyCol + uSunCol * (0.58 + 0.48 * wash))
	vec3 transmitted = pigment * (sky + sun * (0.58 + 0.48 * wash));
	vec3 col = air(transmitted, v_glass_world, CAMERA_POSITION_WORLD);
	ALBEDO = painterly_tone_display(col, SCREEN_UV);
	// Source: alpha = 0.74 + 0.14 * wash (DoubleSide, depthWrite = false)
	ALPHA = 0.74 + 0.14 * wash;
}