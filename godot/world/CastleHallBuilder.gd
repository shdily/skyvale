class_name CastleHallBuilder
extends Node3D
## Grand, enterable, ZERO-wall-clipping Regional Castle Hall (28m x 36m).
## Phase 2 Performance Architecture:
##   - Merges ~190 masonry/roof/turret/battlement/stair/pillar primitives by Material via MeshBatcher
##     into <=10 MeshInstance3D draw calls (20x reduction!).
##   - Packs ALL exact Jolt 3D static Box/Cylinder/Ramp colliders under ONE StaticBody3D (layer 1)
##     preserving 100% zero wall-clipping, smooth rear stairs, and 5.6m open front gate!
## Supports 4 themed regional castles: start (晨汐石堡), arch (银叶森堡), deep (暮潮赤堡), sky (云帆天宫).

@export var castle_name: String = "晨汐石堡大厅"
@export var theme_id: String = "start"

const HALL_W: float = 28.0
const HALL_D: float = 36.0
const WALL_H: float = 10.6
const WALL_T: float = 1.6
const GATE_HALF_W: float = 2.8
const GATE_H: float = 6.2
const BALCONY_Y: float = 4.5

const THEME_PALETTES: Dictionary = {
	"start": {
		"name": "晨汐石堡大厅",
		"astrolabe": "晨汐训练星盘",
		"stone_wall": Color(0.84, 0.81, 0.74),
		"stone_dark": Color(0.62, 0.60, 0.56),
		"floor_stone": Color(0.76, 0.74, 0.68),
		"roof_slate": Color(0.22, 0.34, 0.54),
		"timber": Color(0.42, 0.28, 0.18),
		"carpet": Color(0.66, 0.15, 0.20),
		"gold": Color(0.88, 0.71, 0.32),
		"banner": Color(0.18, 0.46, 0.74),
		"light": Color(1.0, 0.80, 0.50),
		"core": Color(0.36, 0.88, 1.0),
	},
	"arch": {
		"name": "银叶森堡大厅",
		"astrolabe": "银叶共鸣星盘",
		"stone_wall": Color(0.82, 0.86, 0.81),
		"stone_dark": Color(0.48, 0.56, 0.52),
		"floor_stone": Color(0.72, 0.76, 0.71),
		"roof_slate": Color(0.18, 0.44, 0.38),
		"timber": Color(0.36, 0.28, 0.18),
		"carpet": Color(0.18, 0.48, 0.38),
		"gold": Color(0.90, 0.80, 0.44),
		"banner": Color(0.24, 0.62, 0.46),
		"light": Color(0.88, 1.0, 0.78),
		"core": Color(0.42, 0.96, 0.72),
	},
	"deep": {
		"name": "暮潮赤堡大厅",
		"astrolabe": "暮潮古迹星盘",
		"stone_wall": Color(0.76, 0.54, 0.44),
		"stone_dark": Color(0.50, 0.34, 0.30),
		"floor_stone": Color(0.66, 0.52, 0.44),
		"roof_slate": Color(0.32, 0.20, 0.34),
		"timber": Color(0.34, 0.20, 0.14),
		"carpet": Color(0.58, 0.18, 0.26),
		"gold": Color(0.95, 0.68, 0.26),
		"banner": Color(0.78, 0.34, 0.22),
		"light": Color(1.0, 0.72, 0.42),
		"core": Color(1.0, 0.68, 0.26),
	},
	"sky": {
		"name": "云帆天宫大厅",
		"astrolabe": "云帆观星星盘",
		"stone_wall": Color(0.94, 0.95, 0.98),
		"stone_dark": Color(0.72, 0.78, 0.88),
		"floor_stone": Color(0.88, 0.91, 0.96),
		"roof_slate": Color(0.24, 0.52, 0.84),
		"timber": Color(0.56, 0.44, 0.30),
		"carpet": Color(0.20, 0.46, 0.78),
		"gold": Color(0.98, 0.84, 0.40),
		"banner": Color(0.34, 0.72, 0.96),
		"light": Color(0.92, 0.96, 1.0),
		"core": Color(0.54, 0.90, 1.0),
	},
}

var _sconce_lights: Array[OmniLight3D] = []
var _sconce_base_energy: Array[float] = []
var _astrolabe_rings: Array[Node3D] = []
var _astrolabe_core: MeshInstance3D = null
var _interior_area: Area3D = null
var _player_inside: bool = false
var _time: float = 0.0
var _built: bool = false

static var _carpet_tex_cache: Dictionary = {}
static var _banner_tex_cache: Dictionary = {}
static var _banner_cloth_arrays_cache: Array = []
static var _carpet_strip_arrays_cache: Array = []
static var _octahedron_mesh_cache: ArrayMesh = null
static var _inner_meridian_mesh_cache: ArrayMesh = null


class AstrolabeInteractable extends Node3D:
	var title: String = "晨汐训练星盘"
	var radius: float = 4.6

	func _ready() -> void:
		add_to_group("interactable")
		add_to_group("castle_astrolabe")

	func get_interact_radius() -> float:
		return radius

	func get_interact_position() -> Vector3:
		return global_position + Vector3(0.0, 1.5, 0.0)

	func is_interactable_active() -> bool:
		return visible and is_inside_tree()

	func get_interact_prompt() -> Dictionary:
		return {
			"id": "castle-astrolabe-" + name,
			"title": title,
			"subtitle": "伙伴 AI 模型训练与超参调优工坊",
			"action": "伙伴训练",
			"key": "F",
			"type": "training",
			"accent": "65cfe1",
		}

	func interact(_actor: Node3D) -> void:
		var tree := Engine.get_main_loop() as SceneTree
		var ws: Node = tree.root.get_node_or_null("WorldState") if (tree != null and tree.root != null) else null
		if ws != null:
			var comp_id: String = str(ws.get("active_companion"))
			ws.emit_signal("training_requested", comp_id)
			ws.emit_signal("toast_requested", "%s已启动 — 当前伙伴：%s" % [title, comp_id])


static func get_castle_registry() -> Array[Dictionary]:
	## Authoritative registry of all 4 enterable castles for travel chart & automated collision QA.
	return [
		{
			"id": "bellwind-citadel",
			"name": "晨汐石堡大厅",
			"theme": "start",
			"region_id": "sector-start",
			"chunk": Vector2i(0, -1),
			"world_pos": Vector3(42.0, 8.2, -32.0),
			"entry_pos": Vector3(42.0, 8.45, -20.0),
		},
		{
			"id": "arch-citadel",
			"name": "银叶森堡大厅",
			"theme": "arch",
			"region_id": "sector-arch",
			"chunk": Vector2i(4, -1),
			"world_pos": Vector3(568.0, 10.5, -72.0),
			"entry_pos": Vector3(568.0, 10.75, -60.0),
		},
		{
			"id": "deep-citadel",
			"name": "暮潮赤堡大厅",
			"theme": "deep",
			"region_id": "sector-deep",
			"chunk": Vector2i(-4, -4),
			"world_pos": Vector3(-452.0, 13.5, -456.0),
			"entry_pos": Vector3(-452.0, 13.75, -444.0),
		},
		{
			"id": "sky-citadel",
			"name": "云帆天宫大厅",
			"theme": "sky",
			"region_id": "sector-sky",
			"chunk": Vector2i(0, -3),
			"world_pos": Vector3(72.0, 116.0, -330.0),
			"entry_pos": Vector3(72.0, 116.25, -318.0),
		},
	]


func configure_theme(theme: String, display_name: String = "") -> void:
	theme_id = theme if THEME_PALETTES.has(theme) else "start"
	var pal: Dictionary = THEME_PALETTES[theme_id]
	castle_name = display_name if display_name != "" else str(pal["name"])


func _ready() -> void:
	if not _built:
		build_castle()


func _call_factory_mat(method_name: String, args: Array) -> Material:
	if ResourceLoader.exists("res://shaders/PainterlyMaterialFactory.gd"):
		var script_res: Resource = load("res://shaders/PainterlyMaterialFactory.gd")
		if script_res is GDScript:
			for m in (script_res as GDScript).get_script_method_list():
				if str(m.get("name", "")) == method_name:
					var mat: Variant = script_res.callv(method_name, args)
					if mat is Material:
						return mat as Material
					break
	return null


func _make_solid_mat(tint: Color, moss: float = 0.0, is_rock: bool = true, scale_uv: float = 1.0) -> Material:
	var mat: Material = _call_factory_mat("create_solid_material", [tint, moss, is_rock, scale_uv])
	if mat != null:
		return mat
	var fallback := StandardMaterial3D.new()
	fallback.albedo_color = tint
	fallback.roughness = 0.84 if is_rock else 0.58
	fallback.metallic = 0.04
	return fallback


func _make_cobble_mat(tint: Color, moss: float = 0.06, scale_uv: float = 0.28) -> Material:
	var mat: Material = _call_factory_mat("create_cobble_material", [tint, moss, scale_uv])
	return mat if mat != null else _make_solid_mat(tint, moss, true, scale_uv)


func _make_cut_stone_mat(tint: Color, surface: String = "wall") -> Material:
	var cs: Material = _call_factory_mat("create_cut_stone_material", [tint, surface, -9999.0])
	if cs != null:
		return cs
	return _make_cobble_mat(tint, 0.06, 0.28)


func _make_joinery_mat(tint: Color, kind: String = "timber") -> Material:
	var j: Material = _call_factory_mat("create_joinery_material", [tint, kind])
	if j != null:
		return j
	return _make_wood_mat(tint, 0.02, 0.34)


func _make_wood_mat(tint: Color, moss: float = 0.02, scale_uv: float = 0.34) -> Material:
	var mat: Material = _call_factory_mat("create_wood_material", [tint, moss, scale_uv])
	return mat if mat != null else _make_solid_mat(tint, moss, false, scale_uv)


func _find_atmosphere() -> Node:
	var tree := Engine.get_main_loop() as SceneTree
	if tree == null or tree.current_scene == null:
		return null
	return tree.current_scene.find_child("PainterlyAtmosphere", true, false)


func _make_accent_mat(col: Color, roughness_val: float = 0.45, metallic_val: float = 0.25, emission_energy: float = 0.0) -> StandardMaterial3D:
	var mat := StandardMaterial3D.new()
	mat.albedo_color = col
	mat.roughness = roughness_val
	mat.metallic = metallic_val
	if emission_energy > 0.0:
		mat.emission_enabled = true
		mat.emission = col
		mat.emission_energy_multiplier = emission_energy
	return mat


static func _get_carpet_texture(t_id: String, base_col: Color, gold_col: Color) -> ImageTexture:
	if _carpet_tex_cache.has(t_id):
		return _carpet_tex_cache[t_id] as ImageTexture
	const W: int = 128
	const H: int = 128
	var img := Image.create(W, H, false, Image.FORMAT_RGB8)
	var deep_col: Color = base_col.darkened(0.28)
	var brocade_col: Color = base_col.lightened(0.14)
	var gold_hi: Color = gold_col.lightened(0.18)
	var gold_lo: Color = gold_col.darkened(0.20)
	for y in range(H):
		var v: float = (float(y) + 0.5) / float(H)
		for x in range(W):
			var u: float = (float(x) + 0.5) / float(W)
			var edge_d: float = minf(u, 1.0 - u)
			# Subtle woven warp/weft tapestry grain + edge depth vignette
			var weave: float = 0.94 + 0.06 * sin(float(x) * 1.57) * cos(float(y) * 1.57)
			var vig: float = 0.84 + 0.16 * smoothstep(0.0, 0.22, edge_d)
			var col: Color = base_col.lerp(deep_col, 1.0 - vig) * weave
			# Subtle woven diamond damask brocade along central field
			var du: float = absf(u - 0.5) * 2.0
			var dv: float = absf(fposmod(v * 2.0, 1.0) - 0.5) * 2.0
			var lozenge: float = du * 1.45 + dv * 0.72
			if edge_d > 0.16:
				var motif: float = 1.0 - smoothstep(0.30, 0.36, absf(lozenge - 0.44))
				var core_dia: float = 1.0 - smoothstep(0.12, 0.18, lozenge)
				col = col.lerp(brocade_col, motif * 0.48 + core_dia * 0.35)
				col = col.lerp(gold_lo, (1.0 - smoothstep(0.015, 0.038, absf(lozenge - 0.44))) * 0.42)
			# Double gilded woven border strips + subtle gold bead chain inset along edges
			var outer_gold: float = 1.0 - smoothstep(0.014, 0.022, absf(edge_d - 0.055))
			var inner_gold: float = 1.0 - smoothstep(0.006, 0.013, absf(edge_d - 0.120))
			var bead_v: float = absf(fposmod(v * 16.0, 1.0) - 0.5) * 2.0
			var bead_u: float = absf(edge_d - 0.088) * 32.0
			var bead: float = 1.0 - smoothstep(0.38, 0.58, bead_u + bead_v * 0.55)
			var gold_mask: float = clampf(maxf(maxf(outer_gold, inner_gold), bead * 0.85), 0.0, 1.0)
			var g_col: Color = gold_lo.lerp(gold_hi, 0.55 + 0.45 * sin(v * TAU * 8.0))
			col = col.lerp(g_col, gold_mask)
			img.set_pixel(x, y, Color(clampf(col.r, 0.0, 1.0), clampf(col.g, 0.0, 1.0), clampf(col.b, 0.0, 1.0)))
	var tex := ImageTexture.create_from_image(img)
	_carpet_tex_cache[t_id] = tex
	return tex


static func _get_banner_texture(t_id: String, base_col: Color, gold_col: Color) -> ImageTexture:
	if _banner_tex_cache.has(t_id):
		return _banner_tex_cache[t_id] as ImageTexture
	const W: int = 128
	const H: int = 256
	var img := Image.create(W, H, false, Image.FORMAT_RGB8)
	var fold_dark: Color = base_col.darkened(0.34)
	var fold_lit: Color = base_col.lightened(0.18)
	var gold_hi: Color = gold_col.lightened(0.22)
	var gold_lo: Color = gold_col.darkened(0.18)
	for y in range(H):
		var v: float = (float(y) + 0.5) / float(H)  # 0 at top rod -> 1 at swallowtail tip
		for x in range(W):
			var u: float = (float(x) + 0.5) / float(W)
			# Vertical velvet cloth-fold drapery shading + fine fabric weave + top-to-bottom weight shadow
			var pleat: float = 0.5 + 0.5 * sin(u * PI * 4.0)
			var micro_fold: float = 0.5 + 0.5 * sin(u * PI * 9.0 + v * 1.4)
			var fold_t: float = clampf(pleat * 0.72 + micro_fold * 0.28, 0.0, 1.0)
			var weave: float = 0.96 + 0.04 * sin(float(x) * 1.57 + float(y) * 1.57)
			var col: Color = fold_dark.lerp(fold_lit, fold_t) * lerpf(1.06, 0.86, v) * weave
			# Heraldic double gold border following sides, top header & bottom chevron hem (mesh bottom edge is v=1.0)
			var side_d: float = minf(u, 1.0 - u)
			var bot_d: float = 1.0 - v
			var frame_d: float = minf(minf(side_d, v * 1.9), bot_d * 1.9)
			var outer_trim: float = 1.0 - smoothstep(0.014, 0.024, absf(frame_d - 0.068))
			var inner_trim: float = 1.0 - smoothstep(0.006, 0.013, absf(frame_d - 0.118))
			var top_band: float = 1.0 - smoothstep(0.012, 0.022, absf(v - 0.085)) if side_d > 0.05 else 0.0
			# Heraldic celestial compass-star & concentric astrolabe ring emblem at center-upper banner
			var sx: float = (u - 0.5) * 2.0
			var sy: float = (v - 0.42) * 3.6
			var sr: float = sqrt(sx * sx + sy * sy)
			var ring_emblem: float = 1.0 - smoothstep(0.028, 0.055, absf(sr - 0.44))
			var star_cross: float = (1.0 - smoothstep(0.04, 0.10, absf(sx) + absf(sy) * 0.34)) * (1.0 - smoothstep(0.38, 0.56, sr))
			var star_horiz: float = (1.0 - smoothstep(0.04, 0.10, absf(sy) + absf(sx) * 0.34)) * (1.0 - smoothstep(0.38, 0.56, sr))
			var star_diag: float = (1.0 - smoothstep(0.04, 0.10, minf(absf(sx - sy), absf(sx + sy)) * 0.85)) * (1.0 - smoothstep(0.24, 0.38, sr))
			var core_gem: float = 1.0 - smoothstep(0.07, 0.12, sr)
			# Lower heraldic chevron accent stripe
			var chev_d: float = absf((v - 0.72) - (0.14 - absf(u - 0.5) * 0.28))
			var chev_line: float = (1.0 - smoothstep(0.010, 0.020, chev_d)) * (1.0 if side_d > 0.10 else 0.0)
			var gold_mask: float = clampf(
				maxf(maxf(outer_trim, inner_trim), maxf(top_band, maxf(maxf(ring_emblem, chev_line), maxf(maxf(star_cross, star_horiz), maxf(star_diag, core_gem))))),
				0.0, 1.0
			)
			var g_col: Color = gold_lo.lerp(gold_hi, 0.35 + 0.65 * fold_t)
			col = col.lerp(g_col, gold_mask)
			img.set_pixel(x, y, Color(clampf(col.r, 0.0, 1.0), clampf(col.g, 0.0, 1.0), clampf(col.b, 0.0, 1.0)))
	var tex := ImageTexture.create_from_image(img)
	_banner_tex_cache[t_id] = tex
	return tex


static func _get_banner_cloth_arrays() -> Array:
	## 3D draped vertical-pleat heraldic banner mesh facing +X (width 1.44m, height 3.9m, pointed chevron hem).
	if not _banner_cloth_arrays_cache.is_empty():
		return _banner_cloth_arrays_cache
	const COLS: int = 8
	const ROWS: int = 6
	const BANNER_W: float = 1.44
	const BANNER_H: float = 3.90
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var grid_p: Array[Array] = []
	var grid_uv: Array[Array] = []
	for r in range(ROWS + 1):
		var v: float = float(r) / float(ROWS)
		var rp: Array[Vector3] = []
		var ruv: Array[Vector2] = []
		for c in range(COLS + 1):
			var u: float = float(c) / float(COLS)
			var z: float = (u - 0.5) * BANNER_W
			var hem_len: float = BANNER_H * (1.0 - absf(u - 0.5) * 0.34)
			var y: float = BANNER_H * 0.5 - v * hem_len
			# Subtle 3D cloth drapery pleats rippling along the vertical hanging folds
			var fold_x: float = 0.036 * sin(u * PI * 4.0) * sin(clampf(v * 0.92 + 0.08, 0.0, 1.0) * PI)
			rp.append(Vector3(fold_x, y, z))
			ruv.append(Vector2(u, v))
		grid_p.append(rp)
		grid_uv.append(ruv)
	for r in range(ROWS):
		for c in range(COLS):
			var p00: Vector3 = grid_p[r][c]
			var p10: Vector3 = grid_p[r][c + 1]
			var p01: Vector3 = grid_p[r + 1][c]
			var p11: Vector3 = grid_p[r + 1][c + 1]
			var uv00: Vector2 = grid_uv[r][c]
			var uv10: Vector2 = grid_uv[r][c + 1]
			var uv01: Vector2 = grid_uv[r + 1][c]
			var uv11: Vector2 = grid_uv[r + 1][c + 1]
			# Godot CW winding facing +X: `(p10 - p00) x (p01 - p00) = (+Z) x (-Y) = +X`
			st.set_uv(uv00); st.add_vertex(p00)
			st.set_uv(uv01); st.add_vertex(p01)
			st.set_uv(uv10); st.add_vertex(p10)
			st.set_uv(uv10); st.add_vertex(p10)
			st.set_uv(uv01); st.add_vertex(p01)
			st.set_uv(uv11); st.add_vertex(p11)
	st.generate_normals()
	st.index()
	var m: ArrayMesh = st.commit()
	_banner_cloth_arrays_cache = m.surface_get_arrays(0)
	return _banner_cloth_arrays_cache


static func _get_unit_carpet_arrays() -> Array:
	## Indexed unit slab (1x1x1) with exact [0..1]x[0..1] top-face UVs (X=width, Z=length) so woven gold carpet borders
	## and damask medallions align edge-to-edge (unlike BoxMesh's 3x2 cube-atlas UV!).
	if not _carpet_strip_arrays_cache.is_empty():
		return _carpet_strip_arrays_cache
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var emit_quad := func(a: Vector3, b: Vector3, c: Vector3, d: Vector3, ua: Vector2, ub: Vector2, uc: Vector2, ud: Vector2) -> void:
		# Godot CW winding: (c - a) x (b - a) == outward normal!
		var n: Vector3 = (c - a).cross(b - a).normalized()
		st.set_normal(n); st.set_uv(ua); st.add_vertex(a)
		st.set_normal(n); st.set_uv(ub); st.add_vertex(b)
		st.set_normal(n); st.set_uv(uc); st.add_vertex(c)
		st.set_normal(n); st.set_uv(ub); st.add_vertex(b)
		st.set_normal(n); st.set_uv(ud); st.add_vertex(d)
		st.set_normal(n); st.set_uv(uc); st.add_vertex(c)
	# Top face (+Y): a=(-x,-z), b=(+x,-z), c=(-x,+z), d=(+x,+z) -> (+Z) x (+X) = +Y!
	emit_quad.call(
		Vector3(-0.5, 0.5, -0.5), Vector3(0.5, 0.5, -0.5),
		Vector3(-0.5, 0.5,  0.5), Vector3(0.5, 0.5,  0.5),
		Vector2(0.0, 0.0), Vector2(1.0, 0.0), Vector2(0.0, 1.0), Vector2(1.0, 1.0)
	)
	# Front edge (+Z): a=(-x,+y,+z), b=(+x,+y,+z), c=(-x,-y,+z), d=(+x,-y,+z) -> (-Y) x (+X) = +Z!
	emit_quad.call(
		Vector3(-0.5,  0.5, 0.5), Vector3(0.5,  0.5, 0.5),
		Vector3(-0.5, -0.5, 0.5), Vector3(0.5, -0.5, 0.5),
		Vector2(0.0, 0.0), Vector2(1.0, 0.0), Vector2(0.0, 0.05), Vector2(1.0, 0.05)
	)
	# Back edge (-Z): a=(+x,+y,-z), b=(-x,+y,-z), c=(+x,-y,-z), d=(-x,-y,-z) -> (-Y) x (-X) = -Z!
	emit_quad.call(
		Vector3( 0.5,  0.5, -0.5), Vector3(-0.5,  0.5, -0.5),
		Vector3( 0.5, -0.5, -0.5), Vector3(-0.5, -0.5, -0.5),
		Vector2(0.0, 0.0), Vector2(1.0, 0.0), Vector2(0.0, 0.05), Vector2(1.0, 0.05)
	)
	# Left edge (-X): a=(-x,+y,-z), b=(-x,+y,+z), c=(-x,-y,-z), d=(-x,-y,+z) -> (-Y) x (+Z) = -X!
	emit_quad.call(
		Vector3(-0.5,  0.5, -0.5), Vector3(-0.5,  0.5, 0.5),
		Vector3(-0.5, -0.5, -0.5), Vector3(-0.5, -0.5, 0.5),
		Vector2(0.0, 0.0), Vector2(0.05, 0.0), Vector2(0.0, 1.0), Vector2(0.05, 1.0)
	)
	# Right edge (+X): a=(+x,+y,+z), b=(+x,+y,-z), c=(+x,-y,+z), d=(+x,-y,-z) -> (-Y) x (-Z) = +X!
	emit_quad.call(
		Vector3(0.5,  0.5,  0.5), Vector3(0.5,  0.5, -0.5),
		Vector3(0.5, -0.5,  0.5), Vector3(0.5, -0.5, -0.5),
		Vector2(0.95, 0.0), Vector2(1.0, 0.0), Vector2(0.95, 1.0), Vector2(1.0, 1.0)
	)
	st.index()
	var m: ArrayMesh = st.commit()
	_carpet_strip_arrays_cache = m.surface_get_arrays(0)
	return _carpet_strip_arrays_cache


static func _build_faceted_octahedron_mesh() -> ArrayMesh:
	## Sculpted 24-facet beveled crystal octahedron (8 upper crown facets, 8 beveled girdle facets, 8 lower pavilion facets)
	## with crisp flat outward CW normals so `create_crystal_material()` catches jewel-like Fresnel & specular highlights!
	if _octahedron_mesh_cache != null:
		return _octahedron_mesh_cache
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	const SIDES: int = 8
	const R_GIRDLE: float = 0.36
	const R_BEVEL: float = 0.31
	const Y_BEVEL: float = 0.13
	const Y_APEX: float = 0.58
	var apex := Vector3(0.0, Y_APEX, 0.0)
	var nadir := Vector3(0.0, -Y_APEX, 0.0)

	var emit_flat := func(v0: Vector3, v1: Vector3, v2: Vector3) -> void:
		var n: Vector3 = (v2 - v0).cross(v1 - v0)
		n = n.normalized() if n.length_squared() > 1e-8 else Vector3.UP
		st.set_normal(n); st.set_uv(Vector2(0.0, 0.0)); st.add_vertex(v0)
		st.set_normal(n); st.set_uv(Vector2(1.0, 0.0)); st.add_vertex(v1)
		st.set_normal(n); st.set_uv(Vector2(0.5, 1.0)); st.add_vertex(v2)

	for i in range(SIDES):
		var a0: float = float(i) * TAU / float(SIDES)
		var a1: float = float((i + 1) % SIDES) * TAU / float(SIDES)
		var u0 := Vector3(cos(a0) * R_BEVEL, Y_BEVEL, sin(a0) * R_BEVEL)
		var u1 := Vector3(cos(a1) * R_BEVEL, Y_BEVEL, sin(a1) * R_BEVEL)
		var m0 := Vector3(cos(a0) * R_GIRDLE, 0.0, sin(a0) * R_GIRDLE)
		var m1 := Vector3(cos(a1) * R_GIRDLE, 0.0, sin(a1) * R_GIRDLE)
		var l0 := Vector3(cos(a0) * R_BEVEL, -Y_BEVEL, sin(a0) * R_BEVEL)
		var l1 := Vector3(cos(a1) * R_BEVEL, -Y_BEVEL, sin(a1) * R_BEVEL)
		# Upper crown facet (outward +X/+Y CW)
		emit_flat.call(u0, u1, apex)
		# Upper beveled girdle facet
		emit_flat.call(m0, m1, u0)
		emit_flat.call(m1, u1, u0)
		# Lower beveled girdle facet
		emit_flat.call(l0, l1, m0)
		emit_flat.call(l1, m1, m0)
		# Lower pavilion facet (outward +X/-Y CW)
		emit_flat.call(l0, nadir, l1)

	_octahedron_mesh_cache = st.commit()
	return _octahedron_mesh_cache


static func _build_inner_meridian_cage_mesh() -> ArrayMesh:
	## Combines the innermost gimbal ring (r=0.72) + twin orthogonal subtle golden brass meridian rings (r=0.54)
	## + equatorial brass bezel (r=0.50) into ONE draw call (preserves <= 18 renderables per castle!).
	if _inner_meridian_mesh_cache != null:
		return _inner_meridian_mesh_cache
	var m := MeshBatcher.StaticMeshMerger.new()
	var dummy_mat := StandardMaterial3D.new()
	var add_ring := func(rad: float, tube: float, rot_deg: Vector3) -> void:
		var t := TorusMesh.new()
		t.inner_radius = rad - tube
		t.outer_radius = rad + tube
		t.rings = 24
		t.ring_segments = 6
		var b := Basis.from_euler(Vector3(deg_to_rad(rot_deg.x), deg_to_rad(rot_deg.y), deg_to_rad(rot_deg.z)))
		m.add_arrays(t.get_mesh_arrays(), Transform3D(b, Vector3.ZERO), dummy_mat, false, 1)
	add_ring.call(0.72, 0.052, Vector3.ZERO)
	add_ring.call(0.54, 0.022, Vector3(90.0, 0.0, 0.0))
	add_ring.call(0.54, 0.022, Vector3(90.0, 90.0, 0.0))
	add_ring.call(0.50, 0.018, Vector3.ZERO)
	for key in m._buckets:
		var b: Dictionary = m._buckets[key]
		var arrays: Array = []
		arrays.resize(Mesh.ARRAY_MAX)
		arrays[Mesh.ARRAY_VERTEX] = b["v"]
		arrays[Mesh.ARRAY_NORMAL] = b["n"]
		arrays[Mesh.ARRAY_TEX_UV] = b["uv"]
		arrays[Mesh.ARRAY_INDEX] = b["idx"]
		var out := ArrayMesh.new()
		out.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
		_inner_meridian_mesh_cache = out
		return out
	return ArrayMesh.new()


func build_castle() -> void:
	if _built:
		return
	_built = true

	var pal: Dictionary = THEME_PALETTES.get(theme_id, THEME_PALETTES["start"])
	if castle_name == "" or castle_name == "晨汐石堡大厅":
		castle_name = str(pal["name"])

	var stone_wall: Material = _make_cut_stone_mat(pal["stone_wall"], "wall")
	var stone_dark: Material = _make_cut_stone_mat(pal["stone_dark"], "wall")
	# 1:1 Three.js `strongholdHalls.ts` Inlaid Ashlar & Marble Hall Floor (1 Draw Call, 0 MB textures!)
	# Top walkable surface at local y = 0.0 -> positioned at y = +0.05 (100% flush with CastleJoltColliders),
	# shifted z = +0.24 so the central octagonal bronze/enamel compass medallion aligns dead-center under the Astrolabe (z = 4.20)!
	var hall_floor: MeshInstance3D = PainterlyPavingRestorer.build_castle_hall_floor(HALL_W, HALL_D, theme_id)
	hall_floor.position = Vector3(0.0, 0.05, 0.24)
	add_child(hall_floor)
	var floor_stone: Material = hall_floor.material_override
	var roof_slate: Material = _make_joinery_mat(pal["roof_slate"], "tile")
	var timber_mat: Material = _make_joinery_mat(pal["timber"], "timber")
	# Separate the gilded exterior from the short-range standard-material props.
	var gilt := _make_joinery_mat(pal["gold"],"timber")
	var carpet_mat: StandardMaterial3D = _make_accent_mat(Color.WHITE, 0.86, 0.04)
	carpet_mat.albedo_texture = _get_carpet_texture(theme_id, pal["carpet"], pal["gold"])
	carpet_mat.uv1_scale = Vector3(1.0, 4.0, 1.0)
	var gold_mat: StandardMaterial3D = _make_accent_mat(pal["gold"], 0.28, 0.78)
	var flame_mat: StandardMaterial3D = _make_accent_mat(Color(1.0, 0.78, 0.34), 0.2, 0.0, 3.8)
	var banner_mat: StandardMaterial3D = _make_accent_mat(Color.WHITE, 0.74, 0.06)
	banner_mat.albedo_texture = _get_banner_texture(theme_id, pal["banner"], pal["gold"])
	banner_mat.cull_mode = BaseMaterial3D.CULL_DISABLED

	var merger := MeshBatcher.StaticMeshMerger.new()
	var colliders := MeshBatcher.StaticColliderBatch.new("CastleJoltColliders")

	var half_w: float = HALL_W * 0.5
	var half_d: float = HALL_D * 0.5

	# 1. SOLID MAIN FLOOR COLLIDER (top surface at y = +0.05) + EXTERIOR PLINTH SKIRT + FRONT ENTRY RAMP
	# Visual main floor is rendered by `PainterlyPavingRestorer.build_castle_hall_floor` above (y = +0.05 flush!).
	# Lower stone_dark plinth seats cleanly beneath the hall floor down to y = -0.65 so exterior never floats on slopes.
	merger.add_box(Vector3(0.0, -0.35, 0.0), Vector3(HALL_W + 0.8, 0.60, HALL_D + 0.8), stone_dark, Vector3.ZERO, false)
	colliders.add_box(Vector3(0.0, -0.25, 0.0), Vector3(HALL_W + 0.8, 0.60, HALL_D + 0.8))
	merger.add_box(Vector3(0.0, -0.26, half_d + 2.15), Vector3(7.8, 0.32, 3.4), stone_dark, Vector3(3.2, 0.0, 0.0), false)
	colliders.add_box(Vector3(0.0, -0.10, half_d + 1.7), Vector3(7.6, 0.36, 3.6), Vector3(3.2, 0.0, 0.0))

	# 2. EXTERIOR WALLS WITH REAL 5.6m OPEN FRONT GATE (ZERO WALL CLIPPING!)
	var side_seg_w: float = half_w - GATE_HALF_W  # 11.2m each side
	merger.add_box(Vector3(-(GATE_HALF_W + side_seg_w * 0.5), WALL_H * 0.5, half_d - WALL_T * 0.5), Vector3(side_seg_w, WALL_H, WALL_T), stone_wall)
	colliders.add_box(Vector3(-(GATE_HALF_W + side_seg_w * 0.5), WALL_H * 0.5, half_d - WALL_T * 0.5), Vector3(side_seg_w, WALL_H, WALL_T))

	merger.add_box(Vector3(GATE_HALF_W + side_seg_w * 0.5, WALL_H * 0.5, half_d - WALL_T * 0.5), Vector3(side_seg_w, WALL_H, WALL_T), stone_wall)
	colliders.add_box(Vector3(GATE_HALF_W + side_seg_w * 0.5, WALL_H * 0.5, half_d - WALL_T * 0.5), Vector3(side_seg_w, WALL_H, WALL_T))

	# Front gate upper arch lintel (above y = 6.2m -> clear 6.2m headroom! Unified stone_dark bucket -> <=17 renderables!)
	var lintel_h: float = WALL_H - GATE_H
	merger.add_box(Vector3(0.0, GATE_H + lintel_h * 0.5, half_d - WALL_T * 0.5), Vector3(GATE_HALF_W * 2.0 + 0.8, lintel_h, WALL_T + 0.3), stone_dark, Vector3.ZERO, false)
	colliders.add_box(Vector3(0.0, GATE_H + lintel_h * 0.5, half_d - WALL_T * 0.5), Vector3(GATE_HALF_W * 2.0 + 0.8, lintel_h, WALL_T + 0.3))

	# Decorative gate framing pilasters (outside the 5.6m clear doorway)
	for sx in [-1.0, 1.0]:
		var px: float = sx * (GATE_HALF_W + 0.55)
		merger.add_box(Vector3(px, GATE_H * 0.5, half_d + 0.15), Vector3(1.1, GATE_H + 0.6, 1.2), stone_dark, Vector3.ZERO, false)
		colliders.add_box(Vector3(px, GATE_H * 0.5, half_d + 0.15), Vector3(1.1, GATE_H + 0.6, 1.2))

	# Arch pediment & golden sun emblem over front gate
	merger.add_box(Vector3(0.0, GATE_H + 0.25, half_d + 0.35), Vector3(GATE_HALF_W * 2.0 + 2.4, 0.75, 0.9), stone_dark, Vector3.ZERO, false)
	merger.add_cylinder(Vector3(0.0, GATE_H + 2.1, half_d + 0.25), 1.12, 1.12, 0.28, gilt, 14, Vector3(90.0, 0.0, 0.0), false)

	# Left, Right, and Back solid perimeter walls
	merger.add_box(Vector3(-half_w + WALL_T * 0.5, WALL_H * 0.5, 0.0), Vector3(WALL_T, WALL_H, HALL_D), stone_wall)
	colliders.add_box(Vector3(-half_w + WALL_T * 0.5, WALL_H * 0.5, 0.0), Vector3(WALL_T, WALL_H, HALL_D))

	merger.add_box(Vector3(half_w - WALL_T * 0.5, WALL_H * 0.5, 0.0), Vector3(WALL_T, WALL_H, HALL_D), stone_wall)
	colliders.add_box(Vector3(half_w - WALL_T * 0.5, WALL_H * 0.5, 0.0), Vector3(WALL_T, WALL_H, HALL_D))

	merger.add_box(Vector3(0.0, WALL_H * 0.5, -half_d + WALL_T * 0.5), Vector3(HALL_W, WALL_H, WALL_T), stone_wall)
	colliders.add_box(Vector3(0.0, WALL_H * 0.5, -half_d + WALL_T * 0.5), Vector3(HALL_W, WALL_H, WALL_T))

	# Exterior buttresses & sculpted 3D royal interior heraldic banners (cloth pleats + gold rods/finials + heraldry!)
	# Recessed bays leave the full gate and both existing jamb colliders clear.
	for hand in [-1.0,1.0]:
		var bay := Vector3(hand*7.36,5.95,half_d)
		merger.add_box(bay+Vector3(0,0,.09),Vector3(2.37,4.39,.23),stone_dark,Vector3.ZERO,false)
		merger.add_box(bay+Vector3(0,2.17,.09),Vector3(1.67,1.67,.23),stone_dark,Vector3(0,0,45),false)
		merger.add_box(bay+Vector3(0,0,.227),Vector3(1.74,3.88,.073),roof_slate,Vector3.ZERO,false)
		merger.add_box(bay+Vector3(0,1.92,.227),Vector3(1.23,1.23,.073),roof_slate,Vector3(0,0,45),false)
		for x in [-.85,0.,.85]:
			merger.add_box(bay+Vector3(x,0,.29),Vector3(.094,3.91,.12),gilt,Vector3.ZERO,false)
		for y in [-1.93,.63,1.94]:
			merger.add_box(bay+Vector3(0,y,.29),Vector3(1.81,.094,.12),gilt,Vector3.ZERO,false)
		merger.add_box(bay+Vector3(0,1.27,.35),Vector3(.69,.69,.091),gilt,Vector3(0,0,45),false)
		merger.add_box(bay+Vector3(0,-2.19,.23),Vector3(2.97,.31,.79),stone_wall,Vector3.ZERO,false)
		merger.add_box(bay+Vector3(0,-3.84,.09),Vector3(7.64,.35,.35),stone_dark,Vector3.ZERO,false)
		var cap := Vector3(hand*(GATE_HALF_W+0.60),GATE_H,half_d+0.19)
		for y in [-5.52,-.73,.43]:
			merger.add_box(cap+Vector3(0,y,0),Vector3(1.11,.22,1.39),gilt,Vector3.ZERO,false)
		merger.add_box(cap+Vector3(0,-2.97,.605),Vector3(.39,3.81,.115),roof_slate,Vector3.ZERO,false)
		merger.add_box(Vector3(hand*6.60,10.35,half_d+.05),Vector3(13.23,.34,.45),stone_dark,Vector3.ZERO,false)
		merger.add_box(Vector3(hand*1.48,9.15,half_d+.34),Vector3(3.88,.30,.75),roof_slate,Vector3(0,0,-hand*29),false)
	merger.add_box(Vector3(0,GATE_H+2.1,half_d+.42),Vector3(1.16,1.16,.14),roof_slate,Vector3(0,0,45),false)
	merger.add_box(Vector3(0,GATE_H+2.1,half_d+.53),Vector3(.66,.66,.11),gilt,Vector3(0,0,45),false)
	var banner_cloth_arr: Array = _get_banner_cloth_arrays()
	for bz in [-12.0, -4.0, 4.0, 12.0]:
		merger.add_box(Vector3(-half_w - 0.55, 4.8, bz), Vector3(1.1, 9.6, 1.5), stone_dark, Vector3.ZERO, false)
		colliders.add_box(Vector3(-half_w - 0.55, 4.8, bz), Vector3(1.1, 9.6, 1.5))
		merger.add_box(Vector3(half_w + 0.55, 4.8, bz), Vector3(1.1, 9.6, 1.5), stone_dark, Vector3.ZERO, false)
		colliders.add_box(Vector3(half_w + 0.55, 4.8, bz), Vector3(1.1, 9.6, 1.5))
		for side in [-1.0, 1.0]:
			var bx: float = side * (half_w - WALL_T - 0.14)
			var b_basis := Basis.IDENTITY if side < 0.0 else Basis(Vector3.UP, PI)
			merger.add_arrays(banner_cloth_arr, Transform3D(b_basis, Vector3(bx, 6.45, bz)), banner_mat, false, 1)
			# Turned metallic gold hanging rod, header sleeve, twin finials & wrought-stone wall brackets
			merger.add_cylinder(Vector3(bx, 8.44, bz), 0.048, 0.048, 1.72, gold_mat, 8, Vector3(90.0, 0.0, 0.0), false)
			merger.add_box(Vector3(bx, 8.32, bz), Vector3(0.08, 0.10, 1.48), gold_mat, Vector3.ZERO, false)
			for fz in [-0.88, 0.88]:
				merger.add_sphere(Vector3(bx, 8.44, bz + fz), 0.095, 0.19, gold_mat, 8, 4, false)
			for kz in [-0.66, 0.66]:
				merger.add_box(Vector3(side * (half_w - WALL_T - 0.06), 8.44, bz + kz), Vector3(0.18, 0.12, 0.09), stone_dark, Vector3.ZERO, false)

	# 3. CRENELLATED BATTLEMENTS ALONG WALL PARAPETS (merged into stone_dark!)
	for mx in range(-12, 13, 3):
		merger.add_box(Vector3(float(mx), WALL_H + 0.65, half_d - 0.45), Vector3(1.4, 1.3, 0.8), stone_dark, Vector3.ZERO, false)
		merger.add_box(Vector3(float(mx), WALL_H + 0.65, -half_d + 0.45), Vector3(1.4, 1.3, 0.8), stone_dark, Vector3.ZERO, false)
	for mz in range(-15, 16, 3):
		merger.add_box(Vector3(-half_w + 0.45, WALL_H + 0.65, float(mz)), Vector3(0.8, 1.3, 1.4), stone_dark, Vector3.ZERO, false)
		merger.add_box(Vector3(half_w - 0.45, WALL_H + 0.65, float(mz)), Vector3(0.8, 1.3, 1.4), stone_dark, Vector3.ZERO, false)

	# 4. FOUR TOWERING CORNER TURRETS WITH PAINTERLY CONICAL ROOFS
	var turret_coords: Array[Vector2] = [
		Vector2(-half_w, -half_d),
		Vector2(half_w, -half_d),
		Vector2(-half_w, half_d),
		Vector2(half_w, half_d),
	]
	for tc in turret_coords:
		merger.add_cylinder(Vector3(tc.x, 8.6, tc.y), 2.55, 2.85, 17.2, stone_wall, 10, Vector3.ZERO, true)
		colliders.add_cylinder(Vector3(tc.x, 8.6, tc.y), 2.85, 17.2)
		merger.add_cylinder(Vector3(tc.x, 17.3, tc.y), 3.05, 2.75, 0.9, stone_dark, 10, Vector3.ZERO, false)
		merger.add_cylinder(Vector3(tc.x, 21.1, tc.y), 0.12, 3.35, 6.8, roof_slate, 10, Vector3.ZERO, true)
		# Canted masonry supports, a projecting eave and paired narrow lancets on the two outward faces.
		merger.add_cylinder(Vector3(tc.x,16.54,tc.y),2.89,2.59,0.54,stone_dark,10,Vector3.ZERO,false)
		merger.add_cylinder(Vector3(tc.x,17.82,tc.y),3.22,3.42,0.16,gilt,10,Vector3.ZERO,false)
		merger.add_cylinder(Vector3(tc.x,20.38,tc.y),2.12,2.26,0.13,roof_slate,10,Vector3.ZERO,false)
		for dir in [Vector2(signf(tc.x),0.0),Vector2(0.0,signf(tc.y))]:
			var normal := Vector3(dir.x,0.0,dir.y)
			var turn := Vector3(0.0,rad_to_deg(atan2(dir.x,dir.y)),0.0)
			var window := Vector3(tc.x,13.09,tc.y)+normal*2.53
			merger.add_box(window,Vector3(.65,2.65,.24),timber_mat,turn,false)
			merger.add_box(window+normal*.14,Vector3(.34,2.29,.07),gilt,turn,false)
			merger.add_box(window+normal*.19,Vector3(.089,2.31,.06),timber_mat,turn,false)
			merger.add_box(window+Vector3.UP*1.31,Vector3(.478,.478,.24),timber_mat,turn+Vector3(0,0,45),false)
			merger.add_box(window+Vector3.DOWN*1.37,Vector3(.99,.18,.62),stone_dark,turn,false)
		merger.add_cylinder(Vector3(tc.x, 25.1, tc.y), 0.05, 0.14, 1.4, gilt, 6, Vector3.ZERO, false)

	# 5. VAULTED STONE CEILING RIBS & PITCHED ROOF (SOLID OVERHEAD SO FLIGHT CANNOT CLIP)
	for rz in [-13.0, -6.5, 0.0, 6.5, 13.0]:
		merger.add_box(Vector3(0.0, WALL_H - 0.35, rz), Vector3(HALL_W - WALL_T * 2.0, 0.85, 0.95), stone_dark, Vector3.ZERO, false)
		merger.add_box(Vector3(-half_w + WALL_T + 1.8, WALL_H - 1.35, rz), Vector3(3.8, 0.75, 0.85), stone_dark, Vector3(0.0, 0.0, 32.0), false)
		merger.add_box(Vector3(half_w - WALL_T - 1.8, WALL_H - 1.35, rz), Vector3(3.8, 0.75, 0.85), stone_dark, Vector3(0.0, 0.0, -32.0), false)

	# Three glazed bays in the west roof slope. Leave the continuous Jolt slab
	# below intact. Opaque slate and mullions cast; the glazing transmits the key.
	var slope := Vector3(0.0, 0.0, 21.0)
	var slope_axis := Vector3.RIGHT.rotated(Vector3.BACK, deg_to_rad(slope.z))
	var west := Vector3(-7.4, WALL_H + 2.4, 0.0)
	for sign_x in [-1.0, 1.0]:
		merger.add_box(west + slope_axis * (5.55 * sign_x), Vector3(5.1, 0.7, HALL_D + 1.2), roof_slate, slope, true)
	var start_z := -half_d - 0.6
	for z in [-3.25, 3.25, 9.75]:
		var end_z: float = z - 1.85
		merger.add_box(west + Vector3.BACK * ((start_z + end_z) * 0.5), Vector3(6.0, 0.7, end_z - start_z), roof_slate, slope, true)
		merger.add_box(west + Vector3.BACK * z, Vector3(6.0, 0.14, 3.7), gold_mat, slope, false)
		merger.add_box(west + Vector3.BACK * z, Vector3(0.18, 0.76, 3.7), roof_slate, slope, true)
		start_z = z + 1.85
	var roof_end := half_d + 0.6
	merger.add_box(west + Vector3.BACK * ((start_z + roof_end) * 0.5), Vector3(6.0, 0.7, roof_end - start_z), roof_slate, slope, true)
	colliders.add_box(Vector3(-7.4, WALL_H + 2.4, 0.0), Vector3(16.2, 0.7, HALL_D + 1.2), Vector3(0.0, 0.0, 21.0))

	merger.add_box(Vector3(7.4, WALL_H + 2.4, 0.0), Vector3(16.2, 0.7, HALL_D + 1.2), roof_slate, Vector3(0.0, 0.0, -21.0), true)
	colliders.add_box(Vector3(7.4, WALL_H + 2.4, 0.0), Vector3(16.2, 0.7, HALL_D + 1.2), Vector3(0.0, 0.0, -21.0))

	merger.add_box(Vector3(0.0, WALL_H + 5.2, 0.0), Vector3(1.1, 0.9, HALL_D + 1.4), timber_mat, Vector3.ZERO, false)
	merger.add_box(Vector3(0.0, WALL_H + 2.1, half_d - WALL_T * 0.5), Vector3(15.0, 4.2, WALL_T * 0.85), stone_wall, Vector3.ZERO, true)
	colliders.add_box(Vector3(0.0, WALL_H + 2.1, half_d - WALL_T * 0.5), Vector3(15.0, 4.2, WALL_T * 0.85))
	merger.add_box(Vector3(0.0, WALL_H + 2.1, -half_d + WALL_T * 0.5), Vector3(15.0, 4.2, WALL_T * 0.85), stone_wall, Vector3.ZERO, true)
	colliders.add_box(Vector3(0.0, WALL_H + 2.1, -half_d + WALL_T * 0.5), Vector3(15.0, 4.2, WALL_T * 0.85))

	# 6. INTERIOR WOVEN ROYAL CARPET RUNNER WITH DOUBLE GILDED BORDER STRIPS & FLUTED STONE SIDE PILLARS
	var carpet_slab_arr: Array = _get_unit_carpet_arrays()
	merger.add_arrays(carpet_slab_arr, Transform3D(Basis.IDENTITY.scaled_local(Vector3(4.2, 0.04, 19.6)), Vector3(0.0, 0.07, 7.6)), carpet_mat, false, 1)
	merger.add_box(Vector3(-2.16, 0.076, 7.6), Vector3(0.16, 0.042, 19.72), gold_mat, Vector3.ZERO, false)
	merger.add_box(Vector3(2.16, 0.076, 7.6), Vector3(0.16, 0.042, 19.72), gold_mat, Vector3.ZERO, false)
	merger.add_box(Vector3(-1.82, 0.078, 7.6), Vector3(0.055, 0.040, 19.32), gold_mat, Vector3.ZERO, false)
	merger.add_box(Vector3(1.82, 0.078, 7.6), Vector3(0.055, 0.040, 19.32), gold_mat, Vector3.ZERO, false)
	for cz in [17.36, 17.08, -2.14, -1.86]:
		merger.add_box(Vector3(0.0, 0.078, cz), Vector3(4.46, 0.042, 0.12), gold_mat, Vector3.ZERO, false)

	for pz in [-7.5, -0.5, 6.5, 13.0]:
		for sx in [-7.8, 7.8]:
			merger.add_box(Vector3(sx, 0.38, pz), Vector3(1.65, 0.65, 1.65), stone_dark, Vector3.ZERO, false)
			colliders.add_box(Vector3(sx, 0.38, pz), Vector3(1.65, 0.65, 1.65))
			merger.add_box(Vector3(sx, 5.2, pz), Vector3(1.20, 9.6, 1.20), stone_wall, Vector3.ZERO, true)
			colliders.add_box(Vector3(sx, 5.2, pz), Vector3(1.20, 9.6, 1.20))
			merger.add_box(Vector3(sx, 10.05, pz), Vector3(1.75, 0.6, 1.75), stone_dark, Vector3.ZERO, false)

	# 7. GRAND REAR BALCONY OVERLOOK & SMOOTH WALKABLE STAIRCASE (100% SOLID)
	var balcony_depth: float = 6.4
	var balcony_z_front: float = -10.0
	var balcony_z_center: float = balcony_z_front - balcony_depth * 0.5  # -13.2
	merger.add_box(Vector3(0.0, BALCONY_Y - 0.25, balcony_z_center), Vector3(HALL_W - WALL_T * 2.0, 0.50, balcony_depth), floor_stone, Vector3.ZERO, false)
	colliders.add_box(Vector3(0.0, BALCONY_Y - 0.25, balcony_z_center), Vector3(HALL_W - WALL_T * 2.0, 0.50, balcony_depth))

	for bx in [-8.2, -3.4, 3.4, 8.2]:
		merger.add_box(Vector3(bx, (BALCONY_Y - 0.5) * 0.5, balcony_z_front + 0.45), Vector3(0.95, BALCONY_Y - 0.5, 0.95), stone_dark, Vector3.ZERO, false)
		colliders.add_box(Vector3(bx, (BALCONY_Y - 0.5) * 0.5, balcony_z_front + 0.45), Vector3(0.95, BALCONY_Y - 0.5, 0.95))

	var rail_half_gap: float = 2.5
	var rail_w: float = (half_w - WALL_T) - rail_half_gap
	merger.add_box(Vector3(-(rail_half_gap + rail_w * 0.5), BALCONY_Y + 0.55, balcony_z_front + 0.22), Vector3(rail_w, 1.10, 0.45), stone_dark, Vector3.ZERO, false)
	colliders.add_box(Vector3(-(rail_half_gap + rail_w * 0.5), BALCONY_Y + 0.55, balcony_z_front + 0.22), Vector3(rail_w, 1.10, 0.45))
	merger.add_box(Vector3(rail_half_gap + rail_w * 0.5, BALCONY_Y + 0.55, balcony_z_front + 0.22), Vector3(rail_w, 1.10, 0.45), stone_dark, Vector3.ZERO, false)
	colliders.add_box(Vector3(rail_half_gap + rail_w * 0.5, BALCONY_Y + 0.55, balcony_z_front + 0.22), Vector3(rail_w, 1.10, 0.45))

	# Grand Central Staircase: rises from z = -2.2 (y = 0.05) up to z = -10.0 (y = 4.50)
	var stair_run: float = 7.8
	var stair_rise: float = BALCONY_Y - 0.05
	var stair_len: float = sqrt(stair_run * stair_run + stair_rise * stair_rise)
	var stair_pitch_deg: float = rad_to_deg(atan2(stair_rise, stair_run))
	var stair_mid_z: float = -2.2 - stair_run * 0.5
	var stair_mid_y: float = 0.05 + stair_rise * 0.5

	colliders.add_box(Vector3(0.0, stair_mid_y - 0.18, stair_mid_z), Vector3(4.9, 0.36, stair_len + 0.3), Vector3(stair_pitch_deg, 0.0, 0.0))

	var step_count: int = 14
	for i in range(step_count):
		var t: float = (float(i) + 0.5) / float(step_count)
		var sy: float = 0.05 + t * stair_rise
		var sz: float = -2.2 - t * stair_run
		var step_h: float = stair_rise / float(step_count)
		var step_d: float = stair_run / float(step_count) + 0.12
		merger.add_box(Vector3(0.0, sy - step_h * 0.5, sz), Vector3(4.8, step_h + 0.08, step_d), floor_stone, Vector3.ZERO, false)
		merger.add_arrays(carpet_slab_arr, Transform3D(Basis.IDENTITY.scaled_local(Vector3(2.8, 0.03, step_d * 0.96)), Vector3(0.0, sy + 0.015, sz)), carpet_mat, false, 1)
		merger.add_box(Vector3(-1.44, sy + 0.018, sz), Vector3(0.08, 0.032, step_d * 0.96), gold_mat, Vector3.ZERO, false)
		merger.add_box(Vector3(1.44, sy + 0.018, sz), Vector3(0.08, 0.032, step_d * 0.96), gold_mat, Vector3.ZERO, false)

	for sx in [-2.65, 2.65]:
		merger.add_box(Vector3(sx, stair_mid_y + 0.45, stair_mid_z), Vector3(0.55, 1.35, stair_len + 0.4), stone_dark, Vector3(stair_pitch_deg, 0.0, 0.0), false)
		colliders.add_box(Vector3(sx, stair_mid_y + 0.45, stair_mid_z), Vector3(0.55, 1.35, stair_len + 0.4), Vector3(stair_pitch_deg, 0.0, 0.0))

	# 8. FORGED BRONZE WALL SCONCES (`kit_wall_sconce.glb` + dynamic `painterly_flame` fire! Zero yellow balls-on-sticks!)
	var sconce_specs: Array[Array] = [
		# [pos, yaw_deg] — kit_wall_sconce.glb projects outward along local -Z!
		[Vector3(-7.18, 3.65, 13.0), -90.0], [Vector3(7.18, 3.65, 13.0), 90.0],
		[Vector3(-7.18, 3.65, 6.5),  -90.0], [Vector3(7.18, 3.65, 6.5),  90.0],
		[Vector3(-7.18, 3.65, -0.5), -90.0], [Vector3(7.18, 3.65, -0.5), 90.0],
		[Vector3(-6.2, BALCONY_Y + 2.4, -15.9), 180.0], [Vector3(6.2, BALCONY_Y + 2.4, -15.9), 180.0],
	]

	# Astrolabe stone dais + gilded lip collar bands merged directly into static batch & collider batch!
	var astro_pos := Vector3(0.0, 0.05, 4.2)
	merger.add_cylinder(astro_pos + Vector3(0.0, 0.22, 0.0), 2.15, 2.45, 0.44, stone_dark, 8, Vector3.ZERO, false)
	colliders.add_cylinder(astro_pos + Vector3(0.0, 0.22, 0.0), 2.45, 0.44)
	merger.add_cylinder(astro_pos + Vector3(0.0, 0.39, 0.0), 2.22, 2.26, 0.07, gold_mat, 8, Vector3.ZERO, false)
	merger.add_cylinder(astro_pos + Vector3(0.0, 0.85, 0.0), 0.72, 0.92, 0.95, stone_dark, 8, Vector3.ZERO, false)
	colliders.add_cylinder(astro_pos + Vector3(0.0, 0.85, 0.0), 0.92, 0.95)
	merger.add_cylinder(astro_pos + Vector3(0.0, 1.26, 0.0), 0.77, 0.79, 0.08, gold_mat, 8, Vector3.ZERO, false)

	# Commit ALL merged geometry (only ~9 draw calls instead of 190+!) and ONE Jolt StaticBody3D!
	merger.commit_to(self, "CastleBatch")
	colliders.attach_to(self)

	# Spawn ALL 8 forged bronze wall sconces (`kit_wall_sconce.glb`) as ONE GPU MultiMeshInstance3D + live painterly_flame!
	var live_flame_mat: Material = _call_factory_mat("create_brazier_flame_material", [])
	if live_flame_mat == null:
		live_flame_mat = _call_factory_mat("create_flame_material", [])
	if live_flame_mat == null:
		live_flame_mat = flame_mat
	var sconce_mesh: ArrayMesh = MeshBatcher.extract_glb_merged_mesh("res://assets/models/kit_wall_sconce.glb")
	if sconce_mesh != null:
		for s_idx in range(sconce_mesh.get_surface_count()):
			var s_mat: Material = sconce_mesh.surface_get_material(s_idx)
			if s_mat != null and s_mat.resource_name.to_lower().contains("flame"):
				sconce_mesh.surface_set_material(s_idx, live_flame_mat)
		var sconce_tfs: Array[Transform3D] = []
		for sc_sp in sconce_specs:
			var sc_pos: Vector3 = sc_sp[0]
			var sc_yaw: float = deg_to_rad(float(sc_sp[1]))
			sconce_tfs.append(Transform3D(Basis(Vector3.UP, sc_yaw).scaled_local(Vector3(1.18, 1.18, 1.18)), sc_pos))
		MeshBatcher.spawn_mesh_multimesh_batch(
			self, "CastleWallSconces", sconce_mesh, null, sconce_tfs,
			GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 90.0, 12.0, 1
		)
	else:
		var sm_fb := MeshBatcher.StaticMeshMerger.new()
		for sc_sp in sconce_specs:
			var p: Vector3 = sc_sp[0]
			sm_fb.add_box(p - Vector3(0.0, 0.20, 0.0), Vector3(0.22, 0.40, 0.22), timber_mat, Vector3.ZERO, false)
			sm_fb.add_prism(p + Vector3(0.0, 0.22, 0.0), Vector3(0.26, 0.44, 0.26), live_flame_mat, Vector3.ZERO, false)
		sm_fb.commit_to(self, "FallbackSconces")

	# 8B. SLANTED GOLDEN VOLUMETRIC WINDOW SUNBEAMS (merged into 1 draw call!) + FLOATING GOLDEN DUST MOTES!
	var sunbeam_mat: Material = _call_factory_mat("create_godray_material", [Color(1.0, 0.85, 0.54, 0.145)])
	if sunbeam_mat == null:
		var sb_fb := StandardMaterial3D.new()
		sb_fb.albedo_color = Color(1.0, 0.88, 0.56, 0.14)
		sb_fb.emission_enabled = true
		sb_fb.emission = Color(1.0, 0.86, 0.52)
		sb_fb.emission_energy_multiplier = 0.9
		sb_fb.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		sb_fb.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
		sb_fb.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		sb_fb.cull_mode = BaseMaterial3D.CULL_DISABLED
		sb_fb.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
		sunbeam_mat = sb_fb
	var beam_merger := MeshBatcher.StaticMeshMerger.new()
	var bcyl := CylinderMesh.new()
	bcyl.top_radius = 1.05
	bcyl.bottom_radius = 2.65
	bcyl.height = 15.2
	bcyl.radial_segments = 12
	bcyl.cap_top = false
	bcyl.cap_bottom = false
	var bcyl_arr: Array = bcyl.get_mesh_arrays()
	var shaft_axis := Vector3(-0.60, 1.0, -0.26)
	var shaft_basis := Basis(Quaternion(Vector3.UP, shaft_axis.normalized()))
	for z in [-3.25, 3.25, 9.75]:
		var b_tf := Transform3D(shaft_basis, west + Vector3.BACK * z - shaft_axis * 6.55)
		beam_merger.add_arrays(bcyl_arr, b_tf, sunbeam_mat, false, 1)
	beam_merger.commit_to(self, "CastleSunbeams")

	# 8C. Phase 5B Addendum — 玫瑰窗 (PainterlyRoseWindow, 1:1 roseWindow.ts): the sanctum
	# rose window set into the rear (end-arch) wall of the processional hall. 32 wedge stones,
	# 8 bezier-leaf glazed petals + eye disc throw two painterly_godray shafts of amber-rose
	# light across the nave (hallLight.ts stained-glass wash). 3 DCs: tracery + glass + rays.
	var rose_win := PainterlyRoseWindow.build_window({"scale": 0.45, "with_arch": false, "with_godrays": true})
	rose_win.name = "CastleRoseWindow"
	rose_win.position = Vector3(0.0, 5.9, -half_d + WALL_T + 0.2)
	add_child(rose_win)

	AmbientLifeVFX.spawn_particles(self, "CastleGoldDust", "gold_dust", Vector3(0.0, 4.8, 3.0), Vector3(8.0, 3.8, 11.0), 40)

	# Mobile-friendly warm interior OmniLight3Ds
	var light_col: Color = pal["light"]
	var light_specs: Array[Array] = [
		[Vector3(0.0, 5.2, half_d + 1.8), 2.4, 15.0],
		[Vector3(0.0, 6.2, 11.5), 2.8, 22.0],
		[Vector3(0.0, 6.5, 3.5), 3.2, 24.0],
		[Vector3(0.0, BALCONY_Y + 3.4, -12.8), 2.6, 20.0],
	]
	for spec in light_specs:
		var omni := OmniLight3D.new()
		omni.position = spec[0]
		omni.light_color = light_col
		omni.light_energy = float(spec[1])
		omni.omni_range = float(spec[2])
		omni.omni_attenuation = 1.05
		omni.shadow_enabled = false
		add_child(omni)
		_sconce_lights.append(omni)
		_sconce_base_energy.append(float(spec[1]))

	# 9. INTERACTIVE CENTER TRAINING ASTROLABE (animated rings + crystal core)
	_build_training_astrolabe(astro_pos, str(pal["astrolabe"]), gold_mat, pal["core"])

	# 10. INTERIOR HALL ATMOSPHERE TRIGGER Area3D
	_interior_area = Area3D.new()
	_interior_area.name = "CastleInteriorTrigger"
	_interior_area.collision_layer = 8
	_interior_area.collision_mask = 2
	_interior_area.monitoring = true
	var trig_col := CollisionShape3D.new()
	var trig_shape := BoxShape3D.new()
	trig_shape.size = Vector3(HALL_W - WALL_T * 2.0 - 0.6, WALL_H - 0.4, HALL_D - WALL_T * 2.0 - 0.4)
	trig_col.shape = trig_shape
	trig_col.position = Vector3(0.0, WALL_H * 0.5, 0.0)
	_interior_area.add_child(trig_col)
	add_child(_interior_area)
	_interior_area.body_entered.connect(_on_interior_body_entered)
	_interior_area.body_exited.connect(_on_interior_body_exited)


func _build_training_astrolabe(pos: Vector3, title: String, gold_mat: Material, core_col: Color) -> void:
	var astro := AstrolabeInteractable.new()
	astro.name = "TrainingAstrolabe_" + theme_id
	astro.title = title
	astro.position = pos
	add_child(astro)

	var ring_radii: Array[float] = [1.35, 1.02, 0.72]
	for idx in range(ring_radii.size()):
		var r: float = ring_radii[idx]
		var ring_node := MeshInstance3D.new()
		if idx == 2:
			# Innermost gimbal ring fused with subtle orthogonal golden brass meridian rings (0 extra draw calls!)
			ring_node.mesh = _build_inner_meridian_cage_mesh()
		else:
			var torus := TorusMesh.new()
			torus.inner_radius = r - 0.052
			torus.outer_radius = r + 0.052
			torus.rings = 24
			torus.ring_segments = 6
			ring_node.mesh = torus
		ring_node.material_override = gold_mat
		ring_node.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		ring_node.visibility_range_end = 65.0
		ring_node.position = Vector3(0.0, 2.65, 0.0)
		astro.add_child(ring_node)
		_astrolabe_rings.append(ring_node)

	_astrolabe_core = MeshInstance3D.new()
	_astrolabe_core.mesh = _build_faceted_octahedron_mesh()
	var crystal_mat: Material = _call_factory_mat("create_crystal_material", [core_col, core_col.lightened(0.45), 1.35, 1.8])
	if crystal_mat == null:
		crystal_mat = _make_accent_mat(core_col, 0.14, 0.18, 1.6)
	_astrolabe_core.material_override = crystal_mat
	_astrolabe_core.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	_astrolabe_core.visibility_range_end = 65.0
	_astrolabe_core.position = Vector3(0.0, 2.65, 0.0)
	astro.add_child(_astrolabe_core)

	var lbl := Label3D.new()
	lbl.text = "%s\n[按 F 开启伙伴 AI 训练工坊]" % title
	lbl.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	lbl.font_size = 38
	lbl.pixel_size = 0.0085
	lbl.outline_size = 8
	lbl.modulate = Color(0.95, 0.98, 1.0)
	lbl.outline_modulate = Color(0.10, 0.16, 0.28, 0.92)
	lbl.position = Vector3(0.0, 4.35, 0.0)
	lbl.visibility_range_end = 45.0
	astro.add_child(lbl)


func _on_interior_body_entered(body: Node3D) -> void:
	if body == null or not (body.is_in_group("player") or body is CharacterBody3D):
		return
	if _player_inside:
		return
	_player_inside = true
	var atmo: Node = _find_atmosphere()
	if atmo != null and atmo.has_method("apply_castle_interior_atmosphere"):
		atmo.call("apply_castle_interior_atmosphere", 1.05)
	var tree := Engine.get_main_loop() as SceneTree
	var ws: Node = tree.root.get_node_or_null("WorldState") if (tree != null and tree.root != null) else null
	if ws != null:
		ws.set("in_castle_name", castle_name)
		ws.emit_signal("castle_hall_toggled", true, castle_name)


func _on_interior_body_exited(body: Node3D) -> void:
	if body == null or not (body.is_in_group("player") or body is CharacterBody3D):
		return
	if not _player_inside:
		return
	_player_inside = false
	var atmo: Node = _find_atmosphere()
	if atmo != null and atmo.has_method("restore_outdoor_atmosphere"):
		atmo.call("restore_outdoor_atmosphere")
	var tree := Engine.get_main_loop() as SceneTree
	var ws: Node = tree.root.get_node_or_null("WorldState") if (tree != null and tree.root != null) else null
	if ws != null:
		ws.set("in_castle_name", "")
		ws.emit_signal("castle_hall_toggled", false, castle_name)


func _process(delta: float) -> void:
	_time += delta
	for i in range(_sconce_lights.size()):
		var flicker: float = sin(_time * 6.4 + float(i) * 1.7) * 0.12 + cos(_time * 11.2 + float(i) * 2.9) * 0.07
		_sconce_lights[i].light_energy = _sconce_base_energy[i] + flicker

	if _astrolabe_rings.size() >= 3:
		_astrolabe_rings[0].rotation.y += delta * 0.65
		_astrolabe_rings[0].rotation.x = sin(_time * 0.55) * 0.35 + 0.35
		_astrolabe_rings[1].rotation.z += delta * 0.95
		_astrolabe_rings[1].rotation.y -= delta * 0.45
		_astrolabe_rings[2].rotation.x -= delta * 1.25
		_astrolabe_rings[2].rotation.z = cos(_time * 0.7) * 0.55
	if _astrolabe_core != null:
		_astrolabe_core.rotation.y += delta * 1.8
		_astrolabe_core.position.y = 2.65 + sin(_time * 2.2) * 0.10


# ==============================================================================
# strongholdHalls.ts:240-269 buildQuayCourt
# ==============================================================================
# The port had CastleHallBuilder's main hall only; the source's four hall builders
# were entirely absent (PARTIAL_AUDIT.md item 54, P1). This is the quay hall's
# outer court: an enlarged foundation, flanking paver walks with turrets, the
# gate tread and its steps, and the three rear return walls with their crenels.


## strongholdHalls.ts:240 — the quay court apron around the keep.
static func build_quay_court(parent: Node, mat: Material, collider: Variant = null) -> Node3D:
	var root := Node3D.new()
	root.name = "QuayCourt"
	var y: float = float(StrongholdSites.KEEP_FLOOR)
	var merger := MeshBatcher.StaticMeshMerger.new()
	parent.add_child(root)

	# ts:245 — enlarged foundation supporting the rear turrets; the tide line sits
	# well above the last course, including on the exposed west side.
	merger.add_box(Vector3(-149.9, y - 2.81, 10.0), Vector3(25.9, 4.51, 28.28), mat)
	if collider != null and collider.has_method("add_box"):
		collider.add_box(Vector3(-149.9, y - 2.81, 10.0), Vector3(25.9, 4.51, 28.28))

	# ts:246-252 — flanking walks, turrets and the low gate wall on both sides.
	for side_v in [-1.0, 1.0]:
		var side := float(side_v)
		var wz := 10.0 + side * 9.0
		merger.add_box(Vector3(-149.65, y - 0.017, wz), Vector3(26.2, 0.206, 10.24), mat)
		merger.add_box(Vector3(-152.0, y - 2.64, 10.0 + side * 15.92),
			Vector3(7.88, 5.24, 8.98), mat)
		merger.add_box(Vector3(-139.0, y - 0.69, 10.0 + side * 3.96),
			Vector3(4.53, 1.42, 0.51), mat)
		merger.add_box(Vector3(-139.0, y + 0.82, 10.0 + side * 3.96),
			Vector3(4.61, 0.18, 0.63), mat)
		if collider != null and collider.has_method("add_box"):
			collider.add_box(Vector3(-152.0, y - 2.64, 10.0 + side * 15.92),
				Vector3(7.88, 5.24, 8.98))

	# ts:253-257 — the gate tread paving above and below the steps.
	var upper := -136.23
	var lower := -162.77
	merger.add_box(Vector3((upper - 162.77) * 0.5, y - 0.017, 10.0),
		Vector3(upper + 162.77, 0.206, 7.76), mat)
	merger.add_box(Vector3((lower - 136.23) * 0.5, y - 0.017, 10.0),
		Vector3(-136.23 - lower, 0.206, 7.76), mat)

	# ts:258-261 — four gate steps descending to the tread.
	var steps: Dictionary = StrongholdSites.QUAY_STEPS
	for i in range(int(steps["count"])):
		var sx: float = float(steps["start"]) - float(i) * float(steps["depth"])
		merger.add_box(Vector3(sx, float(steps["rise"]) * float(i + 1) - 0.34, 10.0),
			Vector3(float(steps["depth"]), 0.68, 7.72), mat)

	# ts:262-268 — three rear return walls, each capped and carrying crenels.
	for ret_v in StrongholdSites.QUAY_RETURNS:
		var ret: Array = ret_v
		var rx := float(ret[0])
		var rz := float(ret[1])
		var rlen := float(ret[2])
		var rheight := float(ret[3])
		var ryaw := float(ret[4])
		var rdepth := float(ret[5])
		var rot := Vector3(0.0, rad_to_deg(ryaw), 0.0)
		merger.add_box(Vector3(rx, y - 0.28, rz), Vector3(rlen, rheight, rdepth), mat, rot)
		merger.add_box(Vector3(rx, y + rheight - 0.18, rz),
			Vector3(rlen, 0.27, rdepth + 0.33), mat, rot)
		var n := int(ceil(rlen / 3.0))
		for k in range(n):
			var offset := rlen * ((float(k) + 0.5) / float(n) - 0.5)
			merger.add_box(
				Vector3(rx + cos(ryaw) * offset, y + rheight + 0.41, rz - sin(ryaw) * offset),
				Vector3(rlen / (2.0 * float(n)), 1.0, rdepth + 0.12), mat, rot)

	# Transfer the surface to the chunk. Static collision belongs to the
	# keep; an extra unparented physics body here used to survive every load.
	merger.commit_to(root, "QuayApron", 108.0, 10.0)
	return root
