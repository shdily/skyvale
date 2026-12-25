shader_type spatial;
render_mode unshaded, cull_disabled, depth_test_disabled, depth_draw_never, fog_disabled;

// 1:1 Port of Small Magic v2.2.1 tone.ts (MIT, Copyright (c) 2026 Patch).
// Fullscreen post-pass attached to main / QA cameras on render layer bit 19 (NEVER seen by PlanarReflectionRig!).
// Expects WorldEnvironment.tonemap_mode = TONE_MAPPER_LINEAR so this pass owns display tone mapping 1:1.

uniform sampler2D screen_tex : hint_screen_texture, filter_linear_mipmap, repeat_disable;
uniform sampler2D depth_tex : hint_depth_texture, filter_nearest, repeat_disable;

uniform vec3 u_sun_uv = vec3(0.5, 0.5, 0.0); // xy = projected screen UV, z = shaft strength (0 = disabled)
uniform vec3 u_sun_ray_col = vec3(1.0, 0.8714, 0.6445); // linear #fff0d2 -> lerps to #ffc380 at dusk
uniform bool u_glow = true;
uniform float u_vignette = 0.30;

float t_hash(vec2 p) {
	return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

void vertex() {
	POSITION = vec4(VERTEX.xy, 1.0, 1.0);
}

void fragment() {
	vec2 uv = clamp(SCREEN_UV, vec2(0.002), vec2(0.998));
	vec3 c = textureLod(screen_tex, uv, 0.0).rgb;

	// 1. 24-tap Reverse-Z depth sun shafts (exact tone.ts raymarch, adapted for Godot 4 Reverse-Z where sky depth == 0.0!)
	if (u_sun_uv.z > 0.001) {
		vec2 asp = vec2(VIEWPORT_SIZE.x / max(VIEWPORT_SIZE.y, 1.0), 1.0);
		vec2 to_sun = u_sun_uv.xy - uv;
		float acc = 0.0;
		float j = t_hash(FRAGCOORD.xy);
		float interval = length(to_sun * asp) * (3.2 / 24.0);
		float weight = exp(-interval * (1.0 - j));
		float decay = exp(-interval);
		for (int i = 23; i >= 0; --i) {
			vec2 suv = uv + to_sun * ((float(i) + j) / 24.0);
			if (suv.x >= 0.0 && suv.x <= 1.0 && suv.y >= 0.0 && suv.y <= 1.0) {
				// Godot 4 Reverse-Z: sky/far plane has depth <= 1e-5
				float d = textureLod(depth_tex, suv, 0.0).r;
				acc += (1.0 - step(0.00001, d)) * weight;
			}
			weight *= decay;
		}
		// Soft screen-edge limb fade + viewing-ray range fade so shafts never pop abruptly
		vec2 edge = min(u_sun_uv.xy, 1.0 - u_sun_uv.xy) * asp;
		float disc = smoothstep(-0.046, 0.046, min(edge.x, edge.y));
		float raw_z = textureLod(depth_tex, uv, 0.0).r;
		float range_fade = 1.0;
		if (raw_z > 0.00001) {
			vec4 view_p = INV_PROJECTION_MATRIX * vec4(uv * 2.0 - 1.0, raw_z, 1.0);
			float dist = abs(view_p.z / max(abs(view_p.w), 1e-5));
			range_fade = 1.0 - exp(-dist * 0.027);
		}
		c += u_sun_ray_col * (acc / 24.0) * u_sun_uv.z * 0.5 * disc * range_fade;
	}

	// 2. Soft mipmap highlight bleed (exact tone.ts levels 2..6!)
	if (u_glow) {
		vec3 glow = vec3(0.0);
		for (int i = 2; i <= 6; i++) {
			float w = (i < 4) ? 0.14 : 0.22;
			glow += max(textureLod(screen_tex, uv, float(i)).rgb - 0.95, 0.0) * w;
		}
		c += glow * 0.55;
	}

	// 3. Exact tone.ts painterly filmic display curve:
	c *= 1.02;
	float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
	c *= (1.0 + l / 9.0) / (1.0 + l * 0.62);
	l = dot(c, vec3(0.2126, 0.7152, 0.0722));
	c = mix(vec3(l), c, 1.16);

	// 4. sRGB curve + 0.22 soft shadow S-curve + gentle vignette, then convert BACK to linear
	//    because Godot 4 Forward Mobile encodes ALBEDO (linear) -> sRGB at swapchain output!
	c = pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
	c = mix(c, c * c * (3.0 - 2.0 * c), 0.22);
	c *= 1.0 - u_vignette * pow(length(uv - 0.5) * 1.25, 3.0);

	ALBEDO = pow(clamp(c, 0.0, 1.0), vec3(2.2));
}
