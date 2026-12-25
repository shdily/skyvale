class_name GalleonHull
extends RefCounted
## 1:1 port of `src/world/render/galleonHull.ts` (87 lines).
##
## Transom-stern galleon hull for 《晴岚物语》 盖伦船, moored off 灯塔商港.
## Every course runs on the same stations as the shell, so both sheer rails and
## the cambered deck meet the hull even at its narrow bow and raised stern.
##
## Vertex Attribute Contract (feeds `painterly_joinery.gdshader` mode "hull"):
##   ARRAY_VERTEX  (Vector3): lofted station vertex
##   ARRAY_NORMAL  (Vector3): surface normal
##   ARRAY_TEX_UV  (Vector2): u = station * 4, v = course * 2 (transom UVs are
##                            re-registered against the last station so the gilded
##                            gunwale does not mirror below the waterline)
##   ARRAY_COLOR   (Color):   per-vertex plank shade
##
## Source lines: length/section (ts:3-13), loft (ts:18-39), shell/deck/transom
## (ts:40-61), edgeAt & rails (ts:63-86).

const HULL_LENGTH := 18.4
const BEAM := 2.65
const STERN_LIFT := 1.32
const KEEL_Y := -0.60
const RAIL_HEIGHT := 0.54
const DECK_CAMBER := 0.07
## Rail profile table: [angle, radius, lift] (ts:76).
const RAIL_PROFILES: Array[Array] = [
	[1.21, 0.07, 0.0],
	[PI / 2.0, 0.105, 0.0],
	[PI / 2.0, 0.07, RAIL_HEIGHT],
]
const STATIONS_FULL := 32
const STATIONS_COMPACT := 18
const SHELL_ROWS := 12
const DECK_ROWS := 6
const RAIL_ROWS := 8

## Timber palette — warm wood already used across the harbor kit.
const HULL_WOOD := Color(0.4196, 0.2902, 0.1843)
const HULL_DARK := Color(0.2902, 0.2000, 0.1255)
const GUNWALE_GOLD := Color(0.7843, 0.5882, 0.2471)


## ts:6-13 `section`. `u` runs keel-to-bow along the sheer, `angle` sweeps
## from port gunwale (-PI/2) through the keel (0) to starboard (+PI/2).
static func section(u: float, angle: float) -> Vector3:
	var stern := 1.0 - _smoothstep(u, 0.0, 0.36)
	var s := sin(PI * u)
	var beam := BEAM * pow(maxf(s, 0.0), 0.76) + STERN_LIFT * stern
	var sheer := pow(u - 0.48, 2.0) * 5.8 + maxf(0.0, 0.28 - u) * 3.8
	var cosine := cos(angle)
	return Vector3(
		(u - 0.5) * HULL_LENGTH,
		KEEL_Y + (1.0 - cosine) * (BEAM + sheer * 0.72),
		beam * sin(angle) * (0.85 + 0.25 * cosine)
	)


## ts:18-39 `loft`. Emits a grid of `stations + 1` × `rows + 1` vertices.
static func loft(
	stations: int, rows: int, vertex: Callable, reverse: bool = false
) -> ArrayMesh:
	var verts := PackedVector3Array()
	var norms := PackedVector3Array()
	var uvs := PackedVector2Array()
	var cols := PackedColorArray()
	var indices := PackedInt32Array()
	var n_stations: int = maxi(2, stations)
	var n_rows: int = maxi(1, rows)

	for i in range(n_stations + 1):
		for j in range(n_rows + 1):
			var u := float(i) / float(n_stations)
			var v := float(j) / float(n_rows)
			var p: Vector3 = vertex.call(u, v)
			verts.append(p)
			norms.append(Vector3.UP)
			uvs.append(Vector2(u * 4.0, v * 2.0))
			cols.append(Color.WHITE)

	for i in range(n_stations):
		for j in range(n_rows):
			if i == n_stations or j == n_rows:
				continue
			var a := i * (n_rows + 1) + j
			var b := a + n_rows + 1
			if reverse:
				_indices_push(indices, [a, a + 1, b, a + 1, b + 1, b])
			else:
				_indices_push(indices, [a, b, a + 1, a + 1, b, b + 1])

	var mesh := ArrayMesh.new()
	if verts.is_empty():
		return mesh
	var arrays: Array = []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = verts
	arrays[Mesh.ARRAY_NORMAL] = _face_normals(verts, indices)
	arrays[Mesh.ARRAY_TEX_UV] = uvs
	arrays[Mesh.ARRAY_COLOR] = cols
	arrays[Mesh.ARRAY_INDEX] = indices
	mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
	return mesh


## Godot has no `computeVertexNormals`; accumulate face normals per vertex so the
## hull shades smoothly across stations exactly like the Three.js original.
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


static func _indices_push(indices: PackedInt32Array, tri: Array) -> void:
	for t in tri:
		indices.append(int(t))


## ts:17-61. Returns `{"shell", "deck", "transom", "stations"}`.
static func build_shell(compact: bool = false) -> Dictionary:
	var stations := STATIONS_COMPACT if compact else STATIONS_FULL

	var shell := loft(stations, SHELL_ROWS, func(u: float, v: float) -> Vector3:
		return section(u, (v - 0.5) * PI)
	)

	var deck := loft(stations, DECK_ROWS, func(u: float, v: float) -> Vector3:
		var p := section(u, PI / 2.0)
		var t := 2.0 * v - 1.0
		p.y += DECK_CAMBER * (1.0 - t * t) * minf(p.z, 1.0)
		p.z *= t
		return p
	, true)

	var transom := loft(1, 1, func(u: float, v: float) -> Vector3:
		var p := section(0.0, (u - 0.5) * PI)
		p.y = lerpf(p.y, section(0.0, PI / 2.0).y, v)
		return p
	)

	return {"shell": shell, "deck": deck, "transom": transom, "stations": stations}


## ts:63-71 `edgeAt` — the actual polygonal sheer rail point at station `x` on
## `side`, interpolated on the built deck so the coarse hull leaves no gaps.
static func edge_at(deck: ArrayMesh, x: float, side: int, stations: int) -> Vector3:
	if deck == null or deck.get_surface_count() == 0:
		return section(clampf(x / HULL_LENGTH + 0.5, 0.0, 1.0), PI / 2.0)
	var verts: PackedVector3Array = deck.surface_get_arrays(0)[Mesh.ARRAY_VERTEX]
	if verts.is_empty():
		return Vector3.ZERO
	var at := clampf(x / HULL_LENGTH + 0.5, 0.0, 1.0) * float(stations)
	var start := int(minf(floor(at), float(stations - 1)))
	var row := start * (DECK_ROWS + 1) + (0 if side < 0 else DECK_ROWS)
	var a := verts[row]
	var b := verts[row + DECK_ROWS + 1]
	return a.lerp(b, at - float(start))


## ts:73-85. Six round-section rails (two sides × three profiles).
static func build_rails(compact: bool = false) -> Array[ArrayMesh]:
	var stations := STATIONS_COMPACT if compact else STATIONS_FULL
	var out: Array[ArrayMesh] = []
	for side in [-1, 1]:
		for prof in RAIL_PROFILES:
			var angle: float = float(prof[0]) * float(side)
			var radius: float = float(prof[1])
			var lift: float = float(prof[2])
			out.append(loft(stations, RAIL_ROWS, func(u: float, v: float) -> Vector3:
				var p := section(u, angle)
				var round_a := v * TAU
				p.z += float(side) * (0.025 + cos(round_a) * radius) \
					* minf(1.0, (1.0 - u) * 38.0)
				p.y += lift + sin(round_a) * radius
				return p
			, side < 0))
	return out


## Merges shell + deck + transom + rails into ONE ArrayMesh (one draw call) and
## returns it together with the obstacle footprint used by the mooring colliders.
static func build_hull_mesh(compact: bool = false) -> ArrayMesh:
	var parts := build_shell(compact)
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	_append(st, parts["shell"] as ArrayMesh, HULL_WOOD)
	_append(st, parts["deck"] as ArrayMesh, HULL_DARK)
	_append(st, parts["transom"] as ArrayMesh, HULL_WOOD)
	for rail in build_rails(compact):
		_append(st, rail, GUNWALE_GOLD)
	st.generate_normals()
	return st.commit()


static func _append(st: SurfaceTool, src: ArrayMesh, tint: Color) -> void:
	if src == null or src.get_surface_count() == 0:
		return
	var arrays := src.surface_get_arrays(0)
	var verts: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
	var uvs: PackedVector2Array = arrays[Mesh.ARRAY_TEX_UV]
	var indices: PackedInt32Array = arrays[Mesh.ARRAY_INDEX]
	for i in range(verts.size()):
		st.set_uv(uvs[i] if uvs.size() == verts.size() else Vector2.ZERO)
		st.set_color(tint)
		st.add_vertex(verts[i])
	if indices.is_empty():
		for i in range(verts.size()):
			st.add_index(i)
	else:
		for i in range(indices.size()):
			st.add_index(indices[i])


## Places the hull into the world (moored alongside the Bellwind breakwater).
## `origin` is the chunk-local coordinate of the ship's centre.
static func build_node(
	parent: Node3D, origin: Vector3, material: Material, yaw_deg: float = 0.0,
	compact: bool = false
) -> Node3D:
	var root := Node3D.new()
	root.name = "GalleonHull"
	parent.add_child(root)

	var mesh := build_hull_mesh(compact)
	var mi := MeshInstance3D.new()
	mi.name = "GalleonHullMesh"
	mi.mesh = mesh
	if material != null:
		mi.material_override = material
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
	mi.position = origin
	mi.rotation_degrees = Vector3(0.0, yaw_deg, 0.0)
	root.add_child(mi)

	# Jolt static hull: one slab under the waterline plus two bulwark walls, so a
	# boarding player cannot walk through the sheer or fall through the deck.
	var body := StaticBody3D.new()
	body.name = "GalleonHullColliders"
	body.collision_layer = 1
	body.collision_mask = 0
	root.add_child(body)
	var slab := CollisionShape3D.new()
	var sb := BoxShape3D.new()
	sb.size = Vector3(HULL_LENGTH * 0.94, 1.9, BEAM * 1.7)
	slab.shape = sb
	slab.position = origin + Vector3(0.0, 0.35, 0.0).rotated(Vector3.UP, deg_to_rad(yaw_deg))
	slab.rotation_degrees = Vector3(0.0, yaw_deg, 0.0)
	body.add_child(slab)
	for side in [-1.0, 1.0]:
		var wall := CollisionShape3D.new()
		var wb := BoxShape3D.new()
		wb.size = Vector3(HULL_LENGTH * 0.9, RAIL_HEIGHT * 2.0, 0.34)
		wall.shape = wb
		wall.position = origin + Vector3(0.0, 1.5, side * BEAM * 0.92).rotated(Vector3.UP, deg_to_rad(yaw_deg))
		wall.rotation_degrees = Vector3(0.0, yaw_deg, 0.0)
		body.add_child(wall)
	return root


static func _smoothstep(e0: float, e1: float, x: float) -> float:
	if e0 == e1:
		return 0.0 if x < e0 else 1.0
	return clampf((x - e0) / (e1 - e0), 0.0, 1.0)