shader_type sky;
// Painterly shader pipeline adapted from Small Magic v2.2.1 (MIT, Copyright (c) 2026 Patch) for Skyvale.

#include "res://shaders/painterly_air.gdshaderinc"

// 1:1 Port of Small Magic v2.2.1 `painterly/sky.ts` + `cumulus.ts` + `lunarSky.ts` (MIT) to Godot 4.8 Mobile.
uniform sampler2D u_cloud_atlas : filter_linear_mipmap, repeat_enable;
uniform sampler2D cloud_noise_tex : filter_linear_mipmap, repeat_enable;

// Clear-sky / weather look palette synced by PainterlyAtmosphere.gd
uniform vec3 u_zenith : source_color = vec3(0.055, 0.235, 0.725);
uniform vec3 u_horizon : source_color = vec3(0.755, 0.955, 1.0);
// HDR linear cloud crown radiance (no source_color so >1.0 HDR values do not get pow(2.4) inflated)
uniform vec3 u_cloud = vec3(1.50, 1.45, 1.35);
uniform vec3 u_cloud_mid : source_color = vec3(0.945, 0.952, 1.0);
uniform vec3 u_cloud_shade : source_color = vec3(0.515, 0.675, 0.925);

// x=sunset, y=rain, z=snow, w=storm
uniform vec4 u_layers = vec4(0.0, 0.0, 0.0, 0.0);
uniform float u_moonlight : hint_range(0.0, 1.0) = 0.0;
uniform float u_galaxy_mode : hint_range(0.0, 1.0) = 0.0;

float sh(vec2 p) {
	return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float sn(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(
		mix(sh(i), sh(i + vec2(1.0, 0.0)), f.x),
		mix(sh(i + vec2(0.0, 1.0)), sh(i + vec2(1.0, 1.0)), f.x),
		f.y
	);
}

float bankNoise(vec2 p, float period) {
	vec2 i = floor(p);
	vec2 t = fract(p);
	t = t * t * (3.0 - 2.0 * t);
	float x = floor(i.x - floor((i.x + 0.5) / period) * period + 0.5);
	vec2 xs = vec2(x, x + 1.0 >= period ? 0.0 : x + 1.0);
	vec2 a = vec2(sh(vec2(xs.x, i.y)), sh(vec2(xs.y, i.y)));
	vec2 b = vec2(sh(vec2(xs.x, i.y + 1.0)), sh(vec2(xs.y, i.y + 1.0)));
	vec2 pair = mix(a, b, t.y);
	return mix(pair.x, pair.y, t.x) - 0.5;
}

float skyFbm(vec2 p) {
	float s = 0.0;
	float a = 0.5;
	// Defect B: 5th octave restores the exact `sky.ts` fbm() cascade — the extra
	// cauliflower detail breaks up cloud silhouettes into feathery curls.
	for (int i = 0; i < 5; i++) {
		s += a * sn(p);
		p = p * 2.03 + 7.1;
		a *= 0.5;
	}
	return s;
}

float skyFringe(vec2 p) {
	vec2 q = mat2(vec2(0.8, -0.6), vec2(0.6, 0.8)) * p;
	float tuft = sn(q * vec2(19.0, 29.0));
	float grain = sn(q * vec2(52.0, 91.0) + tuft);
	return 0.048 * (tuft - 0.5) + 0.019 * (grain - 0.5);
}

float skyCloud(vec3 d) {
	if (d.y <= -0.03) {
		return 0.0;
	}
	vec2 p = d.xz / (d.y + 0.2) * 1.35 + vec2(TIME * 0.006, 0.0);
	float curl = skyFbm(p * 2.35);
	float m = skyFbm(p * 0.9 + 3.0 + vec2(0.34, -0.24) * (curl - 0.5)) + 0.16 * curl + 0.03;
	return m * smoothstep(-0.03, 0.042, d.y);
}

float lowerDeck(vec3 d, vec2 drift) {
	vec2 p = d.xz / (max(0.0, d.y) + 0.31) + drift;
	vec2 stretch = vec2(1.0 - 0.38 * u_layers.y, 1.0 + 0.65 * u_layers.z);
	float mass = skyFbm(p * stretch + 19.7);
	float billow = sn(p * 5.6 + vec2(mass * 1.6, 4.1));
	return mass + 0.19 * billow;
}

vec3 cloudPaint(float light, float under) {
	vec3 cc = mix(u_cloud_shade, u_cloud_mid, smoothstep(0.15, 0.5, light));
	cc = mix(cc, u_cloud, smoothstep(0.5, 0.85, light));
	return mix(cc, u_cloud_shade * 0.9, under * 0.5);
}

vec2 maresTails(float heading, float up) {
	float theta = heading * 6.28318531;
	float bow = bankNoise(vec2(heading * 7.0, up * 3.0), 7.0);
	float flow = up + 0.071 * sin(3.0 * theta + 0.54) + 0.022 * sin(6.0 * theta - 0.39) + 0.052 * bow;
	vec2 wind = vec2(heading, flow);
	float plume = bankNoise(wind * vec2(13.0, 8.0) + 0.22 * bow, 13.0);
	float tuft = bankNoise(wind * vec2(28.0, 18.0) + 0.32 * plume, 28.0);
	wind.y += 0.018 * tuft + 0.008 * plume;
	float barb = bankNoise(wind * vec2(39.0, 48.0) + tuft * 0.35, 39.0);
	float knot = bankNoise(wind * vec2(105.0, 37.0) + vec2(barb, tuft) * 0.54, 105.0);
	wind.y += knot * 0.0054;
	float silk = bankNoise(wind * vec2(79.0, 125.0) + barb * 0.41, 79.0);
	float tip = bankNoise(wind * vec2(188.0, 256.0) + silk * 0.59, 188.0) * 0.72;
	float field = plume + 0.47 * tuft + 0.26 * barb + 0.20 * knot;
	float body = smoothstep(0.12, 0.615, field + 0.19 * silk + 0.082 * tip);
	float strand = smoothstep(0.023, 0.44, 0.48 * barb + 0.57 * silk + 0.47 * tip + 0.24 * knot);
	float feather = smoothstep(0.08, 0.46, field + 0.18 * tip) * strand;
	return vec2(body, feather);
}

vec3 moonVault(vec3 d, float up, float sun, float wet, float snow, vec3 sun_dir) {
	vec3 horizon = mix(vec3(0.095, 0.23, 0.442), vec3(0.039, 0.081, 0.19), wet);
	vec3 colour = mix(horizon, vec3(0.022, 0.056, 0.183), smoothstep(0.0, 0.248, up));
	colour = mix(colour, vec3(0.004, 0.009, 0.055), smoothstep(0.168, 0.735, up));
	vec3 N = normalize(vec3(0.7, -0.564, -0.354));
	float along = dot(d, N);
	vec2 arc = vec2(dot(d, vec3(0.435, 0.0, 0.907)), dot(d, vec3(0.485, 0.82, -0.262)));
	float sky = smoothstep(0.025, 0.226, up);
	float swell = sn(arc * 6.3 + 4.0 * along);
	float a = abs(along + 0.051 * (swell - 0.5));
	float dust = sn(arc * 40.0 + vec2(3.7, along * 47.0));
	float band = 1.0 - smoothstep(0.012, 0.218, a);
	float curl = 1.0 - smoothstep(0.006, 0.073, a + 0.021 * (dust - 0.5));
	colour += mix(vec3(0.018, 0.108, 0.21), vec3(0.23, 0.064, 0.156), swell)
		* sky * (1.0 - 0.93 * wet) * (0.69 * band + curl * (0.45 + swell)) * (0.4 + 0.6 * dust);
	if (snow > 0.002) {
		float wave = 0.357 + 0.06 * sin(4.4 * d.x + 1.8 * d.z + TIME * 0.112) + 0.038 * sin(9.0 * d.z - TIME * 0.081);
		float veil = smoothstep(wave - 0.024, wave + 0.023, up) * (1.0 - smoothstep(wave, wave + 0.292, up));
		float folds = 0.34 + 0.66 * sn(d.xz * vec2(38.0, 18.0) + TIME * 0.041);
		colour += mix(vec3(0.022, 0.28, 0.216), vec3(0.197, 0.058, 0.22), smoothstep(wave, wave + 0.22, up)) * snow * folds * veil;
	}
	float r = sqrt(max(0.0, 2.0 * (1.0 - sun)));
	float moon = 1.0 - smoothstep(0.0355, 0.0385, r);
	if (r < 0.4) {
		vec3 east = normalize(cross(sun_dir, vec3(0.0, 1.0, 0.0)));
		vec2 p = vec2(dot(d, east), dot(d, cross(east, sun_dir))) / 0.037;
		float basin = sn(p * 3.2 + 5.1) + 0.32 * sn(p * 7.0);
		float maria = 0.18 * smoothstep(0.47, 0.871, basin);
		float halo = 0.072 * exp(-r * 11.0) + 0.17 * exp(-abs(r - 0.036) * 54.0);
		colour += vec3(0.313, 0.584, 1.0) * halo;
		vec3 moonColour = mix(vec3(0.69, 0.942, 1.27), vec3(1.48, 1.57, 1.44), smoothstep(-0.9, 0.4, p.x + 0.28 * p.y));
		colour = mix(colour, moonColour * (1.0 - maria), moon * (1.0 - 0.97 * wet));
	}
	return colour;
}

// Exact `lunarSky.ts` stereographic star field & Mirror Illusion tidalSky()
vec3 starLayer(vec2 p, float chance, float radius, float clock) {
	vec2 cell = floor(p);
	float dice = sh(cell + 13.1);
	vec2 jitter = vec2(sh(cell + 7.3), sh(cell + 19.1)) - 0.5;
	vec2 q = fract(p) - 0.5 - 0.71 * jitter;
	float lum = sh(cell + 88.4);
	float core = radius * (0.46 + 0.61 * lum * lum);
	float spread = core * core + 0.00018;
	float light = exp(-dot(q, q) / spread) * core * core / spread;
	float flare = max(0.0, 1.0 - length(q) * 2.5);
	light += smoothstep(0.953, 1.0, lum) * pow(flare, 2.0) * 0.54
		* (1.0 - smoothstep(0.0, 0.024, min(abs(q.x), abs(q.y))));
	float twinkle = 0.87 + 0.13 * sin(clock * (0.85 + lum) + dice * 415.0);
	vec3 color = mix(vec3(0.37, 0.68, 1.35), vec3(1.32, 0.94, 0.72), sh(cell + 43.0));
	return color * light * smoothstep(1.0 - chance - 0.018, 1.0 - chance, dice) * twinkle;
}

vec3 tidalSky(vec3 d, float clock) {
	float up = max(d.y, 0.0);
	vec3 sea = vec3(0.045, 0.082, 0.185);
	vec3 dusk = mix(vec3(0.091, 0.148, 0.48), vec3(0.58, 0.174, 0.307), pow(max(0.0, -d.z), 7.0));
	vec3 c = mix(dusk, vec3(0.009, 0.059, 0.267), smoothstep(0.075, 0.306, up));
	c = mix(c, vec3(0.002, 0.006, 0.057), smoothstep(0.235, 0.77, up));
	vec2 pole = d.xz / (1.0 + up);
	float haze = sn(pole * 7.0) * 0.69 + sn(pole * 19.0 + 0.43) * 0.31;
	c += vec3(0.012, 0.025, 0.146) * smoothstep(0.29, 0.79, haze);

	// Diffuse twin-side aurora veil
	vec2 az = d.xz / max(0.001, length(d.xz));
	float curtain = sn(az * 4.7 + clock * 0.023);
	float flute = sn(vec2(dot(az, vec2(19.0, -9.0)) - 0.073 * clock, 2.1 * curtain + up * 3.0));
	float veil = up - 0.21 - 0.38 * curtain + 0.04 * flute;
	c += mix(vec3(0.006, 0.242, 0.324), vec3(0.153, 0.049, 0.407), 0.5 + 0.5 * d.x)
		* (0.18 + 0.64 * flute) * exp(-abs(veil) * 15.0) * smoothstep(0.25, 0.74, abs(d.x));

	// Diagonal sapphire-to-magenta Milky Way dust lane & glowing core
	vec3 axis = normalize(vec3(1.0, -0.59, -0.084));
	float side = dot(d, axis);
	float arc = dot(d, normalize(vec3(0.59, 1.0, 0.0)));
	vec2 dust = vec2(arc, side);
	float ridge = 0.0;
	if (abs(side) < 0.356) {
		float knots = sn(dust * vec2(6.0, 13.0) + 7.0);
		float eddy = sn(dust * vec2(15.0, 32.0) + knots * 1.8);
		float run = side + (knots - 0.5) * 0.124 + (eddy - 0.5) * 0.049;
		float width = 0.055 + 0.081 * haze + 0.023 * knots;
		vec2 strand = vec2(arc + 0.22 * run, run);
		float wash = sn(strand * vec2(45.0, 89.0) + knots * 3.0);
		float grit = sn(strand * vec2(123.0, 186.0) + eddy * 2.6);
		float glow = exp(-run * run / (width * width)) * (1.0 - smoothstep(0.225, 0.356, abs(side)));
		float fissure = run + 0.029 * (wash - 0.5) + 0.009 * (grit - 0.5);
		float shadow = 1.0 - 0.75 * exp(-1450.0 * fissure * fissure);
		float filament = smoothstep(0.36, 0.84, wash * 0.53 + 0.28 * grit + 0.19 * eddy);
		ridge = glow * (0.18 + filament) * shadow;
		vec3 gas = mix(vec3(0.028, 0.165, 0.836), vec3(0.783, 0.157, 0.381),
			smoothstep(0.32, 0.74, knots + 0.16 * (wash - 0.5) + 0.34 * side));
		float grains = sn(strand * vec2(367.0, 441.0) + 0.61 * wash);
		float dustLight = 0.63 * filament + 0.32 * grit + 0.41 * grains - 0.19;
		c += gas * ridge * (0.71 + 0.45 * grains) + vec3(0.81, 0.64, 0.71) * ridge * dustLight;
		c += vec3(0.11, 0.042, 0.231) * glow * glow;
		c += vec3(0.71, 0.336, 0.16) * exp(-531.0 * side * side - 211.0 * (arc - 0.132) * (arc - 0.132));
	}

	// Sea-blue shooting star sweeping the northern sanctuary arch
	vec2 plane = d.xy / max(0.12, -d.z);
	float path = plane.y - (0.146 - 0.228 * plane.x + 0.243 * plane.x * plane.x);
	float head = fract(clock * 0.047 + 0.71) * 1.68 - 1.28;
	float trail = head - plane.x;
	float radius = 0.0024 + 0.014 * max(0.0, trail);
	float cut = smoothstep(-0.002, 0.014, trail) * (1.0 - smoothstep(0.08, 0.79, trail));
	float core = exp(-path * path / (radius * radius));
	float tail = exp(-abs(path) * 37.0);
	float wake = (1.0 - smoothstep(0.006, 0.05, abs(path + trail * 0.018))) * 0.19;
	float gate = smoothstep(0.33, 0.68, -d.z) * smoothstep(-1.28, -0.89, head) * (1.0 - smoothstep(0.025, 0.39, head));
	c += gate * (cut * (vec3(0.073, 0.69, 1.38) * core + vec3(0.017, 0.096, 0.48) * (tail + wake))
		+ vec3(1.9, 2.7, 3.1) * exp(-length(vec2(trail, path)) * 154.0));

	// Glowing moon with maria & 2-scale stereographic starfield
	float moon = max(dot(d, normalize(vec3(-0.14, 0.34, -0.93))), 0.0);
	float disc = smoothstep(0.9966, 0.9972, moon);
	vec3 lights = starLayer(pole * 151.0, 0.02 + 0.09 * ridge, 0.096, clock) * 2.33;
	lights += starLayer(pole * 452.0 + 12.0, 0.039 + 0.68 * ridge, 0.117, clock * 0.64) * (0.92 + 1.46 * ridge);
	c += lights * smoothstep(0.055, 0.18, up);
	float mares = sn(d.xy * 31.0) * 0.61 + sn(d.xy * 88.0) * 0.25 + sn(d.xy * 217.0) * 0.14;
	c += vec3(0.212, 0.477, 0.87) * (0.139 * pow(moon, 190.0) + 0.21 * pow(moon, 474.0));
	c = mix(c, mix(vec3(0.446, 0.627, 0.94), vec3(1.22, 1.28, 1.36), smoothstep(0.26, 0.72, mares)), disc);
	return mix(sea, c, smoothstep(0.004, 0.124, up));
}

void sky() {
	vec3 d = normalize(EYEDIR);
	if (u_galaxy_mode > 0.98) {
		COLOR = tidalSky(d, TIME);
	} else {
		vec3 sun_dir = normalize(u_sun_dir + vec3(0.0001));
		float up = clamp(d.y, 0.0, 1.0);
		float toSun = max(dot(d, sun_dir), 0.0);
		float sunset = u_layers.x;
		float rain = u_layers.y;
		float snow = u_layers.z;
		float storm = u_layers.w;
		float overcast = rain + snow + storm;
		vec3 tangent = sun_dir - d * dot(sun_dir, d);
		vec3 toS = tangent / max(length(tangent), 1e-5);

		float clearDay = max(0.0, 1.0 - sunset - overcast);
		float fair = clearDay * (1.0-u_moonlight) * (1.0-u_galaxy_mode);
		float lift = smoothstep(0.0, 0.22, up);
		vec3 col = mix(u_horizon, u_zenith, pow(up, 0.54));
		vec3 day = mix(u_horizon, vec3(0.095, 0.485, 1.06), lift);
		day = mix(day, vec3(0.048, 0.225, 0.835), smoothstep(0.145, 0.47, up));
		day = mix(day, u_zenith, smoothstep(0.35, 0.88, up));
		// Gentle luminous solar airglow for airy clear-day open-world clarity
		day += vec3(0.16, 0.145, 0.105) * pow(toSun, 5.0) * (1.0 - smoothstep(0.12, 0.72, up));
		// Keep open blue air between the horizon and sculpted banks.
		vec3 clean = mix(u_horizon,vec3(.058,.478,.961),smoothstep(.006,.182,up));
		clean = mix(clean,vec3(.012,.222,.776),smoothstep(.116,.513,up));
		clean = mix(clean,vec3(.008,.072,.464),smoothstep(.45,.958,up));
		clean += vec3(.082,.13,.15)*pow(toSun,9.0);
		day = mix(day,clean,fair*.89);
		col = mix(col, day, clearDay);

		col = mix(col, mix(vec3(0.45, 0.62, 0.82), vec3(0.063, 0.147, 0.318), smoothstep(0.06, 0.73, up)), snow * 0.86);
		col = mix(col, mix(vec3(0.248, 0.428, 0.605), vec3(0.018, 0.057, 0.139), smoothstep(0.05, 0.76, up)), rain * 0.72);

		// Dramatic sunset dome: deep cobalt-indigo zenith -> violet-coral mid -> luminous apricot-amber horizon
		float towards = pow(toSun, 4.0);
		vec3 gold = mix(vec3(0.92, 0.30, 0.32), vec3(1.74, 0.76, 0.28), towards);
		vec3 evening = mix(u_horizon, gold, smoothstep(0.0, 0.095, up));
		evening = mix(evening, mix(vec3(0.205, 0.085, 0.435), vec3(0.98, 0.24, 0.34), towards), smoothstep(0.065, 0.275, up));
		evening = mix(evening, vec3(0.044, 0.068, 0.385), smoothstep(0.195, 0.49, up));
		evening = mix(evening, vec3(0.012, 0.026, 0.175), smoothstep(0.42, 0.82, up));
		col = mix(col, evening, sunset);

		float disk = 1.0 - overcast;
		float orb = smoothstep(0.99935, 0.99980, toSun);
		vec3 dusk = mix(col, vec3(1.0, 0.49, 0.235), pow(toSun, 6.0) * 0.103);
		dusk += vec3(1.0, 0.598, 0.283) * (0.62 * pow(toSun, 52.0) + 1.06 * pow(toSun, 645.0));
		dusk += vec3(5.2, 3.97, 2.05) * orb;
		col = mix(col, vec3(1.0, 0.93, 0.8), pow(toSun, 8.0) * 0.14 * disk * (1.0-.69*fair));
		float noonDisc = smoothstep(0.99945, 0.99985, toSun);
		col += vec3(1.0, 0.94, 0.8) * (6.2 * noonDisc + 1.22 * pow(toSun, 830.0) + (0.49-.28*fair) * pow(toSun, 60.0)) * disk;
		col = mix(col, dusk, sunset);
		vec3 daylight = col;

		// Deck 1: High mares'-tails cirrus streaks
		float azimuth = atan(d.z, d.x + 0.000001) * 0.159154943 + 0.5;
		float heading = fract(azimuth + TIME * 0.00091);
		float highCover = smoothstep(0.163, 0.388, up) * (1.0 - smoothstep(0.715, 0.939, up));
		if (highCover > 0.0 && !AT_CUBEMAP_PASS) {
			vec2 plume = maresTails(heading, up) * highCover * (1.0 - .68 * fair);
			vec3 vapour = mix(mix(u_cloud_mid, u_cloud, 0.23), mix(vec3(0.377, 0.088, 0.373), vec3(0.923, 0.179, 0.31), towards), sunset);
			vec3 silver = mix(vec3(1.04, 1.07, 1.22), mix(vec3(1.13, 0.191, 0.349), vec3(1.95, 0.597, 0.31), towards), sunset);
			col = mix(col, vapour, plume.x * (0.07 + 0.103 * clearDay + 0.135 * sunset + 0.16 * snow));
			col = mix(col, silver, plume.y * (0.36 + 0.15 * clearDay) * (1.0 - overcast));
		}

		// Deck 2: Mid-altitude billowing clouds in 3 painterly tones
		float massMain = skyCloud(d) - .09*fair;
		vec2 gust = d.xz / (up + 0.2) * 1.35 + vec2(TIME * 0.006, 0.0);
		float face = massMain;
		if (massMain > 0.50) {
			// Defect B: amplify the tuft fringe near the coverage threshold so cloud
			// silhouettes feather into wispy curls instead of stamping a hard outline
			// (interior mass above 0.74 keeps the calm `sky.ts` look).
			face += skyFringe(gust) * (1.0 + 1.5 * (1.0 - smoothstep(0.52, 0.74, massMain)));
		}
		float floorLift = (0.079 + 0.027 * smoothstep(0.3, 0.68, up)) * (1.0 - overcast) * (1.0 - 0.33 * sunset);
		// Defect B: wider coverage knee (0.585..0.695 vs 0.597..0.680) softens the edge ramp.
		float c = smoothstep(0.585, 0.695, face - floorLift) * smoothstep(0.0, 0.076, up);
		c *= mix(0.14 + 0.81 * smoothstep(0.28, 0.76, up), 1.0, overcast);
		vec3 rimLight = mix(u_cloud, mix(vec3(1.4, 0.22, 0.239), vec3(2.3, 0.997, 0.34), towards), sunset);
		if (c > 0.0) {
			float facing = skyCloud(normalize(d + toS * 0.041)) - .09*fair;
			float base = skyCloud(normalize(d - vec3(0.0, 0.056, 0.0))) - .09*fair;
			float slope = face - facing;
			float depth = smoothstep(0.629, 0.853, massMain);
			float belly = smoothstep(-0.046, 0.092, base - massMain + 0.065 * depth);
			float light = 0.64 + slope * 3.3 - 0.21 * depth - 0.28 * belly;
			float tier = 0.10 + 0.44 * smoothstep(0.20, 0.42, light) + 0.41 * smoothstep(0.48, 0.71, light);
			vec3 cc = cloudPaint(tier, belly * 0.69);
			// Defect B: cool violet bounce on shaded undersides (backlit side) while
			// sunward crowns keep the warm rimLight — inner/outer light separation.
			cc = mix(cc, vec3(0.505, 0.44, 0.70), belly * 0.20 * (1.0 - sunset) * (1.0 - 0.6 * snow));
			vec3 shade = mix(vec3(0.142, 0.074, 0.247), u_cloud_shade, 0.28);
			cc = mix(cc, shade, sunset * (1.0 - smoothstep(0.16, 0.49, light)) * 0.78);
			cc = mix(cc, vec3(0.97, 0.245, 0.305), 0.46 * sunset * smoothstep(0.17, 0.42, light) * (1.0 - smoothstep(0.43, 0.67, light)));
			float edge = smoothstep(0.014, 0.095, slope) * (1.0 - smoothstep(0.65, 0.789, massMain));
			cc = mix(cc, rimLight, edge * (0.97 - 0.51 * overcast));
			float lip = (1.0 - smoothstep(0.65, 0.683, face)) * smoothstep(-0.012, 0.073, slope);
			cc = mix(cc, rimLight * 1.4, lip * (1.0 - 0.65 * overcast));
			float split = smoothstep(0.28, 0.71, light + 0.45 * (massMain - 0.66));
			cc = mix(cc, vec3(0.094, 0.059, 0.29), sunset * (1.0 - tier) * 0.68);
			cc = mix(cc, vec3(1.47, 0.298, 0.31), sunset * split * (1.0 - edge) * 0.44);
			cc = mix(cc, mix(vec3(0.152, 0.244, 0.463), vec3(0.812, 0.877, 1.02), tier), snow * 0.82);
			cc = mix(cc, mix(vec3(0.041, 0.098, 0.204), vec3(0.41, 0.588, 0.735), tier), rain * 0.58);
			col = mix(col, cc, c * 0.975);
		}

		// Deck 3: Baked 1536x288 Sculpted Cumulus Towers (`cumulus_atlas.png` 1:1 port!)
		float transmission = 1.0 - 0.92 * c;
		float cloudCover = 0.0;
		if (up > 0.02 && up < 0.82 - .26*fair) {
			float spin = TIME * (0.0029 + 0.002 * rain + 0.004 * storm);
			float angle = fract(azimuth + spin * 0.159154943);
			vec2 band = vec2(angle, up);
			float curl = bankNoise(band * vec2(37.0, 10.0) + 2.4, 37.0);
			vec2 brush = band * vec2(113.0, 28.0) + vec2(1.46, -1.11) * curl;
			float chip = bankNoise(brush, 113.0);
			float h = up * (.29*fair + 1.42 + 0.48 * rain - 0.16 * storm + 0.13 * clearDay) - 0.118 * sunset;
			float flake = bankNoise(brush * 2.0 + chip, 226.0);
			float warp = 0.009 * flake + 0.003 * bankNoise(brush * 5.0 + chip, 565.0);
			vec2 uv = vec2(
				fract(angle + 0.005 * curl + 0.002 * chip + 0.012 * up + 0.25 * warp),
				clamp(h + 0.049 * curl + 0.018 * chip + warp - 0.012, 0.002, 0.998)
			);
			vec4 bank = texture(u_cloud_atlas, uv);
			bank.r *= 1.0-smoothstep(.86,.993,h)*fair;
			float fibres = bankNoise(brush * vec2(3.0, 3.8) + chip, 339.0);
			float stroke = bankNoise(brush * vec2(6.0, 8.6) + vec2(chip, flake) * 1.7, 678.0);
			float detail = 0.12 * chip + 0.066 * fibres + 0.045 * flake + 0.028 * stroke;
			float optical = bank.r + detail * smoothstep(0.012, 0.126, bank.r) - .163*fair*smoothstep(.04,.23,bank.r);
			// Defect B: wider soft coverage knee (0.050..0.190 vs 0.072..0.161) so the
			// baked cumulus towers feather instead of stamping a hard bitmap outline.
			cloudCover = smoothstep(0.050, 0.190, optical) * smoothstep(0.02, 0.14, up) * (1.0 - smoothstep(0.70, 0.82, up));
			// Cotton veil hugging the outer edge — translucent fringe outside the hard body.
			float edge_veil = smoothstep(0.012, 0.062, optical) * (1.0 - smoothstep(0.050, 0.115, optical))
				* smoothstep(0.02, 0.10, up) * (1.0 - smoothstep(0.70, 0.82, up));
			if (edge_veil > 0.0) {
				vec3 veil_col = mix(u_cloud_mid, u_cloud_shade, 0.32);
				veil_col = mix(veil_col, rimLight, 0.25 * towards);
				col = mix(col, veil_col, edge_veil * 0.42 * (1.0 - 0.7 * overcast));
			}
			if (cloudCover > 0.0) {
				vec3 side = normalize(vec3(-d.z, 0.0, d.x) + vec3(0.0001, 0.0, 0.0));
				vec3 rise = cross(side, d);
				vec2 sun2 = vec2(dot(side, sun_dir), dot(rise, sun_dir));
				vec2 normal = bank.gb * 2.0 - 1.0;
				float facing = dot(normal, sun2);
				vec2 stepToLight = (sun2 + vec2(0.0, 0.26)) * vec2(0.0087, 0.065);
				vec2 uv_ahead = vec2(fract(uv.x + stepToLight.x), clamp(uv.y + stepToLight.y, 0.002, 0.998));
				float ahead = texture(u_cloud_atlas, uv_ahead).r;
				// Optical depth half way to the sun softens the lit shoulder, without whitening the blue.
				vec2 half_uv = uv+0.42*stepToLight;
				float nearby = texture(u_cloud_atlas,vec2(fract(half_uv.x),clamp(half_uv.y,0.002,0.998))).r;
				float lining = smoothstep(0.028,0.21,bank.r-nearby)*(1.0-smoothstep(0.20,0.56,bank.r));
				float recess = smoothstep(0.035, 0.41, ahead - bank.r);
				float crown = smoothstep(0.068, 0.43, bank.r - ahead);
				float body = smoothstep(0.09, 0.83, bank.r);
				float shelf = smoothstep(0.10, 0.61, -normal.y);
				float occlusion = clamp(bank.a * (0.59 + 0.23 * body) + 0.36 * recess + 0.16 * shelf, 0.0, 1.0);
				float turn = 0.35 * fibres + 0.52 * chip + 0.21 * stroke;
				float bounce = smoothstep(-0.29, 0.38, normal.y + 0.45 * chip + 0.31 * curl + 0.08 * fibres);
				float light = 0.485 + 0.38 * facing + 0.168 * crown - 0.374 * occlusion - 0.12 * body + 0.17 * turn + 0.067 * flake + 0.143 * bounce;
				float reflected = smoothstep(0.025, 0.206, light);
				float pearl = smoothstep(0.174, 0.324, light);
				float direct = smoothstep(0.384, 0.614, light);
				float cut = 0.08 + 0.26 * reflected + 0.31 * pearl + 0.31 * direct;
				vec3 ink = cloudPaint(cut, 0.56 * occlusion);
				// Creamy sunlit cumulus crowns with clean airy cerulean undersides (bright & transparent!)
				vec3 cobalt = mix(vec3(0.155, 0.305, 0.665), vec3(0.435, 0.635, 1.02), reflected);
				vec3 shell = mix(vec3(0.76, 0.86, 1.18), vec3(1.48, 1.43, 1.32), direct);
				vec3 noon = mix(cobalt, shell, pearl);
				ink = mix(ink, noon, clearDay * 0.84);
				ink = mix(ink,mix(vec3(.47,.72,1.09),vec3(1.54,1.52,1.45),smoothstep(.046,.45,light)),.54*fair);
				vec3 violet = mix(vec3(0.075, 0.048, 0.255), vec3(0.385, 0.098, 0.305), reflected);
				vec3 blush = mix(vec3(0.76, 0.185, 0.335), vec3(1.34, 0.375, 0.285), towards);
				vec3 honey = mix(vec3(1.52, 0.435, 0.245), vec3(2.26, 0.92, 0.335), towards);
				vec3 amber = mix(violet, mix(blush, honey, direct), pearl);
				ink = mix(ink, amber, 0.91 * sunset);
				ink = mix(ink, vec3(0.137, 0.192, 0.314), rain * occlusion * 0.34);
				ink = mix(ink, noon, snow * 0.42);
				float transmissionEdge = 1.0 - smoothstep(0.105, 0.35, optical);
				float outer = transmissionEdge * smoothstep(-0.13, 0.37, facing + 0.21 * toSun);
				float lip = smoothstep(0.13, 0.36, light) * (1.0 - smoothstep(0.36, 0.57, light));
				float shoulder = lip * crown * smoothstep(0.073, 0.273, normal.y + 0.35 * turn);
				float broken = smoothstep(0.1, 0.69, 0.56 + 0.32 * curl + 0.39 * turn + 0.17 * flake);
				float edge = max(outer * (1.0 - 0.92 * shelf), 0.62 * shoulder) * (0.46 + 0.54 * broken);
				ink = mix(ink, rimLight * (1.24 + 0.44 * toSun), edge * (1.0 - 0.65 * overcast));
				// Defect B: cool violet light bleeding through shaded shoulders (inner
				// layer) — complements the warm rimLight riding the sunward silhouette.
				float cool_veil = transmissionEdge * (1.0 - smoothstep(-0.30, 0.10, facing + 0.21 * toSun));
				ink = mix(ink, mix(vec3(0.44, 0.38, 0.66), u_cloud_shade, 0.35), cool_veil * 0.30 * (1.0 - overcast) * (1.0 - 0.8 * sunset));
				float glint = (1.0 - smoothstep(0.14, 0.224, optical)) * smoothstep(0.019, 0.33, facing + 0.10 * towards);
				ink = mix(ink, mix(vec3(2.06, 1.97, 1.89), vec3(3.16, 1.58, 0.51), sunset), glint * (1.0 - overcast));
				ink += mix(vec3(0.36,0.30,0.19),vec3(0.54,0.19,0.08),sunset)*lining*(0.37+0.63*towards)*(1.0-overcast);
				ink = mix(ink, u_horizon, 0.24 * (1.0 - smoothstep(0.03, 0.20, up)));
				float opacity = cloudCover * (0.78 + 0.20 * smoothstep(0.11, 0.38, bank.r) - 0.35 * overcast);
				transmission *= 1.0 - opacity;
				col = mix(col, ink, opacity);
			}
		}

		// Deck 4: Moving lower weather deck
		if (up > 0.0 && fair < 0.9999) {
			vec2 drift = vec2(0.011 + rain * 0.025 + storm * 0.032, -0.016 * snow) * TIME;
			float mass = lowerDeck(d, drift);
			float edge_l = 0.862 + .34*fair - 0.102 * overcast + 0.046 * sunset + 0.044 * clearDay - dot(u_layers, vec4(0.053, 0.29, 0.31, 0.38));
			float billow = mass;
			if (mass > edge_l - 0.06) {
				billow += skyFringe(d.xz / (up + 0.31) + drift);
			}
			// Defect B: wider cover band (0.055 vs 0.029) feathers the lower deck edge.
			float cover = smoothstep(edge_l, edge_l + 0.055 + 0.02 * overcast, billow) * smoothstep(0.01, 0.11, up);
			if (cover > 0.0) {
				float towardSun = lowerDeck(normalize(d + 0.045 * toS), drift);
				float below = lowerDeck(normalize(d - vec3(0.0, 0.05, 0.0)), drift);
				float depth = smoothstep(edge_l + 0.02, edge_l + 0.31, mass);
				float rim = smoothstep(0.012, 0.09, billow - towardSun);
				float belly = clamp(0.22 + depth * 0.71 + 3.1 * (below - mass), 0.0, 1.0);
				float direct = clamp(0.56 + (billow - towardSun) * 2.65 - belly * 0.32, 0.0, 1.0);
				float carved = 0.13 + 0.36 * smoothstep(0.26, 0.365, direct) + 0.45 * smoothstep(0.53, 0.655, direct);
				vec3 lower = cloudPaint(mix(carved, direct, 0.31 * overcast), belly);
				lower = mix(lower, vec3(0.163, 0.082, 0.196), sunset * belly * 0.47);
				lower = mix(lower, vec3(0.41, 0.544, 0.733), snow * 0.22 * rim);
				lower = mix(lower, rimLight, rim * (1.0 - depth) * (0.88 - 0.47 * overcast));
				float lip = (1.0 - smoothstep(edge_l + 0.028, edge_l + 0.067, billow)) * rim;
				lower = mix(lower, rimLight * 1.34, lip * (1.0 - 0.65 * overcast) * (1.0 - 0.68 * belly));
				lower = mix(lower, vec3(0.122, 0.053, 0.289), sunset * (1.0 - carved) * (1.0 - rim) * 0.61);
				float turn = smoothstep(0.03, 0.21, towardSun - below);
				float glancing = rim * (1.0 - depth) * smoothstep(0.13, 0.64, toSun);
				vec3 sleet = mix(vec3(0.119, 0.19, 0.338), vec3(0.616, 0.746, 0.928), carved) + vec3(0.313, 0.262, 0.182) * glancing;
				lower = mix(lower, sleet, snow * 0.84);
				vec3 wet_c = mix(vec3(0.024, 0.045, 0.098), vec3(0.221, 0.348, 0.491), carved);
				lower = mix(lower, wet_c * (1.0 - 0.31 * turn) + vec3(0.13, 0.119, 0.082) * glancing, rain * 0.77);
				vec3 shelf = mix(vec3(0.012, 0.009, 0.039), vec3(0.089, 0.062, 0.187), carved) + vec3(0.125, 0.066, 0.119) * glancing;
				lower = mix(lower, shelf, storm * 0.58);
				vec3 sunset_body = mix(vec3(0.24, 0.072, 0.23), vec3(0.98, 0.326, 0.148), smoothstep(0.24, 0.6, carved));
				sunset_body = mix(sunset_body, vec3(1.82, 0.88, 0.34), smoothstep(0.52, 0.91, rim + glancing));
				lower = mix(lower, sunset_body, 0.34 * sunset * (1.0 - overcast));
				transmission *= 1.0 - 0.87 * cover;
				col = mix(col, lower, cover * (0.87 + 0.10 * storm));
			}
		}

		// A thin lit cloud edge can veil the disk while preserving its warm halo.
		float disk_light = sunset * (1.0 - overcast) * (0.62 + 0.38 * transmission);
		col += disk_light * (vec3(4.4, 3.45, 1.68) * orb + vec3(1.2, 0.59, 0.17) * pow(toSun, 195.0));

		// Horizon atmospheric mist unification
		vec3 mist = mix(u_horizon, u_cloud_mid, 0.22);
		mist = mix(mist, vec3(0.23, 0.389, 0.63), 0.47 * rain);
		mist = mix(mist, vec3(0.55, 0.691, 0.85), 0.76 * snow);
		mist = mix(mist, vec3(0.27, 0.47, 0.92), 0.52 * storm);
		float breakLight = storm * pow(toSun, 5.0) * (1.0 - smoothstep(0.02, 0.54, up));
		mist = mix(mist, vec3(0.128, 0.166, 0.317), storm);
		mist += vec3(0.63, 0.29, 0.09) * breakLight;
		col += vec3(0.29, 0.105, 0.025) * breakLight * (0.42 + 0.58 * c);
		col = mix(col, mist, (1.0 - smoothstep(0.0, 0.40, up)) * (0.68 * overcast + 0.22 * sunset));

		if (u_moonlight > 0.001) {
			vec3 vault = moonVault(d, up, toSun, overcast, snow, sun_dir);
			float weight = clamp(1.0 - transmission, 0.0, 1.0);
			vec3 bank = max(vec3(0.0), col - daylight * (1.0 - weight));
			float silver = dot(bank, vec3(0.24, 0.64, 0.12));
			vec3 nightCloud = vec3(0.013, 0.018, 0.053) * weight
				+ silver * vec3(0.085, 0.147, 0.284) * (0.61 + 0.93 * pow(toSun, 5.0));
			vec3 night = vault * (1.0 - weight) + nightCloud;
			col = mix(col, night, u_moonlight);
		}

		if (u_galaxy_mode > 0.01) {
			col = mix(col, tidalSky(d, TIME), u_galaxy_mode);
		}

		// Seamless below-horizon color for grazing water reflections
		if (d.y < 0.0) {
			col = mix(u_haze_col, col * 0.55, smoothstep(0.0, 0.35, -d.y));
		}

		// At Windward altitude the road valleys expose the underside of the
		// skydome. Two overlapping ridges dissolve into the lower cloud deck.
		float height_band = smoothstep(80.0,112.0,POSITION.y);
		float windward = height_band * (1.0-smoothstep(88.0,176.0,distance(POSITION.xz,vec2(120.0,-320.0))));
		// The eastern saddle has a second open view towards the coast.
		float saddle = 1.0 - smoothstep(60.0,155.0,distance(POSITION,vec3(311.0,19.0,25.0)));
		windward = max(windward,saddle);
		if (windward > 0.0 && d.y < 0.29) {
			vec2 bearing = d.xz / max(0.01, length(d.xz));
			float first = sn(bearing*5.8+2.0);
			float shoulder = sn(bearing*13.0+1.3);
			float crags = sn(bearing*27.0) * 0.026 + sn(bearing*54.0)*0.010;
			float ridge = -0.028 + first*0.118 + shoulder*0.076 + crags;
			float lower = -0.106 + sn(bearing*8.0+12.5)*0.15 + 0.044*shoulder + crags;
			float wisp = sn(bearing*6.0 + vec2(TIME*0.012, d.y*17.0));
			vec3 daylight_mist = mix(u_horizon, u_haze_col, 0.51);
			vec3 vault_color = mix(daylight_mist, col, smoothstep(0.0,0.18,d.y));
			vec3 haze_sky = mix(daylight_mist,vec3(0.82,0.88,1.0),0.41);
			vec3 stone = mix(vec3(0.174,0.345,0.65),daylight_mist,0.35+0.19*first);
			stone = mix(stone,vec3(0.39,0.20,0.36),sunset*0.48);
			float back = 1.0 - smoothstep(ridge-0.012,ridge+0.006,d.y);
			float front = 1.0 - smoothstep(lower-0.008,lower+0.004,d.y);
			vec3 layers = mix(vault_color,stone,back*0.79);
			layers = mix(layers, mix(vec3(0.10,0.26,0.51),daylight_mist,0.27+0.17*shoulder),front*0.87);
			float breath = 1.0 - smoothstep(-0.14,0.066,d.y+0.058*wisp);
			layers = mix(layers,haze_sky,breath*(0.55+0.42*wisp));
			layers = mix(layers,vec3(0.82,0.38,0.33),sunset*0.17*(1.0-smoothstep(-0.06,0.18,d.y)));
			float strength = windward * (1.0-u_moonlight) * (1.0-u_galaxy_mode) * (1.0-0.55*overcast);
			col = mix(col,layers,strength*(1.0-smoothstep(0.21,0.28,d.y)));
		}
		COLOR = col;
	}
}
