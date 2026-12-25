shader_type spatial;
render_mode specular_disabled;
#include "res://shaders/landscape_noise.gdshaderinc"

varying vec3 block;
varying vec4 paint;
varying vec3 world_pos;

void vertex(){
	block = VERTEX;
	world_pos = (MODEL_MATRIX * vec4(VERTEX,1.0)).xyz;
	paint = INSTANCE_CUSTOM;
}

void fragment() {
	vec2 p = vec2(world_pos.x * 0.81 + world_pos.z * 0.57,world_pos.y - 0.13*world_pos.z);
	float grain = wash(p*vec2(4.5,6.0)) + 0.52*wash(p*13.0);
	vec3 d = abs(block);
	float bevel = max(min(d.x,d.y),max(min(d.y,d.z),min(d.x,d.z)));
	float gold = smoothstep(0.456,0.5,bevel);
	float face = 0.86 + block.y * 0.18 + (grain-0.6)*0.21;
	ALBEDO = paint.rgb * face + vec3(0.044,0.028,0.013) * gold;
	EMISSION = paint.rgb * (paint.a * 1.45 + 0.17);
	ROUGHNESS = 0.86;
}
