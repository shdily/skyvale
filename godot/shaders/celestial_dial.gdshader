shader_type spatial;
render_mode unshaded;

// The four inlaid disks share a single merged deck, on 4 m centers.
varying vec2 face;
void vertex() {
	face = VERTEX.xz;
}
void fragment() {
	vec2 p = vec2(face.x, mod(face.y + 18.2, 4.0) - 2.0);
	float r = length(p);
	float a = atan(p.y, p.x);
	float flow = 0.5+0.5*sin(a*3.0 - TIME*1.7);
	vec3 jade = mix(vec3(0.024,0.085,0.23), vec3(0.062,0.39,0.48), r*0.62);
	float fine = 1.0 - smoothstep(0.01,0.053,abs(r-1.26));
	float points = pow(abs(cos(a*2.0)),7.0);
	float star = 1.0 - smoothstep(0.0,0.065,r-0.14-0.78*points);
	ALBEDO = jade + vec3(0.32,0.59,0.63) * fine * (0.36 + flow*0.64) + vec3(0.72,0.54,0.28)*star;
}
