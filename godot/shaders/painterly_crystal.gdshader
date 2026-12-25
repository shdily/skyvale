shader_type spatial;
// Painterly shader pipeline adapted from Small Magic v2.2.1 (MIT, Copyright (c) 2026 Patch) for Skyvale.
render_mode blend_mix, depth_draw_opaque, cull_back, ambient_light_disabled;

#include "res://shaders/painterly_common.gdshaderinc"

// Phase 5A Art-Critic Refined Bioluminescent Crystal Shader (`cavern-bridge-1080p.png` & `relic.ts`):
// Clean sculpted geometric gemstone planes with smooth Fresnel refraction & luminous tip gradient
// (eliminates grainy Voronoi static speckles while preserving vivid turquoise/amethyst/amber depth!).
uniform sampler2D brush_voronoi_tex : filter_linear_mipmap, repeat_enable;

uniform vec3 core_color : source_color = vec3(0.06, 0.84, 0.95);
uniform vec3 deep_color : source_color = vec3(0.015, 0.16, 0.44);
uniform vec3 rim_color : source_color = vec3(0.32, 0.96, 1.0);

uniform float emission_energy : hint_range(0.0, 6.0) = 1.35;
uniform float pulse_speed : hint_range(0.0, 6.0) = 1.6;
uniform float pulse_amplitude : hint_range(0.0, 0.5) = 0.14;
uniform float facet_scale : hint_range(0.1, 3.0) = 0.45;
uniform float rim_power : hint_range(1.0, 6.0) = 2.4;
uniform float inner_glow_strength : hint_range(0.0, 2.0) = 0.76;

varying vec3 v_world_pos;
varying vec3 v_world_normal;
varying float v_local_y;

void vertex() {
	v_world_pos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	v_world_normal = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
	v_local_y = VERTEX.y;
}

void fragment() {
	vec3 wn = normalize(v_world_normal);
	vec3 V = normalize(CAMERA_POSITION_WORLD - v_world_pos);
	vec3 sun_n = normalize(u_sun_dir + vec3(0.0001));

	// Clean faceted mineral face normal (`relic.ts` crystal craft — crisp flat crystal planes, zero grainy noise!)
	vec3 area_n = cross(dFdx(v_world_pos), dFdy(v_world_pos));
	float area_len = length(area_n);
	vec3 face_n = area_len > 1e-7 ? (area_n / area_len) : wn;
	// Screen-space derivatives can wind inward. Keep them in the visible hemisphere.
	if (dot(face_n, V) < 0.0) { face_n = -face_n; }
	vec3 facet_n = normalize(mix(wn, face_n, 0.90));

	vec3 an = abs(facet_n);
	vec2 uv_p;
	if (an.x >= an.y && an.x >= an.z) {
		uv_p = v_world_pos.zy * facet_scale;
	} else if (an.z >= an.x && an.z >= an.y) {
		uv_p = v_world_pos.xy * facet_scale;
	} else {
		uv_p = v_world_pos.xz * facet_scale;
	}

	// Soft broad internal crystal translucency (no sharp Voronoi wire speckles!)
	vec3 vor_broad = texture(brush_voronoi_tex, uv_p).rgb;
	vec2 inner_uv = uv_p * 0.72 + V.xz * 0.10 + vec2(0.27, -0.19);
	float inner_vein = (1.0 - smoothstep(0.08, 0.42, texture(brush_voronoi_tex, inner_uv).g)) * 0.34;

	float cluster_phase = dot(floor(v_world_pos * 0.35), vec3(1.7, 2.3, 1.3));
	float pulse = 1.0 + sin(TIME * pulse_speed + cluster_phase) * pulse_amplitude;

	// Sculpted plane-to-plane value separation + silky dark-base to luminous-tip gradient
	float cut = smoothstep(0.32, 0.62, dot(facet_n, sun_n) * 0.5 + 0.5);
	float broad_plane = smoothstep(0.20, 0.85, vor_broad.r) * 0.28 + cut * 0.72;
	float ndotv = max(dot(facet_n, V), 0.0);
	float fresnel = pow(1.0 - ndotv, rim_power);
	float core_depth = pow(ndotv, 1.55) * inner_glow_strength;
	float tip_grad = smoothstep(0.02, 2.10, v_local_y);

	vec3 base_col = mix(deep_color, core_color, clamp((0.14 + 0.63 * broad_plane + 0.23 * tip_grad) * (0.26 + 0.74 * tip_grad), 0.0, 1.0));
	base_col *= 0.64 + 0.36 * (facet_n.y * 0.5 + 0.5);
	base_col = mix(base_col, rim_color, clamp(fresnel * 0.31 + inner_vein * 0.18, 0.0, 0.76));

	NORMAL = normalize((VIEW_MATRIX * vec4(facet_n, 0.0)).xyz);

	ALBEDO = base_col;
	ROUGHNESS = 0.12;
	SPECULAR = 0.90;
	METALLIC = 0.10;

	// Clean chroma-preserving internal crystal glow & smooth Fresnel rim
	float e_soft = (emission_energy / (1.0 + emission_energy * 0.34)) * pulse;
	vec3 rich_core = mix(deep_color, core_color, 0.22 + 0.78 * broad_plane);
	vec3 core_emiss = rich_core * (0.36 + core_depth * 0.44 + inner_vein * 0.26) * (0.48 + 0.52 * tip_grad);
	vec3 rim_emiss = mix(core_color, rim_color, 0.65) * (fresnel * 0.86 + cut * 0.14);
	EMISSION = (core_emiss + rim_emiss) * e_soft * (0.17 + 0.83 * tip_grad);

	vec4 fog = painterly_air_fog(v_world_pos, CAMERA_POSITION_WORLD);
	FOG = vec4(fog.rgb, fog.a * 0.68);
}

void light() {
	float ndotl = dot(NORMAL, LIGHT);
	float wrap = smoothstep(-0.20, 0.65, ndotl) * ATTENUATION;
	vec3 h = normalize(LIGHT + VIEW);
	float spec = pow(max(dot(NORMAL, h), 0.0), 84.0) * ATTENUATION;

	if (LIGHT_IS_DIRECTIONAL) {
		vec3 s_col = painterly_sun_col();
		DIFFUSE_LIGHT += ALBEDO * s_col * wrap * 0.40;
		SPECULAR_LIGHT += rim_color * s_col * spec * 0.88;
	} else {
		DIFFUSE_LIGHT += ALBEDO * (LIGHT_COLOR / PI) * wrap * 0.42;
		SPECULAR_LIGHT += rim_color * (LIGHT_COLOR / PI) * spec * 0.88;
	}
}
