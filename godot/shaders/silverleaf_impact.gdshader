shader_type spatial;
render_mode unshaded, blend_mix, depth_draw_never, cull_disabled;
#include "res://shaders/landscape_noise.gdshaderinc"

// Local X runs across the six streams. The water travels toward -Z.
void fragment() {
	vec2 p = (UV-vec2(0.5))*vec2(14.0,11.0);
	vec2 q = p*vec2(0.58,1.0);
	float r = length(q);
	vec2 d = q/max(0.12,r);
	float churn = wash(q*1.9 - d*0.27*sin(r*3.4-1.8*TIME) + vec2(0.0,TIME*0.48));
	float fleck = wash(q*6.4 + vec2(churn,1.3*TIME));
	float breakup = 0.58*churn + 0.42*fleck;
	float crest = sin(11.4*r-6.2*TIME + 2.4*churn);
	float ring = smoothstep(0.61,0.99,crest)*smoothstep(0.31,0.71,breakup);
	float froth = 1.0-smoothstep(0.38,2.47,r+1.20*(breakup-0.5));
	float foam = froth*(0.53+0.47*smoothstep(0.23,0.73,breakup));
	ALBEDO = mix(vec3(0.23,0.71,0.72),vec3(0.98,1.13,1.08),clamp(foam+ring+0.46*fleck,0.0,1.0));
	ALPHA = max(foam,0.64*ring)*(1.0-smoothstep(2.03,3.87,r));
}
