shader_type spatial;
render_mode unshaded, depth_draw_never;

uniform vec3 tint : source_color;
uniform float opacity = 0.86;
varying vec2 point;
void vertex() {
	point = VERTEX.xz;
}
void fragment() {
	float phase = atan(point.y,point.x)*3.0 - TIME*1.32;
	float stream = 0.5 + 0.5*cos(phase + 0.37*sin(phase*3.0));
	float rim = pow(1.0-abs(dot(normalize(NORMAL),VIEW)),1.65);
	ALBEDO = mix(tint*0.67,vec3(0.75,0.95,1.0),stream*0.30 + rim*0.44);
	ALPHA = opacity * (0.52 + 0.47*stream) * (1.0-0.59*rim);
}
