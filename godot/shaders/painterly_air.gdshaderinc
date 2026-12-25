// Qinglan Chronicles — 1:1 Port of Small Magic v2.2.1 Painterly Core (Godot 4.8 Forward Mobile)
// Source reference (read-only): src/world/render/painterly/air.ts, palette.ts, cells.ts, gorgeBeds.ts, paint.ts

// Global uniforms declared in project.godot (synced every preset change by PainterlyAtmosphere.gd)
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

// Shared per-material atmospheric state uniforms synced by PainterlyAtmosphere.gd
uniform float uDusk = 0.0;
uniform float uClearDay = 1.0;
uniform float uNight = 0.0;
uniform float uSquall = 0.0;
uniform float uHighland = 1.0;
uniform vec4 uWind = vec4(0.86, 0.5, 0.55, 0.0);

// Exact linear meadow palette from palette.ts (#56b23a, #8cc63a, #cfd058, #2a8c46 -> linear RGB)
const vec3 PAINTER_G1 = vec3(0.0931, 0.4452, 0.0423);
const vec3 PAINTER_G2 = vec3(0.2623, 0.5647, 0.0423);
const vec3 PAINTER_G3 = vec3(0.6240, 0.6308, 0.0976);
const vec3 PAINTER_G4 = vec3(0.0232, 0.2623, 0.0612);
const vec3 PAINTER_FROST = vec3(0.7379, 0.8879, 1.0); // #dff2ff linear
const vec3 PAINTER_SUNSET_BEAM = vec3(1.19, 0.66, 0.35);

// 2D & 3D Value Noise (exact air.ts NOISE_2D / aNoise3)
float aHash(vec2 p) {
	return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float aNoise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(
		mix(aHash(i), aHash(i + vec2(1.0, 0.0)), f.x),
		mix(aHash(i + vec2(0.0, 1.0)), aHash(i + vec2(1.0, 1.0)), f.x),
		f.y
	);
}

float aHash3(vec3 p) {
	return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453);
}

float aNoise3(vec3 p) {
	vec3 i = floor(p);
	vec3 f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(
		mix(
			mix(aHash3(i), aHash3(i + vec3(1.0, 0.0, 0.0)), f.x),
			mix(aHash3(i + vec3(0.0, 1.0, 0.0)), aHash3(i + vec3(1.0, 1.0, 0.0)), f.x),
			f.y
		),
		mix(
			mix(aHash3(i + vec3(0.0, 0.0, 1.0)), aHash3(i + vec3(1.0, 0.0, 1.0)), f.x),
			mix(aHash3(i + vec3(0.0, 1.0, 1.0)), aHash3(i + vec3(1.0, 1.0, 1.0)), f.x),
			f.y
		),
		f.z
	);
}

// 3D Voronoi Cells (exact cells.ts — used for sculpted solid rock & bark facets)
vec3 cHash3(vec3 p) {
	p = vec3(
		dot(p, vec3(127.1, 311.7, 74.7)),
		dot(p, vec3(269.5, 183.3, 246.1)),
		dot(p, vec3(113.5, 271.9, 124.6))
	);
	return fract(sin(p) * 43758.5453);
}

void cells3(vec3 p, out float edge, out vec3 id, out vec3 centre) {
	vec3 n = floor(p);
	vec3 f = fract(p);
	vec3 mg = vec3(0.0);
	vec3 mr = vec3(0.0);
	float md = 8.0;
	for (int k = -1; k <= 1; k++) {
		for (int j = -1; j <= 1; j++) {
			for (int i = -1; i <= 1; i++) {
				vec3 g = vec3(float(i), float(j), float(k));
				vec3 r = g + cHash3(n + g) - f;
				float d = dot(r, r);
				if (d < md) {
					md = d;
					mr = r;
					mg = g;
				}
			}
		}
	}
	md = 8.0;
	for (int k = -1; k <= 1; k++) {
		for (int j = -1; j <= 1; j++) {
			for (int i = -1; i <= 1; i++) {
				vec3 g = mg + vec3(float(i), float(j), float(k));
				vec3 r = g + cHash3(n + g) - f;
				vec3 dr = r - mr;
				if (dot(dr, dr) > 1e-5) {
					md = min(md, dot(0.5 * (mr + r), normalize(dr)));
				}
			}
		}
	}
	edge = md;
	id = cHash3(n + mg + 17.0);
	centre = mr;
}

// Meadow root & tip swatches (exact air.ts MEADOW)
void meadow(vec2 xz, out vec3 root, out vec3 tip) {
	float a = aNoise(xz * 0.03 + 3.0) * 0.65 + aNoise(xz * 0.09 + 31.0) * 0.35;
	float lush = aNoise(xz * 0.07 + 17.0);
	float dry = aNoise(xz * 0.016 + 40.0);
	tip = mix(PAINTER_G1, PAINTER_G2, smoothstep(0.3, 0.72, a));
	tip = mix(tip, PAINTER_G3, smoothstep(0.6, 0.86, dry) * 0.45);
	tip = mix(tip, PAINTER_G4, smoothstep(0.58, 0.9, lush) * 0.6);
	root = tip * vec3(0.2, 0.42, 0.5);
}

// Evening & Atmospheric Extinction (exact air.ts EVENING & AIR)
float airDistance(float distanceM, float endY, float eyeY) {
	vec3 levels = vec3(eyeY, (eyeY + endY) * 0.5, endY);
	vec3 thin = smoothstep(vec3(15.0), vec3(73.0), levels);
	float fraction = dot(thin, vec3(1.0, 4.0, 1.0)) / 6.0;
	float column = distanceM * (1.0 - 0.54 * uHighland * fraction * smoothstep(0.0, 200.0, distanceM));
	return column * (1.0 - 0.52 * uClearDay * (1.0 - smoothstep(48.0, 290.0, distanceM)));
}

vec3 lowSun(vec3 beam) {
	return beam * mix(vec3(1.0), PAINTER_SUNSET_BEAM, uDusk);
}

vec3 eveningFill(vec3 sky) {
	return sky * mix(vec3(1.0), vec3(1.13, 0.80, 0.69), uDusk);
}

vec3 eveningHaze(vec3 haze, float mu) {
	vec3 colour = mix(vec3(0.128, 0.184, 0.41), vec3(0.52, 0.205, 0.117), mu * mu * mu * 0.82);
	return mix(haze, colour, uDusk);
}

vec3 cloudSun() {
	return lowSun(u_sun_col) * mix(vec3(1.0), vec3(0.47, 0.35, 0.33), uSquall);
}

vec3 cloudSky() {
	return eveningFill(u_sky_col) * mix(vec3(1.0), vec3(0.88, 0.84, 0.57), uSquall);
}

vec3 lit(vec3 albedo, float sun, float sky) {
	return albedo * (cloudSun() * sun + cloudSky() * (0.42 + 0.58 * sky));
}

// NOTE: the pier-lantern variant of lit() does NOT live here. This include is
// shared by every painterly shader (sky, water, terrain, ...), but only
// painterly_joinery.gdshader pulls in painterly_quay_lamp.gdshaderinc, so a
// quayLight() call placed here fails to compile everywhere else with
// "No matching function found for: 'quayLight'". Shaders that sit on the pier
// add the lantern contribution themselves after including the lamp body.

// Compute air fog (rgb = directional haze color, a = optical density) for Godot FOG output or direct air() blend
vec4 air_fog(vec3 world, vec3 cam_pos) {
	vec3 v = world - cam_pos;
	float d = length(v);
	float f = (1.0 - exp(-airDistance(d, world.y, cam_pos.y) * max(u_air_k, 0.0))) * 0.97;
	vec3 sun_n = normalize(u_sun_dir + vec3(0.0001));
	float mu = max(dot(v / max(d, 1e-3), sun_n), 0.0);
	float phase = pow(mu, 3.0);
	vec3 haze = eveningHaze(mix(u_haze_col, u_haze_sun_col, phase * 0.6), mu);
	vec3 twilight = mix(vec3(0.128, 0.166, 0.317), vec3(0.52, 0.33, 0.24), 0.65 * phase);
	return vec4(mix(haze, twilight, uSquall), clamp(f, 0.0, 0.97));
}

vec3 air(vec3 col, vec3 world, vec3 cam_pos) {
	vec4 fog = air_fog(world, cam_pos);
	return mix(col, fog.rgb, fog.a);
}

// Face normal helper from paint.ts
vec3 paintedFaceNormal(vec3 world, vec3 fallback) {
	vec3 areaNormal = cross(dFdx(world), dFdy(world));
	float area = length(areaNormal);
	return area > 1e-8 ? areaNormal / area : fallback;
}

// Gorge sedimentary bedding & sediment (exact gorgeBeds.ts)
vec3 gorgeSediment(vec2 xz) {
	vec3 sand = vec3(0.6939, 0.5776, 0.3050);  // #d9c896 linear
	vec3 earth = vec3(0.6584, 0.3712, 0.1384); // #d4a468 linear
	return mix(sand, earth * 0.55, smoothstep(0.3, 0.8, aNoise(xz * 0.8)));
}

vec3 gorgeBed(vec3 p, vec3 n, vec3 stone, float footprint) {
	vec2 strike = mat2(vec2(0.86, 0.51), vec2(-0.51, 0.86)) * p.xz;
	float fold = aNoise(strike * vec2(0.048, 0.071));
	float fault = aNoise(strike * 0.17 + vec2(0.009 * p.y, 0.0));
	float h = p.y + 0.18 * strike.x - 0.11 * strike.y + 3.4 * fold + 1.8 * smoothstep(0.44, 0.54, fault);
	float fleck = aNoise(vec2(strike.x * 0.78 + strike.y * 0.32, h * 2.9));
	float bed = h / 6.8 + 0.024 * fleck;
	float course = fract(bed);
	float grain = aNoise(vec2(strike.y * 0.24 + strike.x * 0.12, bed * 3.6));
	float warm = smoothstep(0.33, 0.68, fold * 0.38 + grain * 0.32 + 0.30 * course);
	float chip = smoothstep(0.34, 0.59, fault * 0.57 + grain * 0.43);
	float pixel = max(0.002, footprint / 6.8);
	float crack = (1.0 - smoothstep(0.002, 0.022 + pixel, min(course, 1.0 - course))) * min(1.0, 0.039 / pixel);
	float glint = (1.0 - smoothstep(0.012, 0.044 + pixel, abs(course - 0.94))) * min(1.0, 0.065 / pixel);
	vec3 mineral = mix(vec3(0.71, 0.80, 0.90), vec3(1.49, 1.16, 0.87), warm);
	mineral *= 0.87 + 0.23 * smoothstep(0.32, 0.6, grain) + 0.14 * (fleck - 0.5) * (1.0 - smoothstep(0.06, 0.42, footprint));
	mineral *= 1.0 + chip * (0.32 * glint - 0.54 * crack);
	float face = 1.0 - smoothstep(0.45, 0.88, abs(n.y));
	float strata = h * 0.74 + 0.29 * grain + 0.074 * fleck;
	float sliver = abs(fract(strata) - 0.5);
	float visible = face * (1.0 - smoothstep(0.034, 0.235, footprint));
	float ledge = smoothstep(0.22, 0.67, fault + 0.36 * fleck - 0.13);
	float inside = 1.0 - smoothstep(0.008, 0.042 + footprint * 0.55, sliver);
	float outside = 1.0 - smoothstep(0.018, 0.079 + footprint * 0.47, abs(fract(strata) - 0.395));
	float chips = smoothstep(0.38, 0.72, grain * 0.48 + 0.52 * fleck);
	mineral *= 1.0 + visible * (ledge * (0.26 * outside - 0.39 * inside) + 0.18 * (chips - 0.48));
	return stone * mix(mineral, vec3(1.05, 1.01, 0.91), smoothstep(0.54, 0.95, n.y));
}

// Stone shade helper (exact paint.ts: rock in shade is cool slate-grey + grass ground warmth)
vec3 stoneSkyFill(vec3 n) {
	vec3 sky = mix(cloudSky(), vec3(dot(cloudSky(), vec3(0.3333))), 0.6);
	return sky * (0.7 + 0.5 * (n.y * 0.5 + 0.5)) + vec3(0.07, 0.09, 0.03) * (1.0 - n.y) * 0.8;
}

// Exact Small Magic v2.2.1 tone.ts display curve for transparent passes (water, cascade, brazier fire)
// that render after PainterlyTonePost (render_priority = -128) on a TONE_MAPPER_LINEAR viewport.
vec3 painterly_tone_display(vec3 c, vec2 uv) {
	c *= 1.02;
	float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
	c *= (1.0 + l / 9.0) / (1.0 + l * 0.62);
	l = dot(c, vec3(0.2126, 0.7152, 0.0722));
	c = mix(vec3(l), c, 1.16);
	c = pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
	c = mix(c, c * c * (3.0 - 2.0 * c), 0.22);
	c *= 1.0 - 0.30 * pow(length(uv - 0.5) * 1.25, 3.0);
	return pow(clamp(c, 0.0, 1.0), vec3(2.2));
}
