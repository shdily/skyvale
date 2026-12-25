class_name LodgeRoom
extends RefCounted
## 1:1 port of `src/world/render/lodgeRoom.ts` (355 lines).
##
## The interior of one lodge, furnished in the house's own local frame
## (u = lateral, v = inward, y measured from the finished floor). Everything is
## emitted into ONE mesh so a whole inn interior still costs a single draw call,
## with the surface kind carried in the vertex-colour alpha channel for
## `PainterlyLodgePaint`.
##
## Source lines: dye palettes (ts:14-16), place/part/turned/spray (ts:20-64),
## stair & porch (ts:70-105), shell/door/windows (ts:107-181), floor & runner
## (ts:184-196), shelving & counter (ts:198-240), lamps & banners (ts:242-355).

const SURFACE := PainterlyLodgePaint.SURFACE

## Typed loop tables (Godot infers Variant from untyped array literals).
const _SIDES: Array[float] = [-1.0, 1.0]
const _HINGE_Y: Array[float] = [0.39, 1.99]
const _SHELF_V: Array[float] = [-1.85, -0.55, 0.97]
const _SHELF_Y: Array[float] = [0.20, 0.80, 1.34, 1.90]

## Fixed palette slots (ts:15-16): timber, board, wall, brass, fabric, stone,
## stoneDark, paper, clay, bronze, map, leaf, shell, steel, opal.
const BASE_COLORS: Array[Color] = [
	Color(0.6275, 0.3804, 0.2353), Color(0.4667, 0.2549, 0.1725), Color(1.0, 0.9412, 0.8078),
	Color(0.9373, 0.7451, 0.4471), Color(0.5412, 0.3529, 0.2275), Color(0.8471, 0.8235, 0.7686),
	Color(0.6039, 0.5765, 0.5176), Color(1.0, 0.9412, 0.8078), Color(0.7059, 0.3961, 0.2471),
	Color(0.6039, 0.4549, 0.2039), Color(0.9098, 0.8627, 0.7529), Color(0.2902, 0.4667, 0.3608),
	Color(0.9020, 0.8784, 0.8235), Color(0.5608, 0.6039, 0.6353), Color(0.8118, 0.8941, 0.9373),
]
const DYES: Dictionary = {
	"forge": [Color(0.4353, 0.2000, 0.2510), Color(0.5961, 0.2824, 0.1922)],
	"companions": [Color(0.1490, 0.4078, 0.4118), Color(0.1922, 0.4588, 0.3373)],
	"routes": [Color(0.2039, 0.2824, 0.5176), Color(0.1882, 0.4902, 0.5255)],
}
const DARK_TONE := Color(0.56, 0.50, 0.46)
const HONEY_TONE := Color(1.23, 1.03, 0.74)


## Colour table for one lodge use. `sector_arch` picks the second dye.
static func palette_for(use: String, sector_arch: bool) -> Array[Color]:
	var dyes: Array = DYES.get(use, DYES["routes"])
	var out: Array[Color] = []
	for i in range(BASE_COLORS.size()):
		out.append(BASE_COLORS[i])
	out[4] = dyes[1] if sector_arch else dyes[0]
	return out


## Builds the furnished interior. Returns
## `{"mesh": ArrayMesh, "pieces": int, "triangles": int, "colors": Array[Color]}`.
static func furnish(site: Dictionary) -> Dictionary:
	var palette := palette_for(str(site.get("use", "routes")), str(site.get("sector", "")) == "sector-arch")
	var w := float(site["half"])
	var d := float(site["d"])
	var top := float(site["top"])
	var floor_y := float(site["floor_y"])
	var h := top - floor_y
	var door := LodgeSites.LODGE_DOOR
	var is_lake: bool = bool(site.get("lake", false))
	var counter_v := float(site["counter"])

	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var pieces := 0

	# --- Room shell: back wall, door surround, side walls, jambs (ts:107-131) ---
	var coat_kind: int = SURFACE["timber"] if is_lake else SURFACE["wall"]
	var frame_kind: int = SURFACE["timber"] if is_lake else SURFACE["board"]
	_box(st, palette, coat_kind, 0.0, h * 0.5 - 0.1, -d + 0.11, w * 2.0, h + 0.20, 0.22)
	pieces += 1
	_box(st, palette, coat_kind, 0.0, (h + 2.63) * 0.5, d - 0.11, door * 2.0, h - 2.63, 0.22)
	pieces += 1
	_box(st, palette, frame_kind, 0.0, 2.68, d, door * 2.0 + 0.45, 0.20, 0.45)
	pieces += 1

	for s in _SIDES:
		_box(st, palette, coat_kind, s * (w - 0.11), h * 0.5 - 0.1, 0.0, 0.22, h + 0.20, 2.0 * d - 0.40)
		pieces += 1
		_box(st, palette, coat_kind, s * (w + door) * 0.5, h * 0.5 - 0.1, d - 0.11, w - door, h + 0.20, 0.22)
		pieces += 1
		_box(st, palette, frame_kind, s * (door + 0.10), 1.33, d - 0.05, 0.20, 2.73, 0.53)
		pieces += 1
		# Twin leaves open inward along the jambs with separate strap hinges.
		for n in range(5):
			_box(st, palette, SURFACE["timber"], s * (door + 0.07), 1.24, d - 0.29 - 0.184 * float(n),
				0.177, 2.42, 0.103, DARK_TONE if n % 2 == 1 else Color.WHITE)
			pieces += 1
		for hy_v in _HINGE_Y:
			var hy: float = float(hy_v)
			_box(st, palette, SURFACE["brass"], s * door, hy, d - 0.65, 0.067, 0.087, 0.85)
			pieces += 1
		_box(st, palette, frame_kind, s * (w - 0.225), 0.20, 0.0, 0.17, 0.40, d * 2.0 - 0.40)
		pieces += 1
		_box(st, palette, frame_kind, s * (w - 0.225), h - 0.12, 0.0, 0.24, 0.30, d * 2.0 - 0.40)
		pieces += 1
		for frame_i in range(4):
			var v: float = float([-d + 0.3, -1.87, 1.62, d - 0.32][frame_i])
			_box(st, palette, frame_kind, s * (w - 0.23), h * 0.5, v, 0.27, h, 0.225)
			pieces += 1
			# The upper end seats in the cross tie on this very frame.
			_ruled_box(st, palette, frame_kind, s * (w - 0.644), h - 0.44, v, 1.08, 0.154, 0.178, -s * 0.695)
			pieces += 1
			if s > 0.0:
				_box(st, palette, SURFACE["timber"], 0.0, h - 0.104, v, 2.0 * w - 0.44, 0.222, 0.215)
				pieces += 1
			_box(st, palette, SURFACE["bronze"], s * (w - 0.37), h - 0.747, v, 0.063, 0.204, 0.225)
			pieces += 1
		_box(st, palette, SURFACE["timber"], s * (w - 0.26), 0.48, 0.0, 0.072, 0.91, 2.0 * d - 0.4)
		pieces += 1
		_box(st, palette, SURFACE["timber"], s * (w - 0.28), 0.977, 0.0, 0.132, 0.086, 2.0 * d - 0.34)
		pieces += 1

		# Occupied windows with lintel, muntins and a sill (ts:152-160).
		var window_x := s * (2.86 if is_lake else 1.91)
		var faces: Array = [1.0, -1.0] if is_lake else [-1.0]
		for face_v in faces:
			var face := float(face_v)
			var front := d + (0.03 if face > 0.0 else -0.24)
			_box(st, palette, frame_kind, window_x, 1.98, front, 1.13, 1.34, 0.11)
			pieces += 1
			_box(st, palette, SURFACE["paper"], window_x, 1.98, front + face * 0.07, 0.88, 1.11, 0.068)
			pieces += 1
			for cross_v in _SIDES:
				var cross: float = float(cross_v)
				_box(st, palette, frame_kind, window_x + 0.19 * cross, 1.98, front + face * 0.124, 0.049, 1.12, 0.04)
				pieces += 1
			_box(st, palette, frame_kind, window_x, 1.34, front + face * 0.10, 1.29, 0.11, 0.32)
			pieces += 1

	# --- Floor and the inlaid runner (ts:184-196) ---
	var length := 2.0 * d - 0.42
	var run_count := int(round(length / 0.42))
	var width := 2.0 * w - 0.42
	for i in range(run_count):
		var seam := (0.18 * sin(1.4 * float(i)) + 0.49) * width
		for side in _SIDES:
			var span := width - seam if side > 0.0 else seam
			var tone := 1.0 - 0.13 * absf((float(i) + 0.5) / float(maxi(1, run_count)) * 2.0 - 1.0) \
				+ 0.077 * cos(float(i) * 7.97 + side)
			_box(st, palette, SURFACE["board"], side * span * 0.5, 0.012,
				-d + 0.21 + (float(i) + 0.5) * 0.42, span, 0.024, 0.404,
				Color(tone, tone, tone))
			pieces += 1

	# --- Shelving and the staff counter (ts:198-240) ---
	for s in _SIDES:
		var u := s * (w - 0.39)
		for v_v in _SHELF_V:
			var v: float = float(v_v)
			_box(st, palette, SURFACE["timber"], u, 0.94, v, 0.43, 1.83, 0.09)
			pieces += 1
		for y_v in _SHELF_Y:
			var y: float = float(y_v)
			_box(st, palette, SURFACE["timber"], u, y, -0.44, 0.44, 0.085, 2.92)
			pieces += 1
		for i in range(4):
			var height := 0.28 + 0.055 * float(i % 4)
			_cylinder(st, palette, SURFACE["shell"], u, 0.24 + height * 0.5, -1.6 + float(i) * 0.7,
				0.075, 0.09, height)
			pieces += 1
	_box(st, palette, SURFACE["timber"], 0.0, 0.62, counter_v, 2.0 * w - 0.6, 1.24, 0.86)
	pieces += 1
	_box(st, palette, SURFACE["board"], 0.0, 1.28, counter_v, 2.0 * w - 0.44, 0.10, 1.02)
	pieces += 1
	_box(st, palette, SURFACE["brass"], 0.0, 1.34, counter_v - 0.42, 2.0 * w - 0.6, 0.05, 0.06)
	pieces += 1

	# --- Rear lamps, banners and the seal shadow caster (ts:242-330) ---
	for s in _SIDES:
		_lamp_post(st, palette, s * 1.92, 0.577 - d)
		pieces += 6
		if not is_lake:
			_banner(st, palette, s * 1.095, d + 1.297)
			pieces += 6
	_box(st, palette, SURFACE["map"], 0.0, 1.51, -d + 0.13, 1.14, 1.14, 0.03)
	pieces += 1

	# --- Front stair and porch (ts:75-105) ---
	var steps := int(site["steps"])
	var tread := float(site["stair_run"]) / float(maxi(1, steps))
	var bottom := minf(-1.06, minf(
		float(site["low"]) - floor_y - 0.52,
		float(site["apron"]) - floor_y - 0.90))
	for i in range(steps + 1):
		var len := tread if i > 0 else LodgeSites.LANDING + 0.08
		var v := d + (LodgeSites.LANDING + (float(i) - 0.5) * tread) if i > 0 \
			else d + LodgeSites.LANDING * 0.5 - 0.04
		var surface := -float(i - 1) * float(site["rise"]) - float(site["rise"]) * 0.48 if i > 0 else 0.0
		var base := surface - bottom + 0.1
		for s in _SIDES:
			_box(st, palette, SURFACE["stone"], s * LodgeSites.PORCH_EDGE * 0.5,
				surface - 0.045 - base * 0.5, v, LodgeSites.PORCH_EDGE, base, len)
			pieces += 1

	st.generate_normals()
	var mesh := st.commit()
	var verts: int = 0
	if mesh != null and mesh.get_surface_count() > 0:
		verts = (mesh.surface_get_arrays(0)[Mesh.ARRAY_VERTEX] as PackedVector3Array).size()
	return {
		"mesh": mesh,
		"pieces": pieces,
		"triangles": verts / 3,
		"colors": palette,
		"floor_y": floor_y,
	}


## Axis-aligned part (ts:47-51 `part`).
static func _box(
	st: SurfaceTool, palette: Array, kind: int,
	u: float, y: float, v: float, wide: float, tall: float, deep: float,
	tone: Color = Color.WHITE
) -> void:
	var box := BoxMesh.new()
	box.size = Vector3(wide, tall, deep)
	_append(st, palette, kind, box, Transform3D.IDENTITY, Vector3(u, y, v), tone)


## Part rolled about its long axis (ts:47-51 `part` with `roll`).
static func _ruled_box(
	st: SurfaceTool, palette: Array, kind: int,
	u: float, y: float, v: float, wide: float, tall: float, deep: float, roll: float,
	tone: Color = Color.WHITE
) -> void:
	var box := BoxMesh.new()
	box.size = Vector3(wide, tall, deep)
	_append(st, palette, kind, box,
		Transform3D(Basis(Vector3.RIGHT, roll), Vector3.ZERO), Vector3(u, y, v), tone)


## ts:53-55 `turned` — a closed silhouette in a few planes.
static func _cylinder(
	st: SurfaceTool, palette: Array, kind: int,
	u: float, y: float, v: float, top_r: float, base_r: float, height: float,
	sides: int = 8, tone: Color = Color.WHITE
) -> void:
	var cyl := CylinderMesh.new()
	cyl.top_radius = top_r
	cyl.bottom_radius = base_r
	cyl.height = height
	cyl.radial_segments = maxi(3, sides)
	_append(st, palette, kind, cyl,
		Transform3D(Basis(Vector3.UP, PI / float(maxi(3, sides))), Vector3.ZERO), Vector3(u, y, v), tone)


## ts:57-64 `spray` — eight octahedral leaves on a curved stalk.
static func spray(st: SurfaceTool, palette: Array, x: float, y: float, z: float, scale: float) -> int:
	var added := 0
	var shadow := Color(0.48, 0.68, 0.61)
	for i in range(8):
		var a := float(i) * 2.4
		var b := 0.37 + float(i) * 0.134
		var t := scale * (0.22 + 0.04 * float(i % 3))
		var r := 0.75 * t * sin(b)
		var prism := PrismMesh.new()
		prism.size = Vector3(0.164 * scale, t * 2.0, 0.068 * scale)
		_append(st, palette, SURFACE["leaf"], prism,
			Transform3D(Basis(Vector3.UP, a), Vector3(x + r * cos(a), y + t * 0.5, z + r * sin(a))),
			Vector3.ZERO, shadow)
		added += 1
	return added


static func _lamp_post(st: SurfaceTool, palette: Array, u: float, v: float) -> void:
	_box(st, palette, SURFACE["stone"], u, 0.044, v, 0.30, 0.19, 0.30)
	_box(st, palette, SURFACE["timber"], u, 0.535, v, 0.19, 0.90, 0.19)
	_box(st, palette, SURFACE["brass"], u, 0.204, v, 0.214, 0.075, 0.214)
	_box(st, palette, SURFACE["brass"], u, 0.973, v, 0.245, 0.069, 0.245)
	_box(st, palette, SURFACE["board"], u, 1.035, v, 0.257, 0.064, 0.257)
	_box(st, palette, SURFACE["paper"], u, 1.20, v, 0.162, 0.29, 0.162)


static func _banner(st: SurfaceTool, palette: Array, u: float, v: float) -> void:
	_box(st, palette, SURFACE["fabric"], u, 2.57, v, 1.48, 0.285, 0.032)
	_box(st, palette, SURFACE["brass"], u, 2.65, v + 0.021, 1.47, 0.026, 0.021)
	for i in range(4):
		var x := (0.542 + 0.367 * float(i)) * signf(u)
		_cylinder(st, palette, SURFACE["fabric"], x, 2.47, v, 0.186, 0.186, 0.034, 8)
		_box(st, palette, SURFACE["brass"], x, 2.433, v + 0.023, 0.081, 0.081, 0.021)


static func _append(
	st: SurfaceTool, palette: Array, kind: int, src: Mesh,
	tf: Transform3D, offset: Vector3, tone: Color = Color.WHITE
) -> void:
	if src == null or src.get_surface_count() == 0:
		return
	var arrays: Array = src.surface_get_arrays(0)
	var verts: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
	if verts.is_empty():
		return
	var norms: PackedVector3Array = arrays[Mesh.ARRAY_NORMAL]
	var uvs: PackedVector2Array = arrays[Mesh.ARRAY_TEX_UV]
	var indices_raw: Variant = arrays[Mesh.ARRAY_INDEX]
	var indices: PackedInt32Array = indices_raw if indices_raw is PackedInt32Array else PackedInt32Array()
	var tint: Color = palette[kind] if kind >= 0 and kind < palette.size() else Color.WHITE
	tint = Color(
		tint.r * tone.r, tint.g * tone.g, tint.b * tone.b, float(kind) / float(PainterlyLodgePaint.SURFACE_COUNT)
	)
	for i in range(verts.size()):
		if norms.size() == verts.size():
			st.set_normal((tf.basis * norms[i]).normalized())
		if uvs.size() == verts.size():
			st.set_uv(uvs[i])
		st.set_color(tint)
		st.add_vertex(tf.basis * verts[i] + tf.origin + offset)
	if indices == null or indices.is_empty():
		for i in range(verts.size()):
			st.add_index(i)
	else:
		for i in range(indices.size()):
			st.add_index(indices[i])


## Places the furnished interior under `origin` (the lodge's world anchor).
static func build_node(parent: Node3D, origin: Vector3, site: Dictionary, material: Material) -> Node3D:
	var root := Node3D.new()
	root.name = "LodgeRoom_" + str(site.get("id", "lodge"))
	parent.add_child(root)
	var built := furnish(site)
	var mi := MeshInstance3D.new()
	mi.name = "LodgeInterior"
	mi.mesh = built["mesh"]
	if material != null:
		mi.material_override = material
	# Perf: the furnished interior sits *inside* the closed masonry shell that
	# `AdventureCommons.build_lodge_shell()` raises around it. From outside, 100% of its
	# shadow-map contribution is occluded by that shell, yet each of the three camp lodges
	# was paying ~16.9k primitives in CSM cascades (50.6k total @HIGH). The shell keeps
	# casting, so the building's exterior shadow on the ground is untouched.
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	mi.position = origin
	root.add_child(mi)
	return root