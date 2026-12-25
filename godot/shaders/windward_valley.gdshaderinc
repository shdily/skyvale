// Ground, distant trunks and crowns must dissolve together below Windward.
// The deck itself (115 m) and lower cameras use the ordinary air model.
vec4 valley_air(vec3 world, vec3 eye) {
	vec4 aerial = air_fog(world, eye);
	if (eye.y > 80.0) {
		float lift = smoothstep(80.0,112.0,eye.y)
			* (1.0 - smoothstep(88.0,176.0,distance(eye.xz,vec2(120.0,-320.0))));
		float veil = lift * smoothstep(64.0,160.0,distance(eye,world))
			* (0.34 + 0.24 * (1.0-smoothstep(50.0,160.0,world.y)));
		aerial.rgb = mix(aerial.rgb, u_haze_col + vec3(0.04,0.065,0.1), veil);
		aerial.a = mix(aerial.a,1.0,veil);
	}
	return aerial;
}
