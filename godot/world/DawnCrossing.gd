class_name DawnCrossing
extends RefCounted
## 1:1 port of `src/world/render/dawnCrossing.ts` (332 lines).
##
## 黎明桥 · the basalt vaulted passage that leads into 曙光洞窟. One draw of
## dimensioned masonry: every face carries its own metre axes for the joint
## brush, and the top bevel follows the four actual corners of each stone.
##
## Vertex Attribute Contract — identical to `CutStoneGeometry` so the whole
## crossing shares `painterly_cut_stone.gdshader` (mode "arch"):
##   ARRAY_VERTEX / ARRAY_NORMAL / ARRAY_TEX_UV / ARRAY_COLOR
##   ARRAY_CUSTOM0 (RGBA32F): (face_width_m, face_height_m, stone_seed, 1.0)
##
## Source lines: CrossingStone (ts:66-208), addDawnCrossing (ts:210-296),
## addDawnShelves (ts:299-331).

## Spring line of the three elliptical spans (ts:213).
const SPRING_Y := -2.65
const SPAN_COUNT := 13
const SPAN_CENTRES: Array[float] = [2.0, 10.0, 18.0]
const SPAN_OUTER_HALF := 3.54
const SPAN_INNER_HALF := 3.04
const SPAN_RISE_INNER := 0.52
## Pier stations under the deck (ts:236-240).
const PIER_STATIONS: Array[float] = [-2.0, 6.0, 14.0, 22.0]
## Flagstone courses (ts:245-256).
const FLAG_ROWS := 24
const FLAG_HALF_WIDTH := 5.73
const PARAPET_X := 5.49
## Lamp / brazier stations (ts:277-291).
const BRAZIER_STATIONS: Array[float] = [2.0, 10.0, 18.0]
const BRAZIER_X := 5.68
const PIER_COURSES := 5

## Typed loop tables. Godot infers `Variant` from an untyped array literal, which
## breaks every `:=` downstream, so every repeated sweep list is declared typed.
const _SIDES: Array[float] = [-1.0, 1.0]
const _PIER_Z: Array[float] = [6.0, 14.0]
## Alternate flagstone bond courses (ts:246-247).
const _FLAG_CUTS_ODD: Array[float] = [-5.11, -3.4, -1.72, 0.0, 1.72, 3.4, 5.11]
const _FLAG_CUTS_EVEN: Array[float] = [-5.11, -4.24, -2.54, -0.82, 0.82, 2.54, 4.24, 5.11]
const _FLAG_TINTS: Array[Color] = [
	Color(0.5725, 0.5882, 0.5765), Color(0.5216, 0.5608, 0.5686), Color(0.5765, 0.6000, 0.5804),
]
const _EDGE_TINT := Color(0.4078, 0.4627, 0.5059)

const TINT_KEY := "#b4a282"
const TINT_VOUSSOIR := "#7f8a8c"
const TINT_SPANDREL := "#485766"
const TINT_PIER := "#495363"
const TINT_PIER_CAP := "#76828a"
const TINT_DECK := "#52616a"
const TINT_BED := "#394659"
const TINT_EDGE := "#546270"
const TINT_EDGE_TOP := "#77858a"
const TINT_COPING := "#a0a29a"


## Inner builder mirroring `CrossingStone` (ts:66-208).
class CrossingStone extends RefCounted:
	var _pos := PackedVector3Array()
	var _uv := PackedVector2Array()
	var _cut := PackedFloat32Array()
	var _cols := PackedColorArray()
	var _idx := PackedInt32Array()
	var _color := Color.WHITE
	var _seed := 0.0
	var _floor_fn: Callable

	func _init(floor_fn: Callable) -> void:
		_floor_fn = floor_fn

	func _begin(c: Color) -> void:
		_color = c
		_seed = fmod(_seed + 0.61803398875, 1.0)

	func _face(a: Vector3, b: Vector3, c: Vector3, d: Vector3) -> void:
		var offset := _pos.size()
		var w := (a.distance_to(b) + c.distance_to(d)) * 0.5
		var h := (a.distance_to(d) + b.distance_to(c)) * 0.5
		var corners: Array[Vector3] = [a, b, c, d]
		var coords: Array[Vector2] = [Vector2.ZERO, Vector2(1, 0), Vector2(1, 1), Vector2(0, 1)]
		for i in range(4):
			_pos.append(corners[i])
			_cut.append(w)
			_cut.append(h)
			_cut.append(_seed)
			_cut.append(1.0)
			_cols.append(_color)
			_uv.append(coords[i])
		_idx.append(offset)
		_idx.append(offset + 1)
		_idx.append(offset + 2)
		_idx.append(offset)
		_idx.append(offset + 2)
		_idx.append(offset + 3)

	func _sides(base: Array, top: Array) -> void:
		for i in range(4):
			var j := (i + 1) % 4
			_face(base[i], base[j], top[j], top[i])

	## ts:107-125 `block`. `slope` seats the foot on the deck profile.
	func block(
		x: float, width: float, from: float, to: float,
		bottom: float, top: float, tint: Color, bevel: float = 0.0, slope: bool = true
	) -> void:
		var ring := func(h: float, inset: float) -> Array:
			var l := x - width * 0.5 + inset
			var r := x + width * 0.5 - inset
			var z0 := from + inset
			var z1 := to - inset
			var y0 := h + (_floor_of(z0) if slope else 0.0)
			var y1 := h + (_floor_of(z1) if slope else 0.0)
			return [Vector3(l, y0, z0), Vector3(l, y1, z1), Vector3(r, y1, z1), Vector3(r, y0, z0)]
		_begin(tint)
		var foot: Array = ring.call(bottom, 0.0)
		var rim: Array = ring.call(top - bevel, 0.0)
		var cap: Array = ring.call(top, bevel) if bevel > 0.0 else rim
		_sides(foot, rim)
		if bevel > 0.0:
			_sides(rim, cap)
		_face(cap[0], cap[1], cap[2], cap[3])
		_face(foot[3], foot[2], foot[1], foot[0])

	func _floor_of(z: float) -> float:
		if _floor_fn.is_valid():
			return float(_floor_fn.call(z))
		return 0.0

	## ts:128-136 `vault` — extrudes a masonry section across the barrel width.
	func vault(profile: Array, half_width: float, tint: Color) -> void:
		_begin(tint)
		var left: Array = []
		var right: Array = []
		for sec in profile:
			left.append(Vector3(-half_width, float(sec[0]), float(sec[1])))
			right.append(Vector3(half_width, float(sec[0]), float(sec[1])))
		_face(left[3], left[2], left[1], left[0])
		_face(right[0], right[1], right[2], right[3])
		_sides(left, right)

	func vertex_count() -> int:
		return _pos.size()

	func build() -> ArrayMesh:
		var mesh := ArrayMesh.new()
		if _pos.is_empty():
			return mesh
		var arrays: Array = []
		arrays.resize(Mesh.ARRAY_MAX)
		arrays[Mesh.ARRAY_VERTEX] = _pos
		arrays[Mesh.ARRAY_NORMAL] = _face_normals(_pos, _idx)
		arrays[Mesh.ARRAY_TEX_UV] = _uv
		arrays[Mesh.ARRAY_COLOR] = _cols
		arrays[Mesh.ARRAY_CUSTOM0] = _cut
		arrays[Mesh.ARRAY_INDEX] = _idx
		var flags: int = Mesh.ARRAY_CUSTOM_RGBA_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT
		mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays, [], {}, flags)
		return mesh

	## Godot has no `computeVertexNormals`; accumulate face normals per vertex so
	## the masonry shades smoothly across courses exactly like the source.
	static func _face_normals(verts: PackedVector3Array, indices: PackedInt32Array) -> PackedVector3Array:
		var norms := PackedVector3Array()
		norms.resize(verts.size())
		for i in range(verts.size()):
			norms[i] = Vector3.ZERO
		for i in range(0, indices.size() - 2, 3):
			var a := indices[i]
			var b := indices[i + 1]
			var c := indices[i + 2]
			if a >= verts.size() or b >= verts.size() or c >= verts.size():
				continue
			var n := (verts[b] - verts[a]).cross(verts[c] - verts[a])
			norms[a] += n
			norms[b] += n
			norms[c] += n
		for i in range(verts.size()):
			norms[i] = norms[i].normalized() if norms[i].length_squared() > 1e-10 else Vector3.UP
		return norms


## ts:210-296 `addDawnCrossing`. `floor_fn(z) -> float` is the deck profile.
## Returns `{"mesh": ArrayMesh, "fires": Array[Vector3], "colliders": Array}`.
static func build_crossing(floor_fn: Callable, low_spec: bool = false) -> Dictionary:
	var stone := CrossingStone.new(floor_fn)
	var fires: Array[Vector3] = []

	# Three low elliptical spans. The wedge shoulders also define the bottom of
	# each spandrel, so neither the rise nor the sloping deck leaves a gap.
	for center in SPAN_CENTRES:
		var rise := float(floor_fn.call(center)) - 0.53 - SPRING_Y
		for i in range(SPAN_COUNT):
			var is_key: bool = i == 6
			var section := func(j: int, outer: bool) -> Array:
				var a := (float(j) / float(SPAN_COUNT) - 0.5) * PI
				var rr := rise - (0.0 if outer else SPAN_RISE_INNER)
				return [SPRING_Y + cos(a) * rr, center + sin(a) * (SPAN_OUTER_HALF if outer else SPAN_INNER_HALF)]
			var start: Array = section.call(i, true)
			var end: Array = section.call(i + 1, true)
			stone.vault([section.call(i, false), start, end, section.call(i + 1, false)],
				5.61 if is_key else 5.52,
				Color.html(TINT_KEY) if is_key else Color.html(TINT_VOUSSOIR))
			stone.vault([
				start,
				[float(floor_fn.call(float(start[1]))) - 0.26, float(start[1])],
				[float(floor_fn.call(float(end[1]))) - 0.26, float(end[1])],
				end,
			], 5.35, Color.html(TINT_SPANDREL))

	for z in PIER_STATIONS:
		stone.block(0.0, 11.15, z - 0.81, z + 0.81, -5.8, SPRING_Y - 0.28, Color.html(TINT_PIER), 0.0, false)
		stone.block(0.0, 11.48, z - 0.98, z + 0.98, SPRING_Y - 0.31, SPRING_Y, Color.html(TINT_PIER_CAP), 0.05, false)
		stone.block(0.0, 10.82, z - 0.46, z + 0.46, SPRING_Y, float(floor_fn.call(z)) - 0.17, Color.html(TINT_DECK), 0.0, false)

	# All joints stop at a dark bedding course. No horizontal slab intersects the
	# curved flags, including at the two walkable abutments.
	# Perf: `low_spec` (the world instance always passes it) drops the two purely
	# decorative extras on the flagstone deck — the 21 mm chamfer ring on every inset
	# paving stone and the alternating over-length parapet coping. Both are sub-decimetre
	# relief on a walkway the player crosses at eye height; the stone layout, tint bond
	# and silhouette are untouched. Measured ≈ -15.5k primitives @HIGH.
	var flag_bevel: float = 0.0 if low_spec else 0.021
	var flag_tints: Array = _FLAG_TINTS
	for i in range(FLAG_ROWS):
		var z := float(i) - 2.0
		stone.block(0.0, 11.46, z, z + 1.0, -0.42, -0.019, Color.html(TINT_BED))
		var cuts := _FLAG_CUTS_ODD if i % 2 == 1 else _FLAG_CUTS_EVEN
		for j in range(1, cuts.size()):
			var x: float = (float(cuts[j - 1]) + float(cuts[j])) * 0.5
			var tint: Color = Color.html("#687681") if absf(x) > 4.0 else flag_tints[(j + i) % 3]
			stone.block(x, cuts[j] - cuts[j - 1] - 0.012, z + 0.007, z + 0.993, -0.18, 0.012, tint, flag_bevel)
		for side in _SIDES:
			stone.block(side * PARAPET_X, 0.6, z, z + 1.0, -0.16, 0.22, Color.html(TINT_EDGE), 0.025)
			stone.block(side * PARAPET_X, 0.48, z + 0.004, z + 0.996, 0.2, 0.77, Color.html(TINT_EDGE_TOP), 0.016)
			if i % 2 == 0 and not low_spec:
				stone.block(side * PARAPET_X, 0.65, z + 0.01, z + 1.99, 0.74, 0.95, Color.html(TINT_COPING), 0.042)

	# Stepped foot, shaft, dark neck and cap over the piers.
	for z in _PIER_Z:
		for s in [-1.0, 1.0]:
			for course in range(PIER_COURSES):
				var span := 1.1 if course == 4 else 1.0
				var top := -3.66 + float(course + 1) * 0.46
				stone.block(s * 5.59, 0.92 * span, z - 0.83 * span, z + 0.83 * span, top - 0.46, top,
					Color.html("#a39173") if course == 4 else Color.html("#667988"), 0.026, false)
				stone.block(s * 6.11, 0.42 * span, z - 0.46 * span, z + 0.46 * span, top - 0.46, top,
					Color.html("#667988"), 0.03, false)

	# Lamp posts: stepped foot, shaft, dark neck, cap, rolled-lip bronze bowl.
	for z in BRAZIER_STATIONS:
		for side in _SIDES:
			var x := side * BRAZIER_X
			var y := float(floor_fn.call(z))
			stone.block(x, 1.06, z - 0.60, z + 0.60, y - 0.2, y + 0.35, Color.html("#445364"), 0.045, false)
			stone.block(x, 0.87, z - 0.46, z + 0.46, y + 0.32, y + 1.53, Color.html("#79838a"), 0.035, false)
			stone.block(x, 0.94, z - 0.49, z + 0.49, y + 1.5, y + 1.65, Color.html("#465263"), 0.0, false)
			stone.block(x, 1.07, z - 0.55, z + 0.55, y + 1.64, y + 1.88, Color.html("#a1a49a"), 0.055, false)
			fires.append(Vector3(x, y + 2.14, z))

	return {"mesh": stone.build(), "fires": fires, "vertices": stone.vertex_count()}


## ts:299-331 `addDawnShelves`. Continuous fault beds exposed between the
## columnar basalt buttresses. Low faces stay behind the walkable floor; only the
## high ledges overhang.
static func build_shelves(low_spec: bool = false) -> ArrayMesh:
	var divisions := 26 if low_spec else 44
	var beds: Array[float] = [-5.0, 3.8, 7.2, 9.4, 14.8, 16.3, 22.2, 27.4, 35.0]
	var section := func(i: int) -> Array:
		var a := PI * (float(i) / float(divisions) - 0.07)
		var x := cos(a)
		var zz := -sin(a)
		var wall_x := signf(x) * pow(absf(x), 0.32)
		var wall_z := -pow(absf(zz), 0.3) if zz < 0.0 else zz
		var dip := 1.25 * sin(2.0 * a + 0.7) + 0.27 * cos(8.0 * a)
		var fault := 0.8 * sin(17.0 * a) + 0.46 * cos(39.0 * a)
		var outline: Array = []
		for layer in range(beds.size()):
			var y := beds[layer] + dip + 0.17 * sin(float(i) + float(layer))
			var retreat := 2.68 if layer < 2 else 0.0
			var setback := retreat + fault + 0.86 * sin(float(layer) * 2.3 + float(i) * 0.62)
			var ledge := 0.65 + 0.65 * cos(float(layer) * 1.6 + float(i) * 0.4)
			var pt := func(dy: float, recess: float) -> Vector3:
				return Vector3(
					wall_x * (24.0 + setback + recess),
					y + dy,
					-18.0 + wall_z * (46.0 + setback + recess)
				)
			outline.append(pt.call(-0.38, 0.34))
			outline.append(pt.call(-0.14, -ledge))
			outline.append(pt.call(0.08, -ledge))
			outline.append(pt.call(0.24, 0.74))
		return outline

	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var left: Array = section.call(0)
	for i in range(1, divisions + 1):
		var right: Array = section.call(i)
		for j in range(1, left.size()):
			for v in [left[j - 1], left[j], right[j], left[j - 1], right[j], right[j - 1]]:
				st.add_vertex(v)
		left = right
	st.generate_normals()
	return st.commit()


## Places the crossing passage into the world with Jolt colliders under the deck
## and along both parapets. `floor_fn` maps local z to the deck height.
static func build_node(
	parent: Node3D, origin: Vector3, floor_fn: Callable, material: Material, low_spec: bool = false,
	include_cavern_wall: bool = true
) -> Node3D:
	var root := Node3D.new()
	root.name = "DawnCrossing"
	parent.add_child(root)

	var built := build_crossing(floor_fn, low_spec)
	var mi := MeshInstance3D.new()
	mi.name = "DawnVaultsAndFlagstones"
	mi.mesh = built["mesh"]
	if material != null:
		mi.material_override = material
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
	mi.position = origin
	root.add_child(mi)

	# The 35 m set wall is one-sided and only encloses the cavern.
	# Outdoors the terrain already encloses the deck and parapets.
	if include_cavern_wall:
		var shelves := MeshInstance3D.new()
		shelves.name = "DawnBeddedWall"
		shelves.mesh = build_shelves(low_spec)
		shelves.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		shelves.position = origin
		root.add_child(shelves)

	var body := StaticBody3D.new()
	body.name = "DawnCrossingColliders"
	body.collision_layer = 1
	body.collision_mask = 0
	root.add_child(body)
	for i in range(FLAG_ROWS):
		var z := float(i) - 2.0 + 0.5
		var col := CollisionShape3D.new()
		var sb := BoxShape3D.new()
		sb.size = Vector3(11.4, 0.5, 1.0)
		col.shape = sb
		col.position = origin + Vector3(0.0, float(floor_fn.call(z)) - 0.25, z)
		body.add_child(col)
	for side in _SIDES:
		var rail := CollisionShape3D.new()
		var rb := BoxShape3D.new()
		rb.size = Vector3(0.62, 1.05, float(FLAG_ROWS))
		rail.shape = rb
		rail.position = origin + Vector3(side * PARAPET_X, float(floor_fn.call(9.0)) + 0.5, 9.0)
		body.add_child(rail)
	return root