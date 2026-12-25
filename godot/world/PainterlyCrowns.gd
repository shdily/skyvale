class_name PainterlyCrowns
extends RefCounted
## 1:1 Port of Small Magic v2.2.1 `painterly/crowns.ts` & `painterly/cherry.ts` to Godot 4.8.
## Generates procedural camera-facing painterly brush-dab foliage (`ArrayMesh`) + gnarled bark trunks.
##
## Vertex Attribute Contract (shared with `res://shaders/painterly_dabs.gdshader`):
##   ARRAY_VERTEX  (Vector3): dab center in tree-local space (4 vertices per dab quad)
##   ARRAY_NORMAL  (Vector3): outward crown spherical normal for smooth painterly shading
##   ARRAY_TEX_UV  (Vector2): dabCorner (-1,-1), (1,-1), (1,1), (-1,1)
##   ARRAY_TEX_UV2 (Vector2): dabSize (w, h) in metres
##   ARRAY_COLOR   (Color):   (r, g, b, inner) — brush pigment RGB + inner-to-outer mask in alpha
##   ARRAY_CUSTOM0 (RGBA32F): (turn, seed, kind, sway) — kind: 0=leaf/blossom, 1=spruce needle, 2=underpaint/mass, 3=spruce underside

const SUN_DIR := Vector3(-0.5, 0.56, -0.66)

# Exact Small Magic v2.2.1 palettes (`crowns.ts` lines 53-55 + golden autumn harbor tree + `cherry.ts` lines 16-17)
static var GREEN_RAMP: Array[Color] = [
	Color.html("#0f4a3a"), Color.html("#1f7a3c"), Color.html("#4fa83a"),
	Color.html("#9fd040"), Color.html("#e2e85a"),
]
static var GREEN_GOLD: Color = Color.html("#f4d84a")

static var FAR_RAMP: Array[Color] = [
	Color.html("#134a3c"), Color.html("#256e40"), Color.html("#4f983e"),
	Color.html("#93c446"), Color.html("#d8e060"),
]
static var FAR_GOLD: Color = Color.html("#ecd658")

# Iconic golden-amber autumn broadleaf tree on Harbor Sunset right bank (`quay-water-1080p.png`)
static var AUTUMN_RAMP: Array[Color] = [
	Color.html("#6a2c16"), Color.html("#a64b1a"), Color.html("#d88024"),
	Color.html("#f2b638"), Color.html("#fde26e"),
]
static var AUTUMN_GOLD: Color = Color.html("#fff090")

static var PINE_RAMP: Array[Color] = [
	Color.html("#062a30"), Color.html("#0d4038"), Color.html("#1b5c40"),
	Color.html("#3c8448"), Color.html("#86b050"),
]

static var CHERRY_PINK: Color = Color.html("#ffd9eb")
static var CHERRY_MAUVE: Color = Color.html("#dda8ee")

static var _cache: Dictionary = {}  # key -> { "trunk": ArrayMesh, "foliage": ArrayMesh }
static var _mat_cache: Dictionary = {}  # key -> Material


class DabBuilder extends RefCounted:
	var _seed: int = 1
	var _verts := PackedVector3Array()
	var _norms := PackedVector3Array()
	var _uvs := PackedVector2Array()
	var _uv2s := PackedVector2Array()
	var _cols := PackedColorArray()
	var _custom0 := PackedFloat32Array()
	var _indices := PackedInt32Array()
	var _padding: float = 0.0

	func _init(seed_val: int) -> void:
		_seed = seed_val & 0x7fffffff

	func random() -> float:
		# Exact LCG from `crowns.ts` line 15 (masked to 32-bit unsigned)
		_seed = (1664525 * _seed + 1013904223) & 0xffffffff
		return float(_seed) / 4294967296.0

	func add(
		x: float, y: float, z: float,
		normal: Vector3, w: float, h: float,
		turn: float, seed_v: float, kind: float,
		inner: float, col: Color, sway: float
	) -> void:
		var base: int = _verts.size()
		var n: Vector3 = normal.normalized() if normal.length_squared() > 1e-6 else Vector3.UP
		var s_clamped: float = minf(seed_v, 0.999)
		var c_rgba := Color(col.r, col.g, col.b, clampf(inner, 0.0, 1.0))
		const CORNERS: Array[Vector2] = [
			Vector2(-1.0, -1.0), Vector2(1.0, -1.0), Vector2(1.0, 1.0), Vector2(-1.0, 1.0),
		]
		var pos := Vector3(x, y, z)
		var sz := Vector2(w, h)
		for corner in CORNERS:
			_verts.append(pos)
			_norms.append(n)
			_uvs.append(corner)
			_uv2s.append(sz)
			_cols.append(c_rgba)
			_custom0.append(turn)
			_custom0.append(s_clamped)
			_custom0.append(kind)
			_custom0.append(sway)
		_indices.append(base)
		_indices.append(base + 1)
		_indices.append(base + 2)
		_indices.append(base)
		_indices.append(base + 2)
		_indices.append(base + 3)
		_padding = maxf(_padding, sqrt(w * w + h * h))

	func build() -> ArrayMesh:
		var mesh := ArrayMesh.new()
		if _verts.is_empty():
			return mesh
		var arrays: Array = []
		arrays.resize(Mesh.ARRAY_MAX)
		arrays[Mesh.ARRAY_VERTEX] = _verts
		arrays[Mesh.ARRAY_NORMAL] = _norms
		arrays[Mesh.ARRAY_TEX_UV] = _uvs
		arrays[Mesh.ARRAY_TEX_UV2] = _uv2s
		arrays[Mesh.ARRAY_COLOR] = _cols
		arrays[Mesh.ARRAY_CUSTOM0] = _custom0
		arrays[Mesh.ARRAY_INDEX] = _indices
		var flags: int = Mesh.ARRAY_CUSTOM_RGBA_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT
		mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays, [], {}, flags)
		# Expand AABB by dab padding so camera-facing quads never clip near frustum edges
		var aabb: AABB = mesh.get_aabb()
		mesh.custom_aabb = aabb.grow(_padding + 0.5)
		return mesh


static func _sample_ramp(pal: Array[Color], t: float) -> Color:
	var tc: float = clampf(t, 0.0, 0.999) * float(pal.size() - 1)
	var i: int = int(floor(tc))
	var f: float = tc - float(i)
	return pal[i].lerp(pal[mini(i + 1, pal.size() - 1)], f)


static func _offset_hsl(col: Color, dh: float, dl: float) -> Color:
	var h: float = fposmod(col.h + dh, 1.0)
	var s: float = col.s
	var v: float = clampf(col.v + dl * 1.4, 0.04, 1.0)
	return Color.from_hsv(h, s, v, col.a)


static func _add_branch_cylinder(st: SurfaceTool, a: Vector3, b: Vector3, root_r: float, tip_r: float, segs: int = 6) -> void:
	var delta: Vector3 = b - a
	var length: float = delta.length()
	if length < 0.01:
		return
	var axis: Vector3 = delta / length
	var ref_v: Vector3 = Vector3.RIGHT if absf(axis.y) > 0.9 else Vector3.UP
	var u_ax: Vector3 = axis.cross(ref_v).normalized()
	var v_ax: Vector3 = axis.cross(u_ax).normalized()
	var b_ext: Vector3 = b + axis * (0.45 * tip_r)

	var bot_pts: Array[Vector3] = []
	var top_pts: Array[Vector3] = []
	var nrms: Array[Vector3] = []
	for s in range(segs):
		var ang: float = float(s) * TAU / float(segs)
		var dir: Vector3 = u_ax * cos(ang) + v_ax * sin(ang)
		bot_pts.append(a + dir * root_r)
		top_pts.append(b_ext + dir * tip_r)
		nrms.append(dir)

	for s in range(segs):
		var sn: int = (s + 1) % segs
		var u0: float = float(s) / float(segs)
		var u1: float = float(s + 1) / float(segs)
		st.set_normal(nrms[s]); st.set_uv(Vector2(u0, 0.0)); st.add_vertex(bot_pts[s])
		st.set_normal(nrms[sn]); st.set_uv(Vector2(u1, 0.0)); st.add_vertex(bot_pts[sn])
		st.set_normal(nrms[s]); st.set_uv(Vector2(u0, length)); st.add_vertex(top_pts[s])
		st.set_normal(nrms[sn]); st.set_uv(Vector2(u1, 0.0)); st.add_vertex(bot_pts[sn])
		st.set_normal(nrms[sn]); st.set_uv(Vector2(u1, length)); st.add_vertex(top_pts[sn])
		st.set_normal(nrms[s]); st.set_uv(Vector2(u0, length)); st.add_vertex(top_pts[s])


static func get_broadleaf_pack(compact: bool = false, autumn: bool = false) -> Dictionary:
	## Returns { "trunk": ArrayMesh, "foliage": ArrayMesh } for broadleaf tree (green or golden autumn).
	## Hero (compact=false) ~520 dabs (~1,040 tris); Far/Forest (compact=true) ~185 dabs (~370 tris).
	var key: String = "broadleaf_%s_%s" % ["c" if compact else "h", "aut" if autumn else "grn"]
	if _cache.has(key):
		return _cache[key] as Dictionary

	var sun: Vector3 = SUN_DIR.normalized()
	var dabs := DabBuilder.new(4201 if not autumn else 7719)
	var tips: Array[Vector3] = [
		Vector3(0.0, 4.4, 0.0),
		Vector3(1.85, 4.15, 0.95),
		Vector3(-1.75, 4.30, 0.85),
		Vector3(0.65, 3.95, -1.75),
		Vector3(-1.25, 4.05, -1.35),
	]
	var mid: Vector3 = tips[0]
	var pal: Array[Color] = AUTUMN_RAMP if autumn else (FAR_RAMP if compact else GREEN_RAMP)
	var gold_col: Color = AUTUMN_GOLD if autumn else (FAR_GOLD if compact else GREEN_GOLD)
	# Phase 5A: Refined impressionist dab scale (-28% radius, +45% density on hero trees -> silky oil-painted foliage!)
	# Each new brush carries multiple leaves. Keep the same projected
	# foliage cover with fewer, slightly wider dabs on both LODs.
	var leaf_sz: float = 0.58 if compact else 0.284
	var dens: float = 4.25 if compact else 20.8
	var squash: float = 0.80
	var sway: float = 0.60

	for idx in range(tips.size()):
		var r: float = 2.45 if idx == 0 else (1.85 + float(idx % 2) * 0.24)
		var c: Vector3 = tips[idx] + Vector3(0.0, 1.45 if idx == 0 else 0.18 + 0.42 * sin(float(idx) * 2.38), 0.0)
		var base_n: Vector3 = (c - mid).normalized() if idx > 0 else Vector3.UP
		# Soft ragged underpaint mass (kind = 2) anchoring the inner bough volume
		dabs.add(
			c.x, c.y - r * 0.08, c.z,
			base_n, r * 0.88, r * 0.80 * squash,
			dabs.random() * TAU, dabs.random(), 2.0,
			0.35, _sample_ramp(pal, 0.14 + 0.10 * dabs.random()), sway
		)
		var n_count: int = maxi(14, int(round(dens * r * r)))
		var total_i: int = int(round(float(n_count) * 1.25))
		for i in range(total_i):
			var edge: bool = i >= n_count
			var u: float = dabs.random() * 2.0 - 1.0
			var a: float = dabs.random() * TAU
			var s_u: float = sqrt(maxf(0.0, 1.0 - u * u))
			var k: float = (0.94 + 0.30 * dabs.random()) if edge else (0.38 + 0.62 * pow(dabs.random(), 0.333333))
			var px: float = c.x + cos(a) * s_u * r * k
			var py: float = c.y + u * r * squash * k
			var pz: float = c.z + sin(a) * s_u * r * k
			var local_n := Vector3(cos(a) * s_u, u, sin(a) * s_u)
			var whole_n: Vector3 = (Vector3(px - mid.x, py - mid.y, pz - mid.z)).normalized()
			var nrm: Vector3 = (local_n * 0.78 + whole_n * 0.61).normalized()
			var jitter: float = 0.20 * (dabs.random() - 0.5) + (0.05 if edge else 0.0)
			var tone: float = 0.20 + 0.50 * (nrm.dot(sun) * 0.5 + 0.5) + 0.22 * (nrm.y * 0.5 + 0.5) + jitter
			var col: Color = _sample_ramp(pal, tone)
			var is_gold: bool = tone > 0.68 and dabs.random() < (0.22 if autumn else 0.14)
			var dh: float = (dabs.random() - 0.5) * 0.025
			var dl: float = (dabs.random() - 0.5) * 0.04
			if is_gold:
				col = col.lerp(gold_col, 0.50)
			col = _offset_hsl(col, dh, dl)
			var w: float = leaf_sz * (0.76 + 0.58 * dabs.random()) * (0.82 if edge else 1.0)
			var inner_v: float = 1.0 if edge else (0.45 + 0.55 * minf(1.0, k))
			dabs.add(px, py, pz, nrm, w, w, dabs.random() * TAU, dabs.random(), 0.0, inner_v, col, sway)

	# Gnarled organic broadleaf trunk & primary boughs
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var foot := Vector3(0.0, -0.45, 0.0)
	var knee := Vector3(0.14, 1.55, -0.06)
	var fork := Vector3(-0.08, 3.25, 0.10)
	_add_branch_cylinder(st, foot, knee, 0.44, 0.32, 7)
	_add_branch_cylinder(st, knee, fork, 0.33, 0.24, 7)
	for idx in range(tips.size()):
		var tip: Vector3 = tips[idx]
		var bend: Vector3 = fork.lerp(tip, 0.55) + Vector3(0.0, -0.25, 0.0)
		_add_branch_cylinder(st, fork, bend, 0.19 if idx == 0 else 0.15, 0.11, 5)
		_add_branch_cylinder(st, bend, tip, 0.11, 0.05, 5)

	var pack: Dictionary = {
		"trunk": st.commit(),
		"foliage": dabs.build(),
	}
	_cache[key] = pack
	return pack


static func get_pine_pack(compact: bool = false) -> Dictionary:
	## 1:1 Port of `crowns.ts` `spruceCrown()`: tiered drooping conifer sprays + dark underside boughs.
	var key: String = "pine_%s" % ("c" if compact else "h")
	if _cache.has(key):
		return _cache[key] as Dictionary

	var sun: Vector3 = SUN_DIR.normalized()
	var dabs := DabBuilder.new(961)
	var h: float = 11.5
	var tiers: int = 7 if compact else 11
	var from_t: float = 0.20

	for k in range(tiers):
		var t: float = float(k) / float(maxi(1, tiers - 1))
		var y: float = h * (from_t + (1.0 - from_t) * t)
		var reach: float = pow(1.0 - t, 0.85) * h * 0.30 + 0.50
		var arms: int = 4 if compact else 6
		for j in range(arms):
			var a: float = (float(j) / float(arms)) * TAU + float(k) * 0.9 + dabs.random() * 0.45
			var dx: float = cos(a)
			var dz: float = sin(a)
			var b_len: float = reach * (0.76 + 0.38 * dabs.random())
			var steps: int = 2 if compact else maxi(2, int(round(b_len / 0.85)))
			for s_i in range(1, steps + 1):
				var u: float = float(s_i) / float(steps)
				var out: float = b_len * u * 0.92
				var droop: float = -b_len * 0.34 * sin(u * 2.4) + b_len * 0.10 * u * u
				var nrm := Vector3(dx * 0.6, 0.75, dz * 0.6).normalized()
				var needle_tone: float = 0.25 + 0.55 * u + 0.24 * (dabs.random() - 0.5)
				var col: Color = _sample_ramp(PINE_RAMP, needle_tone * (0.70 + 0.30 * (nrm.dot(sun) * 0.5 + 0.5)))
				var w: float = (1.38 if compact else 0.95) * (1.05 - 0.38 * u) * (0.85 + 0.30 * dabs.random())
				if s_i == 1 or not compact:
					var body: Color = PINE_RAMP[0].lerp(PINE_RAMP[1], 0.30 + 0.50 * u)
					dabs.add(
						dx * out * 0.89, y + droop - 0.08, dz * out * 0.89,
						nrm, w * (1.92 if compact else 1.72), w * 0.93,
						(dabs.random() - 0.5) * 0.3, dabs.random(), 3.0,
						0.40 + 0.50 * u, body, 0.30 + 0.45 * u
					)
				dabs.add(
					dx * out + (dabs.random() - 0.5) * 0.14,
					y + droop + (dabs.random() - 0.5) * 0.10,
					dz * out + (dabs.random() - 0.5) * 0.14,
					nrm, w * 1.29, w * 1.04,
					(dabs.random() - 0.5) * 0.65, dabs.random(), 1.0,
					0.45 + 0.55 * u, col, 0.30 + 0.50 * u
				)

	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	_add_branch_cylinder(st, Vector3(0.0, -0.45, 0.0), Vector3(0.0, h * 0.92, 0.0), 0.38, 0.06, 7)

	var pack: Dictionary = {
		"trunk": st.commit(),
		"foliage": dabs.build(),
	}
	_cache[key] = pack
	return pack


static func get_weeping_cherry_pack(compact: bool = false) -> Dictionary:
	## 1:1 Port of `cherry.ts` `buildLunarCherry()`: gnarled cherry trunk + scalloped blossom shoulders + pendant weeping racemes!
	var key: String = "cherry_%s" % ("c" if compact else "h")
	if _cache.has(key):
		return _cache[key] as Dictionary

	var dabs := DabBuilder.new(72191)
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)

	var foot := Vector3(0.0, -0.60, 0.0)
	var knee := Vector3(0.32, 1.45, 0.08)
	var fork := Vector3(-0.14, 3.15, 0.20)
	var elbow := Vector3(0.34, 4.45, 0.28)
	var crown := Vector3(0.04, 5.95, -0.26)
	_add_branch_cylinder(st, foot, knee, 0.58, 0.40, 7)
	_add_branch_cylinder(st, knee, fork, 0.42, 0.32, 7)
	_add_branch_cylinder(st, fork, elbow, 0.33, 0.24, 6)
	_add_branch_cylinder(st, elbow, crown, 0.24, 0.17, 6)

	var add_spray := func(center: Vector3, angle: float, radius: float, lift: float) -> void:
		var dir := Vector3(cos(angle), 0.0, sin(angle))
		var count: int = 14 if compact else 49
		var mass_cut: int = 5 if compact else 13
		for j in range(count):
			var mass: bool = j < mass_cut
			var a: float = TAU * dabs.random()
			var y: float = 2.0 * dabs.random() - 1.0
			var r_xy: float = sqrt(maxf(0.0, 1.0 - y * y))
			var n := Vector3(sin(a) * r_xy, y, cos(a) * r_xy)
			var off: Vector3 = n * (radius * (0.68 if mass else (0.85 + 0.23 * dabs.random())))
			off.y *= 0.54
			off.y -= 0.12 * radius * n.dot(dir)
			var p: Vector3 = center + off
			var w: float = radius * ((0.27 + 0.13 * dabs.random()) if mass else (0.088 + 0.095 * dabs.random()))
			w *= 1.14 if compact else 1.05
			var tone: float = 0.51 + lift + 0.25 * y + 0.073 * n.dot(dir) - (0.095 if mass else 0.0)
			var col: Color = CHERRY_MAUVE if dabs.random() < 0.23 else CHERRY_PINK
			var turn_v: float = (dabs.random() - 0.5) * (0.56 if mass else 2.8)
			dabs.add(p.x, p.y, p.z, n, w, w * (0.78 if mass else 0.93), turn_v, dabs.random(), 2.0 if mass else 0.0, clampf(tone, 0.08, 0.98), col, 0.44)

		# Cascading delicate weeping sakura racemes (`cherry.ts` lines 52-69)
		var strands: int = 3 if compact else 6
		for _j in range(strands):
			var a: float = angle + (dabs.random() - 0.5) * 3.1
			var n := Vector3(cos(a), -0.15, sin(a)).normalized()
			var start: Vector3 = center + n * (radius * (0.65 + dabs.random() * 0.33))
			var s_len: float = radius * (0.55 + 1.55 * pow(dabs.random(), 2.0))
			var phase: float = dabs.random()
			var steps: int = maxi(3, int(ceil(s_len / (0.43 if compact else 0.22))))
			for k in range(steps + 1):
				var t: float = float(k) / float(steps)
				var p: Vector3 = start + n * (0.24 * t + 0.093 * sin(5.0 * t + 7.0 * phase))
				p.y -= s_len * t
				p.x += 0.11 * (dabs.random() - 0.5)
				p.z += 0.11 * (dabs.random() - 0.5)
				var w: float = (0.22 - 0.11 * t) * (0.75 + 0.40 * dabs.random()) * (1.16 if compact else 1.05)
				var col: Color = CHERRY_MAUVE if dabs.random() < 0.23 else CHERRY_PINK
				var tone: float = 0.49 + lift - 0.06 * t + 0.09 * cos(10.0 * t + 9.0 * phase)
				var is_l: bool = (k % 3 == 0) and (t < 0.74)
				dabs.add(p.x, p.y, p.z, n, w, 1.19 * w, (dabs.random() - 0.5) * 1.4, phase, 2.0 if is_l else 0.0, clampf(tone, 0.08, 0.98), col, 0.50 + 0.68 * t)

	var branch_count: int = 7 if compact else 9
	for i in range(branch_count):
		var angle: float = float(i) * 2.4 + 0.32 * dabs.random()
		var out := Vector3(cos(angle), 0.0, sin(angle))
		var across := Vector3(-out.z, 0.0, out.x)
		var base_p: Vector3 = fork if i < 4 else (elbow if i < 7 else crown)
		var reach: float = 3.65 - 0.16 * float(i) + 0.50 * dabs.random()
		var tip: Vector3 = out * reach
		tip.y = 4.65 + 0.28 * float(i) + 0.42 * dabs.random()
		var bend: Vector3 = base_p.lerp(tip, 0.48) + across * 0.35 + Vector3(0.0, -0.25, 0.0)
		_add_branch_cylinder(st, base_p, bend, 0.20 - 0.008 * float(i), 0.115, 5)
		_add_branch_cylinder(st, bend, tip, 0.12, 0.045, 5)
		var spur: Vector3 = bend.lerp(tip, 0.56) - across * 0.85 + Vector3(0.0, 0.60, 0.0)
		_add_branch_cylinder(st, bend, spur, 0.095, 0.04, 4)
		add_spray.call(tip, angle, 1.25 + dabs.random() * 0.36, 0.012 * float(i))
		if not compact:
			add_spray.call(spur, angle - 0.42, 1.18 + dabs.random() * 0.28, 0.014 * float(i))

	var top_p := Vector3(0.32, 7.85, -0.22)
	_add_branch_cylinder(st, crown, top_p, 0.17, 0.048, 5)
	add_spray.call(top_p, 0.7, 1.65, 0.16)

	var pack: Dictionary = {
		"trunk": st.commit(),
		"foliage": dabs.build(),
	}
	_cache[key] = pack
	return pack


static func _call_factory_mat(method_name: String, args: Array) -> Material:
	if ResourceLoader.exists("res://shaders/PainterlyMaterialFactory.gd"):
		var res: Resource = load("res://shaders/PainterlyMaterialFactory.gd")
		if res is GDScript:
			for m in (res as GDScript).get_script_method_list():
				if str(m.get("name", "")) == method_name:
					var out: Variant = res.callv(method_name, args)
					if out is Material:
						return out as Material
					break
	return null


static func get_dabs_material(is_cherry: bool = false) -> Material:
	var key: String = "dabs_cherry" if is_cherry else "dabs_foliage"
	if _mat_cache.has(key):
		return _mat_cache[key] as Material
	var mat: Material = _call_factory_mat("create_dabs_material", [is_cherry])
	if mat == null:
		# Graceful fallback if called before painterly_dabs.gdshader finishes importing
		var fb := StandardMaterial3D.new()
		fb.vertex_color_use_as_albedo = true
		fb.roughness = 0.78
		fb.cull_mode = BaseMaterial3D.CULL_DISABLED
		mat = fb
	_mat_cache[key] = mat
	return mat


static func get_bark_material(is_cherry: bool = false) -> Material:
	var key: String = "bark_cherry" if is_cherry else "bark_wood"
	if _mat_cache.has(key):
		return _mat_cache[key] as Material
	var tint: Color = Color.html("#855064") if is_cherry else Color.html("#583c2a")
	var mat: Material = _call_factory_mat("create_joinery_material", [tint, "timber"])
	if mat is ShaderMaterial:
		mat.set_shader_parameter("living_bark",true)
	if mat == null:
		mat = _call_factory_mat("create_solid_material", [tint, 0.14, false, 0.55])
	if mat == null:
		var fb := StandardMaterial3D.new()
		fb.albedo_color = tint
		fb.roughness = 0.88
		mat = fb
	_mat_cache[key] = mat
	return mat


static func spawn_tree_multimesh(
	parent: Node3D,
	batch_name: String,
	kind: String,
	transforms: Array[Transform3D],
	compact: bool = false,
	cast_shadow_mode: int = GeometryInstance3D.SHADOW_CASTING_SETTING_ON,
	vis_range_end: float = 0.0,
	vis_margin: float = 16.0,
	visual_layers: int = 1
) -> void:
	## Spawns 2 ultra-lean MultiMeshInstance3Ds (bark trunk + painterly brush-dab canopy) for any tree group!
	if parent == null or transforms.is_empty():
		return
	var pack: Dictionary
	var is_cherry: bool = false
	match kind:
		"autumn":
			pack = get_broadleaf_pack(compact, true)
		"pine":
			pack = get_pine_pack(compact)
		"cherry":
			pack = get_weeping_cherry_pack(compact)
			is_cherry = true
		_:
			pack = get_broadleaf_pack(compact, false)

	var trunk_mesh: ArrayMesh = pack["trunk"]
	var foliage_mesh: ArrayMesh = pack["foliage"]
	if trunk_mesh != null:
		MeshBatcher.spawn_mesh_multimesh_batch(
			parent, batch_name + "_Trunk", trunk_mesh, get_bark_material(is_cherry),
			transforms, cast_shadow_mode, vis_range_end, vis_margin, visual_layers
		)
	if foliage_mesh != null:
		MeshBatcher.spawn_mesh_multimesh_batch(
			parent, batch_name + "_Dabs", foliage_mesh, get_dabs_material(is_cherry),
			transforms, cast_shadow_mode, vis_range_end, vis_margin, visual_layers
		)


# Actual camera distance selects painted foliage. The streaming chunk centre
# can be almost 91 m from a standing player. Never use it to choose a leaf LOD.
const OAK := preload("res://assets/flora/oak.res")
const OAK_MID := preload("res://assets/flora/oak_far.res")
const SPRUCE := preload("res://assets/flora/spruce.res")
const SPRUCE_MID := preload("res://assets/flora/spruce_far.res")
const SOURCE_SHADER := preload("res://shaders/source_crowns.gdshader")


class CrownRing extends Node3D:
	var rows: Array[Transform3D] = []
	var _batches: Array[MultiMesh] = []
	var _lod := PackedInt32Array()
	var _pine := false
	var _cherry := false
	var _high := false
	var _last := Transform3D.IDENTITY
	var _proj := Projection()
	var _first := true
	var _range := 0.0

	func configure(kind: String, transforms: Array[Transform3D], high: bool, radius: float, paint: Material) -> void:
		rows = transforms
		_high = high
		_range = radius
		_pine = kind == "pine"
		_cherry = kind == "cherry"
		_lod.resize(rows.size())
		_lod.fill(-1)
		var simple: Dictionary = PainterlyCrowns.get_pine_pack(true) if _pine else PainterlyCrowns.get_broadleaf_pack(true)
		if _cherry:
			simple = PainterlyCrowns.get_weeping_cherry_pack(true)
		var meshes: Array[ArrayMesh] = [
			SPRUCE if _pine else OAK, SPRUCE_MID if _pine else OAK_MID,
			simple.foliage, simple.trunk, simple.foliage
		]
		if _cherry:
			var blossom := PainterlyCrowns.get_weeping_cherry_pack(false)
			meshes[0] = blossom.foliage
			meshes[1] = simple.foliage
		# A small proxy casts into the shadow map independently of the eye.
		# Do not submit 13k faces per oak into every sun cascade.
		for i in meshes.size():
			var batch := MultiMesh.new()
			batch.transform_format = MultiMesh.TRANSFORM_3D
			batch.mesh = meshes[i]
			batch.instance_count = rows.size()
			batch.visible_instance_count = 0
			var branch := MultiMeshInstance3D.new()
			branch.name = ["Crown","Mid","Grove","Wood","Shade"][i]
			branch.multimesh = batch
			branch.material_override = paint if i < 2 and not _cherry else (PainterlyCrowns.get_bark_material(_cherry) if i == 3 else PainterlyCrowns.get_dabs_material(_cherry))
			branch.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_SHADOWS_ONLY if i == 4 else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			# Keep the fine leaf pass off the water camera. Shoreline trees
			# remain in the dedicated harbor batches used by the K01 mirror.
			branch.layers = 1 if i == 4 or (_cherry and i in [0,3]) else 4
			add_child(branch)
			_batches.append(batch)

	# Retain LOD hysteresis for surviving trees. A new MultiMesh has no
	# visible rows until it is populated; publish it in the current frame.
	func replace_rows(transforms: Array[Transform3D], high: bool, radius: float) -> void:
		var prior := {}
		for j in rows.size():
			prior[rows[j].origin] = _lod[j]
		rows = transforms
		_high = high
		_range = radius
		_lod.resize(rows.size())
		for j in rows.size():
			_lod[j] = prior.get(rows[j].origin,-1)
		for batch in _batches:
			if batch.instance_count < rows.size():
				batch.instance_count = ceili(float(rows.size())/32.)*32
			if rows.is_empty():
				batch.visible_instance_count = 0
		_first = true
		refresh_view()

	func _process(_delta: float) -> void:
		refresh_view()

	func refresh_view() -> void:
		if rows.is_empty() or not is_visible_in_tree():
			return
		var camera := get_viewport().get_camera_3d()
		if camera == null:
			return
		var view := camera.global_transform
		var projection := camera.get_camera_projection()
		if not _first and projection == _proj and view.origin.distance_squared_to(_last.origin)<1.44 and view.basis.z.dot(_last.basis.z)>0.998 and view.basis.x.dot(_last.basis.x)>0.998:
			return
		_first = false
		_last = view
		_proj = projection
		var frustum := camera.get_frustum()
		var visible_rows: Array[Vector2] = []
		var used := [0,0,0,0,0]
		for j in rows.size():
			var tf := global_transform * rows[j]
			var dist := view.origin.distance_to(tf.origin)
			if dist > _range + (8.0 if _lod[j] >= 0 else 0.0):
				_lod[j] = -1
				continue
			if dist < (58.0 if _high else 39.0):
				_batches[4].set_instance_transform(used[4],rows[j])
				used[4] += 1
			var centre := tf.origin+tf.basis.y*(6.5 if _pine else 4.7)
			var scale3 := tf.basis.get_scale().abs()
			var pad: float = (8.4 if _pine else 5.5)*scale3[scale3.max_axis_index()]+2.0+0.075*dist
			var inside := true
			for plane: Plane in frustum:
				if plane.distance_to(centre)>pad:
					inside = false
					break
			if inside:
				visible_rows.append(Vector2(dist - (5.0 if _lod[j] == 0 else (2.0 if _lod[j] == 1 else 0.0)),float(j)))
		visible_rows.sort()
		var cap := (3 if _high else 2) if _pine else 1
		var secondary := (9 if _high else 6) if _pine else (4 if _high else 3)
		for rank in visible_rows.size():
			var entry := visible_rows[rank]
			var j := int(entry.y)
			var level := 2
			if rank < cap and entry.x < (35.0 if _high else 24.0):
				level = 0
			elif rank < secondary and entry.x < (68.0 if _high else 49.0) + (4.0 if _lod[j] == 1 else 0.0):
				level = 1
			if _cherry:
				level = 0 if rank < 3 and entry.x < (60.0 if _high else 43.0) else 2
			_lod[j] = level
			var tf := rows[j]
			_batches[3].set_instance_transform(used[3],tf)
			used[3] += 1
			if level < 2 and not _cherry:
				# Match the existing branch sockets and collision footprint.
				tf.basis = tf.basis.scaled_local(Vector3(0.83,0.77,0.83) if _pine else Vector3(0.79,0.71,0.79))
			_batches[level].set_instance_transform(used[level],tf)
			used[level] += 1
		for k in _batches.size():
			_batches[k].visible_instance_count = used[k]


static func spawn_crown_ring(parent: Node3D, kind: String, transforms: Array[Transform3D], high: bool, radius: float) -> void:
	var existing := parent.get_node_or_null("Painted_" + kind) as CrownRing
	if existing != null:
		existing.replace_rows(transforms,high,radius)
		return
	if transforms.is_empty():
		return
	if not _mat_cache.has("source_crown"):
		var mat := ShaderMaterial.new()
		mat.shader = SOURCE_SHADER
		_mat_cache["source_crown"] = mat
	var ring := CrownRing.new()
	ring.name = "Painted_" + kind
	ring.configure(kind, transforms, high, radius, _mat_cache["source_crown"])
	parent.add_child(ring)
	ring.refresh_view()
