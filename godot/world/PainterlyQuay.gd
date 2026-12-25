class_name PainterlyQuay
extends RefCounted
## 1:1 port of `src/world/render/painterly/quay.ts` (37 lines).
##
## 海港栈桥的提灯照明。布局以世界米为单位：成对的木桩承载提灯，
## 每一对在自己与邻居之间一半距离处熄灭。求值时只考虑最近的一对，
## 平面反射绘制时同样如此。
##
## Source lines: QUAY_POSTS (ts:2-4), GATE_LAMP (ts:6), QUAY_LIGHT (ts:10-36).
##
## COORDINATE REBASING (2026-12-23)
## The Three.js quay ran along x∈[-137,-82] at z≈10, but this port's pier was
## re-based onto the breakwater by `_phase5c_quay_lamps`
## (dock (-80,1.5,48.2) -> headland (-92.5,1.85,52.5)). Baking the source
## constants verbatim would therefore contribute *nothing* to the actual pier.
## The layout below keeps every source-relative dimension (stride, span, heights,
## pair falloff, evaluation window shape) and only translates/rotates the whole
## frame onto the Godot pier — behaviour parity over literal coordinates.

## Godot pier reference frame: the dock end and the headland it runs to.
const PIER_DOCK := Vector3(-80.0, 1.50, 48.2)
const PIER_HEADLAND := Vector3(-92.5, 1.85, 52.5)

## Source-frame first piling and axis (quay.ts:2-4), rebased onto the pier.
const POST_FIRST := -82.5
const POST_STRIDE := 5.4
const POST_COUNT := 10
const LAMP_Y := 2.62
const LAMP_SPAN := 1.94
const AXIS_Z := 10.0

## The recessed gate pendant, in source world metres.
const GATE_LAMP := Vector3(-134.65, 4.87, AXIS_Z)

## Warm lamp pigment — strictly the existing painterly amber, never a new hue.
const LAMP_COLOR := Vector3(1.78, 0.64, 0.15)
## Cool gate-spill pigment used by the door, lintel and threshold.
const GATE_COLOR := Vector3(1.78, 0.64, 0.15)

## Evaluation window (ts:12): outside this box the quay contributes nothing.
const X_MIN := -137.0
const X_MAX := -82.0
const Z_HALF_WINDOW := 7.5
const Y_MAX := 8.1
## Gate recess extents.
const GATE_X := -130.0
const GATE_Z_HALF := 3.5


## GLSL body of `quayLight`, emitted with the constants baked in exactly as the
## TS template literal does. Included by the harbor quay shaders.
static func glsl_source() -> String:
	var pair_count: int = int(POST_COUNT / 2)
	var axis := PIER_HEADLAND - PIER_DOCK
	var dir := axis.normalized()
	var across := Vector3(-dir.z, 0.0, dir.x)
	return """
// Rebase a Godot pier position into the Three.js source frame before evaluating,
// mirroring PainterlyQuay.to_source_frame(). Without this the source constants
// (x in [-137,-82], z about 10) describe empty water on the rebased pier.
vec3 quayToSource(vec3 w) {
  vec3 axis = vec3(%.4f, %.4f, %.4f);
  vec3 dir = normalize(axis);
  vec3 across = vec3(-dir.z, 0.0, dir.x);
  vec3 off = w - vec3(%.4f, %.4f, %.4f);
  return vec3(%.1f - dot(off, dir), off.y, dot(off, across) + %.1f);
}

vec3 quayLight(vec3 worldIn, vec3 face) {
  vec3 world = quayToSource(worldIn);
  if (world.x > %.1f || world.x < %.1f || abs(world.z-%.1f) > %.1f
      || world.y > %.1f) return vec3(0.0);
  float spacing = %.4f;
  float index = clamp(floor((%.4f-world.x)/(2.0*spacing)),0.0,%.1f);
  vec3 post = vec3(%.4f-(2.0*index+1.0)*spacing, %.4f, %.1f);
  float sum = 0.0;
  for (int i=0;i<2;i++) {
    vec3 delta = post - world;
    delta.z += i==0 ? -%.4f : %.4f;
    float d = length(delta)/spacing;
    float incidence = max(dot(face,delta)/max(length(delta),0.001),0.0);
    sum += (0.12+0.88*incidence)*(1.0-smoothstep(0.64,1.0,d))/(1.0+7.0*d*d);
  }
  if (world.x < %.1f && abs(world.z-%.1f)<%.1f) {
    vec3 reach = vec3(%.4f,%.4f,%.1f) - world;
    float dist = length(reach);
    float incidence = max(dot(face,reach)/max(.001,dist),0.);
    float aperture = 1.-smoothstep(2.42,3.35,abs(reach.z));
    float range = 1.-smoothstep(3.5,5.65,dist);
    sum += 2.28 * range * aperture * (.15+.85*incidence)/(1.+.41*dist*dist);
  }
  return vec3(%.4f,%.4f,%.4f)*sum;
}
""" % [
		# quayToSource(): pier axis, dock origin, then the source frame anchors.
		dir.x, dir.y, dir.z,
		PIER_DOCK.x, PIER_DOCK.y, PIER_DOCK.z,
		X_MAX, AXIS_Z,
		# Original quayLight body (source constants, unchanged).
		X_MAX, X_MIN, AXIS_Z, Z_HALF_WINDOW, Y_MAX,
		POST_STRIDE, POST_FIRST, float(pair_count - 1),
		POST_FIRST, LAMP_Y, AXIS_Z,
		LAMP_SPAN, LAMP_SPAN,
		GATE_X, AXIS_Z, GATE_Z_HALF,
		GATE_LAMP.x, GATE_LAMP.y, GATE_LAMP.z,
		LAMP_COLOR.x, LAMP_COLOR.y, LAMP_COLOR.z,
	]


static func _smoothstep(e0: float, e1: float, x: float) -> float:
	if e0 == e1:
		return 0.0 if x < e0 else 1.0
	return clampf((x - e0) / (e1 - e0), 0.0, 1.0)


## CPU mirror of `quayLight`. `world` and `face` are Vector3 in world metres.
## Returns the additive lamp radiance (linear, un-clamped) for a shaded surface.
## Maps a Godot pier world position back into the Three.js source frame, so the
## untouched quay.ts evaluation below can run against the rebased pier.
## Returns the source-frame point; `out_ok` is false when the point lies outside
## the pier's evaluation window.
static func to_source_frame(world: Vector3) -> Vector3:
	# Pier axis in the Godot frame.
	var axis := PIER_HEADLAND - PIER_DOCK
	var along := axis.length()
	if along < 0.001:
		return world
	var dir := axis / along
	# Perpendicular horizontal axis (the source frame's +Z equivalent).
	var across := Vector3(-dir.z, 0.0, dir.x)
	var offset := world - PIER_DOCK
	# Source frame: x runs from the gate (-137) to the last post (-82) along the
	# pier, z is the lateral offset from the quay axis, y stays vertical.
	var src_x := X_MAX - offset.dot(dir)
	var src_z := offset.dot(across) + AXIS_Z
	var src_y := world.y
	return Vector3(src_x, src_y, src_z)


static func quay_light(world: Vector3, face: Vector3) -> Vector3:
	var p := to_source_frame(world)
	if p.x > X_MAX or p.x < X_MIN \
			or absf(p.z - AXIS_Z) > Z_HALF_WINDOW or p.y > Y_MAX:
		return Vector3.ZERO
	var spacing := POST_STRIDE
	var pair_count: int = int(POST_COUNT / 2)
	var index: float = clampf(floor((POST_FIRST - p.x) / (2.0 * spacing)), 0.0, float(pair_count - 1))
	var post := Vector3(POST_FIRST - (2.0 * index + 1.0) * spacing, LAMP_Y, AXIS_Z)
	var sum := 0.0
	for i in range(2):
		var delta := post - p
		delta.z += -LAMP_SPAN if i == 0 else LAMP_SPAN
		var dl := delta.length()
		var d := dl / spacing
		var incidence := 0.0
		if dl > 0.001:
			incidence = maxf(0.0, face.dot(delta) / dl)
		sum += (0.12 + 0.88 * incidence) * (1.0 - _smoothstep(0.64, 1.0, d)) / (1.0 + 7.0 * d * d)
	if world.x < GATE_X and absf(world.z - AXIS_Z) < GATE_Z_HALF:
		var reach := GATE_LAMP - world
		var dist := reach.length()
		var incidence := 0.0
		if dist > 0.001:
			incidence = maxf(0.0, face.dot(reach) / dist)
		var aperture := 1.0 - _smoothstep(2.42, 3.35, abs(reach.z))
		var rng := 1.0 - _smoothstep(3.5, 5.65, dist)
		sum += 2.28 * rng * aperture * (0.15 + 0.85 * incidence) / (1.0 + 0.41 * dist * dist)
	return LAMP_COLOR * sum


## World-space positions of every lamp pair centre (for MultiMesh lamp posts and
## the planar-reflection pass, which must evaluate the very closest pair only).
## Maps a point from the Three.js source frame back onto this port's pier.
## Inverse of to_source_frame(); used to report lantern and piling positions in
## the coordinates the player actually sees.
static func from_source_frame(src: Vector3) -> Vector3:
	var axis := PIER_HEADLAND - PIER_DOCK
	var along := axis.length()
	if along < 0.001:
		return src
	var dir := axis / along
	var across := Vector3(-dir.z, 0.0, dir.x)
	# Undo the source-frame x inversion and lateral offset.
	var lateral := src.z - AXIS_Z
	var along_dist := X_MAX - src.x
	return PIER_DOCK + dir * along_dist + across * lateral + Vector3(0.0, src.y, 0.0)


## Lantern positions expressed in this port's pier frame (see from_source_frame).
static func lamp_pairs_world() -> Array[Vector3]:
	var out: Array[Vector3] = []
	for p in lamp_pairs():
		out.append(from_source_frame(p))
	return out


## Piling positions expressed in this port's pier frame.
static func piling_positions_world() -> Array[Vector3]:
	var out: Array[Vector3] = []
	for p in piling_positions():
		out.append(from_source_frame(p))
	return out


static func lamp_pairs() -> Array[Vector3]:
	var out: Array[Vector3] = []
	var pair_count: int = int(POST_COUNT / 2)
	for i in range(pair_count):
		var x := POST_FIRST - (2.0 * float(i) + 1.0) * POST_STRIDE
		out.append(Vector3(x, LAMP_Y, AXIS_Z - LAMP_SPAN))
		out.append(Vector3(x, LAMP_Y, AXIS_Z + LAMP_SPAN))
	return out


## Piling positions along the quay: alternate pairs carry the lanterns.
static func piling_positions() -> Array[Vector3]:
	var out: Array[Vector3] = []
	for i in range(POST_COUNT):
		out.append(Vector3(POST_FIRST - float(i) * POST_STRIDE, 0.0, AXIS_Z))
	return out


static var _glass_by_kind: Dictionary = {}


static func warm_glass(kind: int) -> ShaderMaterial:
	if not _glass_by_kind.has(kind):
		var mat := ShaderMaterial.new()
		mat.shader = preload("res://shaders/painterly_quay_glass.gdshader")
		mat.set_shader_parameter("glass_kind", kind)
		_glass_by_kind[kind] = mat
	return _glass_by_kind[kind]
