class_name PainterlyLodgePaint
extends RefCounted
## 1:1 port of `src/world/render/painterly/lodgePaint.ts` (199 lines).
##
## One draw per village-interior batch. The room and the grain live in
## independent local frames: no dynamic point lights, no added render targets and
## no camera-dependent shadow planes. Attenuation is expressed in world metres.
##
## Godot carries the same contract through per-vertex instance attributes on a
## single `painterly_joinery`-family material, so a whole inn interior still costs
## one draw call.
##
## Source lines: SURFACE table (ts:7-8), varyings (ts:9-14), homeLight/homeBand
## kernels (ts:31-38), the room light rig (ts:141-167).

## Surface kinds packed into the flat `vPaint.a` channel (ts:7-8).
const SURFACE := {
	"timber": 0, "board": 1, "wall": 2, "brass": 3, "fabric": 4,
	"stone": 5, "stone_dark": 6, "paper": 7, "clay": 8, "bronze": 9,
	"map": 10, "leaf": 11, "shell": 12, "steel": 13, "opal": 14,
}
const SURFACE_COUNT := 15

## Room light rig, in house-local metres (ts:156-160).
const REAR_LAMP_OFFSET := Vector3(1.92, 1.73, 0.577)
const CEILING_LAMP := Vector3(0.0, 2.89, -0.65)
const THRESHOLD_LAMP_Y := 2.95
const LAMP_TINT := Vector3(1.47, 0.784, 0.342)
const LAMP_WARM_WEIGHT := 1.0
const LAMP_CEILING_WEIGHT := 0.94
const LAMP_THRESHOLD_WEIGHT := 0.52

## Ambient pair mixed by daylight (ts:146).
const NIGHT_AMBIENT := Vector3(0.21, 0.21, 0.34)
const DAY_AMBIENT := Vector3(0.37, 0.43, 0.56)
## Doorway trapezoid and window bounce (ts:150-155).
const DOOR_GAIN := Vector3(0.78, 0.84, 1.03)
const WINDOW_GAIN := Vector3(1.15, 0.73, 0.28)
## Contact bands (ts:161-165).
const SEAL_SHADOW_RADIUS := 0.57
const SEAL_SHADOW_RING := 0.102
const CORNER_FOOT_SHADE := 0.26
const CORNER_TOP_SHADE := 0.21
const BOUNCE_TINT := Vector3(0.21, 0.114, 0.061)


## ts:31-35 `homeLight` — a bounded inverse-square lamp with a wrapped cosine
## lobe. `delta` points from the shaded point to the lamp, in world metres.
static func home_light(delta: Vector3, n: Vector3) -> float:
	var d2 := delta.dot(delta)
	var denom := 1.0 / sqrt(0.012 + d2)
	var a := n.dot(delta) * denom
	return (0.21 + 0.79 * maxf(0.0, a)) / (0.46 + 1.55 * d2)


## ts:36-38 `homeBand` — a soft-edged measurement band that never aliases because
## its width grows with the screen-space derivative.
static func home_band(coordinate: float, width: float, width_px: float) -> float:
	return 1.0 - _smoothstep(width, width + width_px, absf(coordinate))


## Full room-light accumulation for a point (ts:141-165). `edge` is
## (w-|p.x|, d-|p.z|); `face` is the normal rotated back into the room frame;
## `front` = d - p.z; `day` is the 0..1 daylight factor.
static func room_light(
	p: Vector3, face: Vector3, edge: Vector2, d: float, day: float
) -> Vector3:
	var n := face
	var ambient := NIGHT_AMBIENT.lerp(DAY_AMBIENT, clampf(day, 0.0, 1.0))
	var light := ambient * (0.73 + 0.19 * n.y + 0.16 * n.z)

	var sky_mask := 1.0 - _smoothstep(-0.05, 0.22, minf(edge.x, edge.y))
	var front := d - p.z
	var open_door := 1.0 - _smoothstep(0.94, 1.08 + 0.25 * maxf(0.0, front), absf(p.x))
	open_door *= 1.0 - _smoothstep(-0.25, 5.7, front)
	light += DOOR_GAIN * (open_door * (0.46 + 0.45 * day))

	var sill := Vector2(absf(p.x) - (2.86 if d < 3.5 else 1.91), front - 1.35)
	var window := (1.0 - _smoothstep(0.67, 0.82, absf(sill.x) + 0.05 * absf(sill.y))) \
		* (1.0 - _smoothstep(1.07, 1.34, absf(sill.y))) \
		* _smoothstep(0.46, 0.98, n.y)
	window *= 1.0 - 0.85 * maxf(
		home_band(sill.x, 0.031, 0.063), home_band(sill.y, 0.056, 0.067))
	light += WINDOW_GAIN * (window * (0.49 + 0.38 * day))

	var rear := REAR_LAMP_OFFSET + Vector3(0.0, 0.0, -d)
	var warm := home_light(rear - p, face) + home_light(
		Vector3(-rear.x, rear.y, rear.z) - p, face)
	var ceiling := home_light(CEILING_LAMP - p, face)
	var threshold := home_light(Vector3(0.0, THRESHOLD_LAMP_Y, d + 0.54) - p, face)
	light += LAMP_TINT * (warm * LAMP_WARM_WEIGHT
		+ ceiling * LAMP_CEILING_WEIGHT + threshold * LAMP_THRESHOLD_WEIGHT)

	var back := p.z + d
	var seal_shadow := home_band(
		Vector2(p.x, p.y - 1.51).length() - SEAL_SHADOW_RADIUS, SEAL_SHADOW_RING, 0.088
	) * (1.0 if back <= 0.39 else 0.0)
	light *= 1.0 - 0.19 * seal_shadow

	var corner := 1.0 - _smoothstep(0.22, 1.1, minf(edge.x, edge.y))
	var foot := 1.0 - _smoothstep(0.04, 0.68, p.y)
	light *= 1.0 - CORNER_FOOT_SHADE * corner * foot \
		- CORNER_TOP_SHADE * corner * _smoothstep(2.48, 3.28, p.y)
	light += BOUNCE_TINT * (0.56 + maxf(0.0, n.y))

	var outside := maxf(sky_mask, 1.0 if -p.y - 0.14 >= 0.0 else 0.0)
	return light * (1.0 - outside)


## Occlusion term (ts:49-54): wall returns, seams and the counter foot.
static func room_occlusion(p: Vector3, w: float, d: float) -> float:
	var edge := Vector2(w - absf(p.x), d - absf(p.z))
	var foot := 1.0 - _smoothstep(0.04, 0.68, p.y)
	var corner := 1.0 - _smoothstep(0.22, 1.1, minf(edge.x, edge.y))
	var desk := Vector2(
		maxf(0.0, absf(p.x) - 1.37),
		maxf(0.0, absf(p.z - (1.56 - d)) - 0.40)
	).length()
	return 1.0 - foot * maxf(0.38 * corner, 0.54 * (1.0 - _smoothstep(0.0, 0.50, desk)))


## Material for one interior batch. Reuses the joinery "boards" permutation with
## vertex colours, matching the TS `shadowed(painterlyAir())` single-draw budget.
static func create_interior_material() -> ShaderMaterial:
	var mat := PainterlyMaterialFactory.create_joinery_material(
		Color(1.0, 1.0, 1.0), "boards"
	)
	mat.set_shader_parameter("use_vertex_color", true)
	PainterlyAtmosphere.register_shared_material(mat)
	return mat


static func _smoothstep(e0: float, e1: float, x: float) -> float:
	if e0 == e1:
		return 0.0 if x < e0 else 1.0
	return clampf((x - e0) / (e1 - e0), 0.0, 1.0)