class_name AdventureCommons
extends RefCounted
## 1:1 port of `src/world/render/AdventureCommons.ts` (569 lines).
##
## Terrain-seated settlements for 《晴岚物语》: three 营地 per region, each with a
## 育灵屋 / 工坊 / 驿站 lodge cluster, a hand-laid flagstone lane, paired stone
## lanterns, banner poles and wildflower shoots. Every camp is one frustum-cullable
## cluster so a chunk never pays for a settlement it cannot see.
##
## Vertex Attribute Contract:
##   ARRAY_VERTEX / ARRAY_NORMAL / ARRAY_TEX_UV / ARRAY_COLOR
## Vertex colours carry the per-finish shading (`shade_profile`) so dressed edges
## and joints stay legible when small relief is lost to texture filtering.
##
## Source lines: beveledPanel (ts:31-59), gableBacking (ts:61-69), cutTimber
## (ts:71-108), shadeProfile (ts:113-147), the camp loop (ts:437-521).

const RIM_FULL: Array[int] = [0, 1, 2, 3]
const _SIDES: Array[float] = [-1.0, 1.0]
const RIM_OPEN_BASE: Array[int] = [1, 2, 3]
const RIM_SIDE: Array[int] = [1, 3]
const RIM_WEST_EAVE: Array[int] = [3]
const RIM_EAST_EAVE: Array[int] = [1]

## Roof pitch of the lodge gables (ts:296).
const ROOF_PITCH := 0.50
## Lane geometry (ts:465-472).
const LANE_WIDTH := 4.58
const LANE_LENGTH := 30.5
const LANE_ROWS := 17
const LANE_ROW_PITCH := 1.81
## Lantern / banner offsets from the camp centre (ts:497-516).
const LANTERN_OFFSETS: Array[Vector2] = [
	Vector2(4.0, 3.0), Vector2(-4.0, 3.0),
	Vector2(6.9, -15.0), Vector2(-6.9, -15.0),
]
const BANNER_OFFSETS: Array[Vector2] = [Vector2(6.05, 2.0), Vector2(-6.05, 2.0)]
## Wildflower shoots scattered along the lane (ts:518-528).
const SHOOT_COUNT := 30

const TIMBER_TINT := Color(0.5569, 0.3882, 0.2471)
const BOARD_TINT := Color(0.6431, 0.6196, 0.4784)
const STONE_TINT := Color(0.9176, 0.8745, 0.7686)
const STONE_DARK_TINT := Color(0.6706, 0.5804, 0.4824)
const PAVING_TINT := Color(0.8510, 0.8000, 0.6941)
const BRASS_TINT := Color(0.5098, 0.3882, 0.2588)
const PAPER_TINT := Color(0.9647, 0.8118, 0.5843)
const GRASS_TINT := Color(0.2902, 0.4667, 0.3608)
const PETAL_TINT := Color(0.7412, 0.7882, 0.8745)


## ts:31-59 `beveledPanel`. A box whose front face is inset by `bevel`, with the
## optional per-side top heights used by the gable cladding.
static func beveled_panel(
	width: float, height: float, depth: float, bevel: float,
	rim: Array = RIM_FULL, top_heights: Array = []
) -> ArrayMesh:
	var edge := minf(bevel, minf(width * 0.23, height * 0.23))
	var cap_left := height * 0.5
	var cap_right := height * 0.5
	if top_heights.size() >= 2:
		cap_left = float(top_heights[0]) - height * 0.5
		cap_right = float(top_heights[1]) - height * 0.5
	var hw := width * 0.5
	var hh := height * 0.5
	var hd := depth * 0.5
	var pos := PackedVector3Array([
		Vector3(-hw, -hh, -hd), Vector3(hw, -hh, -hd),
		Vector3(hw, cap_right, -hd), Vector3(-hw, cap_left, -hd),
		Vector3(-hw + edge, -hh + edge, hd), Vector3(hw - edge, -hh + edge, hd),
		Vector3(hw - edge, cap_right - edge, hd), Vector3(-hw + edge, cap_left - edge, hd),
	])
	var idx: Array[int] = [4, 5, 6, 4, 6, 7]
	for rim_v in rim:
		var i: int = int(rim_v)
		var nxt: int = (i + 1) % 4
		idx.append(i)
		idx.append(nxt)
		idx.append(nxt + 4)
		idx.append(i)
		idx.append(nxt + 4)
		idx.append(i + 4)

	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for t in range(0, idx.size(), 3):
		var tri: Array[Vector3] = [pos[idx[t]], pos[idx[t + 1]], pos[idx[t + 2]]]
		var n := (tri[1] - tri[0]).cross(tri[2] - tri[0]).normalized()
		for k in range(3):
			st.set_normal(n)
			st.set_uv(Vector2(tri[k].x / width + 0.5, tri[k].y / height + 0.5))
			st.add_vertex(tri[k])
	st.generate_normals()
	return st.commit()


## ts:71-108 `cutTimber` — a hand-hewn round timber with a leaning axis, growth
## rings and a check crack, shaded per ring.
static func cut_timber(radius: float, seed_v: float, detailed: bool) -> ArrayMesh:
	var lean_x := sin(seed_v * 3.9) * radius * 0.29
	var lean_y := cos(seed_v * 2.7) * radius * 0.16
	var positions := PackedVector3Array([Vector3(lean_x, lean_y, 0.013)])
	var colors := PackedColorArray([Color(1.29, 1.10, 0.85)])
	var uvs := PackedVector2Array([Vector2(0.48, 0.56)])
	var idx := PackedInt32Array()
	var segments := 11 if detailed else 6
	var rings: Array[float] = [0.28, 0.42, 0.68, 0.79, 1.0] if detailed else [0.34, 0.57, 0.79, 1.0]
	var shades: Array[float] = [1.30, 0.59, 1.21, 0.73, 1.12] if detailed else [1.30, 0.65, 1.17, 0.84]

	for ring_i in range(rings.size()):
		var base_scale: float = float(rings[ring_i])
		var scale_v := base_scale + (1.0 - base_scale) * 0.12 * sin(seed_v * 1.63 + float(ring_i) * 1.63)
		var shade: float = float(shades[ring_i])
		for i in range(segments):
			var angle := float(i) * TAU / float(segments) + seed_v * 0.67
			var reach := radius * scale_v * (
				0.95 + sin(angle * 3.0 + seed_v) * 0.072 + sin(angle * 5.0 - seed_v) * 0.027)
			var x := cos(angle) * reach + (1.0 - scale_v) * lean_x
			var y := sin(angle) * reach * (0.82 + 0.10 * cos(seed_v)) + (1.0 - scale_v) * lean_y
			var check := pow(maxf(0.0, cos(angle - seed_v * 1.93)), 14.0) * scale_v * 0.34
			positions.append(Vector3(x, y, (0.009 if ring_i % 2 == 0 else 0.001) - check * 0.018))
			colors.append(Color(shade - check, shade * 0.91 - check * 0.85, shade * 0.78 - check * 0.63))
			uvs.append(Vector2(0.48 + x * 0.12, 0.56 + y * 0.12))
			var start := ring_i * segments + 1
			var a := start + i
			var b := start + (i + 1) % segments
			if ring_i == 0:
				for t in [0, a, b]:
					idx.append(t)
			else:
				for t in [a - segments, a, b, a - segments, b, b - segments]:
					idx.append(t)

	var mesh := ArrayMesh.new()
	var arrays: Array = []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = positions
	arrays[Mesh.ARRAY_COLOR] = colors
	arrays[Mesh.ARRAY_TEX_UV] = uvs
	arrays[Mesh.ARRAY_INDEX] = idx
	mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
	return mesh


## ts:113-147 `shadeProfile`. Returns a per-vertex multiplier for one finish.
static func shade_value(finish: String, up: float, vertical: float, corner: float, variation: float) -> float:
	var value := 1.0
	if finish == "timber":
		var heel := lerpf(0.69, 1.0, _smoothstep(vertical, 0.0, 0.23))
		var overhang := 1.0 - _smoothstep(vertical, 0.82, 1.0) * 0.072
		value = heel * overhang * (0.96 + corner * 0.39 + maxf(0.0, up) * 0.13)
	elif finish == "tile":
		value = 0.78 + 0.26 * maxf(0.0, up)
	else:
		var course := lerpf(0.67, 1.0, _smoothstep(vertical, 0.0, 0.78))
		var bevel := _smoothstep(up, 0.02, 0.31) * (1.0 - _smoothstep(up, 0.74, 0.99))
		value = course * (1.0 + bevel * 0.18)
	return value * variation


static func finish_variation(finish: String, x: float, z: float) -> float:
	if finish == "paving" or finish == "tile":
		return 0.89 + 0.10 * sin(x * 8.2 + z * 5.7)
	return 0.95 + 0.052 * sin(x * 13.4 + z * 9.6)


## ts:340-356 `lantern` — dressed stone base, turned post, brass cap and a
## paper shade. One lantern costs five boxes plus a cone.
static func build_lantern(m: MeshBatcher.StaticMeshMerger, x: float, y: float, z: float) -> void:
	m.add_box(Vector3(x, y + 0.10, z), Vector3(0.80, 0.34, 0.79), STONE_DARK_TINT_MAT(), Vector3.ZERO, false)
	m.add_box(Vector3(x, y + 0.34, z), Vector3(0.70, 0.31, 0.68), STONE_TINT_MAT(), Vector3(0.0, 180.0, 0.0), false)
	m.add_box(Vector3(x, y + 1.42, z), Vector3(0.19, 2.70, 0.19), TIMBER_TINT_MAT(), Vector3.ZERO, false)
	m.add_box(Vector3(x, y + 2.69, z), Vector3(0.68, 0.09, 0.66), BRASS_TINT_MAT(), Vector3.ZERO, false)
	m.add_box(Vector3(x, y + 2.90, z), Vector3(0.39, 0.38, 0.39), PAPER_TINT_MAT(), Vector3.ZERO, false)
	m.add_prism(Vector3(x, y + 3.23, z), Vector3(0.50, 0.34, 0.50), BRASS_TINT_MAT(), Vector3(0.0, 45.0, 0.0), false)


## ts:478-495 `banner pole` — stepped stone foot, tall post, brass collar,
## cross-arm and the hanging cloth.
static func build_banner_pole(
	m: MeshBatcher.StaticMeshMerger, x: float, y: float, z: float, side: float, cloth: Material
) -> void:
	m.add_box(Vector3(x, y + 0.17, z), Vector3(1.33, 0.44, 1.29), STONE_DARK_TINT_MAT(), Vector3.ZERO, false)
	m.add_box(Vector3(x, y + 0.42, z), Vector3(1.18, 0.25, 1.16), STONE_TINT_MAT(), Vector3(side * 15.0, 0.0, 0.0), false)
	m.add_box(Vector3(x, y + 0.59, z), Vector3(1.07, 0.16, 1.07), STONE_TINT_MAT(), Vector3.ZERO, false)
	m.add_box(Vector3(x, y + 2.62, z), Vector3(0.40, 4.95, 0.37), TIMBER_TINT_MAT(), Vector3(side * 20.0, 0.0, 0.0), false)
	m.add_box(Vector3(x, y + 3.25, z + 0.161), Vector3(0.29, 0.27, 0.23), TIMBER_TINT_MAT(), Vector3.ZERO, false)
	m.add_box(Vector3(x, y + 5.10, z), Vector3(0.88, 0.16, 0.44), BRASS_TINT_MAT(), Vector3.ZERO, false)
	m.add_box(Vector3(x - side * 0.66, y + 4.06, z), Vector3(0.94, 1.81, 0.08), cloth, Vector3.ZERO, false)
	m.add_box(Vector3(x - side * 0.66, y + 3.20, z), Vector3(0.94, 0.09, 0.12), BRASS_TINT_MAT(), Vector3.ZERO, false)


## ts:455-476 — the camp lane: a terrain-following paving bed plus three staggered
## rows of hand-laid slabs.
static func build_lane(m: MeshBatcher.StaticMeshMerger, x: float, z: float, ground: Callable) -> void:
	var centre_h: float = float(ground.call(x, z))
	m.add_box(Vector3(x, centre_h + 0.007, z), Vector3(LANE_WIDTH, 0.014, LANE_LENGTH),
		PAVING_TINT_MAT(), Vector3.ZERO, false)
	for row in range(-8, 9):
		var left := 1.56 + sin(float(row) * 1.70) * 0.22
		var middle := 1.57 + sin(float(row) * 2.38 + 0.9) * 0.20
		var widths: Array[float] = [left, middle, 4.72 - left - middle]
		var edge := -2.36 + sin(float(row) * 2.09) * 0.09
		for col in range(3):
			var width: float = float(widths[col])
			var tx := x + edge + width * 0.5
			var tz := z + float(row) * LANE_ROW_PITCH
			var seed_v := float(row) * 19.31 + float(col) * 7.56 + x * 0.71
			var yaw := 0.0 if (row + col) % 2 == 0 else 180.0
			var thickness := 0.125 + (sin(seed_v * 1.89) + 1.0) * 0.017
			m.add_box(Vector3(tx, float(ground.call(tx, tz)) + 0.033, tz),
				Vector3(width - 0.060, thickness, 1.72 + sin(seed_v) * 0.044),
				PAVING_TINT_MAT(), Vector3(0.0, yaw + cos(seed_v) * 1.9, 0.0), false)
			edge += width


## ts:518-528 — wildflower shoots and icosahedral petals flanking the lane.
static func build_shoots(m: MeshBatcher.StaticMeshMerger, x: float, z: float, ground: Callable) -> void:
	for i in range(SHOOT_COUNT):
		var side := 1.0 if i % 2 == 1 else -1.0
		var tx := x + side * (4.0 + float((i * 17) % 13) * 0.82)
		var tz := z - 20.0 + float((i * 23) % 47) * 0.83
		var ty: float = float(ground.call(tx, tz))
		var height := 0.28 + float(i % 4) * 0.095
		m.add_box(Vector3(tx, ty + height * 0.5, tz), Vector3(0.055, height, 0.055),
			GRASS_TINT_MAT(), Vector3(0.0, 0.0, side * 6.9), false)
		m.add_sphere(Vector3(tx, ty + height + 0.04, tz), 0.125, 0.08,
			PETAL_TINT_MAT(), 6, 4, false)


## Builds one camp cluster. `camp` is a Dictionary with `x`, `z`, `roof` and
## `cloth` colours; `ground` is `Callable(x, z) -> float`.
static func build_camp(
	parent: Node3D, camp: Dictionary, ground: Callable = Callable(), detailed: bool = true
) -> Node3D:
	var root := Node3D.new()
	root.name = "Camp_%s" % str(camp.get("id", "camp"))
	parent.add_child(root)

	var sampler: Callable = ground if ground.is_valid() else Callable()
	if not sampler.is_valid():
		sampler = _world_ground
	var cx := float(camp["x"])
	var cz := float(camp["z"])
	var m := MeshBatcher.StaticMeshMerger.new()
	var c := MeshBatcher.StaticColliderBatch.new("CampColliders")

	build_lane(m, cx, cz, sampler)
	for off in LANTERN_OFFSETS:
		build_lantern(m, cx + off.x, float(sampler.call(cx + off.x, cz + off.y)), cz + off.y)
	for i in range(BANNER_OFFSETS.size()):
		var off := BANNER_OFFSETS[i]
		var side := 1.0 if i == 0 else -1.0
		build_banner_pole(m, cx + off.x, float(sampler.call(cx + off.x, cz + off.y)), cz + off.y,
			side, CLOTH_MAT(camp))
	build_shoots(m, cx, cz, sampler)

	# The three lodge shells sit on the camp's own pads (ts:280-435).
	for home in LodgeSites.camp_homes():
		if str(home["sector"]) != str(camp.get("id", "")):
			continue
		build_lodge_shell(m, c, home, ROOF_TINT_OF(str(camp.get("id", ""))), detailed)

	m.commit_to(root, "CampStatic", 190.0, 22.0, true)
	c.attach_to(root)
	return root


## ts:280-435 `lodge` — the exterior only: stone plinth, masonry courses,
## sawn-board cladding, gabled tile roof, ridge caps and the two occupied windows.
static func build_lodge_shell(
	m: MeshBatcher.StaticMeshMerger, c: MeshBatcher.StaticColliderBatch,
	site: Dictionary, roof_tint: Color, detailed: bool
) -> void:
	var x := float(site["x"])
	var z := float(site["z"])
	var half := float(site["half"])
	var depth := float(site["depth"])
	var y := float(site["floor_y"]) - 0.67
	var width := half * 2.0
	var wall_top := float(site["top"])
	var front := z + depth * 0.5
	var pitch := ROOF_PITCH

	m.add_box(Vector3(x, y + 0.02, z), Vector3(width + 0.78, 0.69, depth + 0.65), STONE_DARK_TINT_MAT(), Vector3.ZERO, false)
	m.add_box(Vector3(x, y + 0.34, z), Vector3(width + 0.30, 0.49, depth + 0.25), STONE_DARK_TINT_MAT(), Vector3(0.0, 180.0, 0.0), false)
	c.add_box(Vector3(x, y + 1.6, z), Vector3(width + 0.2, 3.2, depth + 0.2))

	var roof_mat := ROOF_MAT(roof_tint)
	for side_v in _SIDES:
		var side: float = float(side_v)
		var tilt := -side * pitch
		var cs := cos(tilt)
		var sn := sin(tilt)
		var roof_x := x + side * (half * 0.5 + 0.21)
		var roof_y := wall_top + 0.80
		var run := (half + 0.56) / cs
		var span := depth + 0.85
		m.add_box(Vector3(roof_x, roof_y, z), Vector3(run, 0.23, span), roof_mat,
			Vector3(rad_to_deg(tilt), 0.0, 0.0), false)
		var rows := 6 if detailed else 4
		var course_width := run / float(rows)
		for row in range(rows):
			var along := (float(row) + 0.5) * course_width - run * 0.5
			var raised := 0.128 + float(row) * 0.006
			var tile_pos := Vector3(roof_x + along * cs - raised * sn,
				roof_y + along * sn + raised * cs, z)
			m.add_box(tile_pos, Vector3(course_width * 1.05, 0.072, span), roof_mat,
				Vector3(rad_to_deg(tilt), 0.0, 0.0), false)
		var eave := side * (run * 0.5 - 0.045)
		m.add_box(Vector3(roof_x + eave * cs, roof_y + eave * sn - 0.08, z),
			Vector3(0.18, 0.21, span + 0.06), TIMBER_TINT_MAT(),
			Vector3(rad_to_deg(tilt), 0.0, 0.0), false)

	m.add_box(Vector3(x, wall_top + 1.75, z), Vector3(0.24, 0.23, depth + 1.00), TIMBER_TINT_MAT(), Vector3.ZERO, false)
	var ridge_tiles := 11 if detailed else 7
	var ridge_step := (depth + 0.85) / float(ridge_tiles)
	for i in range(ridge_tiles):
		m.add_box(Vector3(x, wall_top + 1.89, z + (float(i) - float(ridge_tiles - 1) * 0.5) * ridge_step),
			Vector3(0.40, 0.095, ridge_step - 0.020), roof_mat, Vector3.ZERO, false)

	# Two occupied windows with lintels and shutters (ts:407-417).
	for dx in [-1.87, 1.87]:
		m.add_box(Vector3(x + dx, y + 2.67, front + 0.06), Vector3(0.98, 1.04, 0.19), TIMBER_TINT_MAT(), Vector3.ZERO, false)
		m.add_box(Vector3(x + dx, y + 2.69, front + 0.18), Vector3(0.68, 0.76, 0.055), PAPER_TINT_MAT(), Vector3.ZERO, false)
		m.add_box(Vector3(x + dx, y + 2.69, front + 0.23), Vector3(0.10, 0.80, 0.04), TIMBER_TINT_MAT(), Vector3.ZERO, false)
		m.add_box(Vector3(x + dx, y + 2.12, front + 0.10), Vector3(1.48, 0.115, 0.24), STONE_TINT_MAT(), Vector3.ZERO, false)

	# Ridge beam and the porch canopy (ts:400-405, 419-427).
	m.add_box(Vector3(x, y + 3.43, z + 4.76), Vector3(3.75, 0.105, 0.14), TIMBER_TINT_MAT(), Vector3.ZERO, false)
	m.add_box(Vector3(x, y + 3.52, z + 4.08), Vector3(3.68, 0.062, 1.70), BOARD_TINT_MAT(),
		Vector3(rad_to_deg(-PI * 0.5 + 0.19), 0.0, 0.0), false)
	m.add_box(Vector3(x, y + 3.23, z + 4.94), Vector3(3.68, 0.29, 0.09), BOARD_TINT_MAT(), Vector3.ZERO, false)


## Material cache. `StaticMeshMerger` buckets by material identity, so allocating
## a fresh ShaderMaterial per call would multiply draw calls instead of batching.
static var _mat_cache: Dictionary = {}


## Default terrain sampler used when a host does not inject one.
static func _world_ground(x: float, z: float) -> float:
	return WorldHeightfield.sample_height(x, z)


static func _cached(key: String, producer: Callable) -> Material:
	if _mat_cache.has(key):
		return _mat_cache[key] as Material
	var m: Material = producer.call()
	_mat_cache[key] = m
	return m


static func ROOF_TINT_OF(sector: String) -> Color:
	return LodgeSites.ROOF_TINT.get(sector, Color(0.34, 0.32, 0.42))


static func CLOTH_MAT(camp: Dictionary) -> Material:
	var col: Color = camp.get("cloth", Color(0.65, 0.31, 0.33))
	var key := "cloth_%s" % col.to_html()
	return _cached(key, func() -> Material:
		return PainterlyMaterialFactory.create_joinery_material(col, "plaster"))


static func ROOF_MAT(tint: Color) -> Material:
	var key := "roof_%s" % tint.to_html()
	return _cached(key, func() -> Material:
		return PainterlyMaterialFactory.create_joinery_material(tint, "tile"))


static func TIMBER_TINT_MAT() -> Material:
	return _cached("timber", func() -> Material:
		return PainterlyMaterialFactory.create_joinery_material(TIMBER_TINT, "timber"))


static func BOARD_TINT_MAT() -> Material:
	return _cached("board", func() -> Material:
		return PainterlyMaterialFactory.create_joinery_material(BOARD_TINT, "boards"))


static func STONE_TINT_MAT() -> Material:
	return _cached("stone", func() -> Material:
		return PainterlyMaterialFactory.create_cut_stone_material(STONE_TINT, "wall"))


static func STONE_DARK_TINT_MAT() -> Material:
	return _cached("stone_dark", func() -> Material:
		return PainterlyMaterialFactory.create_cut_stone_material(STONE_DARK_TINT, "wall"))


static func PAVING_TINT_MAT() -> Material:
	return _cached("paving", func() -> Material:
		return PainterlyMaterialFactory.create_cut_stone_material(PAVING_TINT, "flags"))


static func BRASS_TINT_MAT() -> Material:
	return _cached("brass", func() -> Material:
		return PainterlyMaterialFactory.create_joinery_material(BRASS_TINT, "bronze"))


static func PAPER_TINT_MAT() -> Material:
	return _cached("paper", func() -> Material:
		return PainterlyMaterialFactory.create_joinery_material(PAPER_TINT, "plaster"))


static func GRASS_TINT_MAT() -> Material:
	return _cached("grass", func() -> Material:
		return PainterlyMaterialFactory.create_solid_material(GRASS_TINT, 0.0, false, 1.0))


static func PETAL_TINT_MAT() -> Material:
	return _cached("petal", func() -> Material:
		return PainterlyMaterialFactory.create_solid_material(PETAL_TINT, 0.0, false, 1.0))


static func _smoothstep(e0: float, e1: float, x: float) -> float:
	if e0 == e1:
		return 0.0 if x < e0 else 1.0
	return clampf((x - e0) / (e1 - e0), 0.0, 1.0)