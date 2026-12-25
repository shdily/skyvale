shader_type spatial;
render_mode unshaded, cull_disabled;
#include "res://shaders/landscape_noise.gdshaderinc"

// A virtual gravel bed, independent of harbor reflection textures and screen copies.
uniform bool canal = false;
varying vec2 surface;

void vertex() {
	surface = canal ? VERTEX.zx : VERTEX.xz;
}

vec3 gravel(vec2 p) {
	vec2 tile = floor(p);
	vec2 q = fract(p);
	float best = 2.0;
	vec2 offset = vec2(0.0);
	float tone = 0.0;
	for (int x = -1; x <= 1; x++) {
		for (int y = -1; y <= 1; y++) {
			vec2 d = vec2(float(x),float(y));
			vec2 r = seed2(tile + d);
			vec2 v = q - d - 0.16 - 0.68 * r;
			float l = dot(v, v);
			if (l < best) {
				best = l;
				tone = r.x;
				offset = v;
			}
		}
	}
	float stone = 1.0 - smoothstep(0.035, 0.20, best);
	float sun = clamp(0.50 + dot(offset,vec2(0.88,-1.42)), 0.0, 1.0);
	return mix(vec3(0.16,0.22,0.20), mix(vec3(0.25,0.42,0.44),vec3(0.86,0.69,0.41),tone)
			* (0.45 + sun), stone);
}
void fragment() {
	float t = TIME * 0.29;
	vec2 p = surface;
	// Surface flow slows against each bank. Split the current at the bridge.
	float bank = smoothstep(1.86,4.16,abs(p.y));
	float wake = (1.0-bank)*smoothstep(0.82,1.87,abs(p.y));
	vec2 flow = p - vec2(t*1.64, 0.0);
	flow.y += wake*0.18*sin(p.x*2.0 - 2.6*t + abs(p.y));
	float swell = wash(flow * vec2(1.1,2.4));
	float crest = wash(flow * vec2(2.8,5.5) + vec2(swell,t * 0.42));
	float wave = (swell - 0.5) + 0.56 * (crest - 0.5);
	vec2 bent = p + vec2(wave,crest-0.5) * 0.132;
	float edge = canal ? abs(fract((p.y + 4.55) / 9.1 + 0.5) - 0.5) * 11.1 : abs(p.y) * 0.24;
	float shallow = smoothstep(0.20,1.04,edge + wave * 0.23);
	vec3 pebbles = gravel(bent * vec2(3.7,4.7));
	float lens = abs(sin(bent.x*4.5 + bent.y*1.8 - t*2.1 + swell*5.2) + 0.73*sin(bent.y*8.0 + crest*4.0));
	pebbles += vec3(0.24,0.24,0.14) * (1.0-smoothstep(0.0,0.17,lens));
	vec3 water = mix(vec3(0.022,0.21,0.27),vec3(0.10,0.53,0.49),shallow + wave*0.28);
	float shade = canal ? 1.0 : mix(0.54,1.0,smoothstep(1.1,3.35,abs(p.x-0.84+wave*0.3)));
	vec3 bottom = mix(water,pebbles * (canal ? vec3(1.12,0.96,0.65) : vec3(0.63,0.94,0.86)),
			(canal ? 0.46 : 0.19) + shallow * 0.25);
	float eddy = wash((p-vec2(0.58*t,-0.13*t))*vec2(1.2,4.2));
	float seam = sin(p.y*16.0 + wave*3.3 + 3.8*eddy + 0.85*p.x-1.7*t);
	float breakup = wash(flow*vec2(1.68,7.8));
	float lace = smoothstep(0.52,0.88,breakup)*(0.18+0.82*smoothstep(0.56,0.98,seam));
	float footprint = length(fwidth(p));
	bottom = mix(bottom,vec3(0.73,0.98,0.91),lace*(0.26+0.51*bank+0.22*wake)*(1.0-smoothstep(0.022,0.095,footprint)));
	bottom += vec3(0.015,0.077,0.069)*(eddy-0.43);
	float fresnel = pow(1.0-clamp(dot(NORMAL,VIEW),0.0,1.0),3.0);
	float cloud = wash(p*0.48 + vec2(wave,0.4*wave));
	vec3 sky = mix(vec3(0.17,0.49,0.78),vec3(1.0,0.87,0.77),smoothstep(0.45,0.94,cloud));
	float glint = smoothstep(0.51,0.74,wave + 0.10*cloud) * (0.48 + 0.52*sin(bent.y*26.0+t));
	ALBEDO = shade * (mix(bottom,sky,0.12 + fresnel*0.48 + 0.24*wave) +
			glint * (canal ? vec3(1.35,0.97,0.53) : vec3(0.78,0.95,1.0)));
}
