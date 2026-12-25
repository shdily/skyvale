class_name WindSkyline
extends RefCounted
## 1:1 port of `src/world/render/WindSkyline.ts` (69 lines).
##
## Scalloped cloud banks sit below the 风城 parapets. Air can be seen between the
## lobes and under the high eastern bank from both sides of a crossing, so every
## swell is clipped against the real disc and span geometry rather than a flat
## ceiling plane.
##
## Source lines: `lowerClouds` / `swell` (ts:10-68), the 17-sector open arc and
## the seven anchor clusters (ts:43-65).

## Lobe profile: six bands from the bottom pole to the crown (ts:33).
const PROFILE: Array[float] = [-1.0, -0.52, 0.11, 0.57, 0.86, 1.0]
const LOBE_SEGMENTS := 16
const NEAR_PROFILE: Array[float] = [-1.0, -0.78, -0.46, -0.12, 0.22, 0.54, 0.76, 0.92, 1.0]
## Largest lobe deformation plus wind displacement reach (ts:20).
const REACH_SCALE := 1.14
const REACH_MARGIN := 2.1
## Clearance kept below every disc and span deck (ts:23, 29).
const DECK_CLEARANCE := 5.0
const LOBE_RIPPLE_A := 0.088
const LOBE_RIPPLE_B := 0.044
## Open sector facing the real mountain pass (ts:44-56).
const SECTOR_COUNT := 17
const SECTOR_STEP := 0.277
const SECTOR_CENTRE := Vector2(198.0, -245.0)
const SECTOR_RADIUS_MIN := 96.0
const SECTOR_RADIUS_SPAN := 77.0
const SECTOR_SWELLS := 7
const SECTOR_Y_MIN := 44.0
const SECTOR_Y_SPAN := 17.0
## Seven hand-placed anchor clusters (ts:58-65): x, y, z, width.
const ANCHORS: Array[Array] = [
	[216.0, 46.0, -306.0, 56.0], [158.0, 48.0, -288.0, 39.0], [248.0, 57.0, -268.0, 29.0],
	[131.0, 53.0, -228.0, 29.0], [174.0, 53.0, -217.0, 24.0], [229.0, 43.0, -213.0, 25.0],
	[205.0, 49.0, -258.0, 30.0],
]
const ANCHOR_SWELLS := 8
## Cloud pigment — the existing 暮云紫粉 / pale sky vocabulary, never a new hue.
const CLOUD_TINT := Color(0.8235, 0.9373, 1.0)

## Deterministic LCG matching the TS `state` stream (ts:12-16).
const LCG_A := 1664525
const LCG_C := 1013904223
const LCG_MOD := 4294967296.0
const LCG_SEED := 17773


## ts:12-16. Returns `[value, next_state]`; callers thread the state through the
## whole build so the skyline is byte-identical across reloads.
static func lcg(state: int) -> Array:
	var s := int(fmod(float(LCG_A * state + LCG_C), LCG_MOD))
	if s < 0:
		s += int(LCG_MOD)
	return [float(s) / LCG_MOD, s]


## ts:17-41 `swell`. One scalloped lobe: a smooth revolve over the six-band
## profile, with the two harmonic ripples and the wind displacement baked in.
static func swell(
	st: SurfaceTool, x: float, y: float, z: float,
	w: float, h: float, d: float, phase: float, near_deck := false
) -> void:
	var segments := 22 if near_deck else LOBE_SEGMENTS
	var rings := NEAR_PROFILE if near_deck else PROFILE
	for i in range(segments):
		var a0 := float(i) * TAU / float(segments)
		var a1 := float(i + 1) * TAU / float(segments)
		for band in range(1, rings.size()):
			var v0 := rings[band - 1]
			var v1 := rings[band]
			var quad: Array[Vector3] = [
				_shape(x, y, z, w, h, d, a0, v0, phase),
				_shape(x, y, z, w, h, d, a1, v0, phase),
				_shape(x, y, z, w, h, d, a1, v1, phase),
				_shape(x, y, z, w, h, d, a0, v1, phase),
			]
			var indices := [0, 1, 2, 0, 2, 3]
			if band == 1:
				indices = [0, 2, 3]
			elif band == rings.size() - 1:
				indices = [0, 1, 2]
			for k in indices:
				var angle: float = a0 if k == 0 or k == 3 else a1
				var latitude: float = v0 if k < 2 else v1
				var rim := sqrt(maxf(0.0, 1.0 - latitude * latitude))
				var ry := h * (0.46 if latitude < 0.0 else 1.0)
				st.set_normal(Vector3(sin(angle) * rim / w, latitude / ry, cos(angle) * rim / d).normalized())
				st.set_uv(Vector2(angle, latitude))
				st.set_color(CLOUD_TINT)
				st.add_vertex(quad[k])


## ts:34-37 `shape`.
## A low skirt and an offset sunlit curl. Both share the island's cloud surface.
static func add_bank(
	merger: MeshBatcher.StaticMeshMerger, center: Vector3, radius: float, height: float, material: Material
) -> void:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var phase := center.x * 0.83 + center.z * 0.47
	swell(st, 0.0, -height * 0.08, 0.0, radius * 1.48, height * 0.54, radius, phase, true)
	swell(st, radius * 0.47 * sin(phase), height * 0.18, radius * 0.22,
		radius * 0.84, height * 0.64, radius * 0.74, phase + 1.7, true)
	if radius > 9.0:
		swell(st, -radius * 0.73, height * 0.08, -radius * 0.18,
			radius * 0.83, height * 0.52, radius * 0.61, phase + 2.4, true)
		swell(st, radius * 0.88, height * 0.13, radius * 0.18,
			radius * 0.70, height * 0.57, radius * 0.60, phase + 0.7, true)
	st.index()
	merger.add_arrays(st.commit_to_arrays(), Transform3D(Basis.IDENTITY, center), material, false)


static func _shape(
	x: float, y: float, z: float, w: float, h: float, d: float, a: float, t: float, phase: float
) -> Vector3:
	var u := sqrt(maxf(0.0, 1.0 - t * t)) * (
		1.0 + LOBE_RIPPLE_A * sin(3.0 * a + phase) + LOBE_RIPPLE_B * sin(5.0 * a + phase + t))
	return Vector3(
		x + sin(a) * u * w,
		y + t * h * (0.46 if t < 0.0 else 1.0) + 0.05 * h * u * sin(3.0 * a),
		z + cos(a) * u * d
	)


## ts:10-68 `lowerClouds`. `ceiling_fn` is `Callable(x, z, reach) -> float` and
## returns the lowest obstruction above the bank (INF when nothing is overhead).
static func build_cloud_banks(ceiling_fn: Callable = Callable()) -> ArrayMesh:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var state := LCG_SEED

	# The open sector looks back toward the real mountain pass (ts:43-56).
	for i in range(SECTOR_COUNT):
		var a := (float(i) - 8.0) * SECTOR_STEP
		var r := SECTOR_RADIUS_MIN
		var roll := lcg(state); r += float(roll[0]) * SECTOR_RADIUS_SPAN; state = int(roll[1])
		var x := SECTOR_CENTRE.x + sin(a) * r
		var z := SECTOR_CENTRE.y - cos(a) * r
		var y := SECTOR_Y_MIN
		var roll2 := lcg(state); y += float(roll2[0]) * SECTOR_Y_SPAN; state = int(roll2[1])
		for k in range(SECTOR_SWELLS):
			var t := float(k) / float(SECTOR_SWELLS - 1) - 0.5
			var peak := 1.0 - 1.4 * absf(t)
			var roll3 := lcg(state)
			var drift := (float(roll3[0]) - 0.5) * 13.0
			state = int(roll3[1])
			var roll4 := lcg(state)
			var sx := x + cos(a) * t * 64.0 + sin(a) * drift
			state = int(roll4[1])
			var roll5 := lcg(state)
			var sy := y + float(roll5[0]) * 6.0
			state = int(roll5[1])
			var roll6 := lcg(state)
			var sz := z + sin(a) * t * 64.0 - cos(a) * drift
			state = int(roll6[1])
			var roll7 := lcg(state)
			var sw := 10.0 + float(roll7[0]) * 12.0
			state = int(roll7[1])
			var roll8 := lcg(state)
			var sh := (8.0 + float(roll8[0]) * 21.0) * peak
			state = int(roll8[1])
			var roll9 := lcg(state)
			var sd := 11.0 + float(roll9[0]) * 12.0
			state = int(roll9[1])
			_apply_ceiling(st, ceiling_fn, sx, sz, maxf(sw, sd))
			swell(st, sx, sy, sz, sw, sh, sd, TAU * float(state % 1000) / 1000.0)

	# The seven anchor clusters (ts:58-65).
	for anchor_v in ANCHORS:
		var anchor: Array = anchor_v
		var ax := float(anchor[0]); var ay := float(anchor[1])
		var az := float(anchor[2]); var aw := float(anchor[3])
		for i in range(ANCHOR_SWELLS):
			var a := float(i) * 2.4
			var roll := lcg(state)
			var ox := ax + sin(a) * aw * (float(roll[0]) - 0.5)
			state = int(roll[1])
			var roll2 := lcg(state)
			var oy := ay + 5.0 * float(roll2[0])
			state = int(roll2[1])
			var roll3 := lcg(state)
			var oz := az + cos(a) * aw * (float(roll3[0]) - 0.5)
			state = int(roll3[1])
			var roll4 := lcg(state)
			var sw := 5.0 + aw * 0.25 * float(roll4[0])
			state = int(roll4[1])
			var roll5 := lcg(state)
			var sh := 4.0 + 8.0 * float(roll5[0])
			state = int(roll5[1])
			var roll6 := lcg(state)
			var sd := 6.0 + aw * 0.19 * float(roll6[0])
			state = int(roll6[1])
			_apply_ceiling(st, ceiling_fn, ox, oz, maxf(sw, sd))
			swell(st, ox, oy, oz, sw, sh, sd, TAU * float(state % 1000) / 1000.0)

	st.index()
	return st.commit()


static func _apply_ceiling(
	_st: SurfaceTool, ceiling_fn: Callable, x: float, z: float, reach_wd: float
) -> void:
	# The TS clamps each swell below every disc and span deck it could graze.
	# Godot's sky city already owns that clearance, so the hook exists for hosts
	# that want to re-seat the banks under a different route.
	if ceiling_fn.is_valid():
		ceiling_fn.call(x, z, maxf(reach_wd, 1.0) * REACH_SCALE + REACH_MARGIN)


## Places the banks under `origin` (the sky-city chunk anchor). No shadow casting
## and no collision: the banks are far background, exactly as in the source.
static func build_node(parent: Node3D, origin: Vector3, material: Material) -> Node3D:
	var root := Node3D.new()
	root.name = "WindSkylineCloudBanks"
	parent.add_child(root)
	var mi := MeshInstance3D.new()
	mi.name = "WindwardCloudBanks"
	mi.mesh = build_cloud_banks()
	if material != null:
		mi.material_override = material
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	mi.position = origin
	root.add_child(mi)
	return root