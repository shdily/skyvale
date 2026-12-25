shader_type spatial;
render_mode cull_disabled, specular_disabled;

varying vec3 dye;
varying float opacity;
void vertex() {
	dye = INSTANCE_CUSTOM.rgb;
	opacity = INSTANCE_CUSTOM.a;
	if (opacity > 0.99) {
		float t = TIME * 1.85 + MODEL_MATRIX[3].x * 1.23;
		VERTEX.z += UV.y * (0.19*sin(t+UV.y*4.2) + 0.07*cos(t*1.83+6.0*UV.x));
		VERTEX.x += UV.y*UV.y * (0.14 + 0.09*sin(t));
		VERTEX.y += 0.12 * abs(UV.x - 0.5) * UV.y;
	}
}

void fragment() {
	vec2 q = abs(UV - vec2(0.5,0.38)) * vec2(1.0,2.65);
	float edge = min(0.5 - q.x, min(UV.y,1.0-UV.y)*2.65);
	float trim = 1.0 - smoothstep(0.024,0.05,abs(edge-0.082));
	float crest = 1.0 - smoothstep(0.021,0.042,abs(dot(q,vec2(1.0))-0.30));
	float star = 1.0 - smoothstep(0.38,0.43,sqrt(q.x)+sqrt(q.y));
	ALBEDO = mix(dye * (1.18 - UV.y*0.28), vec3(0.96,0.65,0.27), max(trim,max(crest,star)));
	EMISSION = ALBEDO*0.24;
	ALPHA = 1.0;
	if (opacity < 0.99) {
		ALBEDO = dye;
		EMISSION = vec3(0.0);
		ALPHA = opacity * (1.0-smoothstep(0.12,0.50,length(UV-0.5)));
	}
	ROUGHNESS = 1.0;
}
