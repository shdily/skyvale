class_name ExpeditionVistas
extends RefCounted
## 1:1 port of `src/world/render/ExpeditionVistas.ts` (184 lines).
##
## Expedition lookouts along the 远征 trail. Each vista is a dressed-stone ruin:
## boulder outcrops, coursed pillars with a shared spring line, a pointed arch,
## inlaid compass stones marking the two approaches, and a waystone.
##
## Three palettes rotate by index so consecutive lookouts never read as copies.
## Everything lands in ONE instance batch per vista (`MasonryBatch` in the source,
## `MeshBatcher.StaticMeshMerger` here) with no additional material pass.
##
## Source lines: palettes (ts:13-17), outcrop (ts:19-30), pillar (ts:32-70),
## compass (ts:74-84), waystone (ts:86-99), buildVista (ts:101-137).

## [body, light, damp] per region (ts:13-17).
const PALETTES: Array[Array] = [
	[Color(0.9373, 0.8235, 0.6510), Color(1.0, 0.9490, 0.8235), Color(0.5451, 0.4745, 0.3804)],
	[Color(0.7961, 0.7882, 0.7216), Color(0.9020, 0.8863, 0.8039), Color(0.5608, 0.5765, 0.4941)],
	[Color(0.7882, 0.7804, 0.7608), Color(0.8941, 0.8745, 0.8275), Color(0.5608, 0.5490, 0.5412)],
]
const CARVED_TINT := Color(0.9098, 0.7922, 0.6235)
const COMPASS_BRASS := Color(0.7176, 0.5020, 0.2431)
const COMPASS_TEAL := Color(0.1294, 0.4118, 0.4549)
const COMPASS_GOLD := Color(1.0, 0.8588, 0.5059)
const WAYSTONE_TEAL := Color(0.1569, 0.4824, 0.5020)
const WAYSTONE_GOLD := Color(0.8275, 0.6353, 0.2941)

## Vista layouts (ts:101-137): index % 3 selects the arrangement.
const VARIANTS := 3

## Typed loop tables (Godot infers Variant from untyped array literals).
const _SIDES: Array[float] = [-1.0, 1.0]


## ts:19-30 `outcrop` — a seeded boulder scaled to a peak height and sunk into
## the ground. Returns the obstacle descriptor.
static func outcrop(
	origin: Vector2, height_fn: Callable, dx: float, dz: float,
 radius: float, peak: float, phase: float
) -> Dictionary:
	var x := origin.x + dx
	var z := origin.y + dz
	var sampler := _sampler(height_fn)
	var gy: float = float(sampler.call(x, z))
	var obstacle: Dictionary = {}
	if peak > 1.65:
		obstacle = {"x": x, "z": z, "radius": radius * 0.79, "top": gy - 0.12 + peak}
	return {
		"pos": Vector3(x, gy - 0.12 + peak * 0.5, z),
		"size": Vector3(radius * 2.0, peak, radius * 1.52),
		"yaw": rad_to_deg(phase),
		"obstacle": obstacle,
	}


## ts:32-70 `pillar` — stepped foot, coursed shaft with alternating bond, neck,
## abacus and a brass fillet. Returns the spring-line height.
static func build_pillar(
	m: MeshBatcher.StaticMeshMerger, palette: Array,
	origin: Vector2, height_fn: Callable,
	dx: float, dz: float, width: float, height: float, yaw: float, lean: float = 0.0
) -> Dictionary:
	var x := origin.x + dx
	var z := origin.y + dz
	var sampler := _sampler(height_fn)
	var base: float = float(sampler.call(x, z)) - 0.22
	var body: Color = palette[0]
	var light: Color = palette[1]
	var damp: Color = palette[2]
	var yaw_deg := rad_to_deg(yaw)

	m.add_box(Vector3(x, base + 0.18, z), Vector3(width + 0.50, 0.78, width + 0.42),
		_mat(damp, "wall"), Vector3(0.0, yaw_deg, 0.0), false)
	m.add_box(Vector3(x, base + 0.69, z), Vector3(width + 0.26, 0.24, width + 0.20),
		_mat(light, "wall"), Vector3(0.0, yaw_deg, 0.0), false)

	var courses := int(ceil(height / 0.63))
	var rise := height / float(courses)
	for row in range(courses):
		var t := (float(row) + 0.5) / float(courses)
		var w := width * (1.0 - 0.10 * t)
		var d := w * 0.90
		var turn := yaw if row % 2 == 0 else yaw + PI * 0.5
		var length := w if row % 2 == 0 else d
		var transverse := d if row % 2 == 0 else w
		var split := length * (0.5 + 0.09 * sin(float(row) + dx))
		for seg in [[0.0, split], [split, length]]:
			var start := float(seg[0])
			var end_v := float(seg[1])
			var offset := (start + end_v - length) * 0.5
			m.add_box(
				Vector3(x + lean * t + cos(turn) * offset,
					base + 0.81 + rise * (float(row) + 0.5),
					z - sin(turn) * offset),
				Vector3(end_v - start, rise, transverse),
				_mat(body, "wall"), Vector3(0.0, rad_to_deg(turn), 0.0), false)

	var neck := base + 0.81 + height
	m.add_box(Vector3(x + lean, neck + 0.06, z), Vector3(width * 1.03, 0.12, width * 0.96),
		_mat(damp, "wall"), Vector3(0.0, yaw_deg, 0.0), false)
	m.add_box(Vector3(x + lean, neck + 0.225, z), Vector3(width * 1.08, 0.21, width * 1.02),
		_mat(body, "wall"), Vector3(0.0, yaw_deg, 0.0), false)
	m.add_box(Vector3(x + lean, neck + 0.37, z), Vector3(width * 1.12, 0.08, width * 1.07),
		_mat(COMPASS_BRASS, "wall"), Vector3(0.0, yaw_deg, 0.0), false)
	m.add_box(Vector3(x + lean, neck + 0.535, z), Vector3(width * 1.20, 0.25, width * 1.14),
		_mat(light, "wall"), Vector3(0.0, yaw_deg, 0.0), false)

	return {
		"top": neck + 0.66,
		"obstacle": {"x": x, "z": z, "radius": width * 0.71 + 0.16, "top": neck + 0.66},
	}


## ts:74-84 `compass` — inlaid diamond stones marking an approach.
static func build_compass(
	m: MeshBatcher.StaticMeshMerger, x: float, y: float, z: float,
	yaw: float, depth: float, size: float
) -> void:
	for side_v in _SIDES:
		var side: float = float(side_v)
		var rings: Array[Array] = [
			[0.018, 0.61, COMPASS_BRASS],
			[0.051, 0.48, COMPASS_TEAL],
			[0.084, 0.24, COMPASS_GOLD],
		]
		for ring_v in rings:
			var ring: Array = ring_v
			var r := side * (depth + float(ring[0]))
			var w := float(ring[1]) * size
			m.add_box(
				Vector3(x + sin(yaw) * r, y, z + cos(yaw) * r),
				Vector3(w, w, 0.075), _mat(ring[2], "floor"),
				Vector3(45.0, rad_to_deg(yaw), 0.0), false)


## ts:86-99 `waystone` — a carved marker with a teal inlay and a gold finial.
static func build_waystone(
	m: MeshBatcher.StaticMeshMerger, palette: Array,
	origin: Vector2, height_fn: Callable, dx: float, dz: float, yaw: float
) -> Dictionary:
	var x := origin.x + dx
	var z := origin.y + dz
	var sampler := _sampler(height_fn)
	var y: float = float(sampler.call(x, z)) - 0.12
	var body: Color = palette[0]
	var light: Color = palette[1]
	var damp: Color = palette[2]
	var yaw_deg := rad_to_deg(yaw)
	var add := func(pos: Vector3, size_v: Vector3, tint: Color) -> void:
		m.add_box(pos, size_v, _mat(tint, "wall"), Vector3(0.0, yaw_deg, 0.0), false)

	add.call(Vector3(x, y + 0.02, z), Vector3(1.48, 0.46, 1.24), damp)
	add.call(Vector3(x, y + 0.355, z), Vector3(1.23, 0.21, 0.94), light)
	add.call(Vector3(x, y + 1.18, z), Vector3(1.02, 1.44, 0.64), body)
	add.call(Vector3(x, y + 1.18, z), Vector3(0.51, 1.44, 0.70), WAYSTONE_TEAL)
	build_compass(m, x, y + 1.28, z, yaw, 0.35, 1.0)
	add.call(Vector3(x, y + 1.97, z), Vector3(1.10, 0.14, 0.76), damp)
	add.call(Vector3(x, y + 2.15, z), Vector3(1.24, 0.22, 0.87), light)
	add.call(Vector3(x, y + 2.33, z), Vector3(0.84, 0.14, 0.65), body)
	add.call(Vector3(x, y + 2.50, z), Vector3(0.42, 0.20, 0.42), WAYSTONE_GOLD)
	return {"x": x, "z": z, "radius": 0.70, "top": y + 2.6}


## ts:101-137 `buildVista`. `shared_m` / `shared_c` let `build_all` merge every
## lookout into one bucket set instead of paying a material bucket per vista.
static func build_vista(
	parent: Node3D, index: int, origin: Vector2, height_fn: Callable,
	shared_m: MeshBatcher.StaticMeshMerger = null,
	shared_c: MeshBatcher.StaticColliderBatch = null
) -> Dictionary:
	var group := Node3D.new()
	group.name = "ExpeditionVista_%d" % (index + 1)
	parent.add_child(group)
	var palette: Array = PALETTES[index % PALETTES.size()]
	var owns_batch := shared_m == null
	var m := shared_m if not owns_batch else MeshBatcher.StaticMeshMerger.new()
	var c := shared_c if shared_c != null else MeshBatcher.StaticColliderBatch.new("VistaColliders_%d" % index)
	var obstacles: Array[Dictionary] = []

	var variant := index % VARIANTS
	if variant == 0:
		for o in [
			[-12.9, 4.0, 3.1, 2.45, 0.64],
			[-6.4, 2.1, 1.55, 1.02, 1.5],
			[11.4, 1.1, 2.1, 1.65, 0.95],
		]:
			var oc := outcrop(origin, height_fn, float(o[0]), float(o[1]), float(o[2]), float(o[3]), float(o[4]))
			_add_outcrop(m, oc)
			if not (oc["obstacle"] as Dictionary).is_empty():
				obstacles.append(oc["obstacle"])
		var sampler := _sampler(height_fn)
		var west := float(sampler.call(origin.x - 12.7, origin.y - 4.0))
		var east := float(sampler.call(origin.x - 7.2, origin.y - 4.4))
		var spring := maxf(west, east) + 3.58
		var yaw := atan2(0.4, 5.5)
		var p1 := build_pillar(m, palette, origin, height_fn, -12.7, -4.0, 2.05, spring - west, yaw)
		var p2 := build_pillar(m, palette, origin, height_fn, -7.2, -4.4, 1.84, spring - east, yaw)
		obstacles.append(p1["obstacle"])
		obstacles.append(p2["obstacle"])
		var top := float(p1["top"])
		var arch_pos := Vector3(origin.x - 9.95, top, origin.y - 4.2)
		var arch_tf := Transform3D(
			Basis(Vector3.UP, deg_to_rad(yaw)), arch_pos
		)
		m.add_arrays(
			CutStoneGeometry.build_arch_mesh(2.75, 0.83, 1.29, "vista", 13).surface_get_arrays(0),
			arch_tf, _mat(CARVED_TINT, "arch"), true)
		var span := sqrt(5.5 * 5.5 + 0.4 * 0.4) * 0.5
		var crown := sqrt(span * (span + 2.0 * span * 0.35))
		build_compass(m, arch_pos.x, top + crown + 0.11, arch_pos.z, yaw, 0.745, 1.14)
		obstacles.append(build_waystone(m, palette, origin, height_fn, 5.8, -3.2, -0.15))
	elif variant == 1:
		for o in [
			[13.4, 5.2, 3.6, 3.12, 1.0],
			[7.7, 4.8, 1.62, 1.22, 0.28],
			[-11.9, 0.7, 2.8, 1.61, 1.95],
		]:
			var oc := outcrop(origin, height_fn, float(o[0]), float(o[1]), float(o[2]), float(o[3]), float(o[4]))
			_add_outcrop(m, oc)
			if not (oc["obstacle"] as Dictionary).is_empty():
				obstacles.append(oc["obstacle"])
		for p in [
			[-11.2, -5.2, 1.58, 6.05, 0.21, 0.26],
			[11.1, -4.8, 2.12, 7.65, 0.24, 0.18],
			[13.3, -7.9, 1.78, 5.25, -0.29, -0.30],
		]:
			var pr := build_pillar(m, palette, origin, height_fn,
				float(p[0]), float(p[1]), float(p[2]), float(p[3]), float(p[4]), float(p[5]))
			obstacles.append(pr["obstacle"])
		obstacles.append(build_waystone(m, palette, origin, height_fn, -4.9, -2.0, 0.22))
	else:
		for o in [
			[-11.8, 4.2, 3.3, 3.15, 0.34],
			[11.3, 5.0, 2.9, 2.49, 1.3],
			[-6.2, 0.9, 1.63, 0.96, 0.98],
		]:
			var oc := outcrop(origin, height_fn, float(o[0]), float(o[1]), float(o[2]), float(o[3]), float(o[4]))
			_add_outcrop(m, oc)
			if not (oc["obstacle"] as Dictionary).is_empty():
				obstacles.append(oc["obstacle"])
		for p in [
			[-9.4, -4.1, 2.5, 7.3, -0.10, -0.30],
			[-13.1, -6.6, 1.74, 4.25, 0.27, -0.34],
			[10.5, -4.8, 2.18, 5.18, 0.10, 0.46],
		]:
			var pr := build_pillar(m, palette, origin, height_fn,
				float(p[0]), float(p[1]), float(p[2]), float(p[3]), float(p[4]), float(p[5]))
			obstacles.append(pr["obstacle"])
		obstacles.append(build_waystone(m, palette, origin, height_fn, 5.25, -1.8, -0.25))

	if owns_batch:
		m.commit_to(group, "VistaStatic_%d" % index, 150.0, 20.0, true)
		c.attach_to(group)
	return {"group": group, "obstacles": obstacles}


static func _add_outcrop(m: MeshBatcher.StaticMeshMerger, oc: Dictionary) -> void:
	m.add_sphere(oc["pos"] as Vector3, float((oc["size"] as Vector3).x) * 0.5,
		float((oc["size"] as Vector3).y) * 0.5, _mat(Color(0.55, 0.55, 0.52), "wall"),
		7, 5, true)


static var _mat_cache: Dictionary = {}


## Default terrain sampler used when a host does not inject one.
static func _world_ground(x: float, z: float) -> float:
	return WorldHeightfield.sample_height(x, z)


static func _sampler(height_fn: Callable) -> Callable:
	return height_fn if height_fn.is_valid() else _world_ground


static func _mat(tint: Color, surface: String) -> Material:
	## `StaticMeshMerger` buckets by material identity, so a fresh ShaderMaterial
	## per block would multiply draw calls instead of batching them.
	var key := "%s_%s" % [tint.to_html(), surface]
	if _mat_cache.has(key):
		return _mat_cache[key] as Material
	var m: Material
	if surface == "arch" or surface == "floor":
		m = PainterlyMaterialFactory.create_cut_stone_material(tint, surface)
	else:
		m = PainterlyMaterialFactory.create_cut_stone_material(tint, "wall")
	_mat_cache[key] = m
	return m


## ts:139-165 `ExpeditionVistas` constructor. One shared bucket set for every
## lookout, so the whole trail of vistas costs a handful of draw calls instead of
## one material bucket per vista.
static func build_all(parent: Node3D, places: Array, height_fn: Callable) -> Array[Dictionary]:
	var root := Node3D.new()
	root.name = "ExpeditionVistas"
	parent.add_child(root)
	var m := MeshBatcher.StaticMeshMerger.new()
	var c := MeshBatcher.StaticColliderBatch.new("ExpeditionVistaColliders")
	var out: Array[Dictionary] = []
	for i in range(places.size()):
		var p: Vector2 = places[i]
		out.append(build_vista(root, i, p, height_fn, m, c))
	m.commit_to(root, "ExpeditionVistaStatic", 165.0, 22.0, true)
	c.attach_to(root)
	return out