shader_type spatial;
// Painterly shader pipeline adapted from Small Magic v2.2.1 (MIT, Copyright (c) 2026 Patch) for Skyvale.
render_mode blend_mix, depth_draw_opaque, cull_disabled, ambient_light_disabled;

#include "res://shaders/painterly_air.gdshaderinc"

// Qinglan Chronicles 鈥?1:1 Port of Small Magic `painterly/butterflies.ts` + `painterly/seaSwifts.ts`
// Mobile-safe Godot 4.8 Forward Mobile spatial shader (1 Draw Call per MultiMesh flock!):
//   - Butterfly mode (`is_sea_swift = false`):
//       * GPU vertex-hinged dihedral 4-wingbeat with asymmetric downstroke/upstroke,
//         hindwing phase lag, aeroelastic outer tip flex, and periodic sunlit glide pauses
//       * All 6 authentic `butterflies.ts` species palettes & analytical UV wing markings
//         (veins, dark scalloped ink border, Monarch pearl rim dots, Swallowtail tiger stripes
//         & crimson hindwing spot, Morpho iridescence, Sakura & Moon-Moth eyespots, Emerald jade)
//       * Warm backlit papery wing translucency + exact `painterly_air.gdshaderinc` sky/sun/haze
//   - Sea Swift mode (`is_sea_swift = true`):
//       * Exact `seaSwifts.ts:58-67` two-joint shoulder/wrist articulated wingbeat & crescent glide
//       * Exact `seaSwifts.ts:74-75` deep slate-navy to warm cream-ivory plumage & sunlit bank flash

uniform bool is_sea_swift = false;
uniform float max_distance : hint_range(25.0, 320.0) = 68.0;
uniform float fade_range : hint_range(4.0, 60.0) = 12.0;
uniform float backlight_strength : hint_range(0.0, 1.8) = 0.92;
uniform float iridescence_strength : hint_range(0.0, 1.0) = 0.34;
uniform float flap_amplitude : hint_range(0.4, 1.4) = 1.0;

varying vec2 v_wing;
varying vec2 v_wing_meta;
varying vec3 v_world_pos;
varying vec3 v_world_normal;
varying flat float v_kind;
varying flat float v_light;
varying float v_tone;
varying float v_translucency;

// Exact `butterflies.ts:117` velvet ink-indigo
const vec3 BUTTERFLY_INK = vec3(0.026, 0.018, 0.044);

// Exact `butterflies.ts:38` 6-species linear wing base palette:
//   0: #ef9a1f (Golden Monarch)       1: #fff2d9 (Cream-Lemon Swallowtail)
//   2: #679cca (Iridescent Morpho)    3: #bc4284 (Sakura-Pink Lycaenid)
//   4: #303044 (Lavender Moon-Moth)   5: #53b69b (Emerald-Jade Clouded Yellow)
vec3 get_wing_base(int kind) {
	if (kind == 0) {
		return vec3(0.8632, 0.3231, 0.0137);
	} else if (kind == 1) {
		return vec3(1.0000, 0.8879, 0.6939);
	} else if (kind == 2) {
		return vec3(0.1356, 0.3325, 0.5906);
	} else if (kind == 3) {
		return vec3(0.5029, 0.0545, 0.2307);
	} else if (kind == 4) {
		return vec3(0.0296, 0.0296, 0.0578);
	}
	return vec3(0.0865, 0.4678, 0.3278);
}

// Exact `butterflies.ts:39` 6-species linear marking palette:
//   0: #ffe48a  1: #cda8ca  2: #b7e7ef  3: #ffbf9a  4: #fff4d6  5: #a8eed2
vec3 get_wing_mark(int kind) {
	if (kind == 0) {
		return vec3(1.0000, 0.7758, 0.2542);
	} else if (kind == 1) {
		return vec3(0.6105, 0.3916, 0.5906);
	} else if (kind == 2) {
		return vec3(0.4735, 0.7991, 0.8632);
	} else if (kind == 3) {
		return vec3(1.0000, 0.5210, 0.3231);
	} else if (kind == 4) {
		return vec3(1.0000, 0.9047, 0.6724);
	}
	return vec3(0.3916, 0.8550, 0.6445);
}

void vertex() {
	vec3 inst_origin = MODEL_MATRIX[3].xyz;
	float cam_dist = length(inst_origin - CAMERA_POSITION_WORLD);
	float dist_scale = 1.0 - smoothstep(max(0.0, max_distance - fade_range), max_distance, cam_dist);

	bool has_custom = dot(INSTANCE_CUSTOM, INSTANCE_CUSTOM) > 1e-5;

	if (is_sea_swift) {
		// Exact `seaSwifts.ts:58-67` two-joint articulated wingbeat & crescent glide!
		float phase = has_custom ? INSTANCE_CUSTOM.x : 0.7;
		float bank = has_custom ? INSTANCE_CUSTOM.y : -0.25;
		float effort_bias = has_custom ? INSTANCE_CUSTOM.z : 0.0;
		float tempo = has_custom ? max(INSTANCE_CUSTOM.w, 0.4) : 1.0;

		float t = TIME * tempo;
		float effort = smoothstep(-0.12, 0.63, sin(t * 1.75 + phase + effort_bias));
		float beat = t * 15.3 + phase;
		// Quick downstroke, slower recovery. The two wrists trail the bank.
		float stroke = beat + 0.22*sin(beat);
		float arm = 0.20 + effort * 0.67 * sin(stroke) * flap_amplitude;
		float wing = -0.24 + effort * 0.83 * sin(stroke - 0.79) * flap_amplitude;

		float abs_x = abs(VERTEX.x);
		float side = (VERTEX.x < 0.0) ? -1.0 : 1.0;
		wing += side*bank*0.17;
		float first = min(abs_x, 0.42);
		float last = max(0.0, abs_x - 0.42);

		vec3 pos = VERTEX;
		if (abs_x > 0.20) {
			pos.x = side * (first * cos(arm) + last * cos(wing));
			pos.y = VERTEX.y + first * sin(arm) + last * sin(wing);
			pos.z -= last*last*(0.16+0.26*cos(stroke)*effort);
		}

		// Rotate wing normal consistently with inner arm vs outer swept primary
		vec3 n = NORMAL;
		if (abs_x > 0.20) {
			float rot_a = (abs_x > 0.42) ? wing : arm;
			float ca = cos(rot_a);
			float sa = sin(rot_a);
			float nx_abs = side * n.x;
			n.x = side * (nx_abs * ca - n.y * sa);
			n.y = nx_abs * sa + n.y * ca;
		}

		VERTEX = pos * dist_scale;
		NORMAL = normalize(n);
		v_world_pos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
		v_world_normal = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
		v_tone = clamp(UV.x * (0.82 + 0.18 * sin(arm + bank)), 0.0, 1.0);
		v_wing = UV;
		v_wing_meta = vec2(0.0, 1.0);
		v_kind = 0.0;
		v_light = 1.0;
	} else {
		// Exact `butterflies.ts` 4-wing GPU vertex-hinged dihedral wingbeat!
		float inst_species = has_custom ? INSTANCE_CUSTOM.x : 0.0;
		float inst_phase = has_custom ? INSTANCE_CUSTOM.y : 0.35;
		float inst_flight = has_custom ? clamp(INSTANCE_CUSTOM.z, 0.0, 1.0) : 1.0;
		float inst_tempo = has_custom ? clamp(INSTANCE_CUSTOM.w, 0.65, 1.45) : 1.0;

		float r_frac = UV2.x;
		float part_id = UV2.y; // 0.0 = forewing, 0.5 = hindwing, 1.0 = body/head/antennae
		float phase_rad = inst_phase * 62.83185 + inst_species * 1.73;

		// Periodic sunlit shallow V-glide pause while flying (just like real meadow butterflies!)
		float glide_wave = smoothstep(0.56, 0.88, sin(TIME * (1.12 + 0.34 * inst_phase) + phase_rad * 0.37));
		float active_flap = inst_flight * (1.0 - 0.72 * glide_wave);

		// Hindwing lags slightly behind forewing (0.24 rad) for silky 4-wing articulation
		float hind_lag = (part_id > 0.25 && part_id < 0.75) ? 0.24 : 0.0;
		float freq_fly = 6.283185 * (5.4 + 2.4 * inst_tempo);
		float beat_arg = TIME * freq_fly + phase_rad - hind_lag;
		float s_fly = sin(beat_arg);
		// Asymmetric power curve: brisk aerodynamic downstroke, graceful lingering upstroke
		float asym_fly = clamp(s_fly + 0.24 * sin(2.0 * beat_arg - 0.45), -1.0, 1.0);
		float s_perch = sin(TIME * 3.6 + phase_rad - hind_lag * 0.5);

		float fold_perch = 0.82 + 0.42 * s_perch;
		float fold_glide = 0.25 + 0.08 * s_perch;
		float fold_fly = 0.30 + 0.78 * asym_fly * flap_amplitude;
		float fold = mix(fold_perch, mix(fold_fly, fold_glide, glide_wave * 0.76), inst_flight);

		vec3 pos = VERTEX;
		vec3 n = NORMAL;

		if (part_id < 0.75) {
			float side = (VERTEX.x < 0.0) ? -1.0 : 1.0;
			float hinge_x = 0.032;
			float span = max(0.0, abs(VERTEX.x) - hinge_x);
			// Outer wingtip aeroelastic flex trailing behind stroke velocity
			float tip_bend = -cos(beat_arg) * 0.16 * r_frac * r_frac * active_flap * flap_amplitude;
			float angle_total = clamp(fold + tip_bend, -0.78, 1.44);
			float ca = cos(angle_total);
			float sa = sin(angle_total);

			float rx = span * ca - VERTEX.y * sa;
			float ry = span * sa + VERTEX.y * ca;
			pos.x = side * (hinge_x + rx);
			pos.y = ry - sin(fold - 0.30) * 0.024 * inst_flight;

			float nx_abs = side * n.x;
			n.x = side * (nx_abs * ca - n.y * sa);
			n.y = nx_abs * sa + n.y * ca;
		} else {
			// Body counter-bob opposing wing downstroke for organic aerodynamic lift
			pos.y -= sin(fold - 0.30) * 0.024 * inst_flight;
		}

		VERTEX = pos * dist_scale;
		NORMAL = normalize(n);
		v_world_pos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
		v_world_normal = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
		v_wing = UV;
		v_wing_meta = UV2;
		v_kind = inst_species;
		// Exact `butterflies.ts:99` per-instance brightness richness
		v_light = 0.85 + 0.31 * inst_phase;
		v_tone = 1.0;
	}
}

void fragment() {
	if (is_sea_swift) {
		// Exact `seaSwifts.ts:74-75`: deep navy-slate dorsal primaries -> warm cream-ivory breast
		vec3 plumage = mix(vec3(0.013, 0.021, 0.065), vec3(0.83, 0.79, 0.62), v_tone * v_tone);
		ALBEDO = plumage;
		ROUGHNESS = 0.78;
		SPECULAR = 0.08;
		v_translucency = 0.0;
		EMISSION = lit(plumage, 0.0, 0.56);
		FOG = air_fog(v_world_pos, CAMERA_POSITION_WORLD);
	} else {
		if (v_wing_meta.y > 0.75) {
			// Dainty 3D sculpted head, segmented thorax, tapered abdomen & curved antennae
			vec3 wn = normalize(v_world_normal);
			float dorsal_sheen = smoothstep(-0.1, 0.85, wn.y) * 0.032;
			vec3 body_col = BUTTERFLY_INK + vec3(0.020, 0.015, 0.028) * (0.45 + dorsal_sheen * 18.0);
			ALBEDO = body_col * v_light;
			ROUGHNESS = 0.72;
			SPECULAR = 0.14;
			v_translucency = 0.0;
			EMISSION = lit(ALBEDO, 0.0, 0.82);
			FOG = air_fog(v_world_pos, CAMERA_POSITION_WORLD);
		} else {
			vec2 p = vec2(abs(v_wing.x), v_wing.y);
			float angle = atan(p.y, max(0.001, p.x));
			float radius = length(p);
			float r_frac = clamp(v_wing_meta.x, 0.0, 1.0);
			float edge = 1.0 - r_frac;
			float fw_r = max(fwidth(r_frac), 0.002);
			bool is_forewing = (v_wing_meta.y < 0.25);
			int kind = clamp(int(round(v_kind)), 0, 5);

			vec3 base_col = get_wing_base(kind);
			vec3 mark_col = get_wing_mark(kind);

			// Exact `butterflies.ts:119-121` radial stripe markings
			float stripe = sin(angle * (7.0 + float(kind)) + radius * 2.5);
			float fw_s = max(fwidth(stripe), 0.003);
			float markings = smoothstep(0.34, 0.64, r_frac) * smoothstep(0.56, 0.86, stripe);
			vec3 color = mix(base_col, mark_col, markings);

			// Soft painter's depth from wing root to sunlit mid-disc
			color *= mix(0.76, 1.08, smoothstep(0.04, 0.46, r_frac));

			// Subtle papery gouache scale micro-variation (crisp at 1.5m close-up, zero noise grain!)
			float brush = aNoise(p * 14.0 + vec2(float(kind) * 3.1, 1.7));
			color *= 0.94 + 0.12 * brush;

			// Per-species authentic botanical watercolor markings (delicate pigment margins, ZERO harsh thick black cartoon borders!)
			vec3 soft_rim = mix(base_col * 0.30, vec3(0.11, 0.07, 0.15), 0.36);
			float rim_width = 0.052;
			float pearl_dots = 0.0;
			vec3 pearl_col = vec3(1.0, 0.98, 0.92);

			if (kind == 0) {
				// Golden-Orange Monarch: delicate deep-espresso scalloped edge studded with pearl-white rim dots
				rim_width = 0.068;
				soft_rim = vec3(0.16, 0.07, 0.04);
				float dot_ring = exp(-pow((edge - 0.036) / 0.019, 2.0));
				float dot_ang = smoothstep(0.54, 0.88, sin(angle * 22.0 + (is_forewing ? 0.0 : 1.1)));
				pearl_dots = dot_ring * dot_ang * smoothstep(0.44, 0.64, r_frac);
			} else if (kind == 1) {
				// Cream-Lemon Swallowtail: delicate warm-sepia tiger accents + crimson tail-spot on hindwing
				rim_width = 0.052;
				soft_rim = vec3(0.20, 0.15, 0.09);
				if (is_forewing) {
					float tiger = smoothstep(0.56, 0.88, sin(r_frac * 21.0 - angle * 3.2))
						* smoothstep(0.38, 0.92, angle) * smoothstep(0.20, 0.54, r_frac);
					color = mix(color, soft_rim * 1.15, tiger * 0.48);
				} else {
					float spot_d = length(p - vec2(0.28, -0.39));
					float spot_ring = 1.0 - smoothstep(0.052, 0.082 + fw_r, spot_d);
					float spot_core = 1.0 - smoothstep(0.026, 0.048 + fw_r, spot_d);
					color = mix(color, soft_rim, spot_ring * 0.55);
					color = mix(color, vec3(0.86, 0.14, 0.10), spot_core);
				}
				color = mix(color, vec3(1.0, 0.94, 0.50), smoothstep(0.14, 0.64, r_frac) * 0.28);
			} else if (kind == 2) {
				// Iridescent Morpho Azure: luminous cerulean-to-cyan Fresnel flash + velvet-cobalt rim with cyan dots
				rim_width = 0.062;
				soft_rim = vec3(0.05, 0.11, 0.26);
				vec3 V = normalize(CAMERA_POSITION_WORLD - v_world_pos);
				float ndv = abs(dot(normalize(v_world_normal), V));
				float irid = pow(1.0 - clamp(ndv, 0.0, 1.0), 1.45) * iridescence_strength;
				color = mix(color, mark_col * 1.24, irid * (1.0 - smoothstep(0.78, 0.95, r_frac)));
				float dot_ring = exp(-pow((edge - 0.034) / 0.018, 2.0));
				float dot_ang = smoothstep(0.60, 0.90, sin(angle * 18.0));
				pearl_dots = dot_ring * dot_ang;
				pearl_col = vec3(0.80, 0.98, 1.0);
			} else if (kind == 3) {
				// Sakura-Pink Lycaenid: luminous peach-blossom watercolor disc + dainty rose-rimmed pearl eyespots
				rim_width = 0.045;
				soft_rim = vec3(0.32, 0.10, 0.18);
				float band = exp(-pow((r_frac - 0.58) / 0.18, 2.0));
				color = mix(color, mark_col * 1.12, band * 0.50);
				vec2 eye_c = is_forewing ? vec2(0.55, 0.34) : vec2(0.35, -0.34);
				float ed = length(p - eye_c);
				float eye_out = 1.0 - smoothstep(0.050, 0.078 + fw_r, ed);
				float eye_in = 1.0 - smoothstep(0.024, 0.044 + fw_r, ed);
				color = mix(color, soft_rim, eye_out * 0.52);
				color = mix(color, vec3(1.0, 0.96, 0.90), eye_in * 0.94);
			} else if (kind == 4) {
				// Lavender Moon-Moth: luminous amethyst-indigo with pearl crescent & warm golden eyespot
				rim_width = 0.042;
				soft_rim = vec3(0.14, 0.09, 0.28);
				vec3 V = normalize(CAMERA_POSITION_WORLD - v_world_pos);
				float ndv = abs(dot(normalize(v_world_normal), V));
				float lav_sheen = (0.42 + 0.58 * pow(1.0 - clamp(ndv, 0.0, 1.0), 1.35)) * smoothstep(0.12, 0.78, r_frac);
				color = mix(color, vec3(0.34, 0.24, 0.62), lav_sheen * 0.76);
				float crescent = exp(-pow((r_frac - 0.64) / 0.12, 2.0)) * (0.45 + 0.55 * smoothstep(-0.3, 0.6, sin(angle * 4.0)));
				color = mix(color, mark_col * 1.10, crescent * 0.80);
				vec2 eye_c = is_forewing ? vec2(0.52, 0.28) : vec2(0.34, -0.32);
				float ed = length(p - eye_c);
				float eye_ring = 1.0 - smoothstep(0.054, 0.084 + fw_r, ed);
				float eye_gold = 1.0 - smoothstep(0.030, 0.052 + fw_r, ed);
				color = mix(color, vec3(0.98, 0.80, 0.36), eye_ring * 0.88);
				color = mix(color, mark_col, eye_gold);
			} else {
				// Emerald-Jade Clouded Yellow: jade-mint disc, sunlit chartreuse windows & golden eyespot
				rim_width = 0.048;
				soft_rim = vec3(0.08, 0.22, 0.14);
				float sun_patch = exp(-pow((r_frac - 0.52) / 0.22, 2.0)) * smoothstep(-0.2, 0.8, stripe);
				color = mix(color, vec3(0.60, 0.92, 0.46), sun_patch * 0.44);
				vec2 eye_c = is_forewing ? vec2(0.50, 0.30) : vec2(0.34, -0.34);
				float ed = length(p - eye_c);
				float eye_ring = 1.0 - smoothstep(0.046, 0.072 + fw_r, ed);
				float eye_core = 1.0 - smoothstep(0.022, 0.040 + fw_r, ed);
				color = mix(color, soft_rim, eye_ring * 0.55);
				color = mix(color, vec3(1.0, 0.92, 0.38), eye_core);
			}

			// Delicate tinted watercolor wing veins + feathered harmonious outer margin (zero harsh black outline!)
			float vein = (1.0 - smoothstep(0.022, 0.095 + fw_s, abs(stripe))) * smoothstep(0.12, 0.34, r_frac);
			float cell_vein = (1.0 - smoothstep(0.010, 0.032 + fw_r, abs(r_frac - 0.43)))
				* smoothstep(-0.4, 0.5, angle) * (is_forewing ? 0.50 : 0.34);
			float total_vein = clamp(vein + cell_vein, 0.0, 1.0);
			float inside_rim = smoothstep(rim_width * 0.35, rim_width + fw_r * 1.6, edge);
			color = mix(soft_rim, color, mix(0.28, 1.0, inside_rim) * (1.0 - 0.26 * total_vein));

			// Delicate pearl rim dots painted cleanly inside the soft tinted outer margin
			color = mix(color, pearl_col, pearl_dots * (1.0 - inside_rim * 0.48));

			// Subtle ventral-wing pale warmth when looking at the underside of a raised wing
			if (!FRONT_FACING) {
				color = mix(color, color * vec3(1.06, 1.02, 0.94) + vec3(0.035, 0.028, 0.020), 0.22);
			}

			vec3 final_albedo = color * v_light;
			ALBEDO = final_albedo;
			ROUGHNESS = 0.78;
			SPECULAR = 0.12;
			// Thin papery wing panels transmit sunlight warmly across the entire luminous watercolor disc
			v_translucency = mix(0.32, 1.0, inside_rim) * (1.0 - 0.42 * total_vein) * smoothstep(0.06, 0.30, r_frac);

			// Exact `butterflies.ts:125` sky hemisphere fill (lit(..., 0.0, 1.0)) + directional sun in light()
			EMISSION = lit(final_albedo, 0.0, 1.0);
			FOG = air_fog(v_world_pos, CAMERA_POSITION_WORLD);
		}
	}
}

void light() {
	if (is_sea_swift) {
		if (LIGHT_IS_DIRECTIONAL) {
			float sun_f = (0.22 + 0.34 * max(dot(NORMAL, LIGHT), 0.0)) * mix(0.65, 1.0, ATTENUATION);
			DIFFUSE_LIGHT += ALBEDO * cloudSun() * sun_f;
		} else {
			DIFFUSE_LIGHT += ALBEDO * (LIGHT_COLOR / PI) * (0.25 + 0.45 * max(dot(NORMAL, LIGHT), 0.0)) * ATTENUATION;
		}
	} else {
		if (LIGHT_IS_DIRECTIONAL) {
			vec3 s_col = cloudSun();
			// Thin butterfly wings receive warm sunlight from both dorsal and ventral faces
			float two_sided = mix(0.58, 1.0, smoothstep(-0.25, 0.55, abs(dot(NORMAL, LIGHT))));
			float sun_reach = mix(0.45, 1.0, ATTENUATION);
			DIFFUSE_LIGHT += ALBEDO * s_col * two_sided * sun_reach;

			// Warm sunlit stained-glass backlit translucency glow through papery wing scales!
			float back = pow(max(dot(-VIEW, LIGHT), 0.0), 2.10);
			float rim = pow(1.0 - abs(dot(NORMAL, VIEW)), 1.9) * 0.46;
			float sss = (back * 1.05 + rim) * backlight_strength * v_translucency * (0.48 + 0.52 * ATTENUATION);
			DIFFUSE_LIGHT += ALBEDO * vec3(1.18, 1.08, 0.88) * s_col * sss;
		} else {
			float l_w = (0.42 + 0.58 * abs(dot(NORMAL, LIGHT))) * ATTENUATION;
			DIFFUSE_LIGHT += ALBEDO * (LIGHT_COLOR / PI) * l_w;
		}
	}
}
