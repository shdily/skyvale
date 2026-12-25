class_name SanctuaryCavern
extends Node3D
## Self-contained instanced Cell for 曙光/萤晶洞窟秘境 (dawn-cavern) at y = -420.
## Phase 3 Visual Overhaul (matching & surpassing cavern-bridge-1080p.png):
##   - Warm sandstone flagstone bridge with twin inlaid cyan-gold luminous trim channels (create_bridge_trim_material).
##   - 6 paired bronze braziers (kit_brazier.glb + painterly_flame.gdshader + warm flickering OmniLight3Ds).
##   - 3 soaring Gothic pointed stone arches (kit_gothic_arch.glb) spanning the bridge & arena threshold.
##   - 4 slanted volumetric cyan-gold god-ray shafts (painterly_godray.gdshader).
##   - Chiseled stepped cavern cliff ledges + sharp faceted turquoise & amber kit_crystal_cluster.glb + side waterfall veil.
##   - Interactive Breakable Crystal Barrier, 3D Gradient Descent Crystal Rail, Cavern Boss 晶背岩熊, and Return Portals.

signal barrier_broken()
signal gradient_rail_updated(eta: float, mode_label: String, final_loss: float)

const CELL_ORIGIN := Vector3(0.0, -420.0, 0.0)
const SANCTUARY_ID: String = "dawn-cavern"
const LR_PRESETS: Array[Dictionary] = [
	{"eta": 0.08, "label": "η 过小 · 停滞 (0.08)", "color": Color(0.55, 0.82, 1.0)},
	{"eta": 0.35, "label": "η 适中 · 稳降 (0.35)", "color": Color(0.28, 0.98, 0.80)},
	{"eta": 1.12, "label": "η 过大 · 震荡 (1.12)", "color": Color(1.0, 0.42, 0.48)},
]

var _active: bool = false
var _built: bool = false
var _return_world_pos: Vector3 = Vector3(-48.0, 7.6, -53.0)
var _active_player: Node3D = null

var _barrier_root: Node3D = null
var _barrier_collider: CollisionShape3D = null
var _barrier_shards: Array[Dictionary] = []
var _barrier_broken: bool = false

var _rail_root: Node3D = null
var _rail_orb: MeshInstance3D = null
var _rail_orb_mat: StandardMaterial3D = null
var _rail_label: Label3D = null
var _rail_mode_idx: int = 1
var _rail_eta: float = 0.35
var _rail_points: Array[Vector2] = []
var _rail_anim_t: float = 0.0

var _boss_actor: WorldEnemy = null
var _victory_portal_root: Node3D = null
var _portal_rings: Array[MeshInstance3D] = []
var _torch_lights: Array[OmniLight3D] = []
var _torch_light_base: Array[float] = []
var _time: float = 0.0


class CavernInteractable extends Node3D:
	var prompt_dict: Dictionary = {}
	var interact_radius: float = 4.6
	var active_flag: bool = true
	var on_interact_cb: Callable = Callable()

	func _ready() -> void:
		add_to_group("interactable")

	func get_interact_radius() -> float:
		return interact_radius

	func get_interact_position() -> Vector3:
		return global_position + Vector3(0.0, 1.3, 0.0)

	func is_interactable_active() -> bool:
		return active_flag and visible and is_inside_tree()

	func get_interact_prompt() -> Dictionary:
		return prompt_dict

	func interact(actor: Node3D) -> void:
		if on_interact_cb.is_valid():
			on_interact_cb.call(actor)


func _ws() -> Node:
	var tree := Engine.get_main_loop() as SceneTree
	return tree.root.get_node_or_null("WorldState") if (tree != null and tree.root != null) else null


func _gd() -> Node:
	var tree := Engine.get_main_loop() as SceneTree
	return tree.root.get_node_or_null("GameData") if (tree != null and tree.root != null) else null


func _ready() -> void:
	position = CELL_ORIGIN
	add_to_group("sanctuary_cavern")
	build_cavern()
	set_active(false)
	var ws: Node = _ws()
	if ws != null and not ws.is_connected("battle_finished", _on_battle_finished):
		ws.connect("battle_finished", _on_battle_finished)


func _exit_tree() -> void:
	var ws: Node = _ws()
	if ws != null and is_instance_valid(ws) and ws.is_connected("battle_finished", _on_battle_finished):
		ws.disconnect("battle_finished", _on_battle_finished)
	_barrier_shards.clear()
	_portal_rings.clear()
	_torch_lights.clear()
	_torch_light_base.clear()
	_active_player = null


func is_active() -> bool:
	return _active


func get_spawn_world_position() -> Vector3:
	return CELL_ORIGIN + Vector3(0.0, 0.45, 2.0)


func set_active(enable: bool) -> void:
	_active = enable
	visible = enable
	process_mode = Node.PROCESS_MODE_INHERIT if enable else Node.PROCESS_MODE_DISABLED


func _find_atmosphere() -> Node:
	var tree := Engine.get_main_loop() as SceneTree
	if tree == null or tree.current_scene == null:
		return null
	return tree.current_scene.find_child("PainterlyAtmosphere", true, false)


func enter_sanctuary(player: Node3D, return_pos: Vector3) -> void:
	if not _built:
		build_cavern()
	_return_world_pos = return_pos
	_active_player = player
	set_active(true)
	var atmo: Node = _find_atmosphere()
	if atmo != null and atmo.has_method("apply_cavern_atmosphere"):
		atmo.call("apply_cavern_atmosphere", Color(0.20, 0.88, 0.94), 0.92)
	var ws: Node = _ws()
	if ws != null:
		ws.set("in_sanctuary_id", SANCTUARY_ID)
		ws.emit_signal("toast_requested", "已进入「萤晶洞窟秘境」— 施放伙伴协击(Q)震碎晶壁，探索梯度下坡晶轨！")
	if player != null:
		if player.has_method("teleport_to"):
			player.call("teleport_to", get_spawn_world_position())
		else:
			player.global_position = get_spawn_world_position()


func exit_sanctuary(player: Node3D = null) -> void:
	var target: Node3D = player if player != null else _active_player
	set_active(false)
	var atmo: Node = _find_atmosphere()
	if atmo != null and atmo.has_method("restore_outdoor_atmosphere"):
		atmo.call("restore_outdoor_atmosphere")
	var ws: Node = _ws()
	if ws != null:
		ws.set("in_sanctuary_id", "")
		ws.emit_signal("sanctuary_exited")
		ws.emit_signal("toast_requested", "已返回铃风原野北崖入口。")
	if target != null:
		if target.has_method("teleport_to"):
			target.call("teleport_to", _return_world_pos)
		else:
			target.global_position = _return_world_pos


func release_geometry() -> void:
	## Frees the built cavern meshes/colliders/lights and drops every cached node
	## reference, then clears `_built` so the next `enter_sanctuary()` runs
	## `build_cavern()` again from scratch.
	##
	## Perf: every other sanctuary cell is released by `SanctuaryManager` on exit, but
	## 萤晶洞窟 is owned by `Main` (`$SanctuaryCavern`) and was deliberately exempted, so
	## its GPU meshes stayed resident for the whole session after the first visit.
	## Measured -2.6 MB Medium VRAM once released. The node itself is never freed, so
	## `Main`'s `@onready sanctuary_cavern` reference and `register_dawn_cavern()` stay
	## valid — only its children and cached handles are dropped.
	if not _built:
		return
	_built = false
	_barrier_root = null
	_barrier_collider = null
	_barrier_shards.clear()
	_barrier_broken = false
	_rail_root = null
	_rail_orb = null
	_rail_orb_mat = null
	_rail_label = null
	_rail_points.clear()
	_boss_actor = null
	_victory_portal_root = null
	_portal_rings.clear()
	_torch_lights.clear()
	_torch_light_base.clear()
	for child in get_children():
		child.queue_free()


# ==============================================================================
# Material Factory Safe Helpers (Phase 3 Contracts + Resilient Fallbacks)
# ==============================================================================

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


func _make_solid_mat(tint: Color, is_rock: bool = true) -> Material:
	var mat: Material = _call_factory_mat("create_solid_material", [tint, 0.08, is_rock, 0.65])
	if mat != null:
		return mat
	var fallback := StandardMaterial3D.new()
	fallback.albedo_color = tint
	fallback.roughness = 0.82 if is_rock else 0.50
	return fallback


func _make_sandstone_bridge_mat(tint: Color) -> Material:
	var mat: Material = _call_factory_mat("create_cobble_material", [tint, 0.02, 0.24])
	return mat if mat != null else _make_solid_mat(tint, true)


func _make_crystal_mat(col: Color, energy: float = 0.72, pulse_speed: float = 1.5) -> Material:
	return PainterlyMaterialFactory.create_crystal_material(col, col.lightened(0.38), minf(energy, 0.80), pulse_speed)


func _make_bridge_trim_mat(glow_col: Color) -> Material:
	var mat: Material = _call_factory_mat("create_bridge_trim_material", [glow_col])
	return mat if mat != null else _make_glow_mat(glow_col, 2.2, 1.0)


func _make_cut_stone_mat(tint: Color, surface: String = "arch", waterline: float = -9999.0) -> Material:
	var mat: Material = _call_factory_mat("create_cut_stone_material", [tint, surface, waterline])
	return mat if mat != null else _make_sandstone_bridge_mat(tint)


func _make_gorge_rock_mat(tint: Color, layered: bool = true, moss: float = 0.04) -> Material:
	var mat: Material = _call_factory_mat("create_gorge_rock_material", [tint, layered, moss])
	return mat if mat != null else _make_solid_mat(tint, true)


func _make_joinery_mat(tint: Color, kind: String = "bronze") -> Material:
	var mat: Material = _call_factory_mat("create_joinery_material", [tint, kind])
	return mat if mat != null else _make_solid_mat(tint, false)


func _make_flame_mat() -> Material:
	var bmat: Material = _call_factory_mat("create_brazier_flame_material", [])
	if bmat != null:
		return bmat
	var mat: Material = _call_factory_mat("create_flame_material", [])
	return mat if mat != null else _make_glow_mat(Color(1.0, 0.66, 0.18), 2.8, 1.0)


func _make_waterfall_mat(fall_height: float = 16.5) -> Material:
	var cmat: Material = _call_factory_mat("create_cascade_material", [fall_height])
	if cmat != null:
		return cmat
	var mat: Material = _call_factory_mat("create_waterfall_material", [])
	return mat if mat != null else _make_glow_mat(Color(0.26, 0.80, 0.94), 0.7, 0.72)


func _make_glow_mat(col: Color, energy: float = 2.4, alpha: float = 1.0) -> StandardMaterial3D:
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(col.r, col.g, col.b, alpha)
	mat.emission_enabled = true
	mat.emission = col
	mat.emission_energy_multiplier = energy
	mat.roughness = 0.16
	if alpha < 0.99:
		mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	return mat


func _spawn_glb_node(res_path: String) -> Node3D:
	if ResourceLoader.exists(res_path):
		var res: Resource = load(res_path)
		if res is PackedScene:
			var inst: Node = (res as PackedScene).instantiate()
			if inst is Node3D:
				return inst as Node3D
	return null


func _make_godray_mat(tint: Color) -> Material:
	var mat: Material = _call_factory_mat("create_godray_material", [tint])
	if mat != null:
		return mat
	var fb := StandardMaterial3D.new()
	fb.albedo_color = tint
	fb.emission_enabled = true
	fb.emission = Color(tint.r, tint.g, tint.b)
	fb.emission_energy_multiplier = 1.1
	fb.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	fb.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	fb.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	fb.cull_mode = BaseMaterial3D.CULL_DISABLED
	fb.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
	return fb


func _bridge_floor_y(z: float) -> float:
	## Smooth gentle stone-arch camber across bridge z = -9..-30 (0.0 at abutments, +0.26m at mid-span z = -19.5)
	if z >= -9.0 or z <= -30.0:
		return 0.0
	var t: float = clampf((z - (-9.0)) / (-30.0 - (-9.0)), 0.0, 1.0)
	return sin(t * PI) * 0.26


func _build_vaulted_cavern_roof_mesh() -> ArrayMesh:
	## Sculpted dark vaulted basalt stone cavern roof with transverse rock ribs & faceted overhangs
	## (replaces flat green-grey box ceiling to match `cavern-bridge-1080p.png` deep blue-slate cavern vaults).
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	const Z_SEGS: int = 18
	const U_SEGS: int = 12
	var z_start: float = 11.0
	var z_end: float = -62.0

	var grid: Array[Array] = []
	for zi in range(Z_SEGS + 1):
		var tz: float = float(zi) / float(Z_SEGS)
		var z: float = lerpf(z_start, z_end, tz)
		# Sculpted transverse stone vault ribs dipping down across the upper cavern bays
		var rib_wave: float = pow(0.5 + 0.5 * cos((z + 11.5) * TAU / 10.2), 2.2)
		var row: Array[Vector3] = []
		for ui in range(U_SEGS + 1):
			var u: float = float(ui) / float(U_SEGS)
			var ang: float = lerpf(-0.06, PI + 0.06, u)
			var arch_sin: float = maxf(0.0, sin(ang))
			var rx: float = 20.6 - 1.35 * rib_wave * (0.35 + 0.65 * arch_sin)
			var ry: float = 12.2 - 1.95 * rib_wave * arch_sin
			# Chiseled basalt fracture steps so the roof reads as sculpted rock facets, never a flat slab
			var step_y: float = -1.05 * sin(float(ui) * 2.15 + float(zi) * 1.40) - 0.58 * cos(float(ui) * 3.6 - float(zi) * 2.05)
			var step_x: float = 0.72 * cos(float(ui) * 2.55 + float(zi) * 1.75)
			var px: float = -cos(ang) * (rx + step_x * arch_sin)
			var py: float = 9.4 + arch_sin * ry + step_y * (0.25 + 0.75 * arch_sin)
			# Guarantee clear soaring vault headroom above the three Gothic pointed arches
			if absf(px) < 7.2:
				py = maxf(py, 14.2)
			row.append(Vector3(px, py, z))
		grid.append(row)

	var emit_vault_tri := func(v0: Vector3, v1: Vector3, v2: Vector3, shade: float) -> void:
		# Godot CW inward-facing winding: `(v2 - v0).cross(v1 - v0)` points downward/inward into the cavern!
		var n: Vector3 = (v2 - v0).cross(v1 - v0)
		n = n.normalized() if n.length_squared() > 1e-8 else Vector3.DOWN
		var col := Color(shade * 0.90, shade * 0.96, shade * 1.06, 1.0)
		st.set_normal(n); st.set_color(col); st.set_uv(Vector2(0.0, 0.0)); st.add_vertex(v0)
		st.set_normal(n); st.set_color(col); st.set_uv(Vector2(1.0, 0.0)); st.add_vertex(v1)
		st.set_normal(n); st.set_color(col); st.set_uv(Vector2(0.5, 1.0)); st.add_vertex(v2)

	for zi in range(Z_SEGS):
		for ui in range(U_SEGS):
			var p00: Vector3 = grid[zi][ui]
			var p10: Vector3 = grid[zi][ui + 1]
			var p01: Vector3 = grid[zi + 1][ui]
			var p11: Vector3 = grid[zi + 1][ui + 1]
			var facet_v: float = 0.76 + 0.28 * fposmod(sin(float(zi) * 12.9898 + float(ui) * 78.233) * 43758.5453, 1.0)
			emit_vault_tri.call(p00, p10, p01, facet_v)
			emit_vault_tri.call(p10, p11, p01, facet_v * 0.94)

	return st.commit()


func build_cavern() -> void:
	if _built:
		return
	_built = true

	# Phase 4/5A+5C: 1:1 Port of `dawnCrossing.ts`, `dawnBraziers.ts`, `dawnHall.ts`, `cutStone.ts`
	# + `PainterlyPavingRestorer` damp cavern sandstone/slate floors & radial arena mosaic + `PainterlyMeadowRestorer` cavern flora!
	var rock_wall: Material = _make_gorge_rock_mat(Color.html("#152436"), true, 0.03)
	var rock_crag: Material = _make_gorge_rock_mat(Color.html("#101d2d"), true, 0.02)
	var rock_vault: Material = _make_gorge_rock_mat(Color.html("#0d1a2a"), false, 0.0)
	var rock_floor: ShaderMaterial = PainterlyPavingRestorer.create_paving_material(
		PainterlyPavingRestorer.MODE_CASTLE_HALL,
		Color.WHITE,
		0.14,
		0.22
	)
	rock_floor.set_shader_parameter("stone_tint", Color.html("#747979"))
	rock_floor.set_shader_parameter("mortar_tint", Color(0.18, 0.25, 0.32))
	rock_floor.set_shader_parameter("inlay_tint", Color(0.14, 0.58, 0.70))
	rock_floor.set_shader_parameter("brass_tint", Color(0.84, 0.63, 0.33))
	rock_floor.set_shader_parameter("inlay_strength", 0.36)
	rock_floor.set_shader_parameter("sheen_strength", 0.62)
	rock_floor.set_shader_parameter("waterline", CELL_ORIGIN.y - 1.55)
	var bridge_cut_mat: Material = _make_cut_stone_mat(Color.html("#b1a28c"), "arch", CELL_ORIGIN.y - 1.55)
	var arch_cut_mat: Material = _make_cut_stone_mat(Color.html("#8ca0ad"), "arch")
	var bridge_rail_stone: Material = _make_cut_stone_mat(Color.html("#77858a"), "wall")
	var bridge_trim: Material = _make_bridge_trim_mat(Color(0.24, 0.92, 0.98))
	var crystal_cyan: Material = _make_crystal_mat(Color.html("#36c4dc"), 0.72, 1.5)
	var crystal_amber: Material = _make_crystal_mat(Color.html("#e89a42"), 0.72, 1.8)
	var flame_mat: Material = _make_flame_mat()
	var bronze_mat: Material = _make_joinery_mat(Color.html("#8e5d34"), "bronze")
	var ember_mat: StandardMaterial3D = _make_glow_mat(Color(1.0, 0.42, 0.08), 2.4)

	var merger := MeshBatcher.StaticMeshMerger.new()
	var colliders := MeshBatcher.StaticColliderBatch.new("CavernJoltColliders")

	# 1. ENTRANCE CHAMBER (z = +9..-9, x = -13..+13) — 100% solid floor & walls
	merger.add_box(Vector3(0.0, -0.35, 0.0), Vector3(26.0, 0.70, 18.0), rock_floor, Vector3.ZERO, false)
	colliders.add_box(Vector3(0.0, -0.35, 0.0), Vector3(26.0, 0.70, 18.0))
	merger.add_box(Vector3(-14.0, 7.5, 0.0), Vector3(2.4, 16.0, 20.0), rock_wall, Vector3.ZERO, false)
	colliders.add_box(Vector3(-14.0, 7.5, 0.0), Vector3(2.4, 16.0, 20.0))
	merger.add_box(Vector3(14.0, 7.5, 0.0), Vector3(2.4, 16.0, 20.0), rock_wall, Vector3.ZERO, false)
	colliders.add_box(Vector3(14.0, 7.5, 0.0), Vector3(2.4, 16.0, 20.0))
	merger.add_box(Vector3(0.0, 7.5, 9.5), Vector3(30.0, 16.0, 2.4), rock_wall, Vector3.ZERO, false)
	colliders.add_box(Vector3(0.0, 7.5, 9.5), Vector3(30.0, 16.0, 2.4))

	# 2. DEEP REFLECTIVE UNDERGROUND CHASM (z = -9..-30)
	merger.add_box(Vector3(0.0, -3.2, -19.5), Vector3(42.0, 0.8, 24.0), rock_crag, Vector3.ZERO, false)
	colliders.add_box(Vector3(0.0, -3.2, -19.5), Vector3(42.0, 0.8, 24.0))

	var pool_water := MeshInstance3D.new()
	var pool_plane := PlaneMesh.new()
	pool_plane.size = Vector2(40.0, 24.0)
	pool_water.mesh = pool_plane
	var pool_mat: Material = _call_factory_mat("create_harbor_water_material", [false])
	if pool_mat == null:
		var pm := _make_glow_mat(Color(0.04, 0.24, 0.36), 0.30, 0.88)
		pm.roughness = 0.05
		pm.metallic = 0.55
		pool_mat = pm
	pool_water.material_override = pool_mat
	pool_water.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	pool_water.position = Vector3(0.0, -1.55, -19.5)
	add_child(pool_water)

	# Wide outer cavern chasm walls
	merger.add_box(Vector3(-20.0, 8.5, -19.5), Vector3(2.4, 19.0, 24.0), rock_wall, Vector3.ZERO, false)
	colliders.add_box(Vector3(-20.0, 8.5, -19.5), Vector3(2.4, 19.0, 24.0))
	merger.add_box(Vector3(20.0, 8.5, -19.5), Vector3(2.4, 19.0, 24.0), rock_wall, Vector3.ZERO, false)
	colliders.add_box(Vector3(20.0, 8.5, -19.5), Vector3(2.4, 19.0, 24.0))

	# 2B. 1:1 `dawnCrossing.ts` ARCHED SANDSTONE FLAGSTONE BRIDGE, ELLIPTICAL VAULTS, PARAPETS & BRAZIER PEDESTALS!
	var crossing := CutStoneGeometry.CrossingStoneBuilder.new(Callable(self, "_bridge_floor_y"))
	var spring_y: float = -2.35
	var vault_segs: int = 9
	# Three elliptical stone barrel-vault spans supporting the arched bridge (`dawnCrossing.ts:224-238`)
	for center_z in [-12.5, -19.5, -26.5]:
		var rise: float = _bridge_floor_y(center_z) - 0.45 - spring_y
		for i in range(vault_segs):
			var is_key: bool = (i == 4)
			var a0: float = (float(i) / float(vault_segs) - 0.5) * PI
			var a1: float = (float(i + 1) / float(vault_segs) - 0.5) * PI
			var in0 := Vector2(spring_y + cos(a0) * (rise - 0.44), center_z + sin(a0) * 2.95)
			var out0 := Vector2(spring_y + cos(a0) * rise, center_z + sin(a0) * 3.45)
			var out1 := Vector2(spring_y + cos(a1) * rise, center_z + sin(a1) * 3.45)
			var in1 := Vector2(spring_y + cos(a1) * (rise - 0.44), center_z + sin(a1) * 2.95)
			crossing.add_vault([in0, out0, out1, in1], 4.22 if is_key else 4.14, Color.html("#b4a282") if is_key else Color.html("#7f8a8c"))
			crossing.add_vault([out0, Vector2(_bridge_floor_y(out0.y) - 0.22, out0.y), Vector2(_bridge_floor_y(out1.y) - 0.22, out1.y), out1], 4.02, Color.html("#485766"))

	# Massive cutwater piers descending below water line
	for pier_z in [-9.0, -16.0, -23.0, -30.0]:
		crossing.add_block(0.0, 8.40, pier_z - 0.65, pier_z + 0.65, -3.4, spring_y - 0.22, Color.html("#495363"), 0.0, false)
		crossing.add_block(0.0, 8.70, pier_z - 0.78, pier_z + 0.78, spring_y - 0.24, spring_y, Color.html("#76828a"), 0.04, false)
		crossing.add_block(0.0, 8.15, pier_z - 0.42, pier_z + 0.42, spring_y, _bridge_floor_y(pier_z) - 0.16, Color.html("#52616a"), 0.0, false)

	# 21 courses of smooth flush-beveled warm grey-sandstone flagstones (<=0.01m relief -> zero blocky stair steps!)
	var flag_tints: Array[Color] = [Color.html("#a0988b"), Color.html("#8e8d87"), Color.html("#a79e8f")]
	for i in range(21):
		var z0: float = -9.0 - float(i)
		var z1: float = z0 - 1.0
		crossing.add_block(0.0, 8.50, z1, z0, -0.36, -0.004, Color.html("#3c4858"))
		var cuts: Array = [-3.65, -2.42, -1.20, 0.0, 1.20, 2.42, 3.65] if (i % 2 == 1) else [-3.65, -3.02, -1.80, -0.60, 0.60, 1.80, 3.02, 3.65]
		for j in range(1, cuts.size()):
			var cx: float = (cuts[j - 1] + cuts[j]) * 0.5
			var cw: float = cuts[j] - cuts[j - 1] - 0.010
			var col_f: Color = Color.html("#6f7d86") if absf(cx) > 2.85 else flag_tints[(j + i) % 3]
			crossing.add_block(cx, cw, z1 + 0.005, z0 - 0.005, -0.14, 0.008, col_f, 0.008)
		for side in [-1.0, 1.0]:
			var sx: float = side * 3.92
			crossing.add_block(sx, 0.56, z1, z0, -0.16, 0.22, Color.html("#546270"), 0.018)
			crossing.add_block(sx, 0.44, z1 + 0.004, z0 - 0.004, 0.20, 0.76, Color.html("#77858a"), 0.014)
			if i % 2 == 0:
				crossing.add_block(sx, 0.60, z1 - 0.99, z0 - 0.01, 0.74, 0.95, Color.html("#aba394"), 0.032)

	# Dressed sandstone abutment threshold aprons cleanly tying BOTH bridge ends into the paved cavern chambers!
	for ab_z in [-8.35, -30.65]:
		var ab_cuts: Array = [-4.45, -3.10, -1.55, 0.0, 1.55, 3.10, 4.45]
		for j in range(1, ab_cuts.size()):
			var ax: float = (ab_cuts[j - 1] + ab_cuts[j]) * 0.5
			var aw: float = ab_cuts[j] - ab_cuts[j - 1] - 0.014
			var ab_col: Color = Color.html("#7a868d") if absf(ax) > 3.2 else flag_tints[j % 3]
			crossing.add_block(ax, aw, ab_z - 0.64, ab_z + 0.64, -0.14, 0.006, ab_col, 0.008, false)

	# Six stepped sculpted sandstone brazier pedestals aligned over the 3 elliptical vault crowns (`dawnCrossing.ts:274-288`)
	var brazier_spots: Array[Vector3] = []
	for bz in [-12.5, -19.5, -26.5]:
		var by: float = _bridge_floor_y(bz)
		for side in [-1.0, 1.0]:
			var bx: float = side * 4.08
			crossing.add_block(bx, 1.04, bz - 0.58, bz + 0.58, by - 0.20, by + 0.34, Color.html("#445364"), 0.042, false)
			crossing.add_block(bx, 0.86, bz - 0.45, bz + 0.45, by + 0.32, by + 1.44, Color.html("#848a8d"), 0.032, false)
			crossing.add_block(bx, 0.92, bz - 0.48, bz + 0.48, by + 1.42, by + 1.56, Color.html("#465263"), 0.0, false)
			crossing.add_block(bx, 1.06, bz - 0.54, bz + 0.54, by + 1.55, by + 1.78, Color.html("#aba496"), 0.050, false)
			brazier_spots.append(Vector3(bx, by + 1.78, bz))

	var crossing_mi := MeshInstance3D.new()
	crossing_mi.name = "DawnCrossingMasonry"
	crossing_mi.mesh = crossing.build()
	crossing_mi.material_override = bridge_cut_mat
	crossing_mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(crossing_mi)

	# Smooth segmented Jolt colliders following the arched bridge deck + solid parapet rails
	for seg in range(7):
		var z_a: float = -9.0 - float(seg) * 3.0
		var z_b: float = z_a - 3.0
		var y_a: float = _bridge_floor_y(z_a)
		var y_b: float = _bridge_floor_y(z_b)
		var z_mid: float = (z_a + z_b) * 0.5
		var y_mid: float = (y_a + y_b) * 0.5
		var pitch_deg: float = rad_to_deg(atan2(y_b - y_a, 3.0))
		colliders.add_box(Vector3(0.0, y_mid - 0.35, z_mid), Vector3(7.6, 0.70, 3.12), Vector3(pitch_deg, 0.0, 0.0))
	for sx in [-3.92, 3.92]:
		colliders.add_box(Vector3(sx, 0.65, -19.5), Vector3(0.56, 1.20, 21.6))

	# Twin Slender Recessed Cyan-Diamond & Gold Inlaid Trim Channels hugging the arched bridge deck!
	for seg in range(7):
		var z_a: float = -9.0 - float(seg) * 3.0
		var z_b: float = z_a - 3.0
		var y_a: float = _bridge_floor_y(z_a)
		var y_b: float = _bridge_floor_y(z_b)
		var z_mid: float = (z_a + z_b) * 0.5
		var y_mid: float = (y_a + y_b) * 0.5
		var pitch_deg: float = rad_to_deg(atan2(y_b - y_a, 3.0))
		for tx in [-2.68, 2.68]:
			merger.add_box(Vector3(tx, y_mid + 0.022, z_mid), Vector3(0.20, 0.025, 3.04), bridge_trim, Vector3(pitch_deg, 0.0, 0.0), false)

	# 3. BREAKABLE CRYSTAL BARRIER across mid-bridge (z = -17.5)
	_build_breakable_barrier(Vector3(0.0, _bridge_floor_y(-17.5), -17.5), crystal_cyan, crystal_amber)

	# 4. GRAND BOSS ARENA & GRADIENT RAIL CHAMBER (z = -30..-60, x = -18..+18)
	merger.add_box(Vector3(0.0, -0.35, -45.0), Vector3(36.0, 0.70, 31.0), rock_floor, Vector3.ZERO, false)
	colliders.add_box(Vector3(0.0, -0.35, -45.0), Vector3(36.0, 0.70, 31.0))
	merger.add_box(Vector3(-18.5, 8.5, -45.0), Vector3(2.4, 18.0, 33.0), rock_wall, Vector3.ZERO, false)
	colliders.add_box(Vector3(-18.5, 8.5, -45.0), Vector3(2.4, 18.0, 33.0))
	merger.add_box(Vector3(18.5, 8.5, -45.0), Vector3(2.4, 18.0, 33.0), rock_wall, Vector3.ZERO, false)
	colliders.add_box(Vector3(18.5, 8.5, -45.0), Vector3(2.4, 18.0, 33.0))
	merger.add_box(Vector3(0.0, 8.5, -60.5), Vector3(38.0, 18.0, 2.4), rock_wall, Vector3.ZERO, false)
	colliders.add_box(Vector3(0.0, 8.5, -60.5), Vector3(38.0, 18.0, 2.4))

	# Boss Arena Concentric Sandstone & Bronze-Turquoise Rune Mosaic Dais (`dawnHall.ts` / `PortalPaving.ts`, 1 DC!)
	var arena_dais: MeshInstance3D = PainterlyPavingRestorer.build_portal_dais(
		2, 7.2, PainterlyPavingRestorer.MODE_PORTAL_MOSAIC, Color(0.94, 0.96, 0.98)
	)
	arena_dais.name = "CavernBossArenaMosaicDais"
	arena_dais.position = Vector3(0.0, 0.0, -46.0)
	arena_dais.scale = Vector3(1.0, 0.42, 1.0)
	var dais_mat := arena_dais.material_override as ShaderMaterial
	if dais_mat != null:
		dais_mat.set_shader_parameter("inlay_tint", Color(0.18, 0.78, 0.88))
		dais_mat.set_shader_parameter("brass_tint", Color(0.90, 0.68, 0.34))
		dais_mat.set_shader_parameter("wetness", 0.14)
		dais_mat.set_shader_parameter("sheen_strength", 0.66)
	add_child(arena_dais)

	# Solid overhead Jolt safety ceiling collider (visual roof replaced below with sculpted dark vaulted rock ribs!)
	colliders.add_box(Vector3(0.0, 21.5, -25.0), Vector3(44.0, 1.6, 76.0))

	# Pier shafts supporting the 3 soaring CutStone Gothic Pointed Arches (`z = -15.8, -26.2, -35.8`)
	var arch_z_list: Array[float] = [-15.8, -26.2, -35.8]
	for az in arch_z_list:
		var pier_x: float = 4.65 if az > -32.0 else 5.25
		for side in [-1.0, 1.0]:
			merger.add_box(Vector3(side * pier_x, 3.1, az), Vector3(1.18, 6.4, 1.28), bridge_rail_stone, Vector3.ZERO, false)
			merger.add_box(Vector3(side * pier_x, 6.38, az), Vector3(1.42, 0.24, 1.48), bridge_rail_stone, Vector3.ZERO, false)
			# Bronze collar bands on piers (`dawnHall.ts:208-211`)
			merger.add_box(Vector3(side * pier_x, 5.85, az), Vector3(1.32, 0.14, 1.38), bronze_mat, Vector3.ZERO, false)

	merger.commit_to(self, "CavernBridgeAndWalls")
	colliders.attach_to(self)

	# 4B. SCULPTED DARK VAULTED CAVERN ROCK ROOF & RIBBING (`cavern-bridge-1080p.png`, replaces flat green-grey box!)
	var vault_roof_mi := MeshInstance3D.new()
	vault_roof_mi.name = "CavernVaultedRockRoof"
	vault_roof_mi.mesh = _build_vaulted_cavern_roof_mesh()
	vault_roof_mi.material_override = rock_vault
	vault_roof_mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(vault_roof_mi)

	# 5. STEPPED BEDDED BASALT CAVERN CLIFFS & UPPER VAULT BUTTRESS RIBS (`create_gorge_rock_material` + `create_faceted_crag_mesh`)
	var crag_mesh: ArrayMesh = MeshBatcher.create_faceted_crag_mesh()
	var crag_tfs: Array[Transform3D] = []
	for cz in [-8.0, -15.0, -22.0, -29.0, -37.0, -45.0, -54.0]:
		crag_tfs.append(Transform3D(Basis(Vector3.UP, cz * 0.3).scaled_local(Vector3(5.0, 7.8, 4.8)), Vector3(-15.0, -1.6, cz)))
		crag_tfs.append(Transform3D(Basis(Vector3.UP, -cz * 0.25).scaled_local(Vector3(5.2, 8.2, 5.0)), Vector3(15.0, -1.6, cz)))
		crag_tfs.append(Transform3D(Basis(Vector3.UP, cz * 0.5).scaled_local(Vector3(3.6, 2.8, 3.4)), Vector3(-10.8, -1.8, cz + 2.5)))
		# Keep right waterfall plunge zone (z = -22..-31) clear so the silver-cyan cascade splashes cleanly into the chasm pool!
		var r_ledge_x: float = 12.6 if (cz <= -21.0 and cz >= -31.0) else 10.8
		crag_tfs.append(Transform3D(Basis(Vector3.UP, -cz * 0.4).scaled_local(Vector3(3.6, 3.1, 3.4)), Vector3(r_ledge_x, -1.8, cz - 2.0)))
	# Upper dark sculpted basalt vault overhangs & rock ribs bridging walls into the vaulted roof (`y: 0-18%` of Shot 07!)
	for vz in [-13.5, -21.5, -31.0, -41.0, -51.0]:
		crag_tfs.append(Transform3D(Basis.from_euler(Vector3(0.0, vz * 0.22, -0.58)).scaled_local(Vector3(4.6, 6.2, 4.4)), Vector3(-11.8, 13.8, vz)))
		crag_tfs.append(Transform3D(Basis.from_euler(Vector3(0.0, -vz * 0.22, 0.58)).scaled_local(Vector3(4.6, 6.2, 4.4)), Vector3(11.8, 13.8, vz)))
	for rx in [-12.0, -6.0, 0.0, 6.0, 12.0]:
		crag_tfs.append(Transform3D(Basis(Vector3.UP, rx * 0.4).scaled_local(Vector3(5.4, 9.0, 4.6)), Vector3(rx, -0.5, -57.8)))
		crag_tfs.append(Transform3D(Basis.from_euler(Vector3(0.45, rx * 0.3, 0.0)).scaled_local(Vector3(5.6, 6.4, 4.2)), Vector3(rx, 13.4, -56.2)))
	# Wet mossy basalt bank boulders along the right waterfall plunge pool (physically seats cavern ferns & rock lilies, 0 extra DC!)
	for wb_sp in [
		[Vector3(6.8, -2.05, -22.2), Vector3(1.85, 0.88, 1.75), 0.35],
		[Vector3(7.2, -2.00, -26.4), Vector3(2.05, 0.92, 1.85), 1.42],
		[Vector3(6.9, -1.95, -30.0), Vector3(1.90, 0.90, 1.75), 2.55],
	]:
		crag_tfs.append(Transform3D(Basis(Vector3.UP, float(wb_sp[2])).scaled_local(wb_sp[1] as Vector3), wb_sp[0] as Vector3))
	MeshBatcher.spawn_mesh_multimesh_batch(self, "CavernChiseledCliffs", crag_mesh, rock_crag, crag_tfs, GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 0.0, 0.0, 1)

	# 6. THREE SOARING 1:1 `CutStoneGeometry` POINTED VOUSSOIR GOTHIC ARCHES (`cutStone.ts` `pointedArch` + glowing keystone!)
	var bridge_arch_mesh: ArrayMesh = CutStoneGeometry.build_arch_mesh(4.65, 0.92, 1.32, "vista")
	var arena_arch_mesh: ArrayMesh = CutStoneGeometry.build_arch_mesh(5.25, 1.04, 1.46, "vista")
	for a_idx in range(arch_z_list.size()):
		var az: float = arch_z_list[a_idx]
		var ami := MeshInstance3D.new()
		ami.name = "CavernPointedArch_%d" % a_idx
		ami.mesh = bridge_arch_mesh if a_idx < 2 else arena_arch_mesh
		ami.material_override = arch_cut_mat
		ami.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		ami.position = Vector3(0.0, 6.45, az)
		add_child(ami)

	# 6B. HANGING CYAN-GOLD CRYSTAL PENDANT LANTERNS suspended beneath the Gothic Arch capitals (`cavern-bridge-1080p.png`!)
	var pend_m := MeshBatcher.StaticMeshMerger.new()
	var pend_glow: StandardMaterial3D = _make_glow_mat(Color(0.22, 0.76, 0.82), 0.65)
	pend_glow.albedo_color = Color(0.16, 0.56, 0.64)
	pend_glow.roughness = 0.24
	for a_idx in range(arch_z_list.size()):
		var az: float = arch_z_list[a_idx]
		var px: float = 3.95 if a_idx < 2 else 4.55
		for side in [-1.0, 1.0]:
			var lx: float = side * px
			# Forged bronze bracket arm + drop chain + top/bottom bronze lantern caps + glowing cyan prism core
			pend_m.add_box(Vector3(side * (px + 0.35), 5.65, az), Vector3(0.75, 0.08, 0.08), bronze_mat, Vector3.ZERO, false)
			pend_m.add_cylinder(Vector3(lx, 5.15, az), 0.028, 0.028, 0.95, bronze_mat, 6, Vector3.ZERO, false)
			pend_m.add_cylinder(Vector3(lx, 4.66, az), 0.08, 0.24, 0.16, bronze_mat, 6, Vector3.ZERO, false)
			pend_m.add_prism(Vector3(lx, 4.35, az), Vector3(0.26, 0.48, 0.26), pend_glow, Vector3(0.0, 30.0, 0.0), false)
			pend_m.add_cylinder(Vector3(lx, 4.04, az), 0.20, 0.05, 0.16, bronze_mat, 6, Vector3.ZERO, false)
	pend_m.commit_to(self, "CavernArchPendantLanterns")

	# 7. SIX ROLLED-LIP TURNED BRONZE BRAZIERS (`dawnBraziers.ts`) + SLENDER DANCING `brazierFire` FLAME PLUMES!
	_torch_lights.clear()
	_torch_light_base.clear()
	var bowl_mesh: ArrayMesh = CutStoneGeometry.build_dawn_brazier_bowl_mesh(16)
	var flame_mesh: ArrayMesh = CutStoneGeometry.build_brazier_flame_plume_mesh()
	var bowl_tfs: Array[Transform3D] = []
	var flame_tfs: Array[Transform3D] = []
	var ember_tfs: Array[Transform3D] = []
	for i in range(brazier_spots.size()):
		var bp: Vector3 = brazier_spots[i]
		bowl_tfs.append(Transform3D(Basis.IDENTITY.scaled_local(Vector3(1.12, 1.12, 1.12)), bp))
		ember_tfs.append(Transform3D(Basis.IDENTITY, bp + Vector3(0.0, 0.25, 0.0)))
		flame_tfs.append(Transform3D(Basis(Vector3.UP, float(i) * 1.1).scaled_local(Vector3(1.05, 1.15, 1.05)), bp + Vector3(0.0, 0.28, 0.0)))
	MeshBatcher.spawn_mesh_multimesh_batch(self, "DawnBronzeBraziers", bowl_mesh, bronze_mat, bowl_tfs, GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 0.0, 0.0, 1)
	var ember_cyl := CylinderMesh.new()
	ember_cyl.top_radius = 0.42
	ember_cyl.bottom_radius = 0.28
	ember_cyl.height = 0.12
	ember_cyl.radial_segments = 12
	MeshBatcher.spawn_mesh_multimesh_batch(self, "DawnBrazierEmbers", ember_cyl, ember_mat, ember_tfs, GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 0.0, 0.0, 1)
	MeshBatcher.spawn_mesh_multimesh_batch(self, "DawnBrazierFlames", flame_mesh, flame_mat, flame_tfs, GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 0.0, 0.0, 1)

	# 8. SLANTED VOLUMETRIC CYAN-TEAL GOD-RAY SHAFTS pouring diagonally through the Gothic Arches (`cavern-bridge-1080p.png`!)
	var godray_mat: Material = _make_godray_mat(Color(0.40, 0.87, 0.93, 0.235))
	var gold_ray := _make_godray_mat(Color(1.0, 0.78, 0.46, 0.175))
	var ray_specs: Array[Array] = [
		[Vector3(-0.8, 9.0, -16.8), Vector3(1.5, 17.5, 3.8), Vector3(6.0, 0.0, -22.0)],
		[Vector3(1.4, 9.4, -25.8),  Vector3(1.9, 18.0, 4.4), Vector3(8.0, 0.0, -20.0)],
		[Vector3(-0.6, 9.8, -36.5), Vector3(2.3, 18.5, 5.0), Vector3(6.0, 0.0, -18.0)],
		[Vector3(4.6, 9.2, -32.0),  Vector3(1.6, 16.5, 3.6), Vector3(5.0, 0.0, -22.0)],
	]
	for idx in range(ray_specs.size()):
		var rs: Array = ray_specs[idx]
		var ray_mi := MeshInstance3D.new()
		ray_mi.name = "CavernGodRay_%d" % idx
		var cyl := CylinderMesh.new()
		var sz: Vector3 = rs[1]
		cyl.top_radius = sz.x * 0.55
		cyl.bottom_radius = sz.z * 0.85
		cyl.height = sz.y
		cyl.radial_segments = 14
		cyl.cap_top = false
		cyl.cap_bottom = false
		ray_mi.mesh = cyl
		ray_mi.material_override = gold_ray if idx == 3 else godray_mat
		ray_mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		ray_mi.position = rs[0]
		ray_mi.rotation_degrees = rs[2]
		add_child(ray_mi)

	# 9. SERENE GLOWING SILVER-CYAN RIGHT-SIDE CAVERN WATERFALL VEIL visibly pouring inside the right arch margin (`cavern-bridge-1080p.png`!)
	var side_wf := MeshInstance3D.new()
	side_wf.name = "CavernSideWaterfall"
	side_wf.mesh = CutStoneGeometry.build_slender_waterfall_rills_mesh([
		[Vector3(10.1, 15.8, -23.8), Vector3(7.6, -1.6, -21.8), 0.96, 1.4, 1.35],
		[Vector3(10.4, 16.2, -26.2), Vector3(7.9, -1.6, -24.2), 1.22, 2.7, 1.45],
		[Vector3(10.6, 15.8, -28.6), Vector3(8.1, -1.6, -26.6), 1.12, 4.1, 1.35],
		[Vector3(10.2, 15.2, -31.2), Vector3(7.8, -1.6, -29.2), 0.98, 5.5, 1.25],
		[Vector3(9.6,  16.0, -34.0), Vector3(7.4, -1.6, -32.0), 0.86, 6.9, 1.15],
	])
	side_wf.material_override = _make_waterfall_mat(16.5)
	side_wf.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(side_wf)
	var cav_mist: GPUParticles3D = AmbientLifeVFX.spawn_particles(self, "CavernWaterfallMist", "waterfall_mist", Vector3(7.9, -0.5, -26.2), Vector3(1.6, 0.65, 4.4), 24)
	if cav_mist != null and cav_mist.draw_pass_1 is QuadMesh:
		(cav_mist.draw_pass_1 as QuadMesh).size = Vector2(1.35, 1.35)
		if cav_mist.process_material is ParticleProcessMaterial:
			(cav_mist.process_material as ParticleProcessMaterial).color = Color(0.76, 0.96, 1.0, 0.24)

	# 9B. FLOATING BIOLUMINESCENT CYAN-GOLD CAVERN DUST MOTES (`GPUParticles3D`, preprocessed!)
	AmbientLifeVFX.spawn_particles(self, "CavernDustMotes", "cavern_motes", Vector3(0.0, 4.0, -22.0), Vector3(5.4, 4.1, 15.0), 104)

	# 10. SHARP FACETED TURQUOISE & AMBER CRYSTAL CLUSTERS seated on stepped mossy outcrops outside the bridge.
	var cyan_tfs: Array[Transform3D] = []
	var amber_tfs: Array[Transform3D] = []
	var root_tfs: Array[Transform3D] = []
	var cluster_spots: Array[Array] = [
		[Vector3(-6.45, 1.18, -19.3), 0.80, false], [Vector3(-7.90, 1.68, -20.4), 1.12, true],
		[Vector3(-6.30, 1.28, -23.2), 0.96, false], [Vector3(-7.55, 1.27, -27.6), 1.14, false],
		[Vector3(-6.50, 0.82, -32.2), 0.86, true], [Vector3(6.65, 0.92, -19.9), 0.85, false],
		[Vector3(6.35, 1.05, -33.4), 1.05, false], [Vector3(7.80, 0.95, -36.8), 1.28, true],
		[Vector3(-10.4, 2.0, -12.0), 1.48, false], [Vector3(10.4, 2.2, -13.0), 1.44, true],
		[Vector3(-10.2, 1.9, -21.0), 1.72, false], [Vector3(11.4, 2.1, -15.8), 1.56, false],
		[Vector3(-11.4, 1.8, -30.0), 1.85, true],  [Vector3(11.6, 1.8, -35.8), 1.74, false],
		[Vector3(-13.0, 0.4, -40.0), 2.05, false], [Vector3(13.4, 0.4, -42.0), 2.00, true],
		[Vector3(-8.4, 0.6, -54.5), 2.15, false],  [Vector3(8.4, 0.6, -54.5), 2.15, true],
		[Vector3(-9.8, 0.2, 2.5), 1.30, false],    [Vector3(9.8, 0.2, 2.5), 1.30, true],
	]
	for idx in range(cluster_spots.size()):
		var cs: Array = cluster_spots[idx]
		var s: float = float(cs[1])
		var seat: Vector3 = cs[0]
		var rock_h := (seat.y + 1.85) / 1.52
		var rock_w := 0.82 + 0.73 * s
		root_tfs.append(Transform3D(Basis(Vector3.UP, idx * 2.4).scaled_local(Vector3(rock_w, rock_h, rock_w)), Vector3(seat.x, -1.85, seat.z)))
		var tf := Transform3D(Basis(Vector3.UP, float(idx) * 1.15).scaled_local(Vector3(s, s, s)), cs[0])
		if bool(cs[2]):
			amber_tfs.append(tf)
		else:
			cyan_tfs.append(tf)
	MeshBatcher.spawn_mesh_multimesh_batch(self, "CrystalMossLedges", crag_mesh,
		_make_gorge_rock_mat(Color.html("#355747"), true, 0.66), root_tfs, GeometryInstance3D.SHADOW_CASTING_SETTING_OFF)
	MeshBatcher.spawn_glb_multimesh_batch(self, "CavernCrystalsCyan", "res://assets/models/kit_crystal_cluster.glb", cyan_tfs, GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 0.0, 0.0, 1, crystal_cyan)
	MeshBatcher.spawn_glb_multimesh_batch(self, "CavernCrystalsAmber", "res://assets/models/kit_crystal_cluster.glb", amber_tfs, GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 0.0, 0.0, 1, crystal_amber)

	# 10B. 1:1 `PainterlyMeadowRestorer` WATERFALL BANK FERNS & LUMINOUS WHITE-GOLD ROCK LILIES (2 MultiMesh DCs total!)
	# Strictly seated along right waterfall plunge banks, flanking cliff ledges & crystal roots (|x| >= 5.8 -> ZERO arch-bridge sightline blockage!)
	var flora_samples: Array[Dictionary] = []
	var fern_spots: Array[Array] = [
		# Right waterfall plunge pool wet basalt banks
		[Vector3(6.4, -0.48, -21.8), 1.08, 0.4],  [Vector3(7.1, -0.40, -25.9), 1.18, 1.9],
		[Vector3(6.6, -0.42, -29.6), 1.12, 3.1],  [Vector3(7.5, -0.44, -23.1), 0.96, 4.7],
		# Right cliff ledges & flanking crystal bases
		[Vector3(9.4, 1.72, -13.4), 1.15, 0.9],   [Vector3(10.5, 1.80, -20.8), 1.22, 2.3],
		[Vector3(9.8, 1.50, -29.8), 1.16, 3.8],   [Vector3(8.8, 0.02, -31.8), 1.14, 5.2],
		[Vector3(6.4, 0.02, -31.4), 1.05, 1.4],   [Vector3(7.8, 0.02, -34.6), 1.12, 2.9],
		# Left cliff ledges & crystal roots
		[Vector3(-9.4, 1.66, -12.4), 1.10, 1.7],  [Vector3(-9.2, 1.62, -20.6), 1.18, 3.4],
		[Vector3(-10.1, 1.52, -29.4), 1.15, 5.0], [Vector3(-6.4, 0.02, -31.4), 1.05, 0.6],
		[Vector3(-8.0, 0.02, -34.8), 1.14, 2.2],
		# Boss Arena & Entrance Chamber crystal cluster roots
		[Vector3(-11.8, 0.02, -39.4), 1.22, 1.1], [Vector3(12.0, 0.02, -41.4), 1.20, 4.2],
		[Vector3(-7.6, 0.02, -53.2), 1.18, 2.6],  [Vector3(7.6, 0.02, -53.2), 1.18, 5.5],
		[Vector3(-8.8, 0.02, 2.0), 1.06, 0.8],    [Vector3(8.8, 0.02, 2.0), 1.06, 3.6],
		[Vector3(-7.4, 0.02, -7.2), 0.98, 2.1],   [Vector3(7.4, 0.02, -7.2), 0.98, 4.9],
	]
	for fsp in fern_spots:
		var lp: Vector3 = fsp[0] as Vector3
		flora_samples.append({
			"kind": "fern",
			"indoor": true,
			"local_pos": lp,
			"world_pos": CELL_ORIGIN + lp,
			"scale": float(fsp[1]),
			"yaw": float(fsp[2]),
		})
	var lily_spots: Array[Array] = [
		# Right waterfall plunge pool banks (luminous white-gold rock lilies catching waterfall mist!)
		[Vector3(6.9, -0.42, -22.5), 1.05, 0.8],  [Vector3(6.6, -0.38, -26.7), 1.12, 2.4],
		[Vector3(7.3, -0.40, -30.2), 1.08, 4.1],  [Vector3(6.2, -0.46, -25.6), 0.94, 5.3],
		# Right & Left cliff shelves & bridge-end abutment pockets
		[Vector3(9.8, 1.76, -12.6), 1.04, 1.3],   [Vector3(10.8, 1.84, -19.8), 1.10, 3.2],
		[Vector3(10.2, 1.56, -30.6), 1.06, 4.8],  [Vector3(6.9, 0.02, -32.2), 1.02, 0.5],
		[Vector3(8.6, 0.02, -33.4), 0.98, 2.1],   [Vector3(-9.7, 1.70, -11.6), 1.02, 2.9],
		[Vector3(-9.6, 1.66, -21.4), 1.08, 4.4],  [Vector3(-10.5, 1.58, -30.2), 1.05, 1.0],
		[Vector3(-6.9, 0.02, -32.2), 1.02, 3.7],  [Vector3(-8.5, 0.02, -33.8), 0.98, 5.6],
		# Boss Arena & Entrance crystal roots
		[Vector3(-12.2, 0.02, -40.4), 1.12, 1.8], [Vector3(12.6, 0.02, -42.4), 1.10, 3.9],
		[Vector3(-8.2, 0.02, -53.8), 1.14, 0.4],  [Vector3(8.2, 0.02, -53.8), 1.14, 2.7],
		[Vector3(-9.2, 0.02, 2.8), 0.96, 1.5],    [Vector3(9.2, 0.02, 2.8), 0.96, 4.6],
	]
	for lsp in lily_spots:
		var lp: Vector3 = lsp[0] as Vector3
		flora_samples.append({
			"kind": "rock_lily",
			"indoor": true,
			"local_pos": lp,
			"world_pos": CELL_ORIGIN + lp,
			"scale": float(lsp[1]),
			"yaw": float(lsp[2]),
		})
	var cavern_flora: MultiMeshInstance3D = PainterlyMeadowRestorer.build_riparian_flora_multimesh(flora_samples)
	cavern_flora.name = "CavernRiparianFlora"
	add_child(cavern_flora)

	# 11. 3D GRADIENT DESCENT CRYSTAL RAIL beside Boss Arena
	_build_gradient_descent_rail(Vector3(8.8, 0.0, -37.5))

	# 12. CAVERN BOSS: 晶背岩熊 (sanctuary-elite-cavern) at (0, 0, -46)
	var boss_data: Dictionary = {}
	var gd: Node = _gd()
	if gd != null:
		var s_def: Dictionary = gd.call("get_sanctuary", SANCTUARY_ID) as Dictionary
		if s_def.has("eliteEnemy") and s_def["eliteEnemy"] is Dictionary:
			boss_data = s_def["eliteEnemy"]
	_boss_actor = WorldEnemy.new()
	_boss_actor.name = "CavernBossRockbear"
	_boss_actor.position = Vector3(0.0, 0.0, -46.0)
	_boss_actor.patrol_radius = 3.0
	_boss_actor.configure("sanctuary-elite-cavern", boss_data, true)
	add_child(_boss_actor)

	# 13. GLOWING RETURN PORTALS
	_build_return_portal(Vector3(0.0, 0.0, 6.6), "返回铃风原野", "离开萤晶洞窟，回到北崖洞口", true)
	_victory_portal_root = _build_return_portal(Vector3(0.0, 0.0, -56.0), "秘境归途传送门", "带着萤晶共鸣核返回晴岚原野", false)
	_victory_portal_root.visible = false

	# 14. DRAMATIC CAVERN LIGHTING: Warm golden-amber brazier fire contrasting cool cyan crystal aura!
	# Keep the mobile eight-light limit. Each flame has a local pool of warm light.
	var light_defs: Array[Array] = []
	for fire in brazier_spots:
		light_defs.append([fire + Vector3.UP * 0.60, Color(1.0, 0.57, 0.22), 3.6, 5.6])
	light_defs.append([Vector3(0.0, 8.5, -22.0), Color(0.32, 0.80, 0.96), 1.65, 23.0])
	light_defs.append([Vector3(-3.0, 7.2, -46.0), Color(0.24, 0.90, 0.98), 2.8, 32.0])
	for ld in light_defs:
		var l := OmniLight3D.new()
		l.position = ld[0]
		l.light_color = ld[1]
		l.light_energy = float(ld[2])
		l.omni_range = float(ld[3])
		l.omni_attenuation = 0.95
		l.shadow_enabled = false
		add_child(l)
		_torch_lights.append(l)
		_torch_light_base.append(float(ld[2]))


func _build_breakable_barrier(pos: Vector3, cyan_mat: Material, gold_mat: Material) -> void:
	var interact := CavernInteractable.new()
	interact.name = "BreakableCrystalBarrier"
	interact.position = pos
	interact.interact_radius = 5.6
	interact.prompt_dict = {
		"id": "cavern-crystal-barrier",
		"title": "封印晶壁",
		"subtitle": "施放伙伴协击(Q) 或 按 F 震碎前方晶壁",
		"action": "震碎晶壁",
		"key": "Q / F",
		"type": "barrier",
		"accent": "42e3d8",
	}
	interact.on_interact_cb = func(_actor: Node3D) -> void:
		shatter_barrier()
	interact.add_to_group("breakable_crystal")
	add_child(interact)
	_barrier_root = interact

	var body := StaticBody3D.new()
	body.name = "BarrierColliderBody"
	body.collision_layer = 1
	body.collision_mask = 0
	_barrier_collider = CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = Vector3(6.6, 4.2, 1.4)
	_barrier_collider.shape = shape
	_barrier_collider.position = Vector3(0.0, 2.1, 0.0)
	body.add_child(_barrier_collider)
	interact.add_child(body)

	_barrier_shards.clear()
	for i in range(9):
		var mi := MeshInstance3D.new()
		var cm := CylinderMesh.new()
		cm.top_radius = 0.04
		cm.bottom_radius = 0.34 + float(i % 3) * 0.10
		cm.height = 2.4 + float(i % 4) * 0.55
		cm.radial_segments = 6
		mi.mesh = cm
		mi.material_override = gold_mat if (i == 4) else cyan_mat
		mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		var sx: float = -2.4 + float(i) * 0.6
		mi.position = Vector3(sx, 1.3 + float(i % 2) * 0.35, sin(float(i) * 1.4) * 0.25)
		mi.rotation_degrees = Vector3(cos(float(i)) * 12.0, float(i) * 28.0, sx * -6.0)
		interact.add_child(mi)
		var out_dir: float = -1.0 if sx < 0.0 else 1.0
		_barrier_shards.append({
			"node": mi,
			"vel": Vector3(out_dir * (14.0 + absf(sx) * 4.5), 1.6 + float(i % 3) * 0.8, -6.5 - float(i % 2) * 2.5),
			"spin": Vector3(4.0, 5.5, 3.2),
		})


func trigger_assist_break(origin: Vector3, radius: float = 12.0) -> bool:
	if _barrier_broken or _barrier_root == null or not _active:
		return false
	if origin.distance_to(_barrier_root.global_position) <= radius:
		shatter_barrier()
		return true
	return false


func shatter_barrier() -> void:
	if _barrier_broken:
		return
	_barrier_broken = true
	if _barrier_collider != null:
		_barrier_collider.set_deferred("disabled", true)
	if _barrier_root is CavernInteractable:
		(_barrier_root as CavernInteractable).active_flag = false
	barrier_broken.emit()
	var ws: Node = _ws()
	if ws != null:
		ws.emit_signal("toast_requested", "轰！协击冲击震碎了封印晶壁，前方梯度下坡晶轨与岩熊巢穴已开启！")


func _build_gradient_descent_rail(pos: Vector3) -> void:
	_rail_root = Node3D.new()
	_rail_root.name = "GradientDescentCrystalRail"
	_rail_root.position = pos
	_rail_root.rotation_degrees = Vector3(0.0, -34.0, 0.0)
	add_child(_rail_root)

	var rail_mat := _make_glow_mat(Color(0.20, 0.88, 0.96), 1.65)
	var base_mat: Material = _make_solid_mat(Color(0.38, 0.46, 0.58), true)
	var gold_mat := _make_glow_mat(Color(0.98, 0.76, 0.30), 1.85)

	var m := MeshBatcher.StaticMeshMerger.new()
	var c := MeshBatcher.StaticColliderBatch.new("RailPlinthCollider")
	m.add_box(Vector3(0.0, 0.25, 0.0), Vector3(8.8, 0.50, 2.2), base_mat, Vector3.ZERO, false)
	c.add_box(Vector3(0.0, 0.25, 0.0), Vector3(8.8, 0.50, 2.2))

	var segs: int = 24
	for i in range(segs):
		var t0: float = float(i) / float(segs)
		var t1: float = float(i + 1) / float(segs)
		var p0 := _parabola_local_pos(lerpf(-1.5, 1.5, t0))
		var p1 := _parabola_local_pos(lerpf(-1.5, 1.5, t1))
		var mid: Vector3 = (p0 + p1) * 0.5
		var diff: Vector3 = p1 - p0
		var seg_len: float = diff.length()
		var angle_deg: float = rad_to_deg(atan2(diff.y, diff.x))
		for rz in [-0.32, 0.32]:
			m.add_box(Vector3(mid.x, mid.y, rz), Vector3(seg_len + 0.04, 0.14, 0.14), rail_mat, Vector3(0.0, 0.0, angle_deg), false)
	m.commit_to(_rail_root, "GradientRailBatch")
	c.attach_to(_rail_root)

	var opt_ring := MeshInstance3D.new()
	var torus := TorusMesh.new()
	torus.inner_radius = 0.28
	torus.outer_radius = 0.36
	opt_ring.mesh = torus
	opt_ring.material_override = gold_mat
	opt_ring.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	opt_ring.position = _parabola_local_pos(0.0) + Vector3(0.0, 0.15, 0.0)
	_rail_root.add_child(opt_ring)

	_rail_orb_mat = _make_glow_mat(Color(0.28, 0.98, 0.80), 2.8)
	_rail_orb = MeshInstance3D.new()
	var orb_mesh := SphereMesh.new()
	orb_mesh.radius = 0.32
	orb_mesh.height = 0.64
	_rail_orb.mesh = orb_mesh
	_rail_orb.material_override = _rail_orb_mat
	_rail_orb.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	_rail_root.add_child(_rail_orb)

	_rail_label = Label3D.new()
	_rail_label.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	_rail_label.font_size = 38
	_rail_label.pixel_size = 0.0085
	_rail_label.outline_size = 8
	_rail_label.modulate = Color(0.95, 1.0, 1.0)
	_rail_label.outline_modulate = Color(0.06, 0.14, 0.22, 0.94)
	_rail_label.position = Vector3(0.0, 4.5, 0.0)
	_rail_root.add_child(_rail_label)

	var console := CavernInteractable.new()
	console.name = "GradientRailConsole"
	console.position = Vector3(-4.2, 0.0, 2.8)
	console.interact_radius = 5.0
	console.prompt_dict = {
		"id": "cavern-gradient-rail",
		"title": "梯度下坡晶轨 · 学习率调谐台",
		"subtitle": "切换 η（停滞 / 稳降 / 震荡）观察晶球轨迹",
		"action": "切换学习率 η",
		"key": "F",
		"type": "gradient_rail",
		"accent": "42e3d8",
	}
	console.on_interact_cb = func(_actor: Node3D) -> void:
		cycle_gradient_rail_mode()
	_rail_root.add_child(console)

	var cm := MeshBatcher.StaticMeshMerger.new()
	var cc := MeshBatcher.StaticColliderBatch.new("RailConsoleCollider")
	cm.add_box(Vector3(0.0, 0.55, 0.0), Vector3(0.9, 1.1, 0.9), base_mat, Vector3.ZERO, false)
	cc.add_box(Vector3(0.0, 0.55, 0.0), Vector3(0.9, 1.1, 0.9))
	cm.add_prism(Vector3(0.0, 1.55, 0.0), Vector3(0.38, 0.62, 0.38), gold_mat, Vector3.ZERO, false)
	cm.commit_to(console, "RailConsoleMesh")
	cc.attach_to(console)

	set_gradient_rail_eta(float(LR_PRESETS[_rail_mode_idx]["eta"]))


func _parabola_local_pos(w: float) -> Vector3:
	var clamped_w: float = clampf(w, -1.55, 1.55)
	return Vector3(clamped_w * 2.6, 0.85 + 1.35 * clamped_w * clamped_w, 0.0)


func cycle_gradient_rail_mode() -> void:
	_rail_mode_idx = (_rail_mode_idx + 1) % LR_PRESETS.size()
	var preset: Dictionary = LR_PRESETS[_rail_mode_idx]
	set_gradient_rail_eta(float(preset["eta"]))
	var ws: Node = _ws()
	if ws != null:
		ws.emit_signal("toast_requested", "梯度晶轨已切换：%s" % str(preset["label"]))


func set_gradient_rail_eta(eta: float) -> void:
	_rail_eta = eta
	_rail_anim_t = 0.0
	_rail_points = _evaluate_gradient_trajectory(eta)

	var preset: Dictionary = LR_PRESETS[_rail_mode_idx]
	var col: Color = preset["color"]
	if _rail_orb_mat != null:
		_rail_orb_mat.albedo_color = col
		_rail_orb_mat.emission = col

	var final_loss: float = _rail_points[_rail_points.size() - 1].y if not _rail_points.is_empty() else 0.0
	var mode_str: String = str(preset["label"])
	if _rail_label != null:
		_rail_label.text = "梯度下坡晶轨 · Ch 1.3\n%s\n末步 Loss = %.4f" % [mode_str, final_loss]
	gradient_rail_updated.emit(eta, mode_str, final_loss)


func _evaluate_gradient_trajectory(eta: float) -> Array[Vector2]:
	if ResourceLoader.exists("res://core/KnowledgeLabEngine.gd"):
		var script_res: Resource = load("res://core/KnowledgeLabEngine.gd")
		if script_res is GDScript:
			for m in (script_res as GDScript).get_script_method_list():
				if str(m.get("name", "")) == "eval_chapter_1_3_lr":
					var res: Variant = script_res.call("eval_chapter_1_3_lr", eta)
					if res is Dictionary:
						var parsed: Array[Vector2] = _parse_lab_result(res as Dictionary)
						if not parsed.is_empty():
							return parsed
					break

	var pts: Array[Vector2] = []
	var w: float = 1.0
	const CURVATURE: float = 2.0
	pts.append(Vector2(w, 0.5 * CURVATURE * w * w))
	for _s in range(8):
		var grad: float = CURVATURE * w
		w = w - eta * grad
		var clamped_w: float = clampf(w, -1.55, 1.55)
		var loss: float = 0.5 * CURVATURE * w * w
		pts.append(Vector2(clamped_w, minf(loss, 9.99)))
	return pts


func _parse_lab_result(d: Dictionary) -> Array[Vector2]:
	var pts: Array[Vector2] = []
	var ws: Variant = d.get("positions", d.get("weights", d.get("w_history", d.get("xs", null))))
	var ls: Variant = d.get("losses", d.get("loss_history", null))
	if ws is Array and not (ws as Array).is_empty():
		var w_arr: Array = ws as Array
		var l_arr: Array = ls as Array if ls is Array else []
		for i in range(w_arr.size()):
			var wv: float = float(w_arr[i])
			var lv: float = float(l_arr[i]) if i < l_arr.size() else wv * wv
			pts.append(Vector2(clampf(wv, -1.55, 1.55), lv))
		return pts
	return pts


func _build_return_portal(pos: Vector3, title: String, subtitle: String, initially_active: bool) -> Node3D:
	var portal := CavernInteractable.new()
	portal.name = "ReturnPortal"
	portal.position = pos
	portal.interact_radius = 4.5
	portal.active_flag = initially_active
	portal.prompt_dict = {
		"id": "cavern-return-portal",
		"title": title,
		"subtitle": subtitle,
		"action": "返回原野",
		"key": "F",
		"type": "sanctuary_exit",
		"accent": "42e3d8",
	}
	portal.on_interact_cb = func(actor: Node3D) -> void:
		exit_sanctuary(actor)
	add_child(portal)

	var ring_mat := _make_glow_mat(Color(0.32, 0.96, 0.90), 2.6)
	var ring := MeshInstance3D.new()
	var torus := TorusMesh.new()
	torus.inner_radius = 1.55
	torus.outer_radius = 1.78
	torus.rings = 24
	torus.ring_segments = 8
	ring.mesh = torus
	ring.material_override = ring_mat
	ring.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	ring.position = Vector3(0.0, 2.0, 0.0)
	ring.rotation_degrees = Vector3(90.0, 0.0, 0.0)
	portal.add_child(ring)
	_portal_rings.append(ring)

	var veil := MeshInstance3D.new()
	var disk := CylinderMesh.new()
	disk.top_radius = 1.52
	disk.bottom_radius = 1.52
	disk.height = 0.08
	veil.mesh = disk
	veil.material_override = _make_glow_mat(Color(0.28, 0.88, 0.98), 1.6, 0.36)
	veil.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	veil.position = Vector3(0.0, 2.0, 0.0)
	veil.rotation_degrees = Vector3(90.0, 0.0, 0.0)
	portal.add_child(veil)

	var lbl := Label3D.new()
	lbl.text = "%s\n[按 F 传送]" % title
	lbl.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	lbl.font_size = 38
	lbl.pixel_size = 0.0085
	lbl.outline_size = 8
	lbl.position = Vector3(0.0, 4.1, 0.0)
	portal.add_child(lbl)
	return portal


func _on_battle_finished(result: Dictionary) -> void:
	if str(result.get("enemy_id", "")) != "sanctuary-elite-cavern":
		return
	var won: bool = bool(result.get("victory", result.get("won", false)))
	if not won:
		return
	if _victory_portal_root != null:
		_victory_portal_root.visible = true
		if _victory_portal_root is CavernInteractable:
			(_victory_portal_root as CavernInteractable).active_flag = true
	var ws: Node = _ws()
	if ws != null:
		ws.call("record_sanctuary_clear", SANCTUARY_ID, 180, 65, "cavern-spark")
		ws.emit_signal("toast_requested", "通关「萤晶洞窟」！获得专属伙伴【晶响灵】与 65 回响碎片！")


func _process(delta: float) -> void:
	if not _active:
		return
	_time += delta

	# Warm brazier fire flicker
	for i in range(_torch_lights.size()):
		var flick: float = sin(_time * 6.8 + float(i) * 1.9) * 0.22 + cos(_time * 11.4 + float(i) * 2.3) * 0.12
		_torch_lights[i].light_energy = _torch_light_base[i] + flick

	if _barrier_broken and not _barrier_shards.is_empty():
		var remaining: Array[Dictionary] = []
		for s in _barrier_shards:
			var n: Node3D = s["node"]
			var v: Vector3 = s["vel"]
			var sp: Vector3 = s["spin"]
			v.y -= 24.0 * delta
			s["vel"] = v
			n.position += v * delta
			n.rotation += sp * delta
			var shrink_step: float = maxf(delta * 5.2, 0.13)
			n.scale = n.scale.move_toward(Vector3.ZERO, shrink_step)
			if n.scale.x > 0.06:
				remaining.append(s)
			else:
				n.visible = false
		_barrier_shards = remaining

	if _rail_orb != null and _rail_points.size() >= 2:
		_rail_anim_t += delta * 1.45
		var seg_count: int = _rail_points.size() - 1
		var cycle_len: float = float(seg_count) + 1.4
		var local_t: float = fposmod(_rail_anim_t, cycle_len)
		var seg_idx: int = mini(int(floor(local_t)), seg_count - 1)
		var frac: float = clampf(local_t - float(seg_idx), 0.0, 1.0)
		var smooth_f: float = frac * frac * (3.0 - 2.0 * frac)
		var w_cur: float = lerpf(_rail_points[seg_idx].x, _rail_points[seg_idx + 1].x, smooth_f)
		var rail_p: Vector3 = _parabola_local_pos(w_cur)
		var hop: float = sin(frac * PI) * (0.65 if _rail_eta > 0.9 else 0.06)
		_rail_orb.position = rail_p + Vector3(0.0, 0.34 + hop, 0.0)

	for r in _portal_rings:
		r.rotation.z += delta * 0.9
