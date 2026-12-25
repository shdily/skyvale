// Qinglan Chronicles — Shared Painterly Core Helpers (Godot 4.8 Mobile, Phase 4 Harmonized)
// Synced 1:1 with Small Magic v2.2.1 PainterlyAir evening/clearDay/squall optics!

global uniform vec3 u_sun_dir;
global uniform vec3 u_sun_col;
global uniform vec3 u_sky_col;
global uniform vec3 u_haze_col;
global uniform vec3 u_haze_sun_col;
global uniform float u_air_k;
global uniform vec3 u_player_pos;
global uniform float u_wind_strength;
global uniform float u_frost;
global uniform float u_wetness;

uniform float uDusk = 0.0;
uniform float uClearDay = 1.0;
uniform float uNight = 0.0;
uniform float uSquall = 0.0;
uniform float uHighland = 1.0;
uniform vec4 uWind = vec4(0.86, 0.5, 0.55, 0.0);

vec3 painterly_sun_col() {
	vec3 low_sun = u_sun_col * mix(vec3(1.0), vec3(1.19, 0.66, 0.35), uDusk);
	return low_sun * mix(vec3(1.0), vec3(0.47, 0.35, 0.33), uSquall);
}

vec3 painterly_sky_col() {
	vec3 eve_fill = u_sky_col * mix(vec3(1.0), vec3(1.13, 0.80, 0.69), uDusk);
	return eve_fill * mix(vec3(1.0), vec3(0.88, 0.84, 0.57), uSquall);
}

// Soft stylized painterly cel ramp (warm wrap, crisp yet gentle terminator).
float soft_toon_ramp(float ndotl) {
	return smoothstep(-0.08, 0.46, ndotl);
}

// Painterly hemisphere lighting: warm sunlit side + luminous cool cornflower-blue sky shadows.
vec3 painterly_lit(vec3 albedo, float sun_factor, float sky_factor) {
	vec3 sun_term = painterly_sun_col() * max(sun_factor, 0.0);
	vec3 sky_term = painterly_sky_col() * (0.42 + 0.58 * clamp(sky_factor, 0.0, 1.0));
	return albedo * (sun_term + sky_term);
}

// Exact Small Magic directional aerial perspective haze color (rgb) and blend factor (a).
vec4 painterly_air_fog(vec3 world_pos, vec3 cam_pos) {
	vec3 v = world_pos - cam_pos;
	float d = length(v);
	float eye_y = cam_pos.y;
	vec3 levels = vec3(eye_y, (eye_y + world_pos.y) * 0.5, world_pos.y);
	vec3 thin = smoothstep(vec3(15.0), vec3(73.0), levels);
	float alt_frac = dot(thin, vec3(1.0, 4.0, 1.0)) / 6.0;
	float column = d * (1.0 - 0.54 * uHighland * alt_frac * smoothstep(0.0, 200.0, d));
	float opt_dist = column * (1.0 - 0.52 * uClearDay * (1.0 - smoothstep(48.0, 290.0, d)));
	float fog_a = clamp((1.0 - exp(-opt_dist * max(u_air_k, 0.0))) * 0.97, 0.0, 0.97);

	vec3 sun_n = normalize(u_sun_dir + vec3(0.0001));
	float mu = max(dot(v / max(d, 0.001), sun_n), 0.0);
	float phase = mu * mu * mu;
	vec3 haze = mix(u_haze_col, u_haze_sun_col, phase * 0.60);
	vec3 eve_col = mix(vec3(0.128, 0.184, 0.41), vec3(0.52, 0.205, 0.117), phase * 0.82);
	haze = mix(haze, eve_col, uDusk);
	vec3 twilight = mix(vec3(0.128, 0.166, 0.317), vec3(0.52, 0.33, 0.24), 0.65 * phase);
	return vec4(mix(haze, twilight, uSquall), fog_a);
}

vec3 painterly_air(vec3 col, vec3 world_pos, vec3 cam_pos) {
	vec4 fog = painterly_air_fog(world_pos, cam_pos);
	return mix(col, fog.rgb, fog.a);
}

float p_hash21(vec2 p) {
	p = fract(p * vec2(123.34, 456.21));
	p += dot(p, p + 45.32);
	return fract(p.x * p.y);
}

float p_noise2(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	float a = p_hash21(i);
	float b = p_hash21(i + vec2(1.0, 0.0));
	float c = p_hash21(i + vec2(0.0, 1.0));
	float d = p_hash21(i + vec2(1.0, 1.0));
	return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float painterly_dapple(vec2 xz, float time_sec) {
	vec2 drift = vec2(time_sec * 0.32, time_sec * 0.14);
	float broad = p_noise2((xz + drift) * 0.032 + vec2(4.7, 9.2));
	float fine = p_noise2((xz - drift * 0.4) * 0.11 + vec2(18.3, 2.5));
	float dapple = smoothstep(0.22, 0.82, broad * 0.72 + fine * 0.28);
	return mix(0.86, 1.13, dapple);
}

// Exact Small Magic linear meadow swatches matching painterly_air.gdshaderinc & painterly_terrain.gdshader
void painterly_meadow_palette(vec2 xz, out vec3 root_col, out vec3 tip_col) {
	vec3 g1 = vec3(0.0931, 0.4452, 0.0423);
	vec3 g2 = vec3(0.2623, 0.5647, 0.0423);
	vec3 g3 = vec3(0.6240, 0.6308, 0.0976);
	vec3 g4 = vec3(0.0232, 0.2623, 0.0612);

	float macro_a = p_noise2(xz * 0.03 + vec2(3.0, 3.0)) * 0.65 + p_noise2(xz * 0.09 + vec2(31.0, 31.0)) * 0.35;
	float lush = p_noise2(xz * 0.07 + vec2(17.0, 17.0));
	float dry = p_noise2(xz * 0.016 + vec2(40.0, 40.0));

	tip_col = mix(g1, g2, smoothstep(0.30, 0.72, macro_a));
	tip_col = mix(tip_col, g3, smoothstep(0.60, 0.86, dry) * 0.45);
	tip_col = mix(tip_col, g4, smoothstep(0.58, 0.90, lush) * 0.60);
	root_col = tip_col * vec3(0.20, 0.42, 0.50);
}

vec3 painterly_frost_color() {
	return vec3(0.7379, 0.8879, 1.0);
}
