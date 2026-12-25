shader_type spatial;
render_mode unshaded;
#include "res://shaders/landscape_noise.gdshaderinc"

uniform vec3 mineral : source_color = vec3(0.20,0.27,0.49);
uniform bool quartz = false;
varying vec3 local_point;
varying vec3 facet;
void vertex() {
	local_point = VERTEX;
	facet = normalize(MODEL_NORMAL_MATRIX * NORMAL);
}
void fragment() {
	float sheen = pow(1.0-abs(dot(normalize(NORMAL),VIEW)), 2.25);
	float sky = clamp(dot(facet,vec3(-0.32,0.82,0.38))*0.60+0.39,0.0,1.0);
	float vein = wash(local_point.xz*4.0 + local_point.y*vec2(2.6,3.2));
	vec3 blue = vec3(0.135,0.43,0.78);
	vec3 body = mineral * (0.28 + sky*sky*0.84 + 0.19*vein);
	body += blue * (0.12 + sky*0.35) * sheen;
	if (quartz) {
		body += vec3(0.05,0.19,0.26) * smoothstep(0.05,1.6,local_point.y);
		body += vec3(0.27,0.54,0.68) * (0.6 * sheen + 0.40*pow(sky,6.0));
	}
	ALBEDO = body;
}
