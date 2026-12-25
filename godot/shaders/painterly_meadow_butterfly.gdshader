shader_type spatial;
// Painterly shader pipeline adapted from Small Magic v2.2.1 (MIT, Copyright (c) 2026 Patch) for Skyvale.
render_mode cull_disabled, ambient_light_disabled;
#include "res://shaders/painterly_air.gdshaderinc"

// butterflies.ts wing profiles and sRGB swatches converted to linear values.
const vec3 uWing[6] = vec3[6](vec3(0.863157,0.323143,0.013702),
    vec3(1.000000,0.887923,0.693872),
    vec3(0.135633,0.332452,0.590619),
    vec3(0.502886,0.054480,0.230740),
    vec3(0.029557,0.029557,0.057805),
    vec3(0.086500,0.467784,0.327778));
const vec3 uMark[6] = vec3[6](vec3(1.000000,0.775822,0.254152),
    vec3(0.610496,0.391572,0.590619),
    vec3(0.473531,0.799103,0.863157),
    vec3(1.000000,0.520996,0.323143),
    vec3(1.000000,0.904661,0.672443),
    vec3(0.391572,0.854993,0.644480));
varying vec2 vWing;
varying vec3 vWorld;
varying flat float vKind;
varying flat float vLight;

void vertex() {
	vWing = VERTEX.xy;
	vKind = INSTANCE_CUSTOM.x;
	vLight = INSTANCE_CUSTOM.w;
	float fold = INSTANCE_CUSTOM.y;
	float bank = INSTANCE_CUSTOM.z;
	// Local X is span. Follow the actual path tangent and bank even when the camera orbits.
	fold += sign(vWing.x)*0.08*bank+vWing.y*0.063;
	vec3 wing = vec3(vWing.x*cos(fold), abs(vWing.x)*sin(fold),vWing.y*0.82);
	float depth = max(0.0, -(VIEW_MATRIX * MODEL_MATRIX[3]).z);
	float cap = depth * 0.12 / max(abs(PROJECTION_MATRIX[1][1]), 0.001);
	wing *= min(1.0, cap / max(length(MODEL_MATRIX[0].xyz),0.001)) * smoothstep(0.10,0.52,depth);
	vWorld = (MODEL_MATRIX*vec4(wing,1.0)).xyz;
	VERTEX = wing;
	NORMAL = vec3(-sign(vWing.x)*sin(fold),cos(fold),0.0);
	vLight *= 0.93+0.21*cos(fold);
}

void fragment() {
	vec2 p = vec2(abs(vWing.x), vWing.y);
	float angle = atan(p.y, max(0.001, p.x)), radius = length(p);
	float upper = 0.99 * pow(max(cos(angle - 0.56), 0.0), 3.8);
	float lower = 0.74 * pow(max(cos(angle + 0.78), 0.0), 3.2);
	float edge = max(upper, lower) - radius;
	float body = (1.0 - length(p / vec2(0.075, 0.52))) * 0.075;
	float silhouette = max(edge, body);
	float aa = max(fwidth(silhouette), 0.001);
	float alpha = smoothstep(-aa, aa, silhouette);
	if (alpha < 0.42) discard;
	vec3 ink = vec3(0.026, 0.018, 0.044);
	vec3 color = uWing[int(vKind)];
	float stripe = sin(angle * (7.0 + vKind) + radius * 2.5);
	float markings = smoothstep(0.38, 0.62, radius) * smoothstep(0.60, 0.85, stripe);
	color = mix(color, uMark[int(vKind)], markings);
	float vein = (1.0 - smoothstep(0.035, 0.13 + fwidth(stripe), abs(stripe))) * smoothstep(0.12, 0.34, radius);
	color = mix(ink, color, smoothstep(0.035, 0.085 + aa, edge) * (1.0 - 0.65 * vein));
	float ring = 1.0-smoothstep(0.010,0.026+aa,abs(edge-0.067));
	float dots = smoothstep(0.68,0.98,sin(29.0*angle+vKind))*ring;
	color = mix(color,vec3(1.0,0.90,0.64),dots*(1.0-smoothstep(0.041,0.146,aa)));
	color = mix(color, ink, smoothstep(-aa, aa, body));
	ALBEDO = color * vLight;
	EMISSION = lit(ALBEDO, 0.0, 1.0);
	FOG = air_fog(vWorld, CAMERA_POSITION_WORLD);
}

void light() {
	if (LIGHT_IS_DIRECTIONAL) {
		DIFFUSE_LIGHT += ALBEDO * cloudSun() * ATTENUATION;
	}
}
