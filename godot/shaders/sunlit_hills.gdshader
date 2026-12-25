shader_type spatial;
render_mode unshaded, cull_disabled, fog_disabled;
#include "res://shaders/landscape_noise.gdshaderinc"

varying vec3 ray;
void vertex() {
	ray = VERTEX;
}
void fragment() {
	vec3 dir = normalize(ray);
	vec2 d = dir.xz;
	float h = dir.y;
	float sun = pow(max(0.0,dot(dir,normalize(vec3(0.37,0.31,-1.0)))),22.0);
	vec3 sky = mix(vec3(1.0,0.80,0.52),vec3(0.13,0.56,0.97),smoothstep(0.06,0.48,h));
	vec2 p = d / max(h,0.11) * vec2(1.4,1.9) + vec2(TIME*0.009,0.0);
	float wisps = wash(p) * 0.7 + wash(p*2.8) * 0.23 + wash(p*7.0) * 0.07;
	sky = mix(sky,vec3(1.0,0.95,0.82),smoothstep(0.53,0.82,wisps)*0.83);
	sky += vec3(0.47,0.32,0.15)*sun;
	float ridge = 0.08 + wash(d*7.2)*0.135 + wash(d*22.0)*0.038 + wash(d*58.0)*0.013;
	float foothill = 0.047 + wash(d*11.8+7.8)*0.088 + wash(d*46.0)*0.023;
	sky = mix(sky,vec3(0.32,0.61,0.70) + 0.11*sun,1.0-smoothstep(ridge-0.013,ridge,h));
	sky = mix(sky,vec3(0.18,0.46,0.47) + 0.16*sun,1.0-smoothstep(foothill-0.007,foothill,h));
	ALBEDO = sky;
}
