class_name PortalSeal
extends RefCounted
## 1:1 port of `src/world/render/portalSeal.ts` (88 lines).
##
## A hanging ward attached to each jamb of a sanctuary portal, independent of the
## revolving hours and the veil. Dimensions are local to the arch above the
## paving: two shallow catenary chains, a bronze case with an enamel inlay, an
## ivory ring of rays and a contrasting inset keyway.
##
## Source lines: face table (ts:10-15), rings & plates (ts:31-35), catenary
## chains (ts:38-53), ray crown (ts:58-65), bow / case / keyway (ts:68-79).

## [reach, y, rays] per face (ts:10-15).
const FACES: Dictionary = {
	"cavern": [3.11, 3.45, 8],
	"waterfall": [3.01, 3.22, 5],
	"illusion": [3.21, 3.60, 6],
	"ruins": [3.51, 4.45, 12],
}
const SEAL_Z := 0.42
## Chain geometry (ts:40-52).
const ANCHOR_TOP_R := 0.16
const ANCHOR_BOT_R := 0.23
const ANCHOR_LEN := 0.51
const ANCHOR_Y := 0.39
const ANCHOR_Z := -0.18
const JEWEL_R := 0.113
const LINK_INNER := 0.098
const LINK_WIRE := 0.023
const LINK_PITCH := 0.205
const LINK_START := 0.82
const EYE_R := 0.11
const EYE_WIRE := 0.033
## Case & inlay (ts:54-57).
const PLATE_R := 0.802
const PLATE_DEPTH := 0.138
const INLAY_R := 0.751
const INLAY_DEPTH := 0.074
const INLAY_Z := 0.081
const RING_R := 0.785
const RING_WIRE := 0.048
const RING_Z := 0.075
const IVORY_RING_R := 0.688
const IVORY_RING_WIRE := 0.014
const IVORY_RING_Z := 0.126
## Ray crown (ts:58-65).
const RAY_RADIUS := 0.781
const JEWEL_RADIUS := 0.792
const RAY_Z := 0.116
const JEWEL_Z := 0.169
const CROWN_SCALE := 0.206
const RAY_SCALE := 0.116
## Keyway (ts:68-79).
const BOW_R := 0.228
const BOW_WIRE := 0.063
const BOW_Y := 0.187
const BOW_Z := 0.177
const CASE_HALF := 0.34
const CASE_TOP := 0.075
const CASE_SHOULDER := -0.28
const CASE_TIP := -0.465
const CASE_DEPTH := 0.087
const KEY_HOLE_R := 0.092
const KEY_HOLE_Y := -0.109
const KEY_HOLE_Z := 0.257
const KEY_STEM_TOP_R := 0.038
const KEY_STEM_BOT_R := 0.073
const KEY_STEM_LEN := 0.157
const KEY_STEM_Y := -0.239
const KEY_STEM_Z := 0.26

## Relic palette — 青金 enamel and warm bronze, already in the painterly vocabulary.
const BRONZE := Color(0.8235, 0.5804, 0.2745)
const BRONZE_DARK := Color(0.5804, 0.3333, 0.1137)
const ENAMEL := Color(0.0784, 0.2588, 0.3529)
const ENAMEL_DARK := Color(0.0471, 0.2157, 0.2392)
const IVORY := Color(1.0, 0.9412, 0.7098)
const IVORY_WARM := Color(1.0, 0.7294, 0.2588)
const JEWEL := Color(0.2431, 0.8000, 0.7804)


## ts:9-15. Returns `[reach, y, rays]` for one face.
static func face_spec(face: String) -> Array:
	return FACES.get(face, FACES["cavern"])


## ts:31-35 helpers, expressed as builder callbacks.
static func build_seal(face: String, jewel_material: Material) -> Dictionary:
	var spec := face_spec(face)
	var reach := float(spec[0])
	var y := float(spec[1])
	var rays := int(spec[2])

	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)

	# ts:38-53 — two shallow catenaries. Anchor heads stay proud of the masonry
	# and the oval links alternate plane through both eyes.
	for side in [-1.0, 1.0]:
		_cylinder(st, BRONZE,
			Vector3(side * reach, ANCHOR_Y + 0.39, ANCHOR_Z),
			ANCHOR_TOP_R, ANCHOR_BOT_R, ANCHOR_LEN, 8, true)
		_octahedron(st, JEWEL, Vector3(side * reach, ANCHOR_Y + 0.39, 0.119), JEWEL_R)
		var count := int(round((reach - LINK_START) / LINK_PITCH))
		for i in range(count):
			var t := (float(i) + 0.5) / float(count)
			var x := LINK_START + (reach - LINK_START) * t
			var h := ANCHOR_Y * t - 0.53 * t * (1.0 - t)
			var tilt := atan2(side * (1.06 * t - 0.14), reach - LINK_START)
			_torus_link(st, BRONZE, Vector3(side * x, h, 0.0),
				LINK_INNER, LINK_WIRE, tilt, 1.03 if i % 2 == 1 else -0.34)
		_torus_link(st, BRONZE, Vector3(side * LINK_START, 0.0, 0.0), EYE_R, EYE_WIRE, 0.0, 0.0)

	# ts:54-57 — the case, the enamel inlay and the two rings.
	_cylinder(st, BRONZE, Vector3(0.0, 0.0, 0.0), PLATE_R, PLATE_R, PLATE_DEPTH, 32, true)
	_cylinder(st, ENAMEL, Vector3(0.0, 0.0, INLAY_Z), INLAY_R, INLAY_R, INLAY_DEPTH, 32, true)
	_torus_link(st, BRONZE, Vector3(0.0, 0.0, RING_Z), RING_R, RING_WIRE, 0.0, 0.0, 40)
	_torus_link(st, IVORY, Vector3(0.0, 0.0, IVORY_RING_Z), IVORY_RING_R, IVORY_RING_WIRE, 0.0, 0.0, 40)

	# ts:58-65 — the ray crown; the first ray is the larger one.
	for i in range(rays):
		var a := TAU * float(i) / float(rays)
		var s := sin(a)
		var c := cos(a)
		var is_crown := i == 0
		_octahedron(st, BRONZE, Vector3(RAY_RADIUS * s, RAY_RADIUS * c, RAY_Z),
			0.095, CROWN_SCALE if is_crown else RAY_SCALE, 0.055, -a)
		_octahedron(st, JEWEL, Vector3(JEWEL_RADIUS * s, JEWEL_RADIUS * c, JEWEL_Z),
			0.069 if is_crown else 0.047)

	# ts:68-79 — a closed bow, a chamfered case and a contrasting inset keyway.
	_torus_half(st, IVORY, Vector3(0.0, BOW_Y, BOW_Z), BOW_R, BOW_WIRE, 24)
	for side in [-1.0, 1.0]:
		_cylinder(st, IVORY, Vector3(side * BOW_R, BOW_Y - 0.063, BOW_Z),
			BOW_WIRE, BOW_WIRE, 0.16, 8, false)
	_keyway(st)

	st.generate_normals()
	return {
		"mesh": st.commit(),
		"face": face,
		"reach": reach,
		"y": y,
		"rays": rays,
		"links": int(round((reach - LINK_START) / LINK_PITCH)) * 2,
	}


## ts:70-79 — the shield-shaped case with its inset keyway.
static func _keyway(st: SurfaceTool) -> void:
	var outline: Array[Vector2] = [
		Vector2(-CASE_HALF, CASE_TOP), Vector2(CASE_HALF, CASE_TOP),
		Vector2(CASE_HALF, CASE_SHOULDER), Vector2(0.0, CASE_TIP),
		Vector2(-CASE_HALF, CASE_SHOULDER),
	]
	for i in range(outline.size()):
		var a: Vector2 = outline[i]
		var b: Vector2 = outline[(i + 1) % outline.size()]
		var v0 := Vector3(a.x, a.y, 0.148)
		var v1 := Vector3(b.x, b.y, 0.148)
		var v2 := Vector3(b.x, b.y, 0.148 + CASE_DEPTH)
		var v3 := Vector3(a.x, a.y, 0.148 + CASE_DEPTH)
		var n := (v1 - v0).cross(v3 - v0).normalized()
		for v in [v0, v1, v2, v0, v2, v3]:
			st.set_normal(n)
			st.set_color(IVORY)
			st.add_vertex(v)
	_disc(st, ENAMEL, Vector3(0.0, KEY_HOLE_Y, KEY_HOLE_Z), KEY_HOLE_R, 20)
	_cylinder(st, ENAMEL, Vector3(0.0, KEY_STEM_Y, KEY_STEM_Z),
		KEY_STEM_TOP_R, KEY_STEM_BOT_R, KEY_STEM_LEN, 8, false)


## A flat disc facing +Z.
static func _disc(st: SurfaceTool, tint: Color, centre: Vector3, radius: float, segments: int) -> void:
	var n := Vector3(0.0, 0.0, 1.0)
	for i in range(segments):
		var a0 := TAU * float(i) / float(segments)
		var a1 := TAU * float(i + 1) / float(segments)
		var p0 := centre
		var p1 := centre + Vector3(cos(a0) * radius, sin(a0) * radius, 0.0)
		var p2 := centre + Vector3(cos(a1) * radius, sin(a1) * radius, 0.0)
		for v in [p0, p1, p2]:
			st.set_normal(n)
			st.set_color(tint)
			st.add_vertex(v)


## ts:31-34 `ring` / `plate`. A cylinder laid on its side so its axis is +Z.
static func _cylinder(
	st: SurfaceTool, tint: Color, centre: Vector3,
	top_r: float, bottom_r: float, height: float, segments: int, along_z: bool
) -> void:
	var cyl := CylinderMesh.new()
	cyl.top_radius = top_r
	cyl.bottom_radius = bottom_r
	cyl.height = height
	cyl.radial_segments = maxi(3, segments)
	var rot := Basis(Vector3.RIGHT, PI * 0.5) if along_z else Basis.IDENTITY
	_append(st, cyl, tint, Transform3D(rot, centre))


## An octahedron, optionally scaled and spun about Z.
static func _octahedron(
	st: SurfaceTool, tint: Color, centre: Vector3, radius: float,
	scale_y: float = -1.0, scale_z: float = -1.0, spin: float = 0.0
) -> void:
	var prism := PrismMesh.new()
	prism.size = Vector3(radius * 1.6, radius * 2.0, radius * 1.6)
	var sy := scale_y if scale_y > 0.0 else 1.0
	var sz := scale_z if scale_z > 0.0 else 1.0
	_append(st, prism, tint,
		Transform3D(Basis(Vector3.RIGHT, spin).scaled(Vector3(1.0, sy, sz)), centre))


## ts:48-50 — an oval link, alternating its plane through both eyes.
static func _torus_link(
	st: SurfaceTool, tint: Color, centre: Vector3,
	inner: float, wire: float, tilt: float, flip: float, rings: int = 12
) -> void:
	var torus := TorusMesh.new()
	torus.inner_radius = maxf(0.001, inner - wire)
	torus.outer_radius = inner + wire
	torus.rings = maxi(4, rings)
	torus.ring_segments = 5
	var basis := Basis(Vector3.RIGHT, flip) * Basis(Vector3.FORWARD, tilt) \
		* Basis(Vector3.UP, 0.0).scaled(Vector3(1.35, 0.79, 1.0))
	_append(st, torus, tint, Transform3D(basis, centre))


## ts:68 — the closed bow: a half torus.
static func _torus_half(
	st: SurfaceTool, tint: Color, centre: Vector3, inner: float, wire: float, rings: int
) -> void:
	var torus := TorusMesh.new()
	torus.inner_radius = maxf(0.001, inner - wire)
	torus.outer_radius = inner + wire
	torus.rings = maxi(6, rings)
	torus.ring_segments = 8
	_append(st, torus, tint, Transform3D(Basis.IDENTITY, centre))


static func _append(st: SurfaceTool, src: Mesh, tint: Color, tf: Transform3D) -> void:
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
	for i in range(verts.size()):
		if norms.size() == verts.size():
			st.set_normal((tf.basis * norms[i]).normalized())
		if uvs.size() == verts.size():
			st.set_uv(uvs[i])
		st.set_color(tint)
		st.add_vertex(tf.basis * verts[i] + tf.origin)
	if indices == null or indices.is_empty():
		for i in range(verts.size()):
			st.add_index(i)
	else:
		for i in range(indices.size()):
			st.add_index(indices[i])


## Places a seal above an existing portal arch. `origin` is the arch's world
## anchor; the seal hangs at `face_spec(face)[1]` metres above the paving.
static func build_node(
	parent: Node3D, origin: Vector3, face: String, jewel_material: Material,
	yaw_deg: float = 0.0
) -> Node3D:
	var root := Node3D.new()
	root.name = "PortalSeal"
	parent.add_child(root)
	var built := build_seal(face, jewel_material)
	var mi := MeshInstance3D.new()
	mi.name = "PortalSealMesh"
	mi.mesh = built["mesh"]
	# Perf: the ward is a 0.8m relief plaque hanging off an arch — its shadow lands
	# entirely on the arch it is mounted to, so the shadow-map pass buys nothing while
	# costing ~6x its geometry in cascaded CSM draws. Measured -21,824 primitives @HIGH.
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	mi.position = origin + Vector3(0.0, float(built["y"]), SEAL_Z)
	mi.rotation_degrees = Vector3(0.0, yaw_deg, 0.0)
	root.add_child(mi)
	return root