class_name PainterlyHandheld
extends RefCounted
## 1:1 port of `src/world/render/painterly/handheld.ts` (53 lines).
##
## Decide once, before allocating any attachments, and keep the same configuration
## across browser bar changes, orientation changes, portals and camera motion.
##
## The Three.js module also repacks the sun shadow map into an RG8 + DEPTH16 pair
## and installs a native-resolution contour resolve for dense touch displays. Godot
## already owns both concerns through `DirectionalLight3D.shadow_*` and
## `PainterlyTonePost`, so this module supplies the *policy* (which tier, which
## budget) and the resolve kernel constants, not a second implementation.
##
## Source lines: handheldSurface (ts:5-13), prepareHandheldShadow (ts:19-31),
## edgeResolve (ts:36-52).

## Smallest screen dimension (px) at which the handheld tier still applies.
const HANDHELD_MAX_SHORT_EDGE := 1024
## Sun shadow map resolution kept on the handheld tier (ts:17-18). Every texel,
## caster and PCF tap is preserved; only the storage format is packed.
const SHADOW_MAP_SIZE := 4096
## Depth precision achieved by the RG pair: 320 / 65536 m ≈ 4.9 mm, well below
## both the normal bias and a texel's 41 mm footprint.
const RG_DEPTH_REACH_M := 320.0
const RG_DEPTH_STEPS := 65536

## Contour resolve (ts:37-51). Only isolated stair steps along a silhouette are
## softened; flat areas, gradients and two-sided fine lines are left alone.
const LUMA := Vector3(0.26, 0.61, 0.13)
const EDGE_BASE_THRESHOLD := 0.023
const EDGE_LUMA_GAIN := 0.13
const EDGE_BLEND := 0.245
const EDGE_RAMP_LOW := 1.0
const EDGE_RAMP_HIGH := 2.2


## ts:5-13 `handheldSurface`. Godot has no UA sniffing; the equivalent question is
## "is this a dense touch display", answered from the viewport and the input
## devices actually present.
static func is_handheld_surface(
	min_screen_edge: int = 0, coarse_pointer: bool = false, touch_points: int = 0
) -> bool:
	var edge := min_screen_edge
	if edge <= 0:
		edge = mini(DisplayServer.screen_get_size().x, DisplayServer.screen_get_size().y)
		if edge <= 0:
			edge = mini(
				DisplayServer.window_get_size().x, DisplayServer.window_get_size().y
			)
	if touch_points <= 0:
		touch_points = Input.get_connected_joypads().size()
	return (coarse_pointer or touch_points > 0) and edge > 0 and edge <= HANDHELD_MAX_SHORT_EDGE


## Shadow budget the handheld tier commits to. Godot already stores a packed
## depth shadow map on Mobile, so the policy only pins the opacity that keeps the
## 41 mm texel footprint from reading as a hard black ring; the contact shadow is
## always `painterly_contact_shadow`, never a hard-edged disc.
static func apply_shadow_policy(light: DirectionalLight3D, handheld: bool) -> void:
	if light == null:
		return
	light.shadow_opacity = 0.72 if handheld else 0.62


## ts:36-52 `resolveContour`, evaluated on the CPU for QA captures and for the
## unit tests. `centre` plus the four 1-tap neighbours in linear HDR.
static func resolve_contour(centre: Color, up: Color, down: Color, right: Color, left: Color) -> Color:
	var y := brightness(centre)
	var nb := [brightness(up), brightness(down), brightness(right), brightness(left)]
	var delta := [nb[0] - y, nb[1] - y, nb[2] - y, nb[3] - y]
	var threshold := EDGE_BASE_THRESHOLD + y * EDGE_LUMA_GAIN
	var edges := Vector2(absf(delta[0] - delta[2]), absf(delta[1] - delta[3]))
	var energy := minf(edges.x, edges.y)
	if energy <= threshold:
		return centre
	var strongest_h: Color = up if absf(delta[0]) > absf(delta[1]) else down
	var strongest_v: Color = right if absf(delta[2]) > absf(delta[3]) else left
	var adjacent := (strongest_h + strongest_v) * 0.5
	var largest := maxf(edges.x, edges.y)
	var turn := energy / largest if largest > 0.0 else 0.0
	var t := EDGE_BLEND * _smoothstep(
		threshold, threshold * EDGE_RAMP_HIGH, energy) * turn
	return centre.lerp(adjacent, clampf(t, 0.0, 1.0))


static func brightness(c: Color) -> float:
	return c.r * LUMA.x + c.g * LUMA.y + c.b * LUMA.z


## GLSL body of `edgeResolve`, for the tone-post pass.
static func glsl_source() -> String:
	return """
float brightness(vec3 c) { return dot(c,vec3(.26,.61,.13)); }
vec3 resolveContour(vec2 uv,vec3 center) {
  vec3 n=textureLodOffset(tDrawn,uv,0.,ivec2(0, 1)).rgb;
  vec3 s=textureLodOffset(tDrawn,uv,0.,ivec2(0,-1)).rgb;
  vec3 e=textureLodOffset(tDrawn,uv,0.,ivec2(1, 0)).rgb;
  vec3 w=textureLodOffset(tDrawn,uv,0.,ivec2(-1,0)).rgb;
  float y=brightness(center);
  vec4 delta=vec4(brightness(n),brightness(s),brightness(e),brightness(w))-y;
  float threshold=.023+y*.13;
  vec2 edges=abs(delta.xz-delta.yw);
  float energy=min(edges.x,edges.y);
  if(energy<=threshold) return center;
  vec3 adjacent=.5*((abs(delta.x)>abs(delta.y)?n:s)+(abs(delta.z)>abs(delta.w)?e:w));
  float turn=energy/max(edges.x,edges.y);
  return mix(center,adjacent,.245*smoothstep(threshold,threshold*2.2,energy)*turn);
}
"""


static func _smoothstep(e0: float, e1: float, x: float) -> float:
	if e0 == e1:
		return 0.0 if x < e0 else 1.0
	return clampf((x - e0) / (e1 - e0), 0.0, 1.0)