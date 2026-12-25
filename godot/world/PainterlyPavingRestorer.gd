class_name PainterlyPavingRestorer
extends RefCounted
## 1:1 Three.js Painterly Paving, Hand-Laid Flagstone, Portal Dais & Castle Hall Floor Restorer.
## Golden Sources (read-only):
##   CampPaving.ts, campSurfaceProfiles.json, AdventureCommons.ts, PortalPaving.ts,
##   painterly/masonry.ts, cutStone.ts, relief.ts, lodgePaint.ts, windStone.ts,
##   mirrorCauseway.ts, tideCourt.ts, strongholdHalls.ts, floorShadows.ts.
##
## Guarantees:
##   - 1 Draw Call per plaza / stepping-stone path / castle hall floor / portal dais / bridge deck!
##   - Strict Godot 4 CW outward front-face winding `[0, 2, 1, 0, 3, 2]` verified on every quad!
##   - Zero floating edges: ground-seated beveled aprons & stepped skirts anchor into terrain!
##   - Full PainterlyAtmosphere harmony (auto-registered shared material -> live uDusk/uClearDay/uNight/uSquall!).

const PAVING_SHADER_PATH := "res://shaders/painterly_paving_floor.gdshader"

const MODE_TOWN_FLAGSTONE: int = 0
const MODE_CASTLE_HALL: int = 1
const MODE_PORTAL_MOSAIC: int = 2
const MODE_SKY_IVORY: int = 3
const MODE_HARBOR_COBBLE: int = 4

const PART_DECK: float = 0.0
const PART_FLAGSTONE: float = 1.0
const PART_KERB: float = 2.0
const PART_BRONZE_INLAY: float = 3.0
const PART_GLAZED_INLAY: float = 4.0

# Exact castle hall architectural palettes ported from `strongholdHalls.ts` + `CastleHallBuilder.gd`
const CASTLE_THEMES: Dictionary = {
	"start": {
		"mode": MODE_CASTLE_HALL,
		"stone": Color(0.773, 0.702, 0.612),   # #c5b39c warm honed sandstone
		"mortar": Color(0.32, 0.30, 0.32),
		"inlay": Color(0.188, 0.337, 0.392),   # #305664 quay deep slate-teal
		"brass": Color(0.875, 0.690, 0.412),   # #dfb069 brushed gilt
		"kerb": Color(0.867, 0.796, 0.663),    # #ddcba9 cream sandstone trim
		"moss": 0.04,
		"wetness": 0.0,
	},
	"arch": {
		"mode": MODE_CASTLE_HALL,
		"stone": Color(0.749, 0.812, 0.851),   # #bfcfd9 orrery honed silver-limestone
		"mortar": Color(0.28, 0.34, 0.38),
		"inlay": Color(0.129, 0.431, 0.502),   # #216e80 emerald-teal enamel
		"brass": Color(0.812, 0.667, 0.412),   # #cfaa69 pale antique gold
		"kerb": Color(0.835, 0.875, 0.870),
		"moss": 0.06,
		"wetness": 0.04,
	},
	"deep": {
		"mode": MODE_CASTLE_HALL,
		"stone": Color(0.675, 0.588, 0.549),   # #ac968c weathered tempest sandstone-porphyry
		"mortar": Color(0.27, 0.24, 0.31),
		"inlay": Color(0.290, 0.239, 0.412),   # #4a3d69 imperial twilight slate
		"brass": Color(0.820, 0.620, 0.365),   # #d19e5d burnished copper-gold
		"kerb": Color(0.780, 0.675, 0.600),
		"moss": 0.05,
		"wetness": 0.06,
	},
	"sky": {
		"mode": MODE_SKY_IVORY,
		"stone": Color(0.925, 0.902, 0.855),   # #ece6da luminous carved ivory limestone
		"mortar": Color(0.49, 0.53, 0.60),
		"inlay": Color(0.173, 0.490, 0.651),   # #2c7da6 sky-blue glazed ceramic
		"brass": Color(0.910, 0.769, 0.408),   # #e8c468 celestial gold
		"kerb": Color(0.960, 0.945, 0.910),
		"moss": 0.0,
		"wetness": 0.0,
	},
}

static var _paving_shader_cache: Shader = null


static func _get_paving_shader() -> Shader:
	if _paving_shader_cache == null:
		_paving_shader_cache = load(PAVING_SHADER_PATH) as Shader
	return _paving_shader_cache


static func _det_hash(seed_val: float) -> float:
	var s: float = sin(seed_val * 127.1 + 311.7) * 43758.5453
	return s - floor(s)


static func _stone_warmth_color(seed_val: float, base_tint: Color, warmth_amp: float = 0.10) -> Color:
	# Exact `AdventureCommons.ts:473-474` warm-cream to golden-ochre stone tinting
	var w: float = sin(seed_val * 3.29) * warmth_amp
	return Color(
		clampf(base_tint.r * (1.01 + w), 0.0, 1.35),
		clampf(base_tint.g * (1.00 + w * 0.77), 0.0, 1.35),
		clampf(base_tint.b * (0.97 + w * 0.36), 0.0, 1.35),
		base_tint.a
	)


# ==============================================================================
# PUBLIC API 1: create_paving_material
# ==============================================================================

static func create_paving_material(
	paving_mode: int,
	tint: Color = Color.WHITE,
	moss_amount: float = 0.25,
	wetness: float = 0.0
) -> ShaderMaterial:
	## Creates a live-synced PainterlyAtmosphere ShaderMaterial for `painterly_paving_floor.gdshader`.
	## paving_mode:
	##   0 = Town Irregular Flagstones (CampPaving / wechat-ground.png)
	##   1 = Castle Hall Inlaid Ashlar & Marble (strongholdHalls.ts)
	##   2 = Portal & Sanctuary Concentric Mosaic (PortalPaving.ts / tideCourt.ts)
	##   3 = Sky City Carved Ivory Paving (windStone.ts)
	##   4 = Harbor & Bridge Cobblestone (quay / rainBridge)
	var mode_id: int = clampi(paving_mode, 0, 4)
	var mat := ShaderMaterial.new()
	mat.shader = _get_paving_shader()
	mat.set_shader_parameter("paving_mode", mode_id)
	mat.set_shader_parameter("quarry", preload("res://shaders/limestone_relief.res"))
	mat.set_shader_parameter("moss_amount", clampf(moss_amount, 0.0, 1.0))
	mat.set_shader_parameter("wetness", clampf(wetness, 0.0, 1.0))
	mat.set_shader_parameter("use_vertex_color", true)
	mat.set_shader_parameter("waterline", -9999.0)

	var base_stone := Color(0.855, 0.808, 0.706)
	var mortar_col := Color(0.39, 0.36, 0.31)
	var inlay_col := Color(0.20, 0.35, 0.42)
	var brass_col := Color(0.86, 0.65, 0.33)
	var edge_soft: float = 0.45
	var inlay_str: float = 0.40
	var sheen_str: float = 0.28
	var pat_scale: float = 1.0

	match mode_id:
		MODE_TOWN_FLAGSTONE:
			base_stone = Color(0.855, 0.804, 0.698) # #dacdb2 warm sandstone from AdventureCommons
			mortar_col = Color(0.41, 0.36, 0.29)
			inlay_col = Color(0.26, 0.42, 0.46)
			brass_col = Color(0.84, 0.64, 0.33)
			edge_soft = 0.58
			inlay_str = 0.25
			sheen_str = 0.22
		MODE_CASTLE_HALL:
			base_stone = Color(0.792, 0.737, 0.659) # #cabca8 honed hall sandstone
			mortar_col = Color(0.30, 0.29, 0.33)
			inlay_col = Color(0.19, 0.34, 0.40)
			brass_col = Color(0.88, 0.69, 0.41)
			edge_soft = 0.0
			inlay_str = 0.72
			sheen_str = 0.66
		MODE_PORTAL_MOSAIC:
			base_stone = Color(0.780, 0.757, 0.698) # #c7c1b2 sanctuary cut limestone
			mortar_col = Color(0.25, 0.30, 0.35)
			inlay_col = Color(0.18, 0.66, 0.73)     # recessed turquoise/jade rune enamel
			brass_col = Color(0.88, 0.67, 0.34)
			edge_soft = 0.18
			inlay_str = 0.88
			sheen_str = 0.52
		MODE_SKY_IVORY:
			base_stone = Color(0.925, 0.902, 0.855) # #ece6da luminous carved ivory
			mortar_col = Color(0.48, 0.52, 0.60)
			inlay_col = Color(0.18, 0.50, 0.68)     # sky-blue glazed ceramic trim
			brass_col = Color(0.91, 0.76, 0.40)
			edge_soft = 0.22
			inlay_str = 0.78
			sheen_str = 0.62
		MODE_HARBOR_COBBLE:
			base_stone = Color(0.735, 0.698, 0.648) # #bbb2a5 weathered warm coastal granite
			mortar_col = Color(0.26, 0.27, 0.30)
			inlay_col = Color(0.24, 0.38, 0.44)
			brass_col = Color(0.78, 0.58, 0.31)
			edge_soft = 0.32
			inlay_str = 0.20
			sheen_str = 0.58

	var final_stone := Color(base_stone.r * tint.r, base_stone.g * tint.g, base_stone.b * tint.b)
	mat.set_shader_parameter("stone_tint", final_stone)
	mat.set_shader_parameter("mortar_tint", mortar_col)
	mat.set_shader_parameter("inlay_tint", inlay_col)
	mat.set_shader_parameter("brass_tint", brass_col)
	mat.set_shader_parameter("edge_softness", edge_soft)
	mat.set_shader_parameter("inlay_strength", inlay_str)
	mat.set_shader_parameter("sheen_strength", sheen_str)
	mat.set_shader_parameter("pattern_scale", pat_scale)
	mat.set_shader_parameter("mosaic_radius", 12.0)

	PainterlyAtmosphere.register_shared_material(mat)
	return mat


# ==============================================================================
# INTERNAL GEOMETRY BUILDER (STRICT GODOT CW WINDING `[0, 2, 1, 0, 3, 2]`)
# ==============================================================================

class _PavingBuilder extends RefCounted:
	var verts := PackedVector3Array()
	var norms := PackedVector3Array()
	var uvs := PackedVector2Array()
	var cols := PackedColorArray()
	var custom0 := PackedFloat32Array()
	var indices := PackedInt32Array()

	func add_quad(
		a: Vector3, b: Vector3, c: Vector3, d: Vector3,
		ua: Vector2, ub: Vector2, uc: Vector2, ud: Vector2,
		ca: Color, cb: Color, cc: Color, cd: Color,
		part_kind: float, seed_v: float, scale_hint: float = 1.0,
		expected_n: Vector3 = Vector3.ZERO
	) -> void:
		var va: Vector3 = a
		var vb: Vector3 = b
		var vc: Vector3 = c
		var vd: Vector3 = d
		var n: Vector3 = (vb - va).cross(vd - va)
		if n.length_squared() < 1e-10:
			return
		n = n.normalized()

		var tu_b: Vector2 = ub
		var tu_d: Vector2 = ud
		var tc_b: Color = cb
		var tc_d: Color = cd
		if expected_n.length_squared() > 1e-6 and n.dot(expected_n) < 0.0:
			var tmp_v: Vector3 = vb
			vb = vd
			vd = tmp_v
			var tmp_u: Vector2 = tu_b
			tu_b = tu_d
			tu_d = tmp_u
			var tmp_c: Color = tc_b
			tc_b = tc_d
			tc_d = tmp_c
			n = -n

		var base: int = verts.size()
		verts.append(va)
		verts.append(vb)
		verts.append(vc)
		verts.append(vd)
		for _i in range(4):
			norms.append(n)
			custom0.append(part_kind)
			custom0.append(seed_v)
			custom0.append(scale_hint)
			custom0.append(1.0)
		uvs.append(ua)
		uvs.append(tu_b)
		uvs.append(uc)
		uvs.append(tu_d)
		cols.append(ca)
		cols.append(tc_b)
		cols.append(cc)
		cols.append(tc_d)

		# Strict Godot 4 CW outward front-face winding `[0, 2, 1, 0, 3, 2]`:
		# `(v2 - v0).cross(v1 - v0)` matches `(vb - va).cross(vd - va) == n`!
		indices.append(base)
		indices.append(base + 2)
		indices.append(base + 1)
		indices.append(base)
		indices.append(base + 3)
		indices.append(base + 2)

	func add_tri(
		a: Vector3, b: Vector3, c: Vector3,
		ua: Vector2, ub: Vector2, uc: Vector2,
		ca: Color, cb: Color, cc: Color,
		part_kind: float, seed_v: float, scale_hint: float = 1.0,
		expected_n: Vector3 = Vector3.ZERO
	) -> void:
		var va: Vector3 = a
		var vb: Vector3 = b
		var vc: Vector3 = c
		var tu_b: Vector2 = ub
		var tu_c: Vector2 = uc
		var tc_b: Color = cb
		var tc_c: Color = cc

		# Godot CW outward normal for triangle (va, vb, vc) is `(vc - va).cross(vb - va)`
		var n: Vector3 = (vc - va).cross(vb - va)
		if n.length_squared() < 1e-10:
			return
		n = n.normalized()

		if expected_n.length_squared() > 1e-6 and n.dot(expected_n) < 0.0:
			var tmp_v: Vector3 = vb
			vb = vc
			vc = tmp_v
			var tmp_u: Vector2 = tu_b
			tu_b = tu_c
			tu_c = tmp_u
			var tmp_c: Color = tc_b
			tc_b = tc_c
			tc_c = tmp_c
			n = -n

		var base: int = verts.size()
		verts.append(va)
		verts.append(vb)
		verts.append(vc)
		for _i in range(3):
			norms.append(n)
			custom0.append(part_kind)
			custom0.append(seed_v)
			custom0.append(scale_hint)
			custom0.append(1.0)
		uvs.append(ua)
		uvs.append(tu_b)
		uvs.append(tu_c)
		cols.append(ca)
		cols.append(tc_b)
		cols.append(tc_c)
		indices.append(base)
		indices.append(base + 1)
		indices.append(base + 2)

	func add_beveled_stone(
		center: Vector3,
		size: Vector3,
		yaw: float,
		part_kind: float,
		seed_v: float,
		base_tint: Color = Color.WHITE,
		bevel_top: float = 0.075,
		corner_cut: float = 0.14,
		pitch: float = 0.0,
		roll: float = 0.0
	) -> void:
		## 1:1 sculptural chamfered-corner beveled flagstone / kerb block (`campSurfaceProfiles.json` `paver` & `stone`).
		## 3 vertical rings (seated foot -> full shoulder -> beveled upper crown) + flat top cap,
		## shaded per `AdventureCommons.ts` `shadeProfile()` so oblique sunlight picks out every arris!
		var hw: float = maxf(size.x * 0.5, 0.04)
		var hh: float = maxf(size.y * 0.5, 0.015)
		var hd: float = maxf(size.z * 0.5, 0.04)
		var cs_x: float = minf(hw * 0.42, maxf(hw * corner_cut, 0.018))
		var cs_z: float = minf(hd * 0.42, maxf(hd * corner_cut, 0.018))
		var b_in_x: float = minf(hw * 0.24, bevel_top)
		var b_in_z: float = minf(hd * 0.24, bevel_top)

		# Deterministic slight asymmetry matching hand-hewn `campSurfaceProfiles.json` pavers
		var j0: float = (PainterlyPavingRestorer._det_hash(seed_v * 7.1 + 1.3) - 0.5) * 0.06
		var j1: float = (PainterlyPavingRestorer._det_hash(seed_v * 11.7 + 4.2) - 0.5) * 0.06
		var j2: float = (PainterlyPavingRestorer._det_hash(seed_v * 15.3 + 8.9) - 0.5) * 0.06
		var j3: float = (PainterlyPavingRestorer._det_hash(seed_v * 19.9 + 2.7) - 0.5) * 0.06

		# 8-vertex chamfered octagon perimeter in CCW order when viewed from +Y
		var poly2d: Array[Vector2] = [
			Vector2(-hw + cs_x * (1.0 + j0),  hd),
			Vector2( hw - cs_x * (1.0 - j1),  hd),
			Vector2( hw,                      hd - cs_z * (1.0 + j1)),
			Vector2( hw,                     -hd + cs_z * (1.0 - j2)),
			Vector2( hw - cs_x * (1.0 + j2), -hd),
			Vector2(-hw + cs_x * (1.0 - j3), -hd),
			Vector2(-hw,                     -hd + cs_z * (1.0 + j3)),
			Vector2(-hw,                      hd - cs_z * (1.0 - j0)),
		]

		var basis := Basis.from_euler(Vector3(pitch, yaw, roll))
		var xform := func(lx: float, ly: float, lz: float) -> Vector3:
			return center + basis * Vector3(lx, ly, lz)

		var ring_foot: Array[Vector3] = []
		var ring_mid: Array[Vector3] = []
		var ring_top: Array[Vector3] = []
		# Deep outward-flared stone foundation skirt (-0.16m): eliminates floating pillow-brick undersides on slopes!
		var y_foot: float = -hh - 0.16
		var y_mid: float = hh * 0.34
		var y_top: float = hh
		var top_scale_x: float = clampf((hw - b_in_x) / hw, 0.74, 0.97)
		var top_scale_z: float = clampf((hd - b_in_z) / hd, 0.74, 0.97)

		for pt in poly2d:
			ring_foot.append(xform.call(pt.x * 1.06, y_foot, pt.y * 1.06))
			ring_mid.append(xform.call(pt.x, y_mid, pt.y))
			ring_top.append(xform.call(pt.x * top_scale_x, y_top, pt.y * top_scale_z))

		var stone_tint: Color = PainterlyPavingRestorer._stone_warmth_color(seed_v, base_tint, 0.085)
		var col_foot := Color(stone_tint.r * 0.68, stone_tint.g * 0.68, stone_tint.b * 0.70, stone_tint.a)
		var col_mid := Color(stone_tint.r * 0.93, stone_tint.g * 0.93, stone_tint.b * 0.93, stone_tint.a)
		var col_bevel := Color(stone_tint.r * 1.12, stone_tint.g * 1.11, stone_tint.b * 1.09, stone_tint.a)
		var col_cap := Color(stone_tint.r * 1.00, stone_tint.g * 1.00, stone_tint.b * 1.00, stone_tint.a)

		var n_pts: int = poly2d.size()
		for i in range(n_pts):
			var j: int = (i + 1) % n_pts
			var p_mid_dir := Vector2((poly2d[i].x + poly2d[j].x) * 0.5, (poly2d[i].y + poly2d[j].y) * 0.5)
			var out_side: Vector3 = (basis * Vector3(p_mid_dir.x, 0.0, p_mid_dir.y)).normalized()
			var out_bev: Vector3 = (out_side * 0.72 + (basis * Vector3.UP) * 0.69).normalized()

			# Lower dressed side skirt
			add_quad(
				ring_foot[i], ring_foot[j], ring_mid[j], ring_mid[i],
				Vector2(0.0, 0.0), Vector2(1.0, 0.0), Vector2(1.0, 0.64), Vector2(0.0, 0.64),
				col_foot, col_foot, col_mid, col_mid,
				part_kind, seed_v, size.x, out_side
			)
			# Upper sunlit chamfer bevel facet
			add_quad(
				ring_mid[i], ring_mid[j], ring_top[j], ring_top[i],
				Vector2(0.0, 0.64), Vector2(1.0, 0.64), Vector2(1.0, 1.0), Vector2(0.0, 1.0),
				col_mid, col_mid, col_bevel, col_bevel,
				part_kind, seed_v, size.x, out_bev
			)

		# Flat top cap fan with exact [0..1] planar UVs and outward +Y normal
		var top_center: Vector3 = xform.call(0.0, y_top, 0.0)
		var up_n: Vector3 = (basis * Vector3.UP).normalized()
		for i in range(n_pts):
			var j: int = (i + 1) % n_pts
			var ui := Vector2(poly2d[i].x / (2.0 * hw) + 0.5, poly2d[i].y / (2.0 * hd) + 0.5)
			var uj := Vector2(poly2d[j].x / (2.0 * hw) + 0.5, poly2d[j].y / (2.0 * hd) + 0.5)
			add_tri(
				top_center, ring_top[j], ring_top[i],
				Vector2(0.5, 0.5), uj, ui,
				col_cap, col_cap, col_cap,
				part_kind, seed_v, size.x, up_n
			)

	func add_beveled_slab(
		center: Vector3,
		size: Vector3,
		yaw: float,
		part_kind: float,
		seed_v: float,
		base_tint: Color = Color.WHITE,
		bevel: float = 0.024,
		pitch: float = 0.0
	) -> void:
		## Crisp beveled rectangular architectural slab (hall runner inlays, bronze channels, step risers, kerbs).
		var hw: float = maxf(size.x * 0.5, 0.01)
		var hh: float = maxf(size.y * 0.5, 0.003)
		var hd: float = maxf(size.z * 0.5, 0.01)
		var bx: float = minf(bevel, hw * 0.30)
		var bz: float = minf(bevel, hd * 0.30)
		var by: float = minf(bevel * 0.7, hh * 0.45)

		var basis := Basis.from_euler(Vector3(pitch, yaw, 0.0))
		var xform := func(lx: float, ly: float, lz: float) -> Vector3:
			return center + basis * Vector3(lx, ly, lz)

		var foot: Array[Vector3] = [
			xform.call(-hw, -hh,  hd),
			xform.call( hw, -hh,  hd),
			xform.call( hw, -hh, -hd),
			xform.call(-hw, -hh, -hd),
		]
		var rim: Array[Vector3] = [
			xform.call(-hw, hh - by,  hd),
			xform.call( hw, hh - by,  hd),
			xform.call( hw, hh - by, -hd),
			xform.call(-hw, hh - by, -hd),
		]
		var cap: Array[Vector3] = [
			xform.call(-hw + bx, hh,  hd - bz),
			xform.call( hw - bx, hh,  hd - bz),
			xform.call( hw - bx, hh, -hd + bz),
			xform.call(-hw + bx, hh, -hd + bz),
		]

		var col_lo := Color(base_tint.r * 0.78, base_tint.g * 0.78, base_tint.b * 0.80, base_tint.a)
		var col_hi := Color(base_tint.r * 1.08, base_tint.g * 1.07, base_tint.b * 1.05, base_tint.a)
		var up_n: Vector3 = (basis * Vector3.UP).normalized()
		var side_dirs: Array[Vector3] = [
			(basis * Vector3(0.0, 0.0, 1.0)).normalized(),
			(basis * Vector3(1.0, 0.0, 0.0)).normalized(),
			(basis * Vector3(0.0, 0.0, -1.0)).normalized(),
			(basis * Vector3(-1.0, 0.0, 0.0)).normalized(),
		]

		for i in range(4):
			var j: int = (i + 1) % 4
			add_quad(
				foot[i], foot[j], rim[j], rim[i],
				Vector2(0.0, 0.0), Vector2(1.0, 0.0), Vector2(1.0, 0.75), Vector2(0.0, 0.75),
				col_lo, col_lo, base_tint, base_tint,
				part_kind, seed_v, size.x, side_dirs[i]
			)
			if bx > 0.001 or bz > 0.001:
				var bn: Vector3 = (side_dirs[i] * 0.65 + up_n * 0.76).normalized()
				add_quad(
					rim[i], rim[j], cap[j], cap[i],
					Vector2(0.0, 0.75), Vector2(1.0, 0.75), Vector2(1.0, 1.0), Vector2(0.0, 1.0),
					base_tint, base_tint, col_hi, col_hi,
					part_kind, seed_v, size.x, bn
				)

		# Top cap (+Y)
		add_quad(
			cap[0], cap[1], cap[2], cap[3],
			Vector2(0.0, 0.0), Vector2(1.0, 0.0), Vector2(1.0, 1.0), Vector2(0.0, 1.0),
			base_tint, base_tint, base_tint, base_tint,
			part_kind, seed_v, maxf(size.x, size.z), up_n
		)

	func add_annular_ring(
		r_inner: float, r_outer: float,
		y_inner: float, y_outer: float,
		segments: int,
		col_inner: Color, col_outer: Color,
		part_kind: float, seed_v: float,
		expected_up: bool = true
	) -> void:
		## Emits a clean radial annular ring with outward normal (top deck, stepped apron, bronze ring, glazed trim).
		var segs: int = maxi(8, segments)
		for i in range(segs):
			var a0: float = float(i) * TAU / float(segs)
			var a1: float = float(i + 1) * TAU / float(segs)
			var ca0: float = cos(a0)
			var sa0: float = sin(a0)
			var ca1: float = cos(a1)
			var sa1: float = sin(a1)

			var p_in0 := Vector3(ca0 * r_inner, y_inner, sa0 * r_inner)
			var p_in1 := Vector3(ca1 * r_inner, y_inner, sa1 * r_inner)
			var p_out0 := Vector3(ca0 * r_outer, y_outer, sa0 * r_outer)
			var p_out1 := Vector3(ca1 * r_outer, y_outer, sa1 * r_outer)

			var u0: float = float(i) / float(segs)
			var u1: float = float(i + 1) / float(segs)
			var mid_a: float = (a0 + a1) * 0.5
			var radial_out := Vector3(cos(mid_a), 0.0, sin(mid_a))
			var exp_n: Vector3 = Vector3.UP if expected_up else radial_out
			if absf(y_outer - y_inner) > 0.001 and absf(r_outer - r_inner) > 0.001:
				var dr: float = r_outer - r_inner
				var dy: float = y_outer - y_inner
				exp_n = (radial_out * (-dy) + Vector3.UP * dr).normalized()

			if r_inner <= 0.001:
				add_tri(
					Vector3(0.0, y_inner, 0.0), p_out0, p_out1,
					Vector2(0.5, 0.5), Vector2(0.5 + ca0 * 0.5, 0.5 + sa0 * 0.5), Vector2(0.5 + ca1 * 0.5, 0.5 + sa1 * 0.5),
					col_inner, col_outer, col_outer,
					part_kind, seed_v, r_outer, Vector3.UP
				)
			else:
				add_quad(
					p_in0, p_out0, p_out1, p_in1,
					Vector2(0.0, u0), Vector2(1.0, u0), Vector2(1.0, u1), Vector2(0.0, u1),
					col_inner, col_outer, col_outer, col_inner,
					part_kind, seed_v, r_outer - r_inner, exp_n
				)

	func commit() -> ArrayMesh:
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


# ==============================================================================
# PUBLIC API 2: build_flagstone_plaza (1 DRAW CALL!)
# ==============================================================================

static func build_flagstone_plaza(
	radius: float,
	stone_mode: int = 0,
	center_ring_radius: float = 0.0,
	border_kerb: bool = true,
	tint: Color = Color.WHITE
) -> MeshInstance3D:
	## Builds a sculptural 1-Draw-Call paved plaza with:
	##   - Ground-seated feathered stone apron (-0.36m skirt -> NEVER floats or shows sharp polygon cutoffs!)
	##   - Gently crowned multi-ring radial deck (24-32 sides)
	##   - Physical 3D beveled perimeter stone kerb blocks (optional `border_kerb`)
	##   - Sculpted center ring collar + recessed bronze ring (`center_ring_radius > 0`)
	##   - Mode-specific hand-laid beveled accent flagstones, glazed trim, or sanctuary mosaic details!
	var r: float = maxf(radius, 2.0)
	var mode_id: int = clampi(stone_mode, 0, 4)
	var segs: int = clampi(int(round(r * 2.4)), 24, 36)
	if mode_id == MODE_PORTAL_MOSAIC:
		segs = 24  # Exact PortalPaving.ts 24-sided steps

	var b := _PavingBuilder.new()
	var deck_edge_y: float = 0.055
	var deck_crown_y: float = 0.075 if mode_id != MODE_PORTAL_MOSAIC else 0.065
	var solid_c := Color(1.0, 1.0, 1.0, 1.0)
	var fade_mid := Color(0.96, 0.94, 0.90, 0.62)
	var fade_out := Color(0.90, 0.88, 0.84, 0.0)

	# 1. Multi-ring gently crowned main paving deck (0 -> r)
	var r_steps: Array[float] = [0.0, r * 0.28, r * 0.58, r * 0.84, r]
	var y_steps: Array[float] = [
		deck_crown_y,
		lerpf(deck_crown_y, deck_edge_y, 0.18),
		lerpf(deck_crown_y, deck_edge_y, 0.52),
		lerpf(deck_crown_y, deck_edge_y, 0.84),
		deck_edge_y,
	]
	for k in range(r_steps.size() - 1):
		b.add_annular_ring(
			r_steps[k], r_steps[k + 1],
			y_steps[k], y_steps[k + 1],
			segs, solid_c, solid_c,
			PART_DECK, 0.35 + float(k) * 0.13, true
		)

	# 2. Stepped ground-seated feathered apron skirt (r -> r + 1.15m, dipping to y = -0.36m!)
	var apron_mid_r: float = r + 0.42
	var apron_out_r: float = r + 1.15
	b.add_annular_ring(
		r, apron_mid_r,
		deck_edge_y, -0.04,
		segs, solid_c, fade_mid,
		PART_DECK, 0.71, true
	)
	b.add_annular_ring(
		apron_mid_r, apron_out_r,
		-0.04, -0.36,
		segs, fade_mid, fade_out,
		PART_DECK, 0.83, true
	)

	# 3. Physical Beveled Perimeter Stone Kerb (`border_kerb == true`)
	if border_kerb:
		var kerb_r: float = r - 0.16
		var circ: float = TAU * kerb_r
		var kerb_count: int = clampi(int(round(circ / 1.48)), 16, 56)
		var arc_len: float = (circ / float(kerb_count)) - 0.045
		var kerb_depth: float = 0.52 if mode_id != MODE_SKY_IVORY else 0.58
		var kerb_h: float = 0.175 if mode_id == MODE_TOWN_FLAGSTONE else 0.195

		for i in range(kerb_count):
			var a: float = (float(i) + 0.5) * TAU / float(kerb_count)
			var seed_v: float = _det_hash(float(i) * 13.7 + r * 3.1)
			# Subtle dipped entrance thresholds at 4 cardinal points on Town Plazas so avenues join cleanly
			var card_dist: float = minf(
				minf(absf(sin(a)), absf(cos(a))),
				1.0
			)
			var is_threshold: bool = (mode_id == MODE_TOWN_FLAGSTONE and r >= 7.0 and card_dist < 0.18)
			var k_h: float = kerb_h * (0.72 if is_threshold else (0.92 + 0.10 * seed_v))
			var k_y: float = deck_edge_y + (0.010 if is_threshold else 0.032) - k_h * 0.5
			var pos := Vector3(cos(a) * kerb_r, k_y, sin(a) * kerb_r)
			# Tangent direction around circle: align stone width along tangent (-a + PI/2)
			var yaw: float = -a + PI * 0.5 + (seed_v - 0.5) * (0.025 if mode_id == MODE_TOWN_FLAGSTONE else 0.008)
			var k_tint: Color = Color(1.04, 1.02, 0.98) if is_threshold else Color(0.98, 0.96, 0.93)
			b.add_beveled_stone(
				pos,
				Vector3(arc_len, k_h, kerb_depth),
				yaw,
				PART_KERB,
				seed_v,
				k_tint,
				0.056,
				0.10 if mode_id == MODE_TOWN_FLAGSTONE else 0.06
			)

	# 4. Center Ring Collar + Recessed Bronze Ring (`center_ring_radius > 0.0`)
	if center_ring_radius > 0.25 and center_ring_radius < r - 0.8:
		var cr: float = center_ring_radius
		var collar_count: int = clampi(int(round(TAU * cr / 0.92)), 12, 36)
		var c_arc: float = (TAU * cr / float(collar_count)) - 0.032
		for i in range(collar_count):
			var a: float = (float(i) + 0.5) * TAU / float(collar_count)
			var seed_v: float = _det_hash(float(i) * 19.3 + cr * 5.7)
			var kh: float = 0.145
			var pos := Vector3(cos(a) * cr, deck_crown_y + 0.036 - kh * 0.5, sin(a) * cr)
			b.add_beveled_stone(
				pos,
				Vector3(c_arc, kh, 0.42),
				-a + PI * 0.5,
				PART_KERB,
				seed_v,
				Color(1.03, 1.01, 0.97),
				0.055,
				0.08
			)
		# Recessed brushed bronze ring framing the center feature
		b.add_annular_ring(
			cr + 0.28, cr + 0.44,
			deck_crown_y + 0.014, deck_crown_y + 0.014,
			maxi(24, collar_count), Color.WHITE, Color.WHITE,
			PART_BRONZE_INLAY, 0.44, true
		)
		# Concentric ring of physically beveled radial keystone flagstones around center ring
		var key_r: float = cr + 1.02
		if key_r < r - 1.1:
			var key_n: int = clampi(int(round(TAU * key_r / 1.38)), 12, 32)
			var key_w: float = (TAU * key_r / float(key_n)) - 0.065
			for i in range(key_n):
				var a: float = (float(i) + 0.5) * TAU / float(key_n)
				var sv: float = _det_hash(float(i) * 23.1 + 7.4)
				var sh: float = 0.115
				var pos := Vector3(cos(a) * key_r, lerpf(deck_crown_y, deck_edge_y, key_r / r) + 0.016 - sh * 0.5, sin(a) * key_r)
				b.add_beveled_stone(
					pos,
					Vector3(key_w, sh, 0.96),
					-a + PI * 0.5 + (sv - 0.5) * 0.022,
					PART_FLAGSTONE,
					sv,
					Color(1.03, 1.00, 0.95),
					0.062,
					0.13
				)

	# 5. Mode-Specific Sculptural Hand-Laid Accents
	if mode_id == MODE_TOWN_FLAGSTONE:
		# Curated outer promenade ring & 4 cardinal avenue welcome flagstones (matching `wechat-ground.png`!)
		var outer_flag_r: float = r - 1.25
		if outer_flag_r > maxf(center_ring_radius + 1.8, 2.6):
			var of_n: int = clampi(int(round(TAU * outer_flag_r / 1.56)), 14, 42)
			var of_w: float = (TAU * outer_flag_r / float(of_n)) - 0.085
			for i in range(of_n):
				var a: float = (float(i) + 0.5) * TAU / float(of_n)
				var sv: float = _det_hash(float(i) * 31.7 + r)
				var sh: float = 0.095 + 0.012 * sv
				var rad_jit: float = (sv - 0.5) * 0.12
				var cur_r: float = outer_flag_r + rad_jit
				var pos := Vector3(cos(a) * cur_r, lerpf(deck_crown_y, deck_edge_y, cur_r / r) + 0.013 - sh * 0.5, sin(a) * cur_r)
				b.add_beveled_stone(
					pos,
					Vector3(of_w * (0.90 + 0.16 * sv), sh, 1.12 + 0.14 * sin(float(i) * 2.1)),
					-a + PI * 0.5 + (sv - 0.5) * 0.035,
					PART_FLAGSTONE,
					sv,
					Color(1.02, 0.99, 0.94),
					0.052,
					0.14
				)
		# 4 Cardinal threshold stepping stone tongues bridging plaza to incoming paths
		var start_r: float = maxf(center_ring_radius + 1.85, 2.2)
		var end_r: float = r - 0.55
		if end_r > start_r + 1.2:
			# Fit the four promenades between the two circular stone courses.
			# The underlay is mortar here, not an unrelated second tile pattern.
			var start := start_r - 0.18
			var stop := end_r - 1.36
			if center_ring_radius < 1.0:
				start = start_r
			for c_idx in range(4):
				var ca: float = float(c_idx) * (PI * 0.5)
				var dir_x: float = cos(ca)
				var dir_z: float = sin(ca)
				var perp_x: float = -dir_z
				var perp_z: float = dir_x
				var steps_n: int = clampi(roundi((stop - start) / 0.96), 1, 12)
				var pitch_z := (stop - start) / steps_n
				for s_i in range(steps_n):
					var rr: float = start + pitch_z * (s_i + 0.5)
					var yy: float = lerpf(deck_crown_y, deck_edge_y, rr / r)
					for side in [-1.0, 1.0]:
						var sv: float = _det_hash(float(c_idx * 41 + s_i * 13) + side * 5.3)
						var sw: float = 1.269 + 0.007 * (sv - 0.5)
						var sd: float = pitch_z - 0.015 + 0.007 * sin(float(s_i) * 1.9 + side)
						var sh: float = 0.095
						var lat: float = side * 0.64
						var sp := Vector3(dir_x * rr + perp_x * lat, yy + 0.014 - sh * 0.5, dir_z * rr + perp_z * lat)
						b.add_beveled_stone(
							sp,
							Vector3(sw, sh, sd),
							-ca + (PI * 0.5) + (sv - 0.5) * 0.012,
							PART_FLAGSTONE,
							sv,
							Color(1.04, 1.01, 0.96),
							0.022,
							0.069
						)
	elif mode_id == MODE_PORTAL_MOSAIC:
		# Recessed bronze concentric rings + 6-point compass radial bronze spears & turquoise runes
		b.add_annular_ring(r * 0.40, r * 0.43, deck_crown_y + 0.014, deck_crown_y + 0.014, 24, Color.WHITE, Color.WHITE, PART_BRONZE_INLAY, 0.25, true)
		b.add_annular_ring(r * 0.78, r * 0.82, deck_edge_y + 0.018, deck_edge_y + 0.018, 24, Color.WHITE, Color.WHITE, PART_BRONZE_INLAY, 0.55, true)
		b.add_annular_ring(r * 0.82, r * 0.88, deck_edge_y + 0.014, deck_edge_y + 0.014, 24, Color.WHITE, Color.WHITE, PART_GLAZED_INLAY, 0.72, true)
		for i in range(6):
			var a: float = float(i) * TAU / 6.0
			var mid_r: float = r * 0.59
			var sp_len: float = r * 0.34
			var pos := Vector3(cos(a) * mid_r, deck_crown_y + 0.012, sin(a) * mid_r)
			b.add_beveled_slab(pos, Vector3(0.22, 0.022, sp_len), -a + (PI * 0.5), PART_BRONZE_INLAY, float(i) * 0.17, Color.WHITE, 0.012)
	elif mode_id == MODE_SKY_IVORY:
		# Delicate sky-blue glazed ceramic courtyard ring framed by hairline gold fillets (`windStone.ts`)
		var band_in: float = r * 0.74
		var band_out: float = r * 0.81
		var by: float = lerpf(deck_crown_y, deck_edge_y, 0.78) + 0.014
		b.add_annular_ring(band_in - 0.09, band_in, by + 0.004, by + 0.004, segs, Color.WHITE, Color.WHITE, PART_BRONZE_INLAY, 0.31, true)
		b.add_annular_ring(band_in, band_out, by, by, segs, Color.WHITE, Color.WHITE, PART_GLAZED_INLAY, 0.52, true)
		b.add_annular_ring(band_out, band_out + 0.09, by + 0.004, by + 0.004, segs, Color.WHITE, Color.WHITE, PART_BRONZE_INLAY, 0.73, true)
	elif mode_id == MODE_CASTLE_HALL:
		# Recessed octagonal bronze inlay border
		b.add_annular_ring(r * 0.72, r * 0.75, deck_edge_y + 0.016, deck_edge_y + 0.016, 8, Color.WHITE, Color.WHITE, PART_BRONZE_INLAY, 0.41, true)

	var mat: ShaderMaterial = create_paving_material(
		mode_id,
		tint,
		0.14 if mode_id == MODE_TOWN_FLAGSTONE else (0.12 if mode_id == MODE_HARBOR_COBBLE else 0.03),
		0.26 if mode_id == MODE_HARBOR_COBBLE else 0.0
	)
	mat.set_shader_parameter("mosaic_radius", r)

	var mi := MeshInstance3D.new()
	mi.name = "PainterlyFlagstonePlaza_M%d" % mode_id
	mi.mesh = b.commit()
	mi.material_override = mat
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	return mi


# ==============================================================================
# PUBLIC API 3: build_stepping_stone_path (1 DRAW CALL!)
# ==============================================================================

static func build_stepping_stone_path(
	points: PackedVector3Array,
	width: float = 2.6,
	stone_mode: int = 0
) -> MeshInstance3D:
	## 1:1 Port of `AdventureCommons.ts:443-479` (`CampPaving` / `wechat-ground.png`)!
	## Lays organic hand-dressed 3D beveled flagstones & terrain-hugging sandy bedding strip
	## along any 3D polyline `points`, plus optional flanking beveled kerbs for architectural modes.
	var mode_id: int = clampi(stone_mode, 0, 4)
	var mi := MeshInstance3D.new()
	mi.name = "PainterlySteppingStonePath_M%d" % mode_id
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF

	var mat: ShaderMaterial = create_paving_material(
		mode_id,
		Color.WHITE,
		0.12 if mode_id == MODE_TOWN_FLAGSTONE else (0.14 if mode_id == MODE_HARBOR_COBBLE else 0.04),
		0.24 if mode_id == MODE_HARBOR_COBBLE else 0.0
	)
	mi.material_override = mat

	if points.size() < 2:
		mi.mesh = ArrayMesh.new()
		return mi

	var w: float = maxf(width, 0.85)
	var b := _PavingBuilder.new()

	# Build cumulative arc-length table for smooth sampling along the polyline
	var cum_len := PackedFloat32Array()
	cum_len.resize(points.size())
	cum_len[0] = 0.0
	var total_len: float = 0.0
	for i in range(1, points.size()):
		total_len += points[i].distance_to(points[i - 1])
		cum_len[i] = total_len

	if total_len < 0.15:
		mi.mesh = ArrayMesh.new()
		return mi

	var sample_path := func(dist: float) -> Dictionary:
		var d_clamped: float = clampf(dist, 0.0, total_len)
		var seg_i: int = 0
		while seg_i < points.size() - 2 and cum_len[seg_i + 1] < d_clamped:
			seg_i += 1
		var seg_d: float = maxf(cum_len[seg_i + 1] - cum_len[seg_i], 0.0001)
		var t: float = clampf((d_clamped - cum_len[seg_i]) / seg_d, 0.0, 1.0)
		var p: Vector3 = points[seg_i].lerp(points[seg_i + 1], t)
		var fwd_3d: Vector3 = (points[seg_i + 1] - points[seg_i]).normalized()
		var fwd_xz := Vector3(fwd_3d.x, 0.0, fwd_3d.z)
		if fwd_xz.length_squared() < 1e-6:
			fwd_xz = Vector3(0.0, 0.0, 1.0)
		else:
			fwd_xz = fwd_xz.normalized()
		var right_xz := Vector3(fwd_xz.z, 0.0, -fwd_xz.x).normalized()
		var slope_pitch: float = -asin(clampf(fwd_3d.y, -0.65, 0.65))
		return {"pos": p, "fwd": fwd_xz, "right": right_xz, "pitch": slope_pitch}

	# 1. Ground-seated recessed sandy-earth bedding ribbon beneath the flagstones
	#    (matches `AdventureCommons.ts:443-449` laneBed so gaps show rich recessed mortar/earth, NEVER gaps!)
	var bed_steps: int = maxi(4, int(ceil(total_len / 1.15)))
	var bed_inner_hw: float = w * 0.48
	var bed_outer_hw: float = w * 0.50 + 0.46
	var col_bed_c := Color(0.68, 0.59, 0.48, 0.88) if mode_id == MODE_TOWN_FLAGSTONE else Color(0.76, 0.74, 0.71, 0.94)
	var col_bed_e := Color(0.66, 0.58, 0.48, 0.0)
	var prev_s: Dictionary = {}
	for k in range(bed_steps + 1):
		var s: Dictionary = sample_path.call(total_len * float(k) / float(bed_steps))
		if k > 0:
			var p0: Vector3 = prev_s["pos"]
			var r0: Vector3 = prev_s["right"]
			var p1: Vector3 = s["pos"]
			var r1: Vector3 = s["right"]
			var v0: float = float(k - 1) / float(bed_steps)
			var v1: float = float(k) / float(bed_steps)
			# Center strip
			b.add_quad(
				p0 - r0 * bed_inner_hw + Vector3(0.0, 0.012, 0.0),
				p0 + r0 * bed_inner_hw + Vector3(0.0, 0.012, 0.0),
				p1 + r1 * bed_inner_hw + Vector3(0.0, 0.012, 0.0),
				p1 - r1 * bed_inner_hw + Vector3(0.0, 0.012, 0.0),
				Vector2(0.0, v0), Vector2(1.0, v0), Vector2(1.0, v1), Vector2(0.0, v1),
				col_bed_c, col_bed_c, col_bed_c, col_bed_c,
				PART_DECK, 0.22, w, Vector3.UP
			)
			# Left & right tapered ground-seated feathered earth aprons (dip deep to -0.24m!)
			b.add_quad(
				p0 - r0 * bed_outer_hw + Vector3(0.0, -0.24, 0.0),
				p0 - r0 * bed_inner_hw + Vector3(0.0, 0.012, 0.0),
				p1 - r1 * bed_inner_hw + Vector3(0.0, 0.012, 0.0),
				p1 - r1 * bed_outer_hw + Vector3(0.0, -0.24, 0.0),
				Vector2(0.0, v0), Vector2(1.0, v0), Vector2(1.0, v1), Vector2(0.0, v1),
				col_bed_e, col_bed_c, col_bed_c, col_bed_e,
				PART_DECK, 0.31, 0.5, Vector3.UP
			)
			b.add_quad(
				p0 + r0 * bed_inner_hw + Vector3(0.0, 0.012, 0.0),
				p0 + r0 * bed_outer_hw + Vector3(0.0, -0.24, 0.0),
				p1 + r1 * bed_outer_hw + Vector3(0.0, -0.24, 0.0),
				p1 + r1 * bed_inner_hw + Vector3(0.0, 0.012, 0.0),
				Vector2(0.0, v0), Vector2(1.0, v0), Vector2(1.0, v1), Vector2(0.0, v1),
				col_bed_c, col_bed_e, col_bed_e, col_bed_c,
				PART_DECK, 0.37, 0.5, Vector3.UP
			)
		prev_s = s

	# 2. Hand-laid 3D beveled irregular flagstones (`AdventureCommons.ts:451-479`!)
	var row_pitch: float = clampf(w * 0.44, 1.12, 1.66)
	var n_rows: int = maxi(1, int(floor(total_len / row_pitch)))
	var actual_pitch: float = total_len / float(n_rows)
	var col_count: int = 1 if w < 1.35 else (2 if w < 3.15 else 3)

	for r_i in range(n_rows):
		var dist_along: float = (float(r_i) + 0.5) * actual_pitch
		var st: Dictionary = sample_path.call(dist_along)
		var center_p: Vector3 = st["pos"]
		var fwd: Vector3 = st["fwd"]
		var right: Vector3 = st["right"]
		var slope_pitch: float = float(st["pitch"])
		var path_yaw: float = atan2(fwd.x, fwd.z)

		# Irregular column widths per row (exact `AdventureCommons.ts:452-455` formula!)
		var col_widths: Array[float] = []
		if col_count == 1:
			col_widths = [w * (0.76 + 0.12 * sin(float(r_i) * 1.9))]
		elif col_count == 2:
			var split: float = w * (0.50 + 0.095 * sin(float(r_i) * 1.78 + 0.6))
			col_widths = [split, w - split]
		else:
			var c_left: float = w * (0.33 + 0.055 * sin(float(r_i) * 1.70))
			var c_mid: float = w * (0.33 + 0.052 * sin(float(r_i) * 2.38 + 0.9))
			col_widths = [c_left, c_mid, w - c_left - c_mid]

		var edge_x: float = -w * 0.5 + (0.085 * sin(float(r_i) * 2.09) if mode_id == MODE_TOWN_FLAGSTONE else 0.0)
		for c_i in range(col_widths.size()):
			var cw: float = col_widths[c_i]
			var lat_off: float = edge_x + cw * 0.5
			if col_count == 1:
				lat_off = sin(float(r_i) * 2.35) * w * 0.14
			var seed_v: float = _det_hash(float(r_i) * 19.31 + float(c_i) * 7.56 + center_p.x * 0.37 + center_p.z * 0.29)
			var gap_x: float = 0.068 if mode_id == MODE_TOWN_FLAGSTONE else 0.044
			var gap_z: float = 0.082 if mode_id == MODE_TOWN_FLAGSTONE else 0.048
			var stone_w: float = maxf(cw - gap_x, 0.32)
			var stone_d: float = maxf(actual_pitch - gap_z + sin(seed_v * TAU) * 0.036, 0.42)
			var stone_h: float = 0.105 + 0.020 * seed_v
			var yaw_jit: float = (seed_v - 0.5) * (0.045 if mode_id == MODE_TOWN_FLAGSTONE else 0.012)
			var flip_pi: float = PI if ((r_i + c_i) % 2 == 1) else 0.0

			# Sleek ground-embedded flagstone seating (+0.024m proud of earth bed, -0.24m foundation skirt!)
			var stone_pos: Vector3 = center_p + right * lat_off + Vector3(0.0, 0.024 - stone_h * 0.5, 0.0)
			b.add_beveled_stone(
				stone_pos,
				Vector3(stone_w, stone_h, stone_d),
				path_yaw + flip_pi + yaw_jit,
				PART_FLAGSTONE,
				seed_v,
				Color(1.02, 1.00, 0.96),
				0.052 if mode_id == MODE_TOWN_FLAGSTONE else 0.040,
				0.14 if mode_id == MODE_TOWN_FLAGSTONE else 0.08,
				slope_pitch if flip_pi < 1.0 else -slope_pitch,
				0.0
			)
			edge_x += cw

		# Flanking beveled edge kerbs for architectural paths (castle/sanctuary/sky/harbor)
		if mode_id != MODE_TOWN_FLAGSTONE:
			var k_h: float = 0.175
			var k_w: float = 0.34
			for side in [-1.0, 1.0]:
				var k_seed: float = _det_hash(float(r_i) * 11.1 + side * 29.3)
				var kp: Vector3 = center_p + right * (side * (w * 0.5 + k_w * 0.45)) + Vector3(0.0, 0.065 - k_h * 0.5, 0.0)
				b.add_beveled_stone(
					kp,
					Vector3(k_w, k_h, actual_pitch - 0.036),
					path_yaw,
					PART_KERB,
					k_seed,
					Color(0.96, 0.95, 0.93),
					0.045,
					0.06,
					slope_pitch,
					0.0
				)

	mi.mesh = b.commit()
	return mi


# ==============================================================================
# PUBLIC API 4: build_castle_hall_floor (1 DRAW CALL!)
# ==============================================================================

static func build_castle_hall_floor(
	width: float,
	length: float,
	theme: String = "start"
) -> MeshInstance3D:
	## 1:1 Port of `strongholdHalls.ts:19-29, 90-115` inlaid sandstone/marble castle floor!
	## Top walkable surface sits cleanly at local `y = 0.0` (sub-slab down to `-0.36m`) so callers
	## align 100% flush with Jolt floor colliders. Merges running-bond slab deck, recessed bronze
	## border channels, inlaid nave runner + 45-deg diamond medallions, central compass medallion,
	## perimeter stone plinth molding, and front beveled threshold step risers into 1 DRAW CALL!
	var key: String = theme.strip_edges().to_lower()
	var pal: Dictionary = CASTLE_THEMES.get(key, CASTLE_THEMES["start"]) as Dictionary
	var mode_id: int = int(pal["mode"])

	var w: float = maxf(width, 6.0)
	var l: float = maxf(length, 8.0)
	var hw: float = w * 0.5
	var hl: float = l * 0.5
	var b := _PavingBuilder.new()

	# 1. Solid architectural main floor deck (top at y = 0.0, deep foundation skirt to -0.36m)
	b.add_beveled_slab(
		Vector3(0.0, -0.18, 0.0),
		Vector3(w, 0.36, l),
		0.0,
		PART_DECK,
		0.33,
		Color.WHITE,
		0.03
	)

	# 2. Recessed perimeter dressed stone plinth border along side & rear walls (subtle architectural frame)
	var trim_w: float = minf(0.68, w * 0.05)
	b.add_beveled_slab(Vector3(-hw + trim_w * 0.5, 0.006, 0.0), Vector3(trim_w, 0.024, l - 0.10), 0.0, PART_KERB, 0.14, Color(1.04, 1.02, 0.99), 0.015)
	b.add_beveled_slab(Vector3( hw - trim_w * 0.5, 0.006, 0.0), Vector3(trim_w, 0.024, l - 0.10), 0.0, PART_KERB, 0.27, Color(1.04, 1.02, 0.99), 0.015)
	b.add_beveled_slab(Vector3(0.0, 0.006, -hl + trim_w * 0.5), Vector3(w - trim_w * 2.0, 0.024, trim_w), 0.0, PART_KERB, 0.39, Color(1.04, 1.02, 0.99), 0.015)

	# 3. Twin Recessed Bronze & Enamel Architectural Border Channels (`strongholdHalls.ts:104-115`)
	var span_z: float = l - 1.6
	var nave_half: float = clampf(w * 0.095, 1.28, 2.35)
	var aisle_x: float = maxf(nave_half + 2.4, hw - 3.2)

	for side in [-1.0, 1.0]:
		# Primary nave recessed bronze channel + flanking glazed slate inlay strip
		b.add_beveled_slab(
			Vector3(side * (nave_half + 0.06), 0.005, 0.2),
			Vector3(0.115, 0.014, span_z),
			0.0, PART_BRONZE_INLAY, 0.42 + side * 0.1, Color.WHITE, 0.008
		)
		b.add_beveled_slab(
			Vector3(side * (nave_half + 0.21), 0.004, 0.2),
			Vector3(0.145, 0.012, span_z),
			0.0, PART_GLAZED_INLAY, 0.61 + side * 0.1, Color.WHITE, 0.008
		)
		# Outer aisle bronze architectural framing line
		if aisle_x < hw - trim_w - 0.6:
			b.add_beveled_slab(
				Vector3(side * aisle_x, 0.004, 0.0),
				Vector3(0.10, 0.012, span_z - 1.4),
				0.0, PART_BRONZE_INLAY, 0.78 + side * 0.08, Color.WHITE, 0.008
			)

	# 4. Inlaid Nave Runner Panels & 45-deg Rotated Bronze/Slate Diamond Medallions (`strongholdHalls.ts:109-115`)
	var panel_count: int = clampi(int(round(span_z / 3.2)), 6, 12)
	var panel_step: float = span_z / float(panel_count)
	var med_z: float = clampf(l * 0.11, 0.0, 4.2)  # Centerpiece mosaic position (aligns nicely with CastleHallBuilder astrolabe!)
	var med_r: float = clampf(minf(w, l) * 0.135, 2.2, 3.6)

	for i in range(panel_count):
		var pz: float = hl - 0.8 - (float(i) + 0.5) * panel_step
		var sv: float = _det_hash(float(i) * 17.3 + 4.1)
		# Skip diamond directly under central astrolabe medallion so rings shine cleanly
		if absf(pz - med_z) < med_r * 0.85:
			continue
		b.add_beveled_slab(
			Vector3(0.0, 0.003, pz),
			Vector3(nave_half * 1.94, 0.010, panel_step - 0.06),
			0.0, PART_GLAZED_INLAY, sv, Color(0.92, 0.94, 0.96), 0.006
		)
		# Outer brass 45-deg lozenge + inner enamel jewel lozenge
		b.add_beveled_slab(
			Vector3(0.0, 0.007, pz),
			Vector3(0.56, 0.008, 0.56),
			PI * 0.25, PART_BRONZE_INLAY, sv + 0.2, Color.WHITE, 0.005
		)
		b.add_beveled_slab(
			Vector3(0.0, 0.010, pz),
			Vector3(0.34, 0.006, 0.34),
			PI * 0.25, PART_GLAZED_INLAY, sv + 0.4, Color(1.12, 1.12, 1.12), 0.004
		)

	# 5. Central Octagonal Medallion Mosaic (`med_z`, `med_r`)
	var m_pos := Vector3(0.0, 0.010, med_z)
	# Outer & inner bronze compass rings around the medallion
	var oct_segs: int = 16
	for k in range(oct_segs):
		var a0: float = float(k) * TAU / float(oct_segs)
		var a1: float = float(k + 1) * TAU / float(oct_segs)
		var ca0: float = cos(a0)
		var sa0: float = sin(a0)
		var ca1: float = cos(a1)
		var sa1: float = sin(a1)
		# Glazed enamel octagonal field
		b.add_quad(
			m_pos + Vector3(ca0 * (med_r * 0.58), 0.0, sa0 * (med_r * 0.58)),
			m_pos + Vector3(ca0 * (med_r * 0.92), 0.0, sa0 * (med_r * 0.92)),
			m_pos + Vector3(ca1 * (med_r * 0.92), 0.0, sa1 * (med_r * 0.92)),
			m_pos + Vector3(ca1 * (med_r * 0.58), 0.0, sa1 * (med_r * 0.58)),
			Vector2(0.0, 0.0), Vector2(1.0, 0.0), Vector2(1.0, 1.0), Vector2(0.0, 1.0),
			Color.WHITE, Color.WHITE, Color.WHITE, Color.WHITE,
			PART_GLAZED_INLAY, float(k) / float(oct_segs), med_r, Vector3.UP
		)
		# Outer brushed bronze ring bezel
		b.add_quad(
			m_pos + Vector3(ca0 * (med_r * 0.92), 0.004, sa0 * (med_r * 0.92)),
			m_pos + Vector3(ca0 * (med_r * 1.02), 0.004, sa0 * (med_r * 1.02)),
			m_pos + Vector3(ca1 * (med_r * 1.02), 0.004, sa1 * (med_r * 1.02)),
			m_pos + Vector3(ca1 * (med_r * 0.92), 0.004, sa1 * (med_r * 0.92)),
			Vector2(0.0, 0.0), Vector2(1.0, 0.0), Vector2(1.0, 1.0), Vector2(0.0, 1.0),
			Color.WHITE, Color.WHITE, Color.WHITE, Color.WHITE,
			PART_BRONZE_INLAY, float(k) / float(oct_segs), 0.25, Vector3.UP
		)
	# 8 radial brass compass points around medallion
	for c_i in range(8):
		var a: float = float(c_i) * TAU / 8.0
		var r_mid: float = med_r * 0.74
		var ray_w: float = 0.14 if (c_i % 2 == 0) else 0.085
		b.add_beveled_slab(
			m_pos + Vector3(cos(a) * r_mid, 0.006, sin(a) * r_mid),
			Vector3(ray_w, 0.012, med_r * 0.38),
			-a + (PI * 0.5), PART_BRONZE_INLAY, float(c_i) * 0.125, Color.WHITE, 0.005
		)

	# 6. Monumental Beveled Front Threshold Step Risers (`strongholdHalls.ts:255-258` `threshold`!)
	var step_w: float = clampf(w * 0.28, 4.6, 7.6)
	var step_count: int = 3
	var step_depth: float = 0.68
	var step_rise: float = 0.095
	for s_i in range(step_count):
		var sz: float = hl + (float(s_i) + 0.5) * step_depth
		var top_y: float = -float(s_i) * step_rise
		var h_box: float = 0.38 - float(s_i) * 0.04
		var block_cols: int = 3
		var bw: float = step_w / float(block_cols)
		for bc in range(block_cols):
			var bx: float = (float(bc) + 0.5 - float(block_cols) * 0.5) * bw
			var sv: float = _det_hash(float(s_i * 19 + bc * 7 + 3))
			b.add_beveled_stone(
				Vector3(bx, top_y - h_box * 0.5, sz),
				Vector3(bw - 0.032, h_box, step_depth - 0.024),
				0.0, PART_KERB, sv, Color(0.98, 0.96, 0.93), 0.042, 0.04
			)

	var mat: ShaderMaterial = create_paving_material(
		mode_id,
		Color.WHITE,
		float(pal["moss"]),
		float(pal["wetness"])
	)
	mat.set_shader_parameter("stone_tint", pal["stone"] as Color)
	mat.set_shader_parameter("mortar_tint", pal["mortar"] as Color)
	mat.set_shader_parameter("inlay_tint", pal["inlay"] as Color)
	mat.set_shader_parameter("brass_tint", pal["brass"] as Color)
	mat.set_shader_parameter("inlay_strength", 0.78)
	mat.set_shader_parameter("sheen_strength", 0.72)

	var mi := MeshInstance3D.new()
	mi.name = "PainterlyCastleHallFloor_%s" % key
	mi.mesh = b.commit()
	mi.material_override = mat
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	return mi


# ==============================================================================
# BONUS 1:1 HELPERS (PortalPaving.ts Dais & Cavern/Mirror Bridge Deck)
# ==============================================================================

static func build_portal_dais(
	tiers: int = 3,
	outer_radius: float = 6.02,
	stone_mode: int = MODE_PORTAL_MOSAIC,
	tint: Color = Color.WHITE
) -> MeshInstance3D:
	## 1:1 Port of `PortalPaving.ts:5-24` 24-sided beveled stepped portal/sanctuary dais in 1 Draw Call!
	var n_tiers: int = clampi(tiers, 1, 5)
	var b := _PavingBuilder.new()
	const SIDES: int = 24
	var step_h: float = 0.20
	var top_y: float = 0.0
	var cur_outer: float = maxf(outer_radius, 2.2)

	for t_i in range(n_tiers):
		var bot_y: float = -0.08 if t_i == 0 else top_y
		top_y = float(t_i + 1) * step_h
		var inner_r: float = maxf(cur_outer - 0.24, 1.0)
		var next_outer: float = maxf(inner_r - 0.28, 0.8)
		var is_top: bool = (t_i == n_tiers - 1)
		var col_lo := Color(0.84, 0.84, 0.86, 1.0)
		var col_hi := Color(1.04, 1.03, 1.00, 1.0)

		# Beveled riser skirt (`cur_outer -> inner_r`)
		b.add_annular_ring(
			inner_r, cur_outer,
			top_y, bot_y,
			SIDES, col_hi, col_lo,
			PART_KERB, 0.25 + float(t_i) * 0.21, true
		)
		# Tread or final concentric astrolabe dial top cap
		if is_top:
			b.add_annular_ring(0.0, inner_r * 0.52, top_y, top_y, SIDES, Color.WHITE, Color.WHITE, PART_DECK, 0.5, true)
			b.add_annular_ring(inner_r * 0.52, inner_r, top_y, top_y, SIDES, Color.WHITE, Color.WHITE, PART_DECK, 0.7, true)
			b.add_annular_ring(inner_r - 0.16, inner_r - 0.03, top_y + 0.006, top_y + 0.006, SIDES, Color.WHITE, Color.WHITE, PART_BRONZE_INLAY, 0.9, true)
		else:
			b.add_annular_ring(next_outer, inner_r, top_y, top_y, SIDES, Color.WHITE, Color.WHITE, PART_DECK, 0.35 + float(t_i) * 0.15, true)
		cur_outer = next_outer

	var mat: ShaderMaterial = create_paving_material(stone_mode, tint, 0.08, 0.0)
	mat.set_shader_parameter("mosaic_radius", maxf(outer_radius * 0.82, 2.5))

	var mi := MeshInstance3D.new()
	mi.name = "PainterlyPortalDais"
	mi.mesh = b.commit()
	mi.material_override = mat
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	return mi


static func build_bridge_deck_paving(
	width: float,
	length: float,
	arch_rise: float = 0.0,
	stone_mode: int = MODE_CASTLE_HALL,
	tint: Color = Color.WHITE,
	with_rune_channels: bool = true
) -> MeshInstance3D:
	## 1:1 Port of `cavern-bridge-1080p.png` & `mirrorCauseway.ts` arched/flat bridge deck paving!
	## Renders running-bond arched deck + twin recessed bronze/turquoise diamond inlay channels
	## + beveled side coping kerbs in 1 SINGLE Draw Call!
	var w: float = maxf(width, 2.2)
	var l: float = maxf(length, 3.0)
	var hw: float = w * 0.5
	var hl: float = l * 0.5
	var segs_z: int = clampi(int(ceil(l / 1.5)), 6, 36)
	var b := _PavingBuilder.new()

	var arch_y := func(z_val: float) -> float:
		var u: float = clampf(z_val / maxf(hl, 0.01), -1.0, 1.0)
		return arch_rise * (1.0 - u * u)

	var deck_hw: float = hw - 0.32
	for i in range(segs_z):
		var z0: float = lerpf(-hl, hl, float(i) / float(segs_z))
		var z1: float = lerpf(-hl, hl, float(i + 1) / float(segs_z))
		var y0: float = arch_y.call(z0)
		var y1: float = arch_y.call(z1)
		var v0: float = float(i) / float(segs_z)
		var v1: float = float(i + 1) / float(segs_z)

		# Central paved deck segment
		b.add_quad(
			Vector3(-deck_hw, y0, z0), Vector3(deck_hw, y0, z0),
			Vector3(deck_hw, y1, z1), Vector3(-deck_hw, y1, z1),
			Vector2(0.0, v0), Vector2(1.0, v0), Vector2(1.0, v1), Vector2(0.0, v1),
			Color.WHITE, Color.WHITE, Color.WHITE, Color.WHITE,
			PART_DECK, 0.35, w, Vector3.UP
		)

		# Recessed bronze & turquoise diamond inlay channels (`cavern-bridge-1080p.png`!)
		if with_rune_channels:
			var ch_x: float = deck_hw - 0.38
			for side in [-1.0, 1.0]:
				var cx: float = side * ch_x
				b.add_quad(
					Vector3(cx - 0.14, y0 + 0.008, z0), Vector3(cx + 0.14, y0 + 0.008, z0),
					Vector3(cx + 0.14, y1 + 0.008, z1), Vector3(cx - 0.14, y1 + 0.008, z1),
					Vector2(0.0, v0), Vector2(1.0, v0), Vector2(1.0, v1), Vector2(0.0, v1),
					Color.WHITE, Color.WHITE, Color.WHITE, Color.WHITE,
					PART_GLAZED_INLAY, 0.52, 0.28, Vector3.UP
				)
				for rail_off in [-0.17, 0.17]:
					b.add_quad(
						Vector3(cx + rail_off - 0.032, y0 + 0.011, z0), Vector3(cx + rail_off + 0.032, y0 + 0.011, z0),
						Vector3(cx + rail_off + 0.032, y1 + 0.011, z1), Vector3(cx + rail_off - 0.032, y1 + 0.011, z1),
						Vector2(0.0, v0), Vector2(1.0, v0), Vector2(1.0, v1), Vector2(0.0, v1),
						Color.WHITE, Color.WHITE, Color.WHITE, Color.WHITE,
						PART_BRONZE_INLAY, 0.71, 0.06, Vector3.UP
					)
				if i % 2 == 0:
					var zm: float = (z0 + z1) * 0.5
					var ym: float = arch_y.call(zm)
					var slope_p: float = -atan2(y1 - y0, maxf(z1 - z0, 0.01))
					b.add_beveled_slab(
						Vector3(cx, ym + 0.014, zm),
						Vector3(0.18, 0.010, 0.18),
						PI * 0.25, PART_GLAZED_INLAY, float(i) * 0.13, Color(1.25, 1.35, 1.40), 0.005, slope_p
					)

		# Flanking dressed stone kerb coping blocks
		var zm_k: float = (z0 + z1) * 0.5
		var ym_k: float = arch_y.call(zm_k)
		var slope_k: float = -atan2(y1 - y0, maxf(z1 - z0, 0.01))
		var seg_len: float = sqrt((z1 - z0) * (z1 - z0) + (y1 - y0) * (y1 - y0))
		for side in [-1.0, 1.0]:
			var sv: float = _det_hash(float(i) * 13.7 + side * 5.9)
			b.add_beveled_stone(
				Vector3(side * (hw - 0.18), ym_k - 0.04, zm_k),
				Vector3(0.36, 0.24, seg_len - 0.03),
				0.0, PART_KERB, sv, Color(1.02, 1.00, 0.97), 0.042, 0.05, slope_k, 0.0
			)

	var mat: ShaderMaterial = create_paving_material(stone_mode, tint, 0.08, 0.10)
	if with_rune_channels:
		mat.set_shader_parameter("inlay_tint", Color(0.16, 0.68, 0.78))
		mat.set_shader_parameter("inlay_strength", 0.35)

	var mi := MeshInstance3D.new()
	mi.name = "PainterlyBridgeDeckPaving"
	mi.mesh = b.commit()
	mi.material_override = mat
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	return mi
