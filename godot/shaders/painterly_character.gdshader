shader_type spatial;
// Painterly shader pipeline adapted from Small Magic v2.2.1 (MIT, Copyright (c) 2026 Patch) for Skyvale.
render_mode blend_mix, depth_draw_opaque, cull_back, ambient_light_disabled;

#include "res://shaders/painterly_common.gdshaderinc"

// Phase 5A Upgraded Stylized Anime/Cel-Toon Character & Companion Pet Shader:
//  - Hand-painted UV albedo support + crisp 2-step soft anime toon shading
//  - Dual-tone luminous Fresnel Rim Light (golden sun/sunset rim + cool sky shadow rim!)
//  - Graceful `uWind`-driven cape hem, ponytail & wingtip breeze animation (feet strictly pinned at y < 0.18!)
uniform vec3 albedo_color : source_color = vec3(1.0, 1.0, 1.0);
uniform sampler2D albedo_tex : source_color, filter_linear_mipmap, repeat_enable;
uniform bool use_albedo_tex = false;
uniform vec2 uv_scale = vec2(1.0, 1.0);
uniform vec2 uv_offset = vec2(0.0, 0.0);
uniform bool use_vertex_color = false;

uniform vec3 rim_color : source_color = vec3(1.0, 0.95, 0.84);
uniform float rim_power : hint_range(1.0, 8.0) = 2.8;
uniform float rim_strength : hint_range(0.0, 2.0) = 0.78;
uniform float sky_rim_strength : hint_range(0.0, 1.5) = 0.36;

// 2-step soft anime cel shading parameters
uniform float cel_threshold : hint_range(-0.3, 0.5) = 0.06;
uniform float cel_smoothness : hint_range(0.01, 0.4) = 0.095;

// figure.ts:9-10 costume modes. The reference paints ten distinct garments from
// one shader by branching on `paintMode`; this port had a single generic
// rim/cel/subsurface path, so every creature shared one look (PARTIAL_AUDIT.md
// item 6, P1). Values match the source exactly:
//   plain 0, mantle 1, wing 2, eye 3, guardian 4, voyager 5,
//   tails 6, flank 7, quill 8, down 9
uniform int paint_mode = 0;
// figure.ts:8 `figureOutdoors` — frost tint only applies outside.
uniform float figure_exterior = 1.0;
uniform float highlight_threshold : hint_range(0.3, 0.95) = 0.66;
uniform float highlight_strength : hint_range(0.0, 0.6) = 0.18;

// Subtle warm skin/cloth subsurface terminator & ground bounce
uniform float shadow_saturation_lift : hint_range(0.0, 0.5) = 0.18;
uniform vec3 warm_bounce_color : source_color = vec3(1.0, 0.78, 0.62);
uniform float warm_bounce_strength : hint_range(0.0, 0.8) = 0.26;
uniform float spec_strength : hint_range(0.0, 1.0) = 0.20;
uniform float spec_shininess : hint_range(8.0, 96.0) = 28.0;

// Gentle wind flutter on flowing cape skirts, ribbons, ponytails & extended pet wings
uniform float wind_sway_strength : hint_range(0.0, 0.20) = 0.038;

uniform vec3 emission_color : source_color = vec3(0.0, 0.0, 0.0);
uniform float emission_energy : hint_range(0.0, 4.0) = 0.0;

varying vec3 v_world_pos;
varying vec3 v_world_normal;
varying vec4 v_vert_color;

#include "res://shaders/portrait_ink.gdshaderinc"

void vertex() {
	float beat = mod(TIME + (finish == 2 ? 1.74 : 0.0),4.87);
	eyelid = smoothstep(1.43,1.507,beat)*(1.-smoothstep(1.523,1.655,beat));
	if (finish == 2) { VERTEX.y -= .23*(COLOR.r-.5)*eyelid; }
	glance = 1.14*sin(TIME*1.18)+.49*sin(TIME*2.24);
	vec3 pos = VERTEX;
	if (wind_sway_strength > 0.001) {
		float w_str = clamp(max(uWind.z, u_wind_strength * 0.55), 0.25, 1.65);
		float radial = length(pos.xz);
		// Mid-body cape hem & wing tips (strictly zero near feet y < 0.18 & torso core!)
		float cape_wing_mask = smoothstep(0.18, 0.48, pos.y) * (1.0 - smoothstep(0.98, 1.32, pos.y)) * smoothstep(0.13, 0.30, radial);
		// Hair ponytail / crest tail flutter behind head
		float hair_mask = smoothstep(1.32, 1.58, pos.y) * smoothstep(0.09, 0.22, abs(pos.z));
		float sway_mask = clamp(cape_wing_mask + hair_mask * 0.65, 0.0, 1.0);
		if (sway_mask > 0.001) {
			vec3 origin = MODEL_MATRIX[3].xyz;
			float phase = TIME * (2.6 + w_str * 1.1) + dot(origin.xz, vec2(0.4, 0.3)) + pos.y * 4.5 + pos.x * 3.2;
			float flutter = sin(phase) * 0.68 + sin(phase * 1.85 + 1.4) * 0.32;
			vec3 w_push = vec3(uWind.x, 0.18, uWind.y) * (flutter * wind_sway_strength * w_str * sway_mask);
			pos += (inverse(MODEL_MATRIX) * vec4(w_push, 0.0)).xyz;
		}
	}
	VERTEX = pos;
	v_world_pos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	v_world_normal = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
	v_vert_color = COLOR;
}

void fragment() {
	vec3 wn = normalize(v_world_normal);
	vec3 V = normalize(CAMERA_POSITION_WORLD - v_world_pos);
	vec3 alb = albedo_color;
	if (use_albedo_tex) {
		vec4 tex = texture(albedo_tex, UV * uv_scale + uv_offset);
		alb *= tex.rgb;
	}
	if (use_vertex_color) {
		alb *= v_vert_color.rgb;
	}

	// figure.ts:86-143 costume modes. Each branch repaints the albedo from UV-space
	// patterns; the source drives them with `paintMode` float equality, here an int
	// switch with identical values. `deep` mirrors the source's shadow multiply.
	float deep = 0.0;
	vec2 fuv = UV;
	if (paint_mode == 7) {
		// Saddle: rump-to-shoulder UV, teal field with gilt chain and curl trim.
		float h = fuv.y - 0.07 * sin(10.0 * fuv.x) - 0.026 * sin(25.0 * fuv.x);
		float px = max(0.003, length(fwidth(fuv)));
		alb = mix(vec3(0.038, 0.28, 0.32), alb, smoothstep(0.19, 0.61, h));
		alb = mix(vec3(0.85, 0.74, 0.47), alb, smoothstep(0.115 - px, 0.143 + px, h));
		vec2 chain = vec2(7.0 * fuv.x, h * 5.0);
		float drop = abs(fract(chain.x) - 0.5) + abs(chain.y - 2.55);
		float fleck = 1.0 - smoothstep(0.15 - px * 4.0, 0.21 + px * 4.0, drop);
		alb = mix(alb, vec3(0.51, 0.87, 0.69),
			fleck * smoothstep(0.09, 0.24, fuv.x) * (1.0 - smoothstep(0.66, 0.82, fuv.x)));
		float curl = h - 0.352 - 0.018 * cos(44.0 * fuv.x);
		alb = mix(alb, vec3(0.14, 0.62, 0.57), 0.82 * (1.0 - smoothstep(0.012, 0.028 + px, abs(curl))));
	} else if (paint_mode == 8) {
		// Flight feather: shaft, vanes and worn gilt band before the blue-green tip.
		float x = fuv.x * 2.0 - 1.0;
		float t = fuv.y;
		float width = max(0.001, fwidth(x));
		float shaft = 1.0 - smoothstep(0.026, 0.059 + width, abs(x));
		float edge = smoothstep(0.79 - width, 0.98, abs(x));
		float v = t - 0.108 * abs(x) - 0.031 * x;
		float band = 1.0 - smoothstep(0.009, 0.021 + fwidth(v), abs(v - 0.714));
		float filament = v * 34.0;
		float brush = cos(filament * 6.28318) * (1.0 - smoothstep(0.12, 0.45, fwidth(filament)));
		alb = mix(vec3(0.014, 0.093, 0.19), alb, smoothstep(0.14, 0.76, v));
		alb = mix(alb, vec3(0.54, 0.92, 0.78), smoothstep(0.72, 0.95, v));
		alb *= 1.0 + 0.12 * brush + 0.14 * x;
		alb = mix(alb, vec3(0.98, 0.59, 0.17), 0.85 * band);
		alb = mix(alb, vec3(0.83, 0.94, 0.74), shaft * 0.82 * min(1.0, 0.18 / width));
		alb *= 1.0 - 0.50 * edge;
	} else if (paint_mode == 9) {
		// Down: soft tuft grain warming toward the tip.
		float tuft = fuv.x * 22.0 + 0.25 * sin(fuv.y * 9.0);
		float grain = cos(tuft * 6.28318) * (1.0 - smoothstep(0.18, 0.5, fwidth(tuft)));
		alb *= mix(vec3(0.48, 0.62, 0.85), vec3(1.26, 1.27, 1.08), smoothstep(0.08, 0.86, fuv.y));
		alb *= 1.0 + 0.078 * grain;
	} else if (paint_mode == 1) {
		// Mantle: gold-edged wedge falling from the shoulders.
		float drop = 1.0 - fuv.y;
		float across = fuv.x * 5.0 + 0.2 * sin(fuv.x * 23.0);
		float wedge = abs(fract(across) - 0.5);
		float limit = 0.13 * smoothstep(0.28, 1.0, drop);
		deep = (1.0 - smoothstep(limit, limit + 0.024, wedge)) * smoothstep(0.28, 0.4, drop);
		float trim = min(min(fuv.x, 1.0 - fuv.x), fuv.y);
		alb = mix(vec3(0.93, 0.62, 0.19), alb, smoothstep(0.022, 0.038, trim));
	} else if (paint_mode == 2) {
		// Wing: radiating fan ribs in deep teal.
		float rib = abs(fuv.x - 0.5 - 0.055 * sin(fuv.y * 5.0));
		float fan = abs(fract(fuv.y * 5.5 - abs(fuv.x - 0.5) * 2.8) - 0.5);
		float line = max(1.0 - smoothstep(0.012, 0.035, rib), 1.0 - smoothstep(0.014, 0.06, fan));
		alb *= mix(0.73, 1.17, fuv.y);
		alb = mix(alb, vec3(0.12, 0.32, 0.37), 0.65 * line);
	} else if (paint_mode == 3) {
		// Eye: iris ring with a specular catchlight.
		vec2 uv = fuv * 2.0 - 1.0;
		float r = length(uv);
		alb = mix(vec3(0.18, 0.72, 0.68), vec3(0.019, 0.035, 0.048), smoothstep(0.60, 0.77, r));
		alb = mix(vec3(0.012, 0.018, 0.025), alb, smoothstep(0.25, 0.36, r));
		alb = mix(alb, vec3(1.0), 1.0 - smoothstep(0.09, 0.19, length(uv - vec2(-0.22, 0.32))));
	}

	// figure.ts:144 — the mantle wedge also deepens the shadowed fold.
	alb *= mix(vec3(1.0), vec3(0.64, 0.64, 0.8), deep);

	if (finish == 1) {
		alb = portrait(UV, v_vert_color.r);
	} else if (finish == 2) {
		vec2 eye_uv = (UV - .5)*vec2(-2.3,-2.3);
		
		float aa = max(.012, length(fwidth(eye_uv))*.42);
		vec2 focus = (eye_uv-vec2(glance*.026,.018))*vec2(1.22,1.079);
		vec3 jewel=iris_paint(focus,iris_tint,aa);
		alb = mix(vec3(1.05,1.04,1.15),jewel,daub(length(focus)-1.,aa));
		float liner=smoothstep(.77-aa,.9+aa,length(eye_uv)+.104*eye_uv.y);
		alb=mix(alb,vec3(.013,.009,.034),max(liner,eyelid));
	} else if (finish == 3) {
		float lock=UV.x;
		float flick=sin(39.*lock+.88*sin(UV.y*4.))*(1.-smoothstep(.02,.083,fwidth(lock)));
		float shine=daub(abs(UV.y-.462+.063*sin(6.1*lock))-.045,.033+fwidth(UV.y));
		alb = v_vert_color.rgb*(.95+.058*flick+.25*shine);
	} else if (finish == 4) {
		alb=v_vert_color.rgb;
	} else if (finish == 5) {
		alb=brocade(alb*vec3(.85,.91,.97),v_vert_color.rgb);
		// Drape folds track the cloth UVs, including during jumps.
		float pleat = UV.x*37.699 + 0.44*sin(UV.y*5.9);
		float close = 1.0-smoothstep(0.25,1.3,fwidth(pleat));
		alb *= 1.0+close*(0.098*cos(pleat)-0.038*cos(2.0*pleat));
	} else if (finish == 6) {
		alb*=v_vert_color.rgb;
	} else if (finish == 7) {
		float trim=abs(UV.y-.918-.016*cos(UV.x*37.7));
		float w=max(.002,fwidth(UV.y));
		alb=mix(alb,vec3(1.,.63,.23),daub(trim-.008,w)*(1.-smoothstep(.03,.10,w)));
	} else if (finish == 8) {
		float x=abs(2.*UV.x-1.);
		float s=UV.y-x*.09;
		float band=daub(abs(s-.725)-.019,.01+fwidth(s));
		float vane=.5+.5*sin(159.*s);
		alb=v_vert_color.rgb*(.91+.085*vane*(1.-smoothstep(.013,.05,fwidth(s))));
		alb=mix(alb,vec3(.96,.51,.107),band*.87);
		alb+=vec3(.22,.22,.17)*daub(x-.031,.01+fwidth(x));
		float barb = 1.0-smoothstep(0.002,0.018,fwidth(s));
		alb *= 1.0+barb*0.068*sin(224.0*(UV.y-x*0.21))*smoothstep(0.03,0.6,x);
	}
	ALBEDO = alb;
	ROUGHNESS = spec_strength > 0.0 ? 0.60 : 1.0;
	SPECULAR = spec_strength > 0.0 ? 0.26 : 0.0;

	// Luminous anime shadow floor: cool cornflower sky hemisphere + warm skin/cloth ground bounce
	float sky_f = 0.48 + 0.52 * (wn.y * 0.5 + 0.5);
	vec3 cool_shadow = painterly_lit(alb, 0.0, sky_f);
	vec3 warm_lift = alb * shadow_saturation_lift * 0.84;
	float under_bounce = 0.35 + 0.65 * clamp(-wn.y * 0.5 + 0.5, 0.0, 1.0);
	vec3 bounce = alb * warm_bounce_color * (warm_bounce_strength * 0.38 * under_bounce);

	// Soft atmospheric sky/sunset silhouette rim light (ensures Hero & Pets pop crisply in sanctuaries & twilight!)
	float fresnel_env = pow(1.0 - max(dot(wn, V), 0.0), rim_power);
	float rim_env_mask = smoothstep(0.24, 0.78, fresnel_env) * (0.45 + 0.55 * clamp(wn.y * 0.5 + 0.5, 0.0, 1.0));
	vec3 env_rim_col = mix(painterly_sky_col() * 1.45 + vec3(0.18, 0.26, 0.42), vec3(1.0, 0.64, 0.36), uDusk * 0.72);
	vec3 sky_rim = env_rim_col * rim_env_mask * sky_rim_strength;

	EMISSION = cool_shadow + warm_lift + bounce + sky_rim + emission_color * emission_energy;

	if (finish == 1 || finish == 2) {
		vec3 sky = painterly_sky_col();
		vec3 ambient = mix(vec3(.75,.676,.68), sky * 1.13, .36);
		ambient *= .93+.10*wn.y;
		EMISSION = alb * (finish == 1 ? ambient : vec3(.92));
	}
	// Keep Hero & Companions crisp & hero-readable with softened aerial haze
	vec4 fog = painterly_air_fog(v_world_pos, CAMERA_POSITION_WORLD);
	FOG = vec4(fog.rgb, fog.a * 0.70);
}

void light() {
	float ndotl = dot(NORMAL, LIGHT);
	// Step 1: Crisp yet soft anime primary cel terminator
	float cel_main = smoothstep(cel_threshold - cel_smoothness, cel_threshold + cel_smoothness, ndotl);
	// Step 2: Luminous sunlit upper highlight band (2-step anime volume)
	float cel_hi = smoothstep(highlight_threshold - 0.08, highlight_threshold + 0.08, ndotl) * highlight_strength;
	float lit_factor = (cel_main + cel_hi) * ATTENUATION;
	if (finish == 1 || finish == 2) {
		lit_factor *= finish == 1 ? .27 : .05;
	} else if (finish > 0) {
		lit_factor *= .52+.39*max(0.,ndotl);
	}

	// Subtle warm subsurface peach/amber band right along the cel shadow boundary
	float term_band = (1.0 - abs(cel_main * 2.0 - 1.0)) * smoothstep(-0.35, 0.35, ndotl);
	vec3 sss_edge = ALBEDO * warm_bounce_color * term_band * warm_bounce_strength * 0.48 * (0.40 + 0.60 * ATTENUATION);

	if (LIGHT_IS_DIRECTIONAL) {
		vec3 s_col = painterly_sun_col();
		DIFFUSE_LIGHT += ALBEDO * s_col * lit_factor + sss_edge * s_col;

		// Soft stylized hair/cloth sheen + luminous golden/sunset anime Fresnel rim light
		vec3 h = normalize(LIGHT + VIEW);
		float soft_spec = smoothstep(0.55, 0.85, pow(max(dot(NORMAL, h), 0.0), spec_shininess)) * spec_strength * ATTENUATION;
		float fresnel = pow(1.0 - max(dot(NORMAL, VIEW), 0.0), rim_power);
		float rim_mask = smoothstep(0.14, 0.68, fresnel) * (0.42 + 0.58 * smoothstep(-0.26, 0.56, ndotl));
		vec3 dynamic_rim = mix(rim_color, vec3(1.0, 0.78, 0.48), uDusk * 0.65);
		SPECULAR_LIGHT += (dynamic_rim * rim_mask * rim_strength * (0.45 + 0.55 * ATTENUATION) + vec3(soft_spec)) * s_col;
	} else {
		DIFFUSE_LIGHT += ALBEDO * (LIGHT_COLOR / PI) * lit_factor + sss_edge * (LIGHT_COLOR / PI);
	}
}
