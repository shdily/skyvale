shader_type spatial;
// Painterly shader pipeline adapted from Small Magic v2.2.1 (MIT, Copyright (c) 2026 Patch) for Skyvale.
render_mode blend_mix, depth_draw_opaque, cull_back, ambient_light_disabled;

#include "res://shaders/painterly_air.gdshaderinc"

// 1:1 Port of Small Magic v2.2.1 `painterly/cutStone.ts` (MIT) to Godot 4.8 Forward Mobile.
// surface_mode:
//   0 = wall, 1 = column, 2 = floor, 3 = flags, 4 = arch, 5 = moonArch, 6 = astrolabe,
//   7 = survey relief (LossIslandNode terrain; relief.ts:20-60)
uniform int surface_mode = 0;
uniform sampler2D quarry : filter_linear_mipmap, repeat_enable;
uniform vec3 stone_color : source_color = vec3(0.76, 0.72, 0.64);
uniform float waterline = -9999.0;
uniform bool use_vertex_color = true;
// Survey-relief contract (relief.ts reliefMaterial). relief_radius masks the plot,
// relief_accent tints the emissive contour/grid diagnostic lines.
uniform float relief_radius = 0.001;
uniform vec3 relief_accent : source_color = vec3(0.949, 0.651, 0.235);

varying vec3 v_world;
varying vec3 v_face;
varying vec3 v_local;
varying vec2 v_cut_uv;
varying flat vec3 v_cut_size;
varying vec4 v_vert_color;

// Unparametrized Mikkelsen surface-gradient micro-brushwork normal perturbation (zero tangent dependency!)
vec3 stone_perturb_normal(vec3 n, vec3 world_pos, float height_val, float strength) {
	if (strength <= 0.0005) {
		return n;
	}
	vec3 dpdx = dFdx(world_pos);
	vec3 dpdy = dFdy(world_pos);
	vec3 r1 = cross(dpdy, n);
	vec3 r2 = cross(n, dpdx);
	float det = dot(dpdx, r1);
	float abs_det = abs(det);
	if (abs_det < 1e-7) {
		return n;
	}
	vec3 surf_grad = sign(det) * (dFdx(height_val) * r1 + dFdy(height_val) * r2);
	vec3 scaled = surf_grad / max(abs_det, 1e-5);
	float g_len = length(scaled);
	if (g_len > 2.0) {
		scaled *= 2.0 / g_len;
	}
	return normalize(n - scaled * strength);
}

void vertex() {
	v_world = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	v_face = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
	v_local = VERTEX;
	v_cut_uv = UV;
	v_vert_color = COLOR;
	// CutStoneGeometry packs (face_width_m, face_height_m, stone_seed, 1.0) in CUSTOM0
	if (CUSTOM0.x > 0.0001 && CUSTOM0.y > 0.0001) {
		v_cut_size = CUSTOM0.xyz;
	} else {
		v_cut_size = vec3(1.15, 0.72, 0.45);
	}
}

void fragment() {
	vec3 n = normalize(v_face);
	vec3 axes = abs(n);
	vec2 coord = axes.y > max(axes.x, axes.z)
		? v_world.xz
		: vec2(axes.x > axes.z ? v_world.z : v_world.x, v_world.y);

	float joint = 1.0;
	float seed = 0.5;
	vec2 f = vec2(0.5);
	vec2 c_grid = vec2(0.0);
	vec2 edges = vec2(0.5);
	float r_astro = 0.0;
	float theta_astro = 0.0;
	// Emissive survey-relief diagnostic (only non-zero in surface_mode == 7).
	vec3 relief_glow = vec3(0.0);

	if (surface_mode == 7) {
		// relief.ts:20-60 鈥?contour-banded survey relief. Masonry courses follow
		// height (0.54 m rows, 60 blocks per turn, half-block row offset), the plot
		// mask fades at 0.92-1.04 x radius, and emissive contour + graticule lines
		// carry the diagnostic accent tint.
		float theta_rel = atan(v_local.x, v_local.z + 0.00001) / 6.2831853 + 0.5;
		float h_rel = v_local.y - 1.65;
		float row_rel = floor(h_rel / 0.54);
		float unit_rel = theta_rel * 60.0 + 0.5 * mod(row_rel, 2.0);
		vec2 id_rel = vec2(mod(floor(unit_rel), 60.0), row_rel);
		vec2 cells_rel = fract(vec2(unit_rel, h_rel / 0.54));
		vec2 local_rel = min(cells_rel, 1.0 - cells_rel) * vec2(1.62, 0.54);
		joint = min(local_rel.x, local_rel.y);
		seed = aHash(id_rel);
		// Screen-space coverage of a level set, independent of plot slope.
		// Keep azimuth continuous at atan's wrap by differentiating the radius.
		float level = h_rel * 1.12;
		float px_rel = max(fwidth(level), 0.0001);
		float band_rel = abs(fract(level + 0.5) - 0.5) / px_rel;
		float contour_rel = (1.0 - smoothstep(0.22, 1.04, band_rel)) * (1.0 - smoothstep(0.29, 0.8, px_rel));
		float disc_rel = length(v_local.xz);
		float azimuth = theta_rel * 24.0;
		float px_az = 3.81972 * length(fwidth(v_local.xz)) / max(disc_rel, 0.01);
		float grid_d = abs(fract(azimuth + 0.5) - 0.5) / max(px_az, 0.001);
		float grid_rel = (1.0 - smoothstep(0.10, 0.76, grid_d)) * smoothstep(0.5, 2.6, disc_rel);
		float plot_rel = 1.0 - smoothstep(relief_radius * 0.92, relief_radius * 1.04, disc_rel);
		relief_glow = relief_accent * plot_rel * (0.53 * contour_rel + 0.20 * grid_rel);
	} else if (surface_mode == 6) {
		// astrolabe: concentric courses of dressed stone & brass tide dial
		r_astro = length(v_local.xz);
		theta_astro = atan(v_local.x, v_local.z + 0.00001);
		float ring = floor(r_astro / 0.8);
		float sectors = 6.0 * max(1.0, ring);
		float sector = theta_astro * sectors / 6.2831853 + 0.5 * mod(ring, 2.0);
		joint = min(
			min(fract(sector), 1.0 - fract(sector)) * r_astro * 6.2831853 / sectors,
			abs(fract(r_astro / 0.8 + 0.5) - 0.5) * 0.8
		);
		seed = aHash(vec2(mod(floor(sector), sectors), ring));
		if (r_astro < 0.79) {
			joint = 0.8 - r_astro;
			seed = 0.42;
		}
	} else if (surface_mode == 4 || surface_mode == 5) {
		// arch / moonArch: exact metre edges from per-face vCutSize
		edges = min(v_cut_uv, 1.0 - v_cut_uv) * v_cut_size.xy;
		joint = min(edges.x, edges.y);
		seed = v_cut_size.z;
	} else if (surface_mode == 1) {
		// column: cylindrical dressed drum courses
		float course = (v_world.y + 0.19) / 0.96;
		float ring = atan(v_local.z, v_local.x) * (4.0 / 6.2831853) + 0.5 * mod(floor(course), 2.0);
		f = fract(vec2(ring, course));
		edges = min(f, 1.0 - f) * vec2(max(0.3, length(v_local.xz)) * 1.5708, 0.96);
		joint = min(edges.x, edges.y);
		seed = aHash(vec2(mod(floor(ring), 4.0), floor(course)) + floor(v_world.xz * 0.04));
	} else {
		// wall (0), floor (2), flags (3)
		vec2 block = (surface_mode == 2 || surface_mode == 3) ? vec2(1.14, 0.82) : vec2(1.25, 0.56);
		c_grid = coord / block;
		float row = floor(c_grid.y);
		c_grid.x += 0.5 * mod(row, 2.0) + 0.37 * aHash(vec2(row, 3.0));
		f = fract(c_grid);
		edges = min(f, 1.0 - f) * block;
		joint = min(edges.x, edges.y);
		seed = aHash(floor(c_grid) + 7.0);
	}

	vec3 base_col = use_vertex_color ? (stone_color * v_vert_color.rgb) : stone_color;
	vec3 pigment = base_col * mix(0.78, 1.08, seed);
	float stone_grain = aNoise(coord * vec2(2.4, 4.0) + seed * 20.0);
	vec4 grit = texture(quarry,coord*0.34+seed*vec2(1.63,2.523));
	float relief = 0.64*(grit.b-0.53)+0.27*(grit.g-grit.r);
	pigment *= 0.93 + 0.14*smoothstep(0.30,0.72,stone_grain) + relief;
	pigment *= mix(vec3(0.93,0.95,1.02),vec3(1.06,1.03,0.97),grit.a);

	if (surface_mode == 2 && axes.y > 0.7) {
		// floor: alternate slate lozenges & ochre limestone inlays
		vec2 panel = f - 0.5;
		panel += 0.06 * (vec2(seed, aHash(floor(c_grid) + 17.0)) - 0.5);
		float lozenge = abs(panel.x) * 1.27 + abs(panel.y);
		float gap = abs(lozenge - 0.38) * 0.72;
		float width = mix(0.012, 0.036, aNoise(v_world.xz * 1.7));
		vec3 inlay = mix(vec3(0.23, 0.25, 0.28), vec3(0.53, 0.33, 0.20), smoothstep(0.38, 0.74, seed));
		pigment = mix(pigment, inlay * (0.85 + 0.23 * seed), (1.0 - smoothstep(0.36, 0.40, lozenge)) * step(0.26, seed));
		pigment *= mix(0.52, 1.0, smoothstep(0.0, width, gap)) * step(0.26, seed) + (1.0 - step(0.26, seed));
		joint *= mix(0.68, 1.4, aNoise(v_world.xz * 2.4));
	}

	if (surface_mode == 6) {
		// astrolabe: enamel bands & brass tide compass
		float px = max(0.002, fwidth(r_astro));
		float brass = min(abs(r_astro - 0.52), min(abs(r_astro - 2.33), min(abs(r_astro - 2.88), abs(r_astro - 4.47))));
		float band = min(abs(r_astro - 2.6) - 0.27, abs(r_astro - 4.57) - 0.10);
		float wave = abs(r_astro - 2.6 - 0.115 * sin(12.0 * theta_astro));
		float angle = fract(theta_astro * 1.90985932 + 0.5) - 0.5;
		float spoke = abs(angle) * r_astro * 0.523599;
		float reach = mix(1.54, 2.21, pow(abs(cos(2.0 * theta_astro)), 24.0));
		float ray = min((r_astro - 0.56) * 0.5, (reach - r_astro) * 0.18) - spoke;
		float edge_w = 0.024 + 0.009 * aNoise(v_local.xz * 6.0);
		float detail = 1.0 - smoothstep(0.025, 0.095, px);
		float grain = 0.88 + 0.17 * aNoise(11.0 * coord);
		vec3 gilt = mix(vec3(0.41, 0.18, 0.062), vec3(0.91, 0.63, 0.24), smoothstep(-0.025, 0.025, angle)) * grain;
		vec3 enamel = vec3(0.034, 0.147, 0.174) * grain;
		if (axes.y > 0.85) {
			pigment = mix(pigment, enamel, 1.0 - smoothstep(-px, px, band));
			pigment = mix(pigment, mix(enamel, gilt, 0.73), smoothstep(-px, px, ray) * detail);
			float stroke = min(brass, min(wave, abs(ray)));
			pigment = mix(pigment, vec3(0.83, 0.51, 0.15) * grain, detail * (1.0 - smoothstep(edge_w - px, edge_w + px, stroke)));
		} else {
			pigment *= vec3(0.47, 0.56, 0.61);
		}
	}

	float moon_trim = 0.0;
	if (surface_mode == 5) {
		// moonArch: inlaid warm gold diamond studs & deep navy recessed border on voussoir ring
		vec2 px = max(fwidth(v_cut_uv) * v_cut_size.xy, vec2(0.001));
		vec2 cell = abs(v_cut_uv - 0.5) * v_cut_size.xy;
		float band = abs(edges.y - 0.099);
		float hollow = 1.0 - smoothstep(0.045 - px.y, 0.045 + px.y, band);
		float fine = 1.0 - smoothstep(0.021 - px.y, 0.021 + px.y, band);
		float bead = cell.x * 0.77 + cell.y;
		float stud = 1.0 - smoothstep(0.118 - px.y, 0.118 + px.y, bead);
		float frame = 1.0 - smoothstep(0.024 - px.y, 0.024 + px.y, abs(bead - 0.165));
		float broad = step(0.8, v_cut_size.y);
		float sculpt = (1.0 - smoothstep(0.034, 0.136, max(px.x, px.y))) * step(0.95, axes.z);
		moon_trim = sculpt * max(fine, max(stud, frame) * broad);
		pigment = mix(pigment, vec3(0.042, 0.033, 0.106), hollow * sculpt);
		pigment = mix(pigment, vec3(0.99, 0.584, 0.265), moon_trim);
		pigment *= mix(1.0, 0.52, step(v_cut_size.y, 0.24));
	}

	// Crisp bevelled dressed-stone bed joint darkening + subtle warm upper chamfer catchlight
	float chamfer_hi = smoothstep(0.032, 0.068, joint) * (1.0 - smoothstep(0.068, 0.14, joint));
	bool paving = surface_mode == 2 || surface_mode == 3;
	pigment *= 1.0 - (paving ? 0.27 : 0.38) * (1.0 - smoothstep(0.0, paving ? 0.022 : 0.042, joint)) + 0.06 * chamfer_hi;

	// Optional waterline damp darkening band (mirror causeway, harbor quays, grotto steps)
	if (waterline > -9000.0) {
		float wet_t = smoothstep(waterline - 0.15, waterline + 0.22, v_world.y + 0.08 * aNoise(v_world.xz * 3.0));
		pigment = mix(pigment * vec3(0.53, 0.67, 0.61), pigment, wet_t);
	}

	if (u_frost > 0.005) {
		float f_mask = u_frost * smoothstep(0.18, 0.72, n.y + (aNoise(v_world.xz * 0.85) - 0.5) * 0.55) * 0.78;
		pigment = mix(pigment, PAINTER_FROST, clamp(f_mask, 0.0, 1.0));
	}

	pigment *= mix(1.0, 0.82, u_wetness * 0.65);

	// Crisp micro-brushwork normal perturbation on dressed stone grain & joint chamfers (distance-faded!)
	float cam_dist = length(CAMERA_POSITION_WORLD - v_world);
	float relief_fade = 1.0 - smoothstep(12.0, 56.0, cam_dist);
	float stone_relief = stone_grain * 0.30 + smoothstep(0.0, 0.055, joint) * 0.55;
	vec3 n_pert = stone_perturb_normal(n, v_world, stone_relief, 0.12 * relief_fade);
	NORMAL = normalize((VIEW_MATRIX * vec4(n_pert, 0.0)).xyz);

	if (surface_mode == 7) { pigment = pigment * 0.48 + vec3(0.005, 0.009, 0.029); }
	ALBEDO = pigment;
	ROUGHNESS = mix(0.92, 0.26, u_wetness);
	SPECULAR = mix(0.0, 0.45, u_wetness);

	// Exact cutStone.ts stoneSkyFill hemisphere + optional moonArch warm gold trim glow
	EMISSION = pigment * stoneSkyFill(n_pert) + moon_trim * vec3(0.36, 0.178, 0.048) + relief_glow;
	FOG = air_fog(v_world, CAMERA_POSITION_WORLD);
}

void light() {
	float ndotl = dot(NORMAL, LIGHT);
	if (LIGHT_IS_DIRECTIONAL) {
		float sun = smoothstep(-0.05, 0.5, ndotl) * ATTENUATION;
		DIFFUSE_LIGHT += ALBEDO * cloudSun() * sun;
	} else {
		float w = (0.4 + 0.6 * max(ndotl, 0.0)) * ATTENUATION;
		DIFFUSE_LIGHT += ALBEDO * (LIGHT_COLOR / PI) * w;
	}
}
