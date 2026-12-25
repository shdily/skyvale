shader_type spatial;
render_mode unshaded, fog_disabled;
#include "res://shaders/landscape_noise.gdshaderinc"

varying vec2 sea;
void vertex() {
	sea = VERTEX.xz;
}
void fragment() {
	float t = TIME*0.046;
	vec2 p = sea * vec2(0.18,0.115) + vec2(t,0.0);
	float drift = wash(p*0.54);
	float fold = wash(p + drift + vec2(0.0,t));
	float swirl = 0.54*fold + 0.31*wash(p*2.64 + drift) + 0.15*wash(p*7.9 - fold);
	float band = sin(p.x*1.8 + p.y*2.65 + 4.0*swirl + t);
	float ribbon = pow(1.0-abs(band),3.0);
	vec3 color = mix(vec3(0.009,0.013,0.078),vec3(0.107,0.081,0.41),swirl);
	color += mix(vec3(0.17,0.06,0.32),vec3(0.022,0.38,0.45),drift)
			* (ribbon*0.57 + smoothstep(0.39,0.86,swirl));
	vec2 grid = sea*1.55 + vec2(t,-t*0.48);
	vec2 salt = seed2(floor(grid));
	vec2 q = fract(grid) - 0.16 - 0.68*salt;
	float px = clamp(length(fwidth(grid)),0.015,0.32);
	float dust = (1.0 - smoothstep(0.012,0.043 + px,length(q))) * min(1.0,0.065/px);
	color += vec3(0.61,0.93,1.0) * dust * smoothstep(0.44,0.91,salt.x) * (0.73 + 0.27*sin(TIME + salt.y*23.0));
	ALBEDO = color;
}
