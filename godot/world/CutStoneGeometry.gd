class_name CutStoneGeometry
extends RefCounted
## 1:1 Port of Small Magic v2.2.1 `cutStone.ts` (`cutStoneArchGeometry`, `makeFlutedColumnGeometry`),
## `dawnCrossing.ts` (`CrossingStone`), `dawnBraziers.ts` (rolled-lip bronze bowls),
## `grottoGarden.ts` (stepped karst cliffs & split-vein rock lilies), and `grottoCascade.ts` (slender silk rills).
##
## Vertex Attribute Contract for `cutStone.ts` -> `painterly_cut_stone.gdshader`:
##   ARRAY_VERTEX  (Vector3): vertex position
##   ARRAY_NORMAL  (Vector3): face normal
##   ARRAY_TEX_UV  (Vector2): per-face [0..1] UV for exact metre edge joints & moonArch inlays
##   ARRAY_COLOR   (Color):   per-block pigment tint (white for uniform arches, tinted for CrossingStone courses)
##   ARRAY_CUSTOM0 (RGBA32F): (face_width_m, face_height_m, stone_seed, 1.0) -> `vCutSize`!

static var _arch_cache: Dictionary = {}


static func _push_cut_quad(
	verts: PackedVector3Array,
	norms: PackedVector3Array,
	uvs: PackedVector2Array,
	cols: PackedColorArray,
	custom0: PackedFloat32Array,
	indices: PackedInt32Array,
	a: Vector3, b: Vector3, c: Vector3, d: Vector3,
	seed_v: float, col: Color = Color.WHITE
) -> void:
	var base: int = verts.size()
	var w: float = (a.distance_to(b) + c.distance_to(d)) * 0.5
	var h: float = (a.distance_to(d) + b.distance_to(c)) * 0.5
	var n: Vector3 = (b - a).cross(d - a)
	n = n.normalized() if n.length_squared() > 1e-8 else Vector3.UP
	var corners: Array[Vector3] = [a, b, c, d]
	const COORDS: Array[Vector2] = [Vector2(0.0, 0.0), Vector2(1.0, 0.0), Vector2(1.0, 1.0), Vector2(0.0, 1.0)]
	for i in range(4):
		verts.append(corners[i])
		norms.append(n)
		uvs.append(COORDS[i])
		cols.append(col)
		custom0.append(w)
		custom0.append(h)
		custom0.append(seed_v)
		custom0.append(1.0)
	# Godot 4 front-face winding is CW when viewed from outward normal `n`:
	# `(v2 - v0).cross(v1 - v0) == (b - a).cross(d - a) == n` so `cull_back` keeps outward faces!
	indices.append(base)
	indices.append(base + 2)
	indices.append(base + 1)
	indices.append(base)
	indices.append(base + 3)
	indices.append(base + 2)


static func _commit_cut_mesh(
	verts: PackedVector3Array,
	norms: PackedVector3Array,
	uvs: PackedVector2Array,
	cols: PackedColorArray,
	custom0: PackedFloat32Array,
	indices: PackedInt32Array
) -> ArrayMesh:
	var mesh := ArrayMesh.new()
	if verts.is_empty():
		return mesh
	var arrays: Array = []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = verts
	arrays[Mesh.ARRAY_NORMAL] = norms
	arrays[Mesh.ARRAY_TEX_UV] = uvs
	arrays[Mesh.ARRAY_COLOR] = cols
	arrays[Mesh.ARRAY_CUSTOM0] = custom0
	arrays[Mesh.ARRAY_INDEX] = indices
	var flags: int = Mesh.ARRAY_CUSTOM_RGBA_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT
	mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays, [], {}, flags)
	return mesh


static func build_arch_mesh(
	radius: float,
	width: float,
	depth: float,
	profile: String = "pointed",
	segments: int = 13
) -> ArrayMesh:
	## Exact 1:1 port of `cutStone.ts:140-215` `cutStoneArchGeometry`.
	## Profiles: "pointed", "round", "vista", "lunar" (includes projecting intrados roll moulding!).
	var key: String = "%.3f_%.3f_%.3f_%s_%d" % [radius, width, depth, profile, segments]
	if _arch_cache.has(key):
		return _arch_cache[key] as ArrayMesh

	var verts := PackedVector3Array()
	var norms := PackedVector3Array()
	var uvs := PackedVector2Array()
	var cols := PackedColorArray()
	var custom0 := PackedFloat32Array()
	var indices := PackedInt32Array()

	var center: float = radius * 0.35
	var steps: int = maxi(8 if profile == "vista" else 5, int(ceil(radius * 1.45)))

	var add_wedge := func(front: Array, seed_v: float) -> void:
		var back: Array[Vector3] = []
		for p_v in front:
			var p: Vector3 = p_v as Vector3
			back.append(Vector3(p.x, p.y, -p.z))
		_push_cut_quad(verts, norms, uvs, cols, custom0, indices, front[0] as Vector3, front[1] as Vector3, front[2] as Vector3, front[3] as Vector3, seed_v)
		_push_cut_quad(verts, norms, uvs, cols, custom0, indices, back[3], back[2], back[1], back[0], seed_v)
		for j in range(4):
			var k: int = (j + 1) % 4
			_push_cut_quad(verts, norms, uvs, cols, custom0, indices, front[k] as Vector3, front[j] as Vector3, back[j], back[k], seed_v)

	if profile == "round":
		for i in range(segments):
			var a: float = float(i) * PI / float(segments)
			var b: float = float(i + 1) * PI / float(segments)
			var is_key: bool = (i == int(floor(float(segments) * 0.5)))
			var outer: float = radius + width * (0.68 if is_key else 0.5)
			var inner: float = radius - width * 0.5
			var seed_v: float = float((i * 37 + 9) % 53) / 53.0
			var z: float = depth * (0.57 if is_key else 0.5) + seed_v * 0.018
			add_wedge.call([
				Vector3(cos(b) * inner, sin(b) * inner, z),
				Vector3(cos(a) * inner, sin(a) * inner, z),
				Vector3(cos(a) * outer, sin(a) * outer, z),
				Vector3(cos(b) * outer, sin(b) * outer, z),
			], seed_v)
	else:
		var arc_pt := func(side: float, rad: float, t: float, z: float) -> Vector3:
			var a: float = acos(clampf(center / maxf(0.01, rad), -0.999, 0.999)) * t
			return Vector3(side * (rad * cos(a) - center), rad * sin(a), z)

		for side in [-1.0, 1.0]:
			for i in range(steps):
				var seed_v: float = float((i * 37 + int(side + 1.0) * 9) % 53) / 53.0
				var is_cap: bool = (i == steps - 1)
				var outer: float = radius + center + width * (0.65 if is_cap else 0.5)
				var inner: float = radius + center - width * 0.5
				var z: float = depth * (0.57 if is_cap else 0.5) + seed_v * 0.018
				var t0: float = float(i + (0 if side < 0.0 else 1)) / float(steps)
				var t1: float = float(i + (1 if side < 0.0 else 0)) / float(steps)
				var front: Array[Vector3] = [
					arc_pt.call(side, inner, t0, z),
					arc_pt.call(side, inner, t1, z),
					arc_pt.call(side, outer, t1, z),
					arc_pt.call(side, outer, t0, z),
				]
				add_wedge.call(front, seed_v)
				if profile == "lunar":
					# Projecting intrados roll moulding (`cutStone.ts:192-197`)
					var lip: float = z + 0.094
					var edge: float = inner - 0.165
					add_wedge.call([
						arc_pt.call(side, edge, t0, lip),
						arc_pt.call(side, edge, t1, lip),
						arc_pt.call(side, inner, t1, lip),
						arc_pt.call(side, inner, t0, lip),
					], 0.86)
				elif profile == "vista":
					var hood: float = outer + width * (0.36 if is_cap else 0.23)
					var lip: float = z + 0.095
					add_wedge.call([
						arc_pt.call(side, outer, t0, lip),
						arc_pt.call(side, outer, t1, lip),
						arc_pt.call(side, hood, t1, lip),
						arc_pt.call(side, hood, t0, lip),
					], 0.91)

	var mesh: ArrayMesh = _commit_cut_mesh(verts, norms, uvs, cols, custom0, indices)
	_arch_cache[key] = mesh
	return mesh


static func build_fluted_column_mesh(top_r: float, bot_r: float, height: float, flutes: int = 16) -> ArrayMesh:
	## 1:1 Port of `cutStone.ts:228-248` `makeFlutedColumnGeometry` with concave classical flutes.
	var radial: int = flutes * 4
	var rings: int = 6
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var grid: Array[Vector3] = []
	var uvs: Array[Vector2] = []
	grid.resize((rings + 1) * (radial + 1))
	uvs.resize((rings + 1) * (radial + 1))

	for r_i in range(rings + 1):
		var v: float = float(r_i) / float(rings)
		var y: float = lerpf(-height * 0.5, height * 0.5, v)
		var base_r: float = lerpf(bot_r, top_r, v)
		var y_norm: float = absf(y) / maxf(0.01, height * 0.5)
		var flute_mask: float = 1.0 - smoothstep(0.89, 0.97, y_norm)
		for s in range(radial + 1):
			var u: float = float(s) / float(radial)
			var ang: float = u * TAU
			var groove: float = cos(ang * float(flutes)) * 0.5 + 0.5
			var concave: float = pow(groove, 1.35)
			var rad: float = base_r * (1.0 - 0.168 * concave * flute_mask)
			var idx: int = r_i * (radial + 1) + s
			grid[idx] = Vector3(cos(ang) * rad, y, sin(ang) * rad)
			uvs[idx] = Vector2(u, v)

	for r_i in range(rings):
		for s in range(radial):
			var i00: int = r_i * (radial + 1) + s
			var i10: int = i00 + 1
			var i01: int = i00 + (radial + 1)
			var i11: int = i01 + 1
			st.set_uv(uvs[i00]); st.add_vertex(grid[i00])
			st.set_uv(uvs[i10]); st.add_vertex(grid[i10])
			st.set_uv(uvs[i01]); st.add_vertex(grid[i01])
			st.set_uv(uvs[i10]); st.add_vertex(grid[i10])
			st.set_uv(uvs[i11]); st.add_vertex(grid[i11])
			st.set_uv(uvs[i01]); st.add_vertex(grid[i01])

	st.generate_normals()
	return st.commit()


class CrossingStoneBuilder extends RefCounted:
	## 1:1 Port of `dawnCrossing.ts:76-140` `CrossingStone`.
	## Emits 1 single batched ArrayMesh of beveled ashlar blocks, bridge vaults, spandrels, piers & flagstones
	## carrying exact per-face `vCutSize(w, h, seed)` in `CUSTOM0` and per-stone pigment in `COLOR`.
	var _verts := PackedVector3Array()
	var _norms := PackedVector3Array()
	var _uvs := PackedVector2Array()
	var _cols := PackedColorArray()
	var _custom0 := PackedFloat32Array()
	var _indices := PackedInt32Array()
	var _seed: float = 0.0
	var _color: Color = Color.WHITE
	var _floor_cb: Callable

	func _init(floor_fn: Callable = Callable()) -> void:
		_floor_cb = floor_fn

	func _floor_y(z: float) -> float:
		if _floor_cb.is_valid():
			return float(_floor_cb.call(z))
		return 0.0

	func _begin(tint: Color) -> void:
		_color = tint
		_seed = fmod(_seed + 0.61803398875, 1.0)

	func _face(a: Vector3, b: Vector3, c: Vector3, d: Vector3) -> void:
		CutStoneGeometry._push_cut_quad(_verts, _norms, _uvs, _cols, _custom0, _indices, a, b, c, d, _seed, _color)

	func _sides(base_ring: Array[Vector3], top_ring: Array[Vector3]) -> void:
		for i in range(4):
			var j: int = (i + 1) % 4
			_face(base_ring[i], base_ring[j], top_ring[j], top_ring[i])

	func add_block(
		x: float, width: float, z_from: float, z_to: float,
		bottom: float, top: float, tint: Color, bevel: float = 0.0, slope: bool = true
	) -> void:
		var make_ring := func(h: float, inset: float) -> Array[Vector3]:
			var l: float = x - width * 0.5 + inset
			var r: float = x + width * 0.5 - inset
			var z0: float = z_from + inset
			var z1: float = z_to - inset
			var y0: float = h + (_floor_y(z0) if slope else 0.0)
			var y1: float = h + (_floor_y(z1) if slope else 0.0)
			return [Vector3(l, y0, z0), Vector3(l, y1, z1), Vector3(r, y1, z1), Vector3(r, y0, z0)]

		_begin(tint)
		var foot: Array[Vector3] = make_ring.call(bottom, 0.0)
		var rim: Array[Vector3] = make_ring.call(top - bevel, 0.0)
		var cap: Array[Vector3] = make_ring.call(top, bevel) if bevel > 0.0001 else rim
		_sides(foot, rim)
		if bevel > 0.0001:
			_sides(rim, cap)
		_face(cap[0], cap[1], cap[2], cap[3])
		_face(foot[3], foot[2], foot[1], foot[0])

	func add_vault(profile_yz: Array[Vector2], half_width: float, tint: Color) -> void:
		## Extrudes a 4-point (y, z) voussoir/spandrel section across [-half_width..+half_width].
		_begin(tint)
		var l: Array[Vector3] = []
		var r: Array[Vector3] = []
		for pt in profile_yz:
			l.append(Vector3(-half_width, pt.x, pt.y))
			r.append(Vector3(half_width, pt.x, pt.y))
		_face(l[3], l[2], l[1], l[0])
		_face(r[0], r[1], r[2], r[3])
		_sides(l, r)

	func build() -> ArrayMesh:
		return CutStoneGeometry._commit_cut_mesh(_verts, _norms, _uvs, _cols, _custom0, _indices)


static func build_dawn_brazier_bowl_mesh(turns: int = 16) -> ArrayMesh:
	## 1:1 Port of `dawnBraziers.ts:13-53`: wide shallow rolled-lip turned cast-bronze bowl
	## + triple decorative collar rings + side bail rings & lugs (no solid flame block!).
	var profile: Array[Vector2] = [
		Vector2(0.0, 0.0), Vector2(0.24, 0.0), Vector2(0.27, 0.028), Vector2(0.27, 0.070),
		Vector2(0.21, 0.090), Vector2(0.22, 0.115), Vector2(0.32, 0.132), Vector2(0.45, 0.248),
		Vector2(0.48, 0.275), Vector2(0.51, 0.295), Vector2(0.51, 0.365), Vector2(0.46, 0.365),
		Vector2(0.43, 0.298), Vector2(0.26, 0.160), Vector2(0.0, 0.160),
	]
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)

	# Lathe the bowl profile
	for p_i in range(profile.size() - 1):
		var a: Vector2 = profile[p_i]
		var b: Vector2 = profile[p_i + 1]
		var v0: float = float(p_i) / float(profile.size() - 1)
		var v1: float = float(p_i + 1) / float(profile.size() - 1)
		for s in range(turns):
			var th0: float = float(s) * TAU / float(turns)
			var th1: float = float((s + 1) % turns) * TAU / float(turns)
			var u0: float = float(s) / float(turns)
			var u1: float = float(s + 1) / float(turns)
			var p00 := Vector3(cos(th0) * a.x, a.y, sin(th0) * a.x)
			var p10 := Vector3(cos(th1) * a.x, a.y, sin(th1) * a.x)
			var p01 := Vector3(cos(th0) * b.x, b.y, sin(th0) * b.x)
			var p11 := Vector3(cos(th1) * b.x, b.y, sin(th1) * b.x)
			# Godot CW outward winding: `(p01 - p00) x (p10 - p00)` points outward along the bowl profile
			st.set_uv(Vector2(u0, v0)); st.add_vertex(p00)
			st.set_uv(Vector2(u1, v0)); st.add_vertex(p10)
			st.set_uv(Vector2(u0, v1)); st.add_vertex(p01)
			st.set_uv(Vector2(u1, v0)); st.add_vertex(p10)
			st.set_uv(Vector2(u1, v1)); st.add_vertex(p11)
			st.set_uv(Vector2(u0, v1)); st.add_vertex(p01)

	# Helper to append a torus ring onto the bowl
	var add_torus := func(center: Vector3, major_r: float, minor_r: float, seg_u: int, seg_v: int, rot_y90: bool) -> void:
		for i in range(seg_u):
			var u0: float = float(i) * TAU / float(seg_u)
			var u1: float = float((i + 1) % seg_u) * TAU / float(seg_u)
			for j in range(seg_v):
				var v0: float = float(j) * TAU / float(seg_v)
				var v1: float = float((j + 1) % seg_v) * TAU / float(seg_v)
				var pt := func(ua: float, va: float) -> Vector3:
					var rr: float = major_r + minor_r * cos(va)
					var px: float = cos(ua) * rr
					var py: float = sin(va) * minor_r
					var pz: float = sin(ua) * rr
					if rot_y90:
						# Proper +90 deg Z rotation (det = +1) so torus CW winding stays outward!
						return center + Vector3(-py, px, pz)
					return center + Vector3(px, py, pz)
				var q00: Vector3 = pt.call(u0, v0)
				var q10: Vector3 = pt.call(u1, v0)
				var q01: Vector3 = pt.call(u0, v1)
				var q11: Vector3 = pt.call(u1, v1)
				st.set_uv(Vector2(0.5, 0.5)); st.add_vertex(q00)
				st.set_uv(Vector2(0.5, 0.5)); st.add_vertex(q10)
				st.set_uv(Vector2(0.5, 0.5)); st.add_vertex(q01)
				st.set_uv(Vector2(0.5, 0.5)); st.add_vertex(q10)
				st.set_uv(Vector2(0.5, 0.5)); st.add_vertex(q11)
				st.set_uv(Vector2(0.5, 0.5)); st.add_vertex(q01)

	# Rolled lip, mid band, and foot ring
	add_torus.call(Vector3(0.0, 0.360, 0.0), 0.51, 0.024, turns, 6, false)
	add_torus.call(Vector3(0.0, 0.298, 0.0), 0.505, 0.013, turns, 5, false)
	add_torus.call(Vector3(0.0, 0.065, 0.0), 0.275, 0.016, turns, 5, false)
	# Twin hanging side bail rings
	add_torus.call(Vector3(0.535, 0.165, 0.0), 0.105, 0.019, 12, 5, true)
	add_torus.call(Vector3(-0.535, 0.165, 0.0), 0.105, 0.019, 12, 5, true)

	st.generate_normals()
	return st.commit()


static func build_brazier_flame_plume_mesh() -> ArrayMesh:
	## Multi-layer graceful crossed upright flame-tongue plume for `create_brazier_flame_material()`
	## (replaces solid clay cone blocks with animated flickering painterly fire tongues!).
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var specs: Array[Array] = [
		[0.0,  0.46, 0.98, Vector3(0.0, 0.0, 0.0)],
		[60.0, 0.42, 0.92, Vector3(0.02, 0.0, -0.02)],
		[120.0, 0.40, 0.86, Vector3(-0.02, 0.0, 0.02)],
		[30.0, 0.28, 0.68, Vector3(0.08, 0.0, 0.06)],
		[150.0, 0.26, 0.64, Vector3(-0.08, 0.0, -0.05)],
	]
	for sp in specs:
		var ang: float = deg_to_rad(float(sp[0]))
		var half_w: float = float(sp[1])
		var h: float = float(sp[2])
		var off: Vector3 = sp[3]
		var r_ax := Vector3(cos(ang), 0.0, sin(ang))
		var nrm := Vector3(-sin(ang), 0.0, cos(ang))
		var segs_y: int = 5
		for j in range(segs_y):
			var v0: float = float(j) / float(segs_y)
			var v1: float = float(j + 1) / float(segs_y)
			var w0: float = half_w * (1.0 - 0.55 * v0 * v0)
			var w1: float = half_w * (1.0 - 0.55 * v1 * v1)
			var p00: Vector3 = off - r_ax * w0 + Vector3(0.0, v0 * h, 0.0)
			var p10: Vector3 = off + r_ax * w0 + Vector3(0.0, v0 * h, 0.0)
			var p01: Vector3 = off - r_ax * w1 + Vector3(0.0, v1 * h, 0.0)
			var p11: Vector3 = off + r_ax * w1 + Vector3(0.0, v1 * h, 0.0)
			st.set_normal(nrm); st.set_uv(Vector2(0.0, v0)); st.add_vertex(p00)
			st.set_normal(nrm); st.set_uv(Vector2(0.0, v1)); st.add_vertex(p01)
			st.set_normal(nrm); st.set_uv(Vector2(1.0, v0)); st.add_vertex(p10)
			st.set_normal(nrm); st.set_uv(Vector2(1.0, v0)); st.add_vertex(p10)
			st.set_normal(nrm); st.set_uv(Vector2(0.0, v1)); st.add_vertex(p01)
			st.set_normal(nrm); st.set_uv(Vector2(1.0, v1)); st.add_vertex(p11)
	return st.commit()


static func build_grotto_karst_cliffs_mesh(specs: Array[Array]) -> ArrayMesh:
	## 1:1 Port of `grottoGarden.ts:16-49`: stepped karst cliff pillars descending below waterline
	## with broken top caps and flat per-face normals. Each spec: [x, z, w, d, top_h, seed, flat].
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	const N_SIDES: int = 10
	var slate_cols: Array[Color] = [
		Color.html("#344851"), Color.html("#34555c"), Color.html("#464c59"),
		Color.html("#496165"), Color.html("#475d67"),
	]

	for sp in specs:
		var cx: float = float(sp[0])
		var cz: float = float(sp[1])
		var w: float = float(sp[2])
		var d: float = float(sp[3])
		var top_h: float = float(sp[4])
		var seed_i: int = int(sp[5])
		var flat: bool = bool(sp[6]) if sp.size() > 6 else false
		var base_col: Color = slate_cols[absi(seed_i) % slate_cols.size()]
		var levels: Array[Vector2] = [
			Vector2(1.24, -4.5),
			Vector2(0.98, -4.5 + (top_h + 4.5) * 0.32),
			Vector2(0.84, -4.5 + (top_h + 4.5) * 0.61),
			Vector2(1.03, -4.5 + (top_h + 4.5) * 0.69),
			Vector2(1.02, top_h - 0.44),
			Vector2(0.86, top_h),
		]
		var rings: Array[Array] = []
		var sf: float = float(seed_i)
		for k in range(levels.size()):
			var rad: float = levels[k].x
			var hh: float = levels[k].y
			var ring: Array[Vector3] = []
			for j in range(N_SIDES):
				var a: float = float(j) * TAU / float(N_SIDES)
				var f: float = rad * (1.0 + 0.106 * sin(a * 4.0 + sf) + 0.064 * cos(3.0 * a + sf * 1.3 + float(k) * 0.45))
				var slope_off: float = (0.09 if flat else 0.19 * minf(w, d)) * sin(sf + 3.0 * a)
				ring.append(Vector3(cx + w * sin(a) * f, hh + slope_off, cz + d * cos(a) * f))
			rings.append(ring)

		var emit_tri := func(p0: Vector3, p1: Vector3, p2: Vector3) -> void:
			var n: Vector3 = (p1 - p0).cross(p2 - p0)
			n = n.normalized() if n.length_squared() > 1e-8 else Vector3.UP
			var avg_y: float = (p0.y + p1.y + p2.y) / 3.0
			var damp: float = 1.0 - smoothstep(-2.0, 1.2, avg_y)
			var cut: float = 1.0 - 0.19 * maxf(0.0, -n.y)
			var col := Color(
				base_col.r * cut * (1.0 - 0.46 * damp),
				base_col.g * cut * (1.0 - 0.23 * damp),
				base_col.b * cut * (1.0 - 0.15 * damp)
			)
			# Godot CW outward winding: emit (p0, p2, p1) so `(p1 - p0).cross(p2 - p0) == n` faces outward!
			st.set_normal(n); st.set_color(col); st.set_uv(Vector2(0.0, 0.0)); st.add_vertex(p0)
			st.set_normal(n); st.set_color(col); st.set_uv(Vector2(0.5, 1.0)); st.add_vertex(p2)
			st.set_normal(n); st.set_color(col); st.set_uv(Vector2(1.0, 0.0)); st.add_vertex(p1)

		for k in range(1, levels.size()):
			var bot: Array = rings[k - 1]
			var top_r: Array = rings[k]
			for j in range(N_SIDES):
				var jn: int = (j + 1) % N_SIDES
				emit_tri.call(bot[j], bot[jn], top_r[j])
				emit_tri.call(bot[jn], top_r[jn], top_r[j])
		var cap_ring: Array = rings[levels.size() - 1]
		var apex := Vector3(cx, top_h + 0.09, cz)
		for j in range(N_SIDES):
			var jn: int = (j + 1) % N_SIDES
			emit_tri.call(cap_ring[j], cap_ring[jn], apex)

	return st.commit()


static func build_grotto_lilies_mesh(spots: Array[Array]) -> ArrayMesh:
	## 1:1 Port of `grottoGarden.ts:61-96`: split-vein emerald foliage rosettes + 7-petal white/gold rock lilies!
	## Each spot: [Vector3 pos, float size, int seed].
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var flower_cols: Array[Color] = [
		Color.html("#fff2c1"), Color.html("#fff6df"), Color.html("#d4faf4"), Color.html("#fff2c1"),
	]
	var leaf_root := Color.html("#163d38")
	var leaf_tip_a := Color.html("#99d46a")
	var leaf_tip_b := Color.html("#37a281")
	var petal_tip := Color.html("#fffcdf")
	var stamen_root := Color.html("#ff7b2e")
	var stamen_tip := Color.html("#ffdd68")

	var add_blade := func(x: float, y: float, z: float, a: float, b_len: float, rise: float, width: float, c0: Color, c1: Color, arch: float) -> void:
		var ca: float = cos(a)
		var sa: float = sin(a)
		var prev_l := Vector3.ZERO
		var prev_c := Vector3.ZERO
		var prev_r := Vector3.ZERO
		var prev_col := c0
		for k in range(5):
			var t: float = float(k) * 0.25
			var half_w: float = width * (0.04 + pow(sin(t * PI), 0.74))
			var col: Color = c0.lerp(c1, t)
			var cx: float = x + ca * b_len * t
			var cy: float = y + rise * t + arch * sin(t * PI)
			var cz: float = z + sa * b_len * t
			var p_l := Vector3(cx - sa * half_w, cy, cz + ca * half_w)
			var p_c := Vector3(cx, cy + 0.26 * half_w, cz)
			var p_r := Vector3(cx + sa * half_w, cy, cz - ca * half_w)
			if k > 0:
				var nrm := Vector3.UP
				st.set_normal(nrm); st.set_color(prev_col * 0.85); st.add_vertex(prev_l)
				st.set_normal(nrm); st.set_color(prev_col * 1.12); st.add_vertex(prev_c)
				st.set_normal(nrm); st.set_color(col * 1.12); st.add_vertex(p_c)
				st.set_normal(nrm); st.set_color(prev_col * 0.85); st.add_vertex(prev_l)
				st.set_normal(nrm); st.set_color(col * 1.12); st.add_vertex(p_c)
				st.set_normal(nrm); st.set_color(col * 0.85); st.add_vertex(p_l)

				st.set_normal(nrm); st.set_color(prev_col * 1.12); st.add_vertex(prev_c)
				st.set_normal(nrm); st.set_color(prev_col); st.add_vertex(prev_r)
				st.set_normal(nrm); st.set_color(col); st.add_vertex(p_r)
				st.set_normal(nrm); st.set_color(prev_col * 1.12); st.add_vertex(prev_c)
				st.set_normal(nrm); st.set_color(col); st.add_vertex(p_r)
				st.set_normal(nrm); st.set_color(col * 1.12); st.add_vertex(p_c)
			prev_l = p_l
			prev_c = p_c
			prev_r = p_r
			prev_col = col

	for sp in spots:
		var pos: Vector3 = sp[0]
		var sz: float = float(sp[1])
		var seed_i: int = int(sp[2])
		var sf: float = float(seed_i)
		for j in range(7):
			var a: float = sf + float(j) * 2.4
			add_blade.call(pos.x, pos.y - 0.08, pos.z, a, sz * (0.70 + 0.25 * cos(a)), sz * (0.28 + 0.28 * sin(4.0 * a)), sz * 0.145, leaf_root, leaf_tip_a if (j % 3 == 0) else leaf_tip_b, sz * 0.40)
		var h: float = sz * (0.56 + 0.16 * sin(sf))
		for j in range(6):
			var a: float = sf * 0.45 + float(j) * (TAU / 6.0)
			add_blade.call(pos.x, pos.y + h, pos.z, a, 0.44 * sz, (0.18 + 0.09 * sin(float(j) * 2.69)) * sz, 0.16 * sz, flower_cols[absi(seed_i) % flower_cols.size()], petal_tip, -0.03 * sz)
			if j % 2 == 0:
				add_blade.call(pos.x, pos.y + h, pos.z, a + 0.33, 0.14 * sz, 0.24 * sz, 0.095 * sz, stamen_root, stamen_tip, 0.018 * sz)

	st.generate_normals()
	return st.commit()


static func build_slender_waterfall_rills_mesh(specs: Array[Array]) -> ArrayMesh:
	## 1:1 Port of `grottoCascade.ts:272-308`: smooth untwisted gracefully arching silk-ribbon waterfalls!
	## Uses consistent outward normal & smooth parabolic leap so ribbons NEVER twist or show jagged edges.
	## Each spec: [Vector3 start_pos, Vector3 end_pos, float half_width, float seed, optional float arch_out].
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	const SEGS_V: int = 18
	const SEGS_U: int = 4

	for sp in specs:
		var p0: Vector3 = sp[0]
		var p1: Vector3 = sp[1]
		var half_w: float = float(sp[2])
		var seed_v: float = float(sp[3])
		var arch_out: float = float(sp[4]) if sp.size() > 4 else 1.85
		var horiz := Vector3(p1.x - p0.x, 0.0, p1.z - p0.z)
		var fwd: Vector3 = horiz.normalized() if horiz.length_squared() > 1e-4 else Vector3(0.0, 0.0, 1.0)
		var right: Vector3 = Vector3.UP.cross(fwd).normalized()

		var grid_p: Array[Array] = []
		var grid_uv: Array[Array] = []
		for j in range(SEGS_V + 1):
			var v: float = float(j) / float(SEGS_V)  # 0 at cliff crest -> 1 at plunge pool
			# Parabolic horizontal launch: leaps forward gracefully at top, curves cleanly downward into pool
			var plunge := p0.y - p1.y > 16.0 and horiz.length_squared() > 49.0
			var horiz_t: float = sqrt(v) if plunge else sqrt(clampf(v * 1.08, 0.0, 1.0))
			var arch_bulge: float = sin(v * PI) * arch_out * (1.0 - 0.35 * v)
			if plunge:
				# Limit the bulge so the water never travels back upstream at the foot.
				arch_bulge = minf(arch_out,horiz.length()*0.11)*sin(v*PI)
			var cx: float = lerpf(p0.x, p1.x, horiz_t) + fwd.x * arch_bulge
			var cz: float = lerpf(p0.z, p1.z, horiz_t) + fwd.z * arch_bulge
			var cy: float = lerpf(p0.y, p1.y, v if plunge else v * v * 0.25 + v * 0.75)
			var w: float = half_w * lerpf(0.76, 1.24, v) * (1.0 + 0.08 * sin(seed_v + v * 4.5))
			var row_p: Array[Vector3] = []
			var row_uv: Array[Vector2] = []
			for k in range(SEGS_U + 1):
				var u: float = float(k) / float(SEGS_U)
				var s_u: float = (u - 0.5) * 2.0
				var crown: float = cos(s_u * PI * 0.5) * 0.16
				row_p.append(Vector3(cx, cy, cz) + right * (s_u * w) + fwd * crown)
				row_uv.append(Vector2(u, v))
			grid_p.append(row_p)
			grid_uv.append(row_uv)

		for j in range(SEGS_V):
			for k in range(SEGS_U):
				var a: Vector3 = grid_p[j][k]
				var b: Vector3 = grid_p[j][k + 1]
				var c: Vector3 = grid_p[j + 1][k]
				var d: Vector3 = grid_p[j + 1][k + 1]
				var ua: Vector2 = grid_uv[j][k]
				var ub: Vector2 = grid_uv[j][k + 1]
				var uc: Vector2 = grid_uv[j + 1][k]
				var ud: Vector2 = grid_uv[j + 1][k + 1]
				st.set_uv(ua); st.add_vertex(a)
				st.set_uv(ub); st.add_vertex(b)
				st.set_uv(uc); st.add_vertex(c)
				st.set_uv(ub); st.add_vertex(b)
				st.set_uv(ud); st.add_vertex(d)
				st.set_uv(uc); st.add_vertex(c)

	st.generate_normals()
	return st.commit()


# ==============================================================================
# windStone.ts:152-190 CourtBuilder primitives
# ==============================================================================
# The source ships a small batch builder with three primitives — quad, lathe and
# band — and writes its per-piece `finish` into the `aBrush` vertex attribute so
# cloth pieces can animate. StaticMeshMerger only buckets box/cylinder/sphere/
# prism/torus, so lathe-with-roughness had no equivalent here (an earlier note in
# this port claimed the two were interchangeable; that claim was wrong).


## windStone.ts:152-160 — revolve a 2D profile into a course of quads.
## `rough` adds a deterministic three-harmonic wobble so stone courses never read
## as perfect lathes. Returns the emitted arrays ready for SurfaceTool.
static func build_lathe(
	x: float, y: float, z: float,
	profile: Array,
	count: int = 16,
	phase: float = 0.0,
	rough: float = 0.0
) -> Dictionary:
	var verts: PackedVector3Array = PackedVector3Array()
	var uvs: PackedVector2Array = PackedVector2Array()
	var step := TAU / float(maxi(2, count))
	var max_r := 0.001
	for p in profile:
		max_r = maxf(max_r, float(p[0]))
	var span := step * max_r

	for i in range(count):
		for j in range(profile.size()):
			var a0 := phase + step * float(i)
			var a1 := phase + step * float(i + 1)
			var p0: Array = profile[j]
			var p1: Array = profile[(j + 1) % profile.size()]
			var r0 := _lathe_radius(phase, step, float(i), p0, rough)
			var r1 := _lathe_radius(phase, step, float(i), p1, rough)
			verts.append(Vector3(x + sin(a0) * r0, y + float(p0[1]), z + cos(a0) * r0))
			verts.append(Vector3(x + sin(a1) * r0, y + float(p0[1]), z + cos(a1) * r0))
			verts.append(Vector3(x + sin(a1) * r1, y + float(p1[1]), z + cos(a1) * r1))
			verts.append(Vector3(x + sin(a0) * r1, y + float(p1[1]), z + cos(a0) * r1))
			var u := span * float(i)
			var v := float(j) / float(maxi(1, profile.size()))
			uvs.append(Vector2(u, v))
			uvs.append(Vector2(u + span, v))
			uvs.append(Vector2(u + span, v + 0.1))
			uvs.append(Vector2(u, v + 0.1))
	return {"verts": verts, "uvs": uvs}


## windStone.ts:173-175 — a closed ring band (cornice, curb, moulding) built from
## the lathe primitive with a rectangular profile.
static func build_band(
	x: float, y: float, z: float,
	radius: float, width: float, height: float,
	segments: int = 24,
	rough: float = 0.0
) -> Dictionary:
	var profile := [
		[radius - width, 0.0], [radius, 0.0],
		[radius, height], [radius - width, height],
		[radius - width, 0.0],
	]
	return build_lathe(x, y, z, profile, segments, 0.0, rough)


## windStone.ts:157-159 — deterministic three-harmonic radius wobble so a lathe
## course never reads as a perfect revolve.
static func _lathe_radius(phase: float, step: float, index: int, profile_point: Array, rough: float) -> float:
	var a := phase + step * float(index)
	var wobble := 1.0 + rough * (
		0.58 * cos(7.0 * a + 0.7)
		+ 0.28 * sin(11.0 * a - 0.52)
		+ 0.14 * sin(3.0 * a + float(profile_point[1]) * 0.8))
	return maxf(0.001, float(profile_point[0])) * wobble
