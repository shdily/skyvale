class_name SanctuaryTidalTemple
extends Node3D
## 4th Sanctuary Cell: 「潮汐圣殿」 (tide-echo-ruins) at y = -1020.0.
## 1:1 Painterly Adaptation of Small Magic `tideCourt.ts`, `tideCrown.ts`, `tideMasonry.ts` & `SanctuaryStage.ts`:
##   - Grand Circular Stepped `cutStone` Sandstone Amphitheater ringed by K01 mirror tidal water (`PlanarReflectionRig`).
##   - Monumental Tide-Crown Colonnade (`kit_tidal_pillar.glb` MultiMesh / sculpted fluted fallback), curved arcade vaults,
##     grand arched sea-gate with pierced bronze rose wheel framing the twilight horizon, and twin burning bronze braziers.
##   - Three-Act Training Echo Terraces (Live AI Knowledge Visualizations):
##       Act I   — 正则化平顺 (Regularization Smoothing): jagged overfit spikes -> smooth turquoise-gold harmonic curve.
##       Act II  — LoRA 低秩旁路 (Frozen Backbone + Low-Rank Bypass): violet crystal core + counter-rotating `kit_lora_ring.glb`.
##       Act III — 收敛稳定态 (Convergence Basin & Astrolabe Seal): sun-stepped dais, hovering 残响星盘印 & 曜冠狮鹫 boss.
##   - Mobile-first batched geometry (~42 DC, well under <=140 DC cap) & 100% Jolt 3D static collisions.

signal exit_requested(actor: Node3D)
signal act_state_changed(act_index: int, detail: Dictionary)
signal resonance_completed()

const CELL_ORIGIN := Vector3(0.0, -1020.0, 0.0)
const SANCTUARY_ID: String = "tide-echo-ruins"
const WATER_LOCAL_Y: float = -0.58
const DAIS_LOCAL_Y: float = 1.35

# Recommended Shot #12 (`12_tidal_temple_sanctuary.png`) heroic establishing framing
const RECOMMENDED_HERO_LOCAL := Vector3(-1.65, 0.06, -11.5)
const RECOMMENDED_COMPANION_LOCAL := Vector3(0.20, 0.22, -12.2)
const RECOMMENDED_SHOT12_CAM_LOCAL := Vector3(0.0, 3.60, -1.8)
const RECOMMENDED_SHOT12_LOOK_LOCAL := Vector3(0.0, 4.10, -40.0)
const RECOMMENDED_SHOT12_FOV: float = 56.0

const ACT1_L2_PRESETS: Array[Dictionary] = [
	{"l2": 0.00, "label": "λ = 0.00 · 过拟合尖刺 (高方差)", "smooth_mix": 0.0},
	{"l2": 0.25, "label": "λ = 0.25 · 正则化平顺 (稳健泛化 ✓)", "smooth_mix": 1.0},
	{"l2": 1.15, "label": "λ = 1.15 · 过度惩罚 (欠拟合)", "smooth_mix": 0.42},
]
const ACT2_RANK_PRESETS: Array[int] = [0, 4, 8]
const ACT3_PLAN_PRESETS: Array[Dictionary] = [
	{"plan_id": "full", "label": "全量微调 · 易漂移"},
	{"plan_id": "last-block", "label": "冻结主干 + 末层验证收敛 ✓"},
	{"plan_id": "lora-gated", "label": "低秩旁路 + 验证集早停 ✓"},
]

var _built: bool = false
var _active: bool = false
var _time: float = 0.0

var _tidal_water_mat: Material = null
var _court_mat: Material = null
var _lora_ring_mat: Material = null
var _victory_portal: Node3D = null
var _boss_actor: WorldEnemy = null
var _portal_rings: Array[MeshInstance3D] = []

# Act I: Regularization Smoothing visual handles
var _act1_mode_idx: int = 1
var _act1_overfit_mesh: MeshInstance3D = null
var _act1_overfit_mat: StandardMaterial3D = null
var _act1_smooth_mesh: MeshInstance3D = null
var _act1_smooth_mat: StandardMaterial3D = null
var _act1_label: Label3D = null

# Act II: LoRA Low-Rank Bypass visual handles
var _act2_mode_idx: int = 2
var _lora_rings: Array[Node3D] = []
var _lora_spin_speed: float = 1.45
var _lora_core_crystal: MeshInstance3D = null
var _act2_label: Label3D = null

# Act III: Convergence Basin & Astrolabe Seal visual handles
var _act3_mode_idx: int = 1
var _conv_medallion_mats: Array[StandardMaterial3D] = []
var _astrolabe_seal_root: Node3D = null
var _astrolabe_seal_rings: Array[Node3D] = []
var _celestial_rings: Array[MeshInstance3D] = []
var _act3_label: Label3D = null
var _resonance_emitted: bool = false

# Warm flickering hearth fill lights
var _hearth_lights: Array[OmniLight3D] = []
var _hearth_base_energy: Array[float] = []


class TidalInteractable extends Node3D:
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
	add_to_group("sanctuary_tidal_temple")
	build_temple()
	var gm := get_node_or_null("/root/GraphicsManager")
	if gm != null and not gm.is_connected("tier_changed", _sync_shadow_casters):
		gm.connect("tier_changed", _sync_shadow_casters)


func _sync_shadow_casters(_tier: int) -> void:
	var mode := _temple_shadow_setting()
	for id in ["TideCrownPillarsGLB", "TideCrownFlutedColumns", "TideCrownArcadeArches",
			"GrandSeaGateArch", "TidalBronzeBraziersGLB", "TidalBrazierBowls"]:
		var caster := get_node_or_null(NodePath(id)) as GeometryInstance3D
		if caster:
			caster.cast_shadow = mode


func _exit_tree() -> void:
	_portal_rings.clear()
	_lora_rings.clear()
	_conv_medallion_mats.clear()
	_astrolabe_seal_rings.clear()
	_celestial_rings.clear()
	_hearth_lights.clear()
	_hearth_base_energy.clear()


func is_active() -> bool:
	return _active


func set_active(enable: bool) -> void:
	_active = enable
	visible = enable
	process_mode = Node.PROCESS_MODE_INHERIT if enable else Node.PROCESS_MODE_DISABLED


func get_spawn_world_position() -> Vector3:
	return CELL_ORIGIN + Vector3(0.0, 0.45, 5.2)


func get_water_world_y() -> float:
	return CELL_ORIGIN.y + WATER_LOCAL_Y


func get_water_material() -> Material:
	return _tidal_water_mat


func get_victory_portal() -> Node3D:
	return _victory_portal


func activate_victory_portal() -> void:
	if _victory_portal != null and is_instance_valid(_victory_portal):
		_victory_portal.visible = true
		if _victory_portal is TidalInteractable:
			(_victory_portal as TidalInteractable).active_flag = true


static func get_shot12_camera_config() -> Dictionary:
	return {
		"sanctuary_id": SANCTUARY_ID,
		"cell_origin": CELL_ORIGIN,
		"camera_pos": CELL_ORIGIN + RECOMMENDED_SHOT12_CAM_LOCAL,
		"look_target": CELL_ORIGIN + RECOMMENDED_SHOT12_LOOK_LOCAL,
		"fov": RECOMMENDED_SHOT12_FOV,
		"hero_pos": CELL_ORIGIN + RECOMMENDED_HERO_LOCAL,
		"companion_pos": CELL_ORIGIN + RECOMMENDED_COMPANION_LOCAL,
		"water_world_y": CELL_ORIGIN.y + WATER_LOCAL_Y,
	}


# ==============================================================================
# Safe Painterly Material Factory Bridge (Auto-upgrades to Phase 5B Shaders!)
# ==============================================================================

func _call_factory_mat(method_name: String, args: Array) -> Material:
	if ResourceLoader.exists("res://shaders/PainterlyMaterialFactory.gd"):
		var script_res: Resource = load("res://shaders/PainterlyMaterialFactory.gd")
		if script_res is GDScript:
			for m in (script_res as GDScript).get_script_method_list():
				if str(m.get("name", "")) == method_name:
					var param_list: Array = m.get("args", []) as Array
					var call_args: Array = args.slice(0, mini(args.size(), param_list.size()))
					var mat: Variant = script_res.callv(method_name, call_args)
					if mat is Material:
						return mat as Material
					break
	return null


func _make_cut_stone_mat(tint: Color, surface: String = "wall", waterline: float = -9999.0) -> Material:
	var cs: Material = _call_factory_mat("create_cut_stone_material", [tint, surface, waterline])
	if cs != null:
		return cs
	var fb := StandardMaterial3D.new()
	fb.albedo_color = tint
	fb.roughness = 0.84
	return fb


func _make_tidal_gold_mat(
	tint: Color = Color.html("#d4b78c"),
	bronze_accent: Color = Color.html("#e0ab58"),
	surface: String = "sandstone",
	waterline: float = -9999.0
) -> Material:
	# Uses @shader-artisan's Phase 5B `painterly_tidal_gold.gdshader` ("sandstone", "bronze", "lora_ring", "court")!
	var tg: Material = _call_factory_mat("create_tidal_gold_material", [tint, bronze_accent, surface, waterline])
	if tg != null:
		return tg
	if surface == "bronze":
		return _make_joinery_mat(bronze_accent, "bronze")
	if surface == "court":
		return _make_cut_stone_mat(tint, "astrolabe", waterline)
	return _make_cut_stone_mat(tint, "wall", waterline)


func _make_lora_ring_mat() -> Material:
	# Uses @shader-artisan's Phase 5B `create_lora_ring_material()` (animated gold-violet ΔW = B·A flow)!
	var lr: Material = _call_factory_mat("create_lora_ring_material", [
		Color(1.0, 0.79, 0.35),
		Color(0.65, 0.46, 0.81),
		1.35,
		0.80,
	])
	if lr != null:
		return lr
	var fb := StandardMaterial3D.new()
	fb.albedo_color = Color.html("#e0b25c")
	fb.metallic = 0.78
	fb.roughness = 0.28
	fb.emission_enabled = true
	fb.emission = Color.html("#f6b84b")
	fb.emission_energy_multiplier = 0.65
	return fb


func _make_gorge_rock_mat(tint: Color, layered: bool = true) -> Material:
	var gr: Material = _call_factory_mat("create_gorge_rock_material", [tint, layered, 0.14, get_water_world_y()])
	if gr != null:
		return gr
	var fb := StandardMaterial3D.new()
	fb.albedo_color = tint
	fb.roughness = 0.88
	return fb


func _make_joinery_mat(tint: Color, kind: String = "bronze") -> Material:
	var jm: Material = _call_factory_mat("create_joinery_material", [tint, kind, get_water_world_y()])
	if jm != null:
		return jm
	var fb := StandardMaterial3D.new()
	fb.albedo_color = tint
	fb.metallic = 0.72 if kind == "bronze" else 0.0
	fb.roughness = 0.34 if kind == "bronze" else 0.75
	return fb


func _make_crystal_mat(core_col: Color, rim_col: Color, energy: float = 0.72, speed: float = 1.4) -> Material:
	return PainterlyMaterialFactory.create_crystal_material(core_col, rim_col, minf(energy, 0.80), speed)


func _make_flame_mat() -> Material:
	var fm: Material = _call_factory_mat("create_brazier_flame_material", [])
	if fm != null:
		return fm
	return _make_glow_mat(Color(1.0, 0.68, 0.22), 2.8, 1.0)


func _make_godray_mat(tint: Color) -> Material:
	var gm: Material = _call_factory_mat("create_godray_material", [tint])
	if gm != null:
		return gm
	var fb := StandardMaterial3D.new()
	fb.albedo_color = tint
	fb.emission_enabled = true
	fb.emission = Color(tint.r, tint.g, tint.b)
	fb.emission_energy_multiplier = 0.95
	fb.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	fb.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	fb.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	fb.cull_mode = BaseMaterial3D.CULL_DISABLED
	fb.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
	return fb


func _make_bridge_trim_mat(col: Color) -> Material:
	var bt: Material = _call_factory_mat("create_bridge_trim_material", [col])
	return bt if bt != null else _make_glow_mat(col, 1.8, 1.0)


func _make_glow_mat(col: Color, energy: float = 2.2, alpha: float = 1.0) -> StandardMaterial3D:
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


# ==============================================================================
# Master Sanctuary Build Pipeline (Strictly Batched <= 50 DC + 100% Jolt 3D!)
# ==============================================================================

func build_temple() -> void:
	if _built:
		return
	_built = true

	var water_world_y: float = get_water_world_y()
	var travertine_wall: Material = _make_tidal_gold_mat(Color.html("#d4bc9c"), Color.html("#e0ab58"), "sandstone", water_world_y)
	var court_flags: ShaderMaterial = PainterlyPavingRestorer.create_paving_material(
		PainterlyPavingRestorer.MODE_CASTLE_HALL, Color.WHITE, 0.06, 0.12
	)
	court_flags.set_shader_parameter("stone_tint", Color.html("#cfbda0"))
	court_flags.set_shader_parameter("mortar_tint", Color.html("#383648"))
	court_flags.set_shader_parameter("inlay_tint", Color.html("#428894"))
	court_flags.set_shader_parameter("brass_tint", Color.html("#e4b45c"))
	court_flags.set_shader_parameter("edge_softness", 0.0)
	court_flags.set_shader_parameter("inlay_strength", 0.48)
	court_flags.set_shader_parameter("sheen_strength", 0.56)
	court_flags.set_shader_parameter("waterline", water_world_y)
	_court_mat = _make_tidal_gold_mat(Color.html("#d6c2a4"), Color.html("#e2ae58"), "court", water_world_y)
	if _court_mat is ShaderMaterial:
		(_court_mat as ShaderMaterial).set_shader_parameter("court_radius", 17.5)
	var astrolabe_floor: Material = _make_cut_stone_mat(Color.html("#d5c2a4"), "astrolabe", water_world_y)
	var dark_stone: Material = _make_cut_stone_mat(Color.html("#5e586c"), "wall", water_world_y)
	var arch_stone: Material = _make_cut_stone_mat(Color.html("#cab9a2"), "moonArch", water_world_y)
	var sea_gate_arch_mat: Material = _make_cut_stone_mat(Color.html("#d0bea3"), "arch", water_world_y)
	var bronze_mat: Material = _make_tidal_gold_mat(Color.html("#ccb89c"), Color.html("#d8a454"), "bronze", water_world_y)
	var violet_bronze_mat: Material = _make_tidal_gold_mat(Color.html("#a494b8"), Color.html("#a988c6"), "bronze", water_world_y)
	var basalt_crag_mat: Material = _make_gorge_rock_mat(Color.html("#4c445c"), true)
	var gold_trim: Material = _make_bridge_trim_mat(Color(1.0, 0.80, 0.34))
	var amber_crystal: Material = _make_crystal_mat(Color.html("#e09234"), Color.html("#ffdf8e"), 0.72, 1.4)
	var violet_crystal: Material = _make_crystal_mat(Color.html("#5c3ca8"), Color.html("#d4b0ff"), 0.72, 1.2)
	var teal_crystal: Material = _make_crystal_mat(Color.html("#22a8a0"), Color.html("#9cf4e8"), 0.72, 1.6)
	_lora_ring_mat = _make_lora_ring_mat()
	var flame_mat: Material = _make_flame_mat()

	var static_m := MeshBatcher.StaticMeshMerger.new()
	var colliders := MeshBatcher.StaticColliderBatch.new("TidalTempleJoltColliders")
	var ao_spots: Array[Array] = []  # [Vector3 pos, float radius]

	# 1. K01 MIRROR TIDAL WATER LAGOON + SUBMERGED BASALT BED (PlanarReflectionRig layer 2!)
	_build_tidal_mirror_water(static_m, colliders, basalt_crag_mat)

	# 2. CEREMONIAL BEVELED SANDSTONE CAUSEWAY (`tideMasonry.ts`: z = +10..-7.6)
	_build_ceremonial_causeway(colliders, water_world_y)

	# 3. GRAND CIRCULAR STEPPED TIDAL AMPHITHEATER COURTYARD (`tideCourt.ts`: center (0, 0, -24))
	_build_circular_amphitheater(
		static_m, colliders, ao_spots,
		travertine_wall, court_flags, astrolabe_floor, dark_stone, bronze_mat, gold_trim, amber_crystal
	)

	# 4. MONUMENTAL TIDE-CROWN COLONNADE (`kit_tidal_pillar.glb` MultiMesh + curved moonArch vaults)
	_build_tide_crown_colonnade(
		static_m, colliders, ao_spots,
		travertine_wall, dark_stone, arch_stone, bronze_mat, amber_crystal
	)

	# 5. ELEVATED ACT III CONVERGENCE DAIS + GRAND ARCHED SEA-GATE FRAMING TWILIGHT HORIZON
	_build_dais_and_sea_gate(
		static_m, colliders, ao_spots,
		travertine_wall, court_flags, astrolabe_floor, dark_stone, sea_gate_arch_mat, bronze_mat, violet_bronze_mat, gold_trim
	)

	# 6. TWIN BURNING BRONZE BRAZIERS (`kit_brazier.glb` MultiMesh / turned fallback)
	var brazier_positions: Array[Vector3] = [
		Vector3(-4.25, 0.0, 1.8),
		Vector3(4.25, 0.0, 1.8),
		Vector3(-4.75, 0.0, -7.2),
		Vector3(4.75, 0.0, -7.2),
		Vector3(-8.40, DAIS_LOCAL_Y, -41.4),
		Vector3(8.40, DAIS_LOCAL_Y, -41.4),
	]
	_build_bronze_braziers(brazier_positions, bronze_mat, flame_mat, ao_spots)

	# 7. DISTANT TWILIGHT CATHEDRAL SPIRES & BASALT SEA CRAGS + ALPINE CONIFERS (`tideCrown.ts`)
	_build_distant_twilight_panorama(static_m, travertine_wall, dark_stone, bronze_mat, basalt_crag_mat, amber_crystal)

	# Commit all static architecture & Jolt 3D colliders in ultra-clean batches
	static_m.commit_to(self, "TidalTempleArchitecture")
	colliders.attach_to(self)

	# Spawn all architectural Contact AO ground shadow discs in 1 single MultiMesh draw call!
	_spawn_batched_contact_ao(ao_spots)

	# 8. THREE-ACT TRAINING ECHO TERRACES (Visualized AI Knowledge!)
	_build_act1_regularization_plinth(Vector3(-8.2, 0.0, -19.5), dark_stone, bronze_mat, teal_crystal)
	_build_act2_lora_bypass_monument(Vector3(7.8, 0.0, -20.5), travertine_wall, dark_stone, bronze_mat, violet_crystal, _lora_ring_mat)
	_build_act3_convergence_and_astrolabe(dark_stone, bronze_mat, violet_bronze_mat, amber_crystal)

	# 9. GUARDIAN BOSS: 「曜冠狮鹫」 (`sanctuary-elite-ruins`) on elevated sun-stepped Act III dais!
	_spawn_tidal_griffin_boss()

	# 10. RETURN & VICTORY PORTALS
	_spawn_return_portal(Vector3(0.0, 0.0, 8.6), "返回暮潮遗境", Color(1.0, 0.78, 0.30), true)
	_victory_portal = _spawn_return_portal(Vector3(0.0, DAIS_LOCAL_Y, -53.8), "圣殿终焉传送门", Color(0.76, 0.56, 1.0), false)
	_victory_portal.visible = false

	# 11. LIVING ATMOSPHERE VFX: Coastal Reeds & Rock Flowers, Molten-gold god-rays, harmonic ribbons, 1:1 Sea Swifts & hearth lights
	_build_tidal_coastal_flora()
	_build_living_vfx_and_lights()

	# Sync initial 3-act knowledge telemetry
	_refresh_act1_regularization()
	_refresh_act2_lora()
	_refresh_act3_convergence()


# ==============================================================================
# 1. K01 Mirror Tidal Water Basin
# ==============================================================================

func _build_tidal_mirror_water(
	static_m: MeshBatcher.StaticMeshMerger,
	colliders: MeshBatcher.StaticColliderBatch,
	bed_mat: Material
) -> void:
	# Submerged basalt basin floor (y = -2.35) provides smooth Beer-Lambert water depth gradient & safety floor
	static_m.add_box(Vector3(0.0, -2.55, -28.0), Vector3(176.0, 0.40, 176.0), bed_mat, Vector3.ZERO, false)
	colliders.add_box(Vector3(0.0, -1.35, -28.0), Vector3(160.0, 0.50, 160.0))

	var water_mi := MeshInstance3D.new()
	water_mi.name = "TidalMirrorWater"
	var wp := PlaneMesh.new()
	wp.size = Vector2(180.0, 180.0)
	wp.subdivide_width = 24
	wp.subdivide_depth = 24
	water_mi.mesh = wp

	_tidal_water_mat = _call_factory_mat("create_harbor_water_material", [true])
	if _tidal_water_mat == null:
		var fb := _make_glow_mat(Color(0.14, 0.24, 0.44), 0.35, 0.88)
		fb.metallic = 0.72
		fb.roughness = 0.04
		_tidal_water_mat = fb
	elif _tidal_water_mat is ShaderMaterial:
		var sm := _tidal_water_mat as ShaderMaterial
		sm.set_shader_parameter("shallow_color", Color.html("#3a5d7c"))
		sm.set_shader_parameter("mid_color", Color.html("#22365c"))
		sm.set_shader_parameter("deep_color", Color.html("#131a3a"))
		sm.set_shader_parameter("depth_fade", 3.2)
		sm.set_shader_parameter("normal_strength", 0.055)
		sm.set_shader_parameter("reflection_distort", 0.018)
		sm.set_shader_parameter("caustics_strength", 0.06)

	water_mi.material_override = _tidal_water_mat
	water_mi.layers = 2  # Excluded from PlanarReflectionRig camera!
	water_mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	water_mi.position = Vector3(0.0, WATER_LOCAL_Y, -28.0)
	add_child(water_mi)


# ==============================================================================
# 2. Ceremonial Beveled Travertine Causeway (`tideMasonry.ts`)
# ==============================================================================

func _build_ceremonial_causeway(colliders: MeshBatcher.StaticColliderBatch, water_world_y: float) -> void:
	var builder := CutStoneGeometry.CrossingStoneBuilder.new()
	var stone_tints: Array[Color] = [
		Color.html("#ccb89b"), Color.html("#d6c1a2"), Color.html("#bea993"), Color.html("#c8b498"),
	]
	var dark_ribbon := Color.html("#525e70")
	var gold_medallion := Color.html("#e4b35e")
	var teal_medallion := Color.html("#7fa6a4")
	var coping_tint := Color.html("#9e8e7e")

	# Submerged causeway substructure descending cleanly below mirror waterline
	builder.add_block(0.0, 9.8, -8.5, 10.6, -2.35, -0.18, Color.html("#4a485a"), 0.0, false)

	# 16 courses of running-bond beveled flagstones (`z = +10.0 .. -7.6`) + inlaid diamond runner strips
	var pitch: float = 1.10
	for row in range(16):
		var z1: float = 10.0 - float(row) * pitch
		var z0: float = z1 - pitch
		# Left, center, and right flagstone lanes
		var lanes: Array[Array] = [[-4.3, -2.95, 2], [-2.25, 2.25, 4], [2.95, 4.3, 2]]
		for lane in lanes:
			var l_min: float = float(lane[0])
			var l_max: float = float(lane[1])
			var n_blocks: int = int(lane[2])
			var step_w: float = (l_max - l_min) / float(n_blocks)
			var stagger: float = 0.35 * step_w if (row % 2 == 1 and n_blocks > 2) else 0.0
			for b_i in range(n_blocks):
				var bx0: float = maxf(l_min, l_min + float(b_i) * step_w - stagger)
				var bx1: float = minf(l_max, l_min + float(b_i + 1) * step_w - stagger)
				if bx1 - bx0 < 0.15:
					continue
				var cx: float = (bx0 + bx1) * 0.5
				var cw: float = (bx1 - bx0) - 0.012
				var col_s: Color = stone_tints[(row * 3 + b_i) % stone_tints.size()]
				builder.add_block(cx, cw, z0 + 0.008, z1 - 0.008, -0.20, 0.0, col_s, 0.016, false)

		# Twin dark-slate border channels (`x = +-2.60`) with alternating inlaid gilded & teal stone squares
		for side in [-1.0, 1.0]:
			var rx: float = side * 2.60
			builder.add_block(rx, 0.66, z0 + 0.006, z1 - 0.006, -0.20, -0.012, dark_ribbon, 0.010, false)
			var inlay_c: Color = gold_medallion if (row % 3 == 0) else teal_medallion
			builder.add_block(rx, 0.34, z0 + 0.36, z1 - 0.36, -0.06, 0.010, inlay_c, 0.008, false)
			# Low chamfered stone curb flanking the water
			builder.add_block(side * 4.58, 0.56, z0 + 0.005, z1 - 0.005, -0.22, 0.34, coping_tint, 0.024, false)

	# Continue the paired blue-black inlays to the foot of the stairs. They
	# sit just above the bronze bezel and share the entrance masonry draw.
	for course in range(23):
		var front := -7.6 - 1.10 * course
		var back := front - 1.10
		for lane in range(3):
			var cx := float(lane - 1) * 1.50
			var stone: Color = stone_tints[(course + lane * 3) % stone_tints.size()]
			builder.add_block(cx, 1.486, back + 0.008, front - 0.008, -0.13, 0.082, stone, 0.012, false)
		for side in [-1.0, 1.0]:
			var track_x: float = side * 2.60
			builder.add_block(track_x, 0.66, back + 0.006, front - 0.006, -0.13, 0.080, dark_ribbon, 0.012, false)
			builder.add_block(track_x, 0.29, back + 0.405, front - 0.405, 0.074, 0.086, gold_medallion if course % 2 == 0 else teal_medallion, 0.003, false)
	var causeway_mi := MeshInstance3D.new()
	causeway_mi.name = "TidalCausewayMasonry"
	causeway_mi.mesh = builder.build()
	var causeway_mat: ShaderMaterial = PainterlyPavingRestorer.create_paving_material(
		PainterlyPavingRestorer.MODE_CASTLE_HALL, Color.WHITE, 0.08, 0.16
	)
	causeway_mat.set_shader_parameter("sunlit_court", true)
	causeway_mat.set_shader_parameter("stone_tint", Color.html("#d8c5a8"))
	causeway_mat.set_shader_parameter("mortar_tint", Color.html("#3a3848"))
	causeway_mat.set_shader_parameter("inlay_tint", Color.html("#3b8a92"))
	causeway_mat.set_shader_parameter("brass_tint", Color.html("#e4b35e"))
	causeway_mat.set_shader_parameter("edge_softness", 0.0)
	causeway_mat.set_shader_parameter("inlay_strength", 0.42)
	causeway_mat.set_shader_parameter("sheen_strength", 0.56)
	causeway_mat.set_shader_parameter("waterline", water_world_y)
	causeway_mat.set_shader_parameter("use_vertex_color", true)
	causeway_mi.material_override = causeway_mat
	causeway_mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(causeway_mi)

	# Solid Jolt 3D causeway deck + side curb colliders + rear entrance wall
	colliders.add_box(Vector3(0.0, -0.35, 1.2), Vector3(9.6, 0.70, 18.8))
	colliders.add_box(Vector3(-4.65, 0.50, 1.6), Vector3(0.60, 1.40, 17.6))
	colliders.add_box(Vector3(4.65, 0.50, 1.6), Vector3(0.60, 1.40, 17.6))
	colliders.add_box(Vector3(0.0, 2.0, 10.6), Vector3(11.0, 4.0, 1.0))


# ==============================================================================
# 3. Grand Circular Stepped Tidal Amphitheater (`tideCourt.ts`)
# ==============================================================================

func _build_circular_amphitheater(
	static_m: MeshBatcher.StaticMeshMerger,
	colliders: MeshBatcher.StaticColliderBatch,
	ao_spots: Array[Array],
	travertine: Material,
	court_flags: Material,
	astrolabe_floor: Material,
	dark_stone: Material,
	bronze_mat: Material,
	gold_trim: Material,
	amber_crystal: Material
) -> void:
	var center := Vector3(0.0, 0.0, -24.0)

	# Stepped circular tiers rising cleanly out of the K01 mirror tidal lagoon
	static_m.add_cylinder(center + Vector3(0.0, -1.35, 0.0), 20.6, 21.4, 2.00, dark_stone, 36, Vector3.ZERO, false)
	static_m.add_cylinder(center + Vector3(0.0, -0.26, 0.0), 19.1, 19.6, 0.28, travertine, 36, Vector3.ZERO, false)

	# 1:1 `PainterlyPavingRestorer` Mode 2 Concentric Temple Radial Flagstone Courtyard (1 DC!)
	# Replaces legacy plain cylinder + inner torus with radial cut-stone wedges, beveled stone kerb,
	# center collar & brushed bronze / turquoise compass inlays!
	var court_deck: MeshInstance3D = PainterlyPavingRestorer.build_flagstone_plaza(
		17.6, PainterlyPavingRestorer.MODE_PORTAL_MOSAIC, 6.65, true, Color.WHITE
	)
	court_deck.name = "TideCourtCompassDeck"
	court_deck.position = center + Vector3(0.0, -0.055, 0.0)
	if court_deck.material_override is ShaderMaterial:
		var cd_mat := court_deck.material_override as ShaderMaterial
		cd_mat.set_shader_parameter("sunlit_court", true)
		cd_mat.set_shader_parameter("stone_tint", Color.html("#d8c3a3"))
		cd_mat.set_shader_parameter("mortar_tint", Color.html("#343446"))
		cd_mat.set_shader_parameter("inlay_tint", Color.html("#34c2bc"))
		cd_mat.set_shader_parameter("brass_tint", Color.html("#ebb95b"))
		cd_mat.set_shader_parameter("moss_amount", 0.06)
		cd_mat.set_shader_parameter("wetness", 0.14)
		cd_mat.set_shader_parameter("edge_softness", 0.0)
		cd_mat.set_shader_parameter("inlay_strength", 0.88)
		cd_mat.set_shader_parameter("sheen_strength", 0.62)
		cd_mat.set_shader_parameter("waterline", get_water_world_y())
		cd_mat.set_shader_parameter("mosaic_radius", 17.6)
		_court_mat = cd_mat
	add_child(court_deck)

	# Raised brushed-bronze outer tide meridian bezel framing the radial sanctuary mosaic
	var compass_ring := MeshInstance3D.new()
	compass_ring.name = "TideCourtCompassRing"
	var ct := TorusMesh.new()
	ct.inner_radius = 11.20
	ct.outer_radius = 11.42
	ct.rings = 48
	ct.ring_segments = 8
	compass_ring.mesh = ct
	compass_ring.material_override = bronze_mat
	compass_ring.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	compass_ring.position = center + Vector3(0.0, 0.055, 0.0)
	add_child(compass_ring)

	# Six stepped `tideCourt.ts` Court Markers around the amphitheater rim (leaving +Z/-Z sightlines clear!)
	var marker_angles_deg: Array[float] = [32.0, 78.0, 128.0, -32.0, -78.0, -128.0]
	for deg_v in marker_angles_deg:
		var a: float = deg_to_rad(deg_v)
		var mp := center + Vector3(sin(a) * 17.8, 0.0, cos(a) * 17.8)
		ao_spots.append([mp + Vector3(0.0, 0.03, 0.0), 1.65])
		static_m.add_cylinder(mp + Vector3(0.0, 0.24, 0.0), 1.15, 1.28, 0.48, dark_stone, 8, Vector3.ZERO, false)
		static_m.add_cylinder(mp + Vector3(0.0, 0.58, 0.0), 0.92, 1.08, 0.22, bronze_mat, 8, Vector3.ZERO, false)
		static_m.add_cylinder(mp + Vector3(0.0, 2.25, 0.0), 0.52, 0.78, 3.12, travertine, 8, Vector3.ZERO, false)
		static_m.add_cylinder(mp + Vector3(0.0, 3.92, 0.0), 0.76, 0.58, 0.24, bronze_mat, 8, Vector3.ZERO, false)
		static_m.add_cylinder(mp + Vector3(0.0, 4.18, 0.0), 0.84, 0.76, 0.26, travertine, 8, Vector3.ZERO, false)
		static_m.add_prism(mp + Vector3(0.0, 4.78, 0.0), Vector3(0.56, 0.92, 0.56), amber_crystal, Vector3(0.0, deg_v, 0.0), false)
		colliders.add_cylinder(mp + Vector3(0.0, 2.2, 0.0), 1.15, 4.5)

	# Solid Jolt 3D circular courtyard floor collider (cylinder)
	colliders.add_cylinder(center + Vector3(0.0, -0.35, 0.0), 18.8, 0.70)


# ==============================================================================
# 4. Monumental Tide-Crown Colonnade (`kit_tidal_pillar.glb` MultiMesh + Vaults)
# ==============================================================================

func _build_tide_crown_colonnade(
	static_m: MeshBatcher.StaticMeshMerger,
	colliders: MeshBatcher.StaticColliderBatch,
	ao_spots: Array[Array],
	travertine: Material,
	dark_stone: Material,
	arch_stone: Material,
	bronze_mat: Material,
	amber_crystal: Material
) -> void:
	var center := Vector3(0.0, 0.0, -24.0)
	var col_radius: float = 15.2
	# 5 monumental pillars along West arc & 5 along East arc (leaves +Z causeway & -Z Sea-Gate wide open!)
	var arc_degs: Array[float] = [38.0, 64.0, 90.0, 116.0, 142.0]
	var pillar_tfs: Array[Transform3D] = []
	var broken_pillar_tfs: Array[Transform3D] = []
	var arch_tfs: Array[Transform3D] = []
	var side_positions: Dictionary = {-1.0: [], 1.0: []}

	for side in [-1.0, 1.0]:
		var pts: Array[Vector3] = []
		for idx in range(arc_degs.size()):
			var ang: float = deg_to_rad(arc_degs[idx]) * side
			var px: float = center.x + sin(ang) * col_radius
			var pz: float = center.z + cos(ang) * col_radius
			var p := Vector3(px, 0.0, pz)
			pts.append(p)
			ao_spots.append([p + Vector3(0.0, 0.03, 0.0), 2.15])
			# Face inward toward courtyard center
			var yaw_in: float = atan2(center.x - px, center.z - pz)
			var is_broken: bool = (side > 0.0 and idx == 3)  # Iconic weathered silhouette (`tideCrown.ts:81`)
			if is_broken:
				broken_pillar_tfs.append(Transform3D(Basis(Vector3.UP, yaw_in).scaled_local(Vector3(1.0, 0.62, 1.0)), p))
				colliders.add_cylinder(p + Vector3(0.0, 3.2, 0.0), 1.10, 6.4)
			else:
				pillar_tfs.append(Transform3D(Basis(Vector3.UP, yaw_in), p))
				colliders.add_cylinder(p + Vector3(0.0, 5.2, 0.0), 1.10, 10.4)
		side_positions[side] = pts

	# Reuse the crown batch for the aisle. Keep the consoles at z=-20 clear.
	for z in [-7.8, -10.35, -17.0, -23.8, -29.0, -33.5]:
		for side in [-1.0, 1.0]:
			# Open a sightline to the two working instruments through the second bay.
			var lateral := 5.45 if z == -33.5 else (5.30 if z == -10.35 else 4.55)
			var aisle := Vector3(side * lateral, 0.0, z)
			pillar_tfs.append(Transform3D(Basis(Vector3.UP, -side * PI * 0.5).scaled_local(Vector3(0.72, 0.84, 0.72)), aisle))
			ao_spots.append([aisle + Vector3.UP * 0.03, 1.52])
			colliders.add_cylinder(aisle + Vector3.UP * 4.6, 0.79, 9.2)

	# Spawn `@kit-sculptor`'s `kit_tidal_pillar.glb` (verified Y=[0..11.0], crystal Y=[9.18..11.00]) in 1 MultiMesh batch!
	var has_pillar_glb: bool = ResourceLoader.exists("res://assets/models/kit_tidal_pillar.glb")
	if has_pillar_glb:
		var all_glb_tfs: Array[Transform3D] = []
		all_glb_tfs.append_array(pillar_tfs)
		# Keep all 10 crystal-crowned pillars crisp 1:1 scale (no vertical squash on sculpted crown crystal!)
		for btf in broken_pillar_tfs:
			all_glb_tfs.append(Transform3D(btf.basis.orthonormalized(), btf.origin))
		var spawned: bool = MeshBatcher.spawn_glb_multimesh_batch(
			self, "TideCrownPillarsGLB", "res://assets/models/kit_tidal_pillar.glb",
			all_glb_tfs, _temple_shadow_setting(), 0.0, 0.0, 1
		)
		if not spawned:
			has_pillar_glb = false

	if not has_pillar_glb:
		var full_col_mesh: ArrayMesh = CutStoneGeometry.build_fluted_column_mesh(0.64, 0.82, 8.2, 16)
		var col_shaft_tfs: Array[Transform3D] = []
		for tf in pillar_tfs:
			var bp: Vector3 = tf.origin
			static_m.add_box(bp + Vector3(0.0, 0.42, 0.0), Vector3(2.25, 0.84, 2.25), dark_stone, Vector3.ZERO, false)
			static_m.add_cylinder(bp + Vector3(0.0, 0.96, 0.0), 0.94, 1.08, 0.24, travertine, 12, Vector3.ZERO, false)
			static_m.add_cylinder(bp + Vector3(0.0, 1.14, 0.0), 0.86, 0.90, 0.14, bronze_mat, 12, Vector3.ZERO, false)
			col_shaft_tfs.append(Transform3D(tf.basis, bp + Vector3(0.0, 5.25, 0.0)))
			static_m.add_cylinder(bp + Vector3(0.0, 9.48, 0.0), 1.04, 0.68, 0.44, travertine, 12, Vector3.ZERO, false)
			static_m.add_box(bp + Vector3(0.0, 9.82, 0.0), Vector3(2.15, 0.28, 2.15), dark_stone, Vector3.ZERO, false)
			static_m.add_box(bp + Vector3(0.0, 10.02, 0.0), Vector3(1.88, 0.14, 1.88), bronze_mat, Vector3.ZERO, false)
			static_m.add_prism(bp + Vector3(0.0, 10.55, 0.0), Vector3(0.46, 0.88, 0.46), amber_crystal, Vector3.ZERO, false)
		for tf in broken_pillar_tfs:
			var bp: Vector3 = tf.origin
			static_m.add_box(bp + Vector3(0.0, 0.42, 0.0), Vector3(2.25, 0.84, 2.25), dark_stone, Vector3.ZERO, false)
			static_m.add_cylinder(bp + Vector3(0.0, 0.96, 0.0), 0.94, 1.08, 0.24, travertine, 12, Vector3.ZERO, false)
			static_m.add_cylinder(bp + Vector3(0.0, 3.65, 0.0), 0.72, 0.82, 5.2, travertine, 12, Vector3.ZERO, false)
			# Weathered stone drums fallen beside the broken shaft (`tideCrown.ts:89-92`)
			static_m.add_box(bp + Vector3(-1.35, 0.26, 0.95), Vector3(0.85, 0.52, 0.95), travertine, Vector3(0.0, 26.0, 0.0), false)
			static_m.add_box(bp + Vector3(-0.70, 0.18, 1.65), Vector3(0.62, 0.36, 0.74), dark_stone, Vector3(0.0, -18.0, 0.0), false)
		MeshBatcher.spawn_mesh_multimesh_batch(
			self, "TideCrownFlutedColumns", full_col_mesh,
			_make_cut_stone_mat(Color.html("#cab69a"), "column", get_water_world_y()),
			col_shaft_tfs, _temple_shadow_setting(), 0.0, 0.0, 1
		)

	# Curved Voussoir Colonnade Arches spanning adjacent intact pillars + hanging bronze votive lanterns!
	# For `kit_tidal_pillar.glb` (Y=[0..11.0], resonance crystal Y=[9.18..11.00]), arch spring at Y=8.35 seats
	# cleanly onto the carved stone capital shoulder so every glowing crystal crown shines proudly above!
	var chord_span: float = 2.0 * col_radius * sin(deg_to_rad(13.0))  # 26 deg chord ~ 6.84m -> r = 3.42m
	var arcade_arch_mesh: ArrayMesh = CutStoneGeometry.build_arch_mesh(chord_span * 0.5, 0.68, 0.98, "lunar")
	var spring_y: float = 9.95 if not has_pillar_glb else 8.35
	for side in [-1.0, 1.0]:
		var pts: Array = side_positions[side] as Array
		for i in range(pts.size() - 1):
			# Skip arches adjacent to the intentionally weathered right pillar (side > 0, idx == 3) so zero arch floats!
			if side > 0.0 and (i == 2 or i == 3):
				continue
			var p_a: Vector3 = pts[i]
			var p_b: Vector3 = pts[i + 1]
			var mid: Vector3 = (p_a + p_b) * 0.5
			var d: Vector3 = p_b - p_a
			var yaw: float = atan2(-d.z, d.x)
			arch_tfs.append(Transform3D(Basis(Vector3.UP, yaw), Vector3(mid.x, spring_y, mid.z)))

		# Delicate hanging bronze votive lanterns beneath the inner intact capitals (`tideCrown.ts:110-119`)
		for i in [0, 1, 2, 4]:
			if side > 0.0 and i == 3:
				continue
			var p: Vector3 = pts[i]
			var inward: Vector3 = (center - p).normalized()
			var lp: Vector3 = p + inward * 1.18
			static_m.add_box(lp + Vector3(0.0, 8.65, 0.0), Vector3(0.75, 0.12, 0.16), bronze_mat, Vector3(0.0, rad_to_deg(atan2(-inward.z, inward.x)), 0.0), false)
			static_m.add_cylinder(lp + Vector3(0.0, 7.98, 0.0), 0.03, 0.03, 1.28, bronze_mat, 6, Vector3.ZERO, false)
			static_m.add_box(lp + Vector3(0.0, 7.34, 0.0), Vector3(0.46, 0.12, 0.46), bronze_mat, Vector3.ZERO, false)
			static_m.add_box(lp + Vector3(0.0, 6.82, 0.0), Vector3(0.32, 0.92, 0.32), amber_crystal, Vector3.ZERO, false)
			static_m.add_box(lp + Vector3(0.0, 6.32, 0.0), Vector3(0.46, 0.12, 0.46), bronze_mat, Vector3.ZERO, false)

	MeshBatcher.spawn_mesh_multimesh_batch(
		self, "TideCrownArcadeArches", arcade_arch_mesh, arch_stone,
		arch_tfs, _temple_shadow_setting(), 0.0, 0.0, 1
	)


# ==============================================================================
# 5. Elevated Act III Convergence Dais + Grand Arched Sea-Gate (`tideCrown.ts`)
# ==============================================================================

func _build_dais_and_sea_gate(
	static_m: MeshBatcher.StaticMeshMerger,
	colliders: MeshBatcher.StaticColliderBatch,
	ao_spots: Array[Array],
	travertine: Material,
	court_flags: Material,
	astrolabe_floor: Material,
	dark_stone: Material,
	sea_gate_arch_mat: Material,
	bronze_mat: Material,
	violet_bronze_mat: Material,
	gold_trim: Material
) -> void:
	# Walkable Grand Golden Stone Staircase Bridge climbing smoothly from courtyard (y=0, z=-33.2) -> Dais (y=1.35, z=-38.0)
	for step_i in range(6):
		var frac: float = float(step_i + 1) / 6.0
		var sy: float = frac * DAIS_LOCAL_Y
		var sz: float = lerpf(-33.4, -37.6, float(step_i) / 5.0)
		static_m.add_box(Vector3(0.0, sy * 0.5 - 0.15, sz), Vector3(7.6, sy + 0.30, 0.92), travertine, Vector3.ZERO, false)
	# Flanking carved bronze-capped stair balustrades
	for sx in [-4.05, 4.05]:
		static_m.add_box(Vector3(sx, 0.85, -35.5), Vector3(0.68, 2.2, 5.0), dark_stone, Vector3.ZERO, false)
		static_m.add_box(Vector3(sx, 1.98, -35.5), Vector3(0.80, 0.14, 5.15), bronze_mat, Vector3.ZERO, false)
		colliders.add_box(Vector3(sx, 1.0, -35.5), Vector3(0.76, 2.2, 5.0))
	# Smooth sloped ramp Jolt collider matching the 6 stairs (zero stair-snag!)
	var ramp_pitch_deg: float = rad_to_deg(atan2(DAIS_LOCAL_Y, 4.8))
	colliders.add_box(Vector3(0.0, DAIS_LOCAL_Y * 0.5 - 0.28, -35.5), Vector3(7.6, 0.56, 5.4), Vector3(ramp_pitch_deg, 0.0, 0.0))

	# Elevated Act III Convergence Sanctuary Dais Platform (`z = -37.6 .. -57.2`, `y = +1.35`, width `25.0m`)
	static_m.add_box(Vector3(0.0, -0.85, -47.4), Vector3(26.4, 3.80, 20.6), dark_stone, Vector3.ZERO, false)
	static_m.add_box(Vector3(0.0, DAIS_LOCAL_Y - 0.18, -47.4), Vector3(25.2, 0.36, 19.6), court_flags, Vector3.ZERO, false)
	# Projecting corbel cornice along dais front ledge (`tideCrown.ts:40-49`)
	static_m.add_box(Vector3(0.0, DAIS_LOCAL_Y - 0.42, -37.4), Vector3(25.8, 0.32, 0.95), travertine, Vector3.ZERO, false)
	for ci in range(-3, 4):
		if absi(ci) <= 1:
			continue
		static_m.add_box(Vector3(float(ci) * 3.8, -0.80, -37.6), Vector3(1.15, 3.6, 1.45), dark_stone, Vector3.ZERO, false)
		static_m.add_box(Vector3(float(ci) * 3.8, DAIS_LOCAL_Y - 0.52, -37.2), Vector3(0.42, 0.42, 0.14), bronze_mat, Vector3.ZERO, false)

	# 1:1 `PainterlyPavingRestorer` Mode 2 Sun-Stepped Radial Boss Sanctuary Dais (1 DC!)
	var sun_dais: MeshInstance3D = PainterlyPavingRestorer.build_flagstone_plaza(
		7.50, PainterlyPavingRestorer.MODE_PORTAL_MOSAIC, 0.0, true, Color.WHITE
	)
	sun_dais.name = "Act3SunDaisCompass"
	sun_dais.position = Vector3(0.0, DAIS_LOCAL_Y + 0.055, -45.5)
	if sun_dais.material_override is ShaderMaterial:
		var sd_mat := sun_dais.material_override as ShaderMaterial
		sd_mat.set_shader_parameter("stone_tint", Color.html("#dcc8a6"))
		sd_mat.set_shader_parameter("mortar_tint", Color.html("#323044"))
		sd_mat.set_shader_parameter("inlay_tint", Color.html("#3ec8be"))
		sd_mat.set_shader_parameter("brass_tint", Color.html("#f0be5e"))
		sd_mat.set_shader_parameter("moss_amount", 0.04)
		sd_mat.set_shader_parameter("wetness", 0.12)
		sd_mat.set_shader_parameter("edge_softness", 0.0)
		sd_mat.set_shader_parameter("inlay_strength", 0.90)
		sd_mat.set_shader_parameter("sheen_strength", 0.64)
		sd_mat.set_shader_parameter("waterline", get_water_world_y())
		sd_mat.set_shader_parameter("mosaic_radius", 7.50)
	add_child(sun_dais)
	var dais_rim := MeshInstance3D.new()
	dais_rim.name = "Act3SunDaisGoldRim"
	var drt := TorusMesh.new()
	drt.inner_radius = 7.45
	drt.outer_radius = 7.66
	drt.rings = 48
	drt.ring_segments = 8
	dais_rim.mesh = drt
	dais_rim.material_override = gold_trim
	dais_rim.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	dais_rim.position = Vector3(0.0, DAIS_LOCAL_Y + 0.13, -45.5)
	add_child(dais_rim)

	# Solid Jolt 3D Dais floor + side/rear perimeter safety colliders
	colliders.add_box(Vector3(0.0, DAIS_LOCAL_Y - 0.35, -47.4), Vector3(25.2, 0.70, 19.6))
	colliders.add_box(Vector3(-12.9, DAIS_LOCAL_Y + 2.5, -47.4), Vector3(0.8, 5.0, 20.0))
	colliders.add_box(Vector3(12.9, DAIS_LOCAL_Y + 2.5, -47.4), Vector3(0.8, 5.0, 20.0))
	colliders.add_box(Vector3(0.0, DAIS_LOCAL_Y + 2.5, -57.4), Vector3(26.0, 5.0, 1.0))

	# GRAND ARCHED SEA-GATE FRAMING THE TWILIGHT HORIZON (`z = -55.8`, clear opening `11.6m` wide!)
	var gate_z: float = -55.8
	var jamb_x: float = 6.80
	for side in [-1.0, 1.0]:
		var px: float = side * jamb_x
		ao_spots.append([Vector3(px, DAIS_LOCAL_Y + 0.03, gate_z), 2.55])
		# Monumental stepped tide-crown gate piers (`tideCrown.ts:94-108`)
		static_m.add_box(Vector3(px, DAIS_LOCAL_Y + 0.72, gate_z), Vector3(2.85, 1.44, 2.85), dark_stone, Vector3.ZERO, false)
		static_m.add_box(Vector3(px, DAIS_LOCAL_Y + 1.58, gate_z), Vector3(2.48, 0.30, 2.48), travertine, Vector3.ZERO, false)
		static_m.add_box(Vector3(px, DAIS_LOCAL_Y + 5.25, gate_z), Vector3(1.88, 7.10, 2.15), travertine, Vector3.ZERO, false)
		for band_y in [3.2, 5.6, 8.0]:
			static_m.add_box(Vector3(px, DAIS_LOCAL_Y + band_y, gate_z), Vector3(2.12, 0.20, 2.34), bronze_mat, Vector3.ZERO, false)
		static_m.add_box(Vector3(px, DAIS_LOCAL_Y + 8.95, gate_z), Vector3(2.55, 0.48, 2.55), dark_stone, Vector3.ZERO, false)
		static_m.add_box(Vector3(px, DAIS_LOCAL_Y + 9.28, gate_z), Vector3(2.35, 0.20, 2.35), bronze_mat, Vector3.ZERO, false)
		# Outer wing parapet buttresses
		var wing_x: float = side * 11.4
		static_m.add_box(Vector3(wing_x, DAIS_LOCAL_Y + 3.4, gate_z), Vector3(1.65, 6.8, 1.85), dark_stone, Vector3.ZERO, false)
		static_m.add_box(Vector3(wing_x, DAIS_LOCAL_Y + 6.95, gate_z), Vector3(1.95, 0.34, 2.10), travertine, Vector3.ZERO, false)
		colliders.add_box(Vector3(px, DAIS_LOCAL_Y + 5.0, gate_z), Vector3(2.8, 10.0, 2.8))
		colliders.add_box(Vector3(wing_x, DAIS_LOCAL_Y + 3.5, gate_z), Vector3(1.8, 7.0, 2.0))

	# Soaring Central Vista Sea-Gate Voussoir Arch (`radius = 6.8m`, apex `~18.2m` framing sunset!)
	var sea_gate_mi := MeshInstance3D.new()
	sea_gate_mi.name = "GrandSeaGateArch"
	sea_gate_mi.mesh = CutStoneGeometry.build_arch_mesh(jamb_x, 1.28, 1.85, "vista")
	sea_gate_mi.material_override = sea_gate_arch_mat
	sea_gate_mi.cast_shadow = _temple_shadow_setting()
	sea_gate_mi.position = Vector3(0.0, DAIS_LOCAL_Y + 9.25, gate_z)
	add_child(sea_gate_mi)

	# Pierced Brushed-Bronze Solar Rose Tracery Wheel crowned inside the upper Sea-Gate (`SanctuaryStage.ts:2001`)
	var rose_center := Vector3(0.0, DAIS_LOCAL_Y + 12.15, gate_z)
	var halo := MeshInstance3D.new()
	var veil := QuadMesh.new()
	veil.size = Vector2(13.0, 13.0)
	var halo_mat := _make_glow_mat(Color(1.0, 0.54, 0.31), 0.55, 0.42)
	halo_mat.albedo_texture = AmbientLifeVFX._get_radial_texture(false, false)
	halo_mat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	halo_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	halo_mat.emission_enabled = false
	halo_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	halo.mesh = veil
	halo.material_override = halo_mat
	halo.position = rose_center + Vector3.FORWARD * 0.25
	halo.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(halo)
	var rose_outer := MeshInstance3D.new()
	rose_outer.name = "SeaGateSolarRoseOuter"
	var rot_m := TorusMesh.new()
	rot_m.inner_radius = 2.55
	rot_m.outer_radius = 2.82
	rot_m.rings = 32
	rot_m.ring_segments = 8
	rose_outer.mesh = rot_m
	rose_outer.material_override = bronze_mat
	rose_outer.rotation_degrees = Vector3(90.0, 0.0, 0.0)
	rose_outer.position = rose_center
	rose_outer.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(rose_outer)

	var rose_inner := MeshInstance3D.new()
	rose_inner.name = "SeaGateSolarRoseInner"
	var rit_m := TorusMesh.new()
	rit_m.inner_radius = 1.05
	rit_m.outer_radius = 1.22
	rit_m.rings = 24
	rit_m.ring_segments = 6
	rose_inner.mesh = rit_m
	rose_inner.material_override = violet_bronze_mat
	rose_inner.rotation_degrees = Vector3(90.0, 0.0, 0.0)
	rose_inner.position = rose_center
	rose_inner.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(rose_inner)

	for sp_i in range(8):
		var a_deg: float = float(sp_i) * 45.0
		var a_rad: float = deg_to_rad(a_deg)
		var spoke_pos := rose_center + Vector3(cos(a_rad) * 1.85, sin(a_rad) * 1.85, 0.0)
		static_m.add_box(spoke_pos, Vector3(1.55, 0.12, 0.18), bronze_mat, Vector3(0.0, 0.0, a_deg), false)


# ==============================================================================
# 6. Twin Burning Bronze Braziers (`kit_brazier.glb` MultiMesh + Live Flame!)
# ==============================================================================

func _build_bronze_braziers(
	positions: Array[Vector3],
	bronze_mat: Material,
	flame_mat: Material,
	ao_spots: Array[Array]
) -> void:
	var tfs: Array[Transform3D] = []
	for i in range(positions.size()):
		var bp: Vector3 = positions[i]
		ao_spots.append([bp + Vector3(0.0, 0.03, 0.0), 1.35])
		tfs.append(Transform3D(Basis(Vector3.UP, float(i) * 0.75).scaled_local(Vector3(1.18, 1.18, 1.18)), bp))

	var spawned_glb: bool = false
	if ResourceLoader.exists("res://assets/models/kit_brazier.glb"):
		var merged: ArrayMesh = MeshBatcher.extract_glb_merged_mesh("res://assets/models/kit_brazier.glb")
		if merged != null:
			var dup_mesh: ArrayMesh = merged.duplicate() as ArrayMesh
			for s_idx in range(dup_mesh.get_surface_count()):
				var smat: Material = dup_mesh.surface_get_material(s_idx)
				if smat != null and smat.resource_name.to_lower().contains("flame"):
					dup_mesh.surface_set_material(s_idx, flame_mat)
			MeshBatcher.spawn_mesh_multimesh_batch(
				self, "TidalBronzeBraziersGLB", dup_mesh, null, tfs,
				_temple_shadow_setting(), 0.0, 0.0, 1
			)
			spawned_glb = true

	if not spawned_glb:
		var bowl_mesh: ArrayMesh = CutStoneGeometry.build_dawn_brazier_bowl_mesh(16)
		var flame_mesh: ArrayMesh = CutStoneGeometry.build_brazier_flame_plume_mesh()
		var bowl_tfs: Array[Transform3D] = []
		var flame_tfs: Array[Transform3D] = []
		for i in range(positions.size()):
			var bp: Vector3 = positions[i]
			bowl_tfs.append(Transform3D(Basis.IDENTITY.scaled_local(Vector3(1.15, 1.15, 1.15)), bp + Vector3(0.0, 1.05, 0.0)))
			flame_tfs.append(Transform3D(Basis(Vector3.UP, float(i) * 1.1), bp + Vector3(0.0, 1.35, 0.0)))
		MeshBatcher.spawn_mesh_multimesh_batch(self, "TidalBrazierBowls", bowl_mesh, bronze_mat, bowl_tfs, _temple_shadow_setting(), 0.0, 0.0, 1)
		MeshBatcher.spawn_mesh_multimesh_batch(self, "TidalBrazierFlames", flame_mesh, flame_mat, flame_tfs, GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 0.0, 0.0, 1)


# ==============================================================================
# 7. Distant Twilight Sea Crags, Gothic Spires & Alpine Pines (`tideCrown.ts`)
# ==============================================================================

func _build_distant_twilight_panorama(
	static_m: MeshBatcher.StaticMeshMerger,
	travertine: Material,
	dark_stone: Material,
	bronze_mat: Material,
	crag_mat: Material,
	amber_glow: Material
) -> void:
	# 16 Chiseled Twilight Basalt Sea Crags framing the flanking horizon (open sunset notch on -Z axis!)
	var crag_specs: Array[Array] = [
		[Vector3(-34.0, -3.5, -10.0), Vector3(7.5, 9.5, 7.2), 0.4],
		[Vector3(36.0, -3.5, -12.0),  Vector3(8.0, 10.2, 7.5), 1.3],
		[Vector3(-38.0, -3.8, -32.0), Vector3(9.2, 12.0, 8.8), 2.1],
		[Vector3(40.0, -3.8, -34.0),  Vector3(9.0, 11.4, 8.4), 0.9],
		[Vector3(-44.0, -4.2, -56.0), Vector3(10.5, 14.2, 9.6), 3.0],
		[Vector3(46.0, -4.2, -54.0),  Vector3(11.0, 15.0, 9.8), 1.8],
		[Vector3(-30.0, -4.5, -84.0), Vector3(12.0, 16.5, 10.5), 2.7],
		[Vector3(32.0, -4.5, -88.0),  Vector3(12.5, 17.5, 11.0), 0.6],
		[Vector3(-56.0, -4.0, -76.0), Vector3(13.0, 18.0, 11.5), 1.5],
		[Vector3(58.0, -4.0, -72.0),  Vector3(13.5, 19.0, 12.0), 2.4],
		[Vector3(-28.0, -3.2, 12.0),  Vector3(7.2, 8.5, 6.8), 0.8],
		[Vector3(30.0, -3.2, 10.0),   Vector3(7.6, 9.0, 7.0), 1.9],
	]
	var crag_tfs: Array[Transform3D] = []
	for sp in crag_specs:
		var pos: Vector3 = sp[0]
		var sz: Vector3 = sp[1]
		var yaw: float = float(sp[2])
		crag_tfs.append(Transform3D(Basis(Vector3.UP, yaw).scaled_local(sz), pos))
	MeshBatcher.spawn_mesh_multimesh_batch(
		self, "TidalBasaltSeaCrags", MeshBatcher.create_faceted_crag_mesh(), crag_mat,
		crag_tfs, GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 0.0, 0.0, 1
	)

	# 4 Distant Buttressed Gothic Cathedral Spires rising out of the twilight sea (`SanctuaryStage.ts:1937`)
	var spire_specs: Array[Array] = [
		[Vector3(-38.0, -6.0, -56.0), 38.0, 3.6],
		[Vector3(41.0, -6.0, -52.0),  42.0, 3.9],
		[Vector3(-28.0, -6.5, -88.0), 48.0, 4.4],
		[Vector3(31.0, -6.5, -92.0),  52.0, 4.8],
	]
	for sp in spire_specs:
		var p: Vector3 = sp[0]
		var h: float = float(sp[1])
		var r: float = float(sp[2])
		static_m.add_cylinder(p + Vector3(0.0, h * 0.16, 0.0), r * 1.15, r * 1.38, h * 0.32, dark_stone, 10, Vector3.ZERO, false)
		static_m.add_cylinder(p + Vector3(0.0, h * 0.50, 0.0), r * 0.58, r * 0.94, h * 0.72, dark_stone, 10, Vector3.ZERO, false)
		static_m.add_cylinder(p + Vector3(0.0, h * 0.86, 0.0), r * 0.86, r * 0.64, 2.2, travertine, 10, Vector3.ZERO, false)
		static_m.add_cylinder(p + Vector3(0.0, h * 1.06, 0.0), 0.14, r * 0.74, h * 0.34, dark_stone, 8, Vector3.ZERO, false)
		static_m.add_cylinder(p + Vector3(0.0, h * 1.25, 0.0), 0.06, 0.18, 3.6, bronze_mat, 6, Vector3.ZERO, false)
		# Warm glowing arched lancet window slits facing the amphitheater
		var face_dir: Vector3 = (Vector3(0.0, p.y + h * 0.72, -24.0) - Vector3(p.x, p.y + h * 0.72, p.z)).normalized()
		var win_pos: Vector3 = p + Vector3(face_dir.x * r * 0.76, h * 0.74, face_dir.z * r * 0.76)
		static_m.add_box(win_pos, Vector3(r * 0.24, h * 0.12, r * 0.24), amber_glow, Vector3.ZERO, false)

	# 6 Twilight Alpine Pines perched on outer sea crags (`PainterlyCrowns` compact MultiMesh -> 2 DC total!)
	var pine_spots: Array[Array] = [
		[Vector3(-31.5, 4.8, -11.5), 1.05, 0.4],
		[Vector3(33.5, 5.2, -13.0),  1.12, 1.5],
		[Vector3(-35.5, 6.8, -31.5), 1.22, 2.3],
		[Vector3(37.5, 6.4, -33.0),  1.18, 0.9],
		[Vector3(-40.5, 8.2, -52.0), 1.28, 3.1],
		[Vector3(42.5, 8.5, -50.5),  1.25, 1.7],
	]
	var pine_tfs: Array[Transform3D] = []
	for ps in pine_spots:
		var pos: Vector3 = ps[0]
		var sc: float = float(ps[1])
		var yaw: float = float(ps[2])
		pine_tfs.append(Transform3D(Basis(Vector3.UP, yaw).scaled_local(Vector3(sc, sc, sc)), pos))
	PainterlyCrowns.spawn_tree_multimesh(self, "TidalTwilightPines", "pine", pine_tfs, true, GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 0.0, 0.0, 1)


func _spawn_batched_contact_ao(spots: Array[Array]) -> void:
	if spots.is_empty():
		return
	var quad := QuadMesh.new()
	quad.size = Vector2(2.0, 2.0)
	var tfs: Array[Transform3D] = []
	for sp in spots:
		var pos: Vector3 = sp[0]
		var rad: float = float(sp[1])
		var b := Basis(Vector3.RIGHT, -PI * 0.5).scaled_local(Vector3(rad, rad, 1.0))
		tfs.append(Transform3D(b, pos))
	MeshBatcher.spawn_mesh_multimesh_batch(
		self, "TidalContactAOShadows", quad, AmbientLifeVFX.get_contact_shadow_material(),
		tfs, GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 0.0, 0.0, 1
	)


# ==============================================================================
# 8. THREE-ACT TRAINING ECHO TERRACES (Visualized AI Knowledge!)
# ==============================================================================

func _build_wave_tube_mesh(is_smooth: bool, length: float = 4.6) -> ArrayMesh:
	## Builds a sculptural 3D glowing ribbon tube representing either jagged overfit spikes
	## or a regularized turquoise-gold harmonic curve (Act I).
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	const STEPS: int = 36
	const RAD_SEGS: int = 6
	var tube_r: float = 0.088 if is_smooth else 0.068
	var rings: Array[Array] = []

	for i in range(STEPS + 1):
		var u: float = float(i) / float(STEPS)
		var t: float = u * 2.0 - 1.0  # -1..+1
		var x: float = t * (length * 0.5)
		var y: float
		if is_smooth:
			y = 1.48 + cos(t * PI * 0.5) * 0.92
		else:
			y = 1.48 + cos(t * PI * 0.5) * 0.78 + sin(t * 7.8) * 0.44 + cos(t * 13.0) * 0.16
		var center_p := Vector3(x, y, 0.0)
		var ring_pts: Array[Vector3] = []
		for j in range(RAD_SEGS):
			var ang: float = float(j) * TAU / float(RAD_SEGS)
			ring_pts.append(center_p + Vector3(0.0, cos(ang) * tube_r, sin(ang) * tube_r))
		rings.append(ring_pts)

	for i in range(STEPS):
		var r0: Array = rings[i]
		var r1: Array = rings[i + 1]
		for j in range(RAD_SEGS):
			var jn: int = (j + 1) % RAD_SEGS
			var a: Vector3 = r0[j]
			var b: Vector3 = r0[jn]
			var c: Vector3 = r1[j]
			var d: Vector3 = r1[jn]
			st.set_uv(Vector2(float(i) / float(STEPS), float(j) / float(RAD_SEGS))); st.add_vertex(a)
			st.set_uv(Vector2(float(i + 1) / float(STEPS), float(j) / float(RAD_SEGS))); st.add_vertex(c)
			st.set_uv(Vector2(float(i) / float(STEPS), float(jn) / float(RAD_SEGS))); st.add_vertex(b)
			st.set_uv(Vector2(float(i) / float(STEPS), float(jn) / float(RAD_SEGS))); st.add_vertex(b)
			st.set_uv(Vector2(float(i + 1) / float(STEPS), float(j) / float(RAD_SEGS))); st.add_vertex(c)
			st.set_uv(Vector2(float(i + 1) / float(STEPS), float(jn) / float(RAD_SEGS))); st.add_vertex(d)

	st.generate_normals()
	return st.commit()


func _build_act1_regularization_plinth(
	pos: Vector3,
	dark_stone: Material,
	bronze_mat: Material,
	teal_crystal: Material
) -> void:
	## Act I — 正则化平顺 (Regularization Smoothing): Glowing turquoise-gold terrain wave plinth
	## transitioning from jagged overfit spikes to a smooth harmonic curve.
	var root := Node3D.new()
	root.name = "Act1RegularizationPlinth"
	root.position = pos
	root.rotation_degrees = Vector3(0.0, 32.0, 0.0)
	add_child(root)

	AmbientLifeVFX.attach_contact_shadow(root, 3.1, 0.03)

	var m := MeshBatcher.StaticMeshMerger.new()
	var c := MeshBatcher.StaticColliderBatch.new("Act1PlinthCollider")
	# Sculpted dark basalt & antique-bronze wave observatory plinth
	m.add_box(Vector3(0.0, 0.24, 0.0), Vector3(5.6, 0.48, 2.2), dark_stone, Vector3.ZERO, false)
	m.add_box(Vector3(0.0, 0.54, 0.0), Vector3(5.1, 0.14, 1.8), bronze_mat, Vector3.ZERO, false)
	c.add_box(Vector3(0.0, 0.30, 0.0), Vector3(5.6, 0.65, 2.2))

	# Twin flanking bronze calibration stanchions + 7 glowing turquoise-gold data sample beads
	for sx in [-2.35, 2.35]:
		m.add_cylinder(Vector3(sx, 1.55, 0.0), 0.10, 0.15, 2.1, bronze_mat, 10, Vector3.ZERO, false)
		m.add_prism(Vector3(sx, 2.75, 0.0), Vector3(0.24, 0.42, 0.24), teal_crystal, Vector3.ZERO, false)
	for i in range(7):
		var t: float = lerpf(-0.92, 0.92, float(i) / 6.0)
		var bx: float = t * 2.3
		var by: float = 1.48 + cos(t * PI * 0.5) * 0.92 + (0.14 if (i % 2 == 0) else -0.10)
		m.add_sphere(Vector3(bx, by, 0.0), 0.12, 0.24, teal_crystal, 10, 6, false)

	m.commit_to(root, "Act1PlinthBase")
	c.attach_to(root)

	# Jagged Overfit Spike Ribbon (coral-rose) + Smooth Harmonic Regularized Ribbon (turquoise-gold)
	_act1_overfit_mat = _make_glow_mat(Color.html("#ff647c"), 1.65, 0.45)
	_act1_overfit_mesh = MeshInstance3D.new()
	_act1_overfit_mesh.name = "Act1OverfitSpikeWave"
	_act1_overfit_mesh.mesh = _build_wave_tube_mesh(false, 4.6)
	_act1_overfit_mesh.material_override = _act1_overfit_mat
	_act1_overfit_mesh.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	root.add_child(_act1_overfit_mesh)

	_act1_smooth_mat = _make_glow_mat(Color.html("#3cf0d8"), 2.35, 1.0)
	_act1_smooth_mesh = MeshInstance3D.new()
	_act1_smooth_mesh.name = "Act1RegularizedSmoothWave"
	_act1_smooth_mesh.mesh = _build_wave_tube_mesh(true, 4.6)
	_act1_smooth_mesh.material_override = _act1_smooth_mat
	_act1_smooth_mesh.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	root.add_child(_act1_smooth_mesh)

	_act1_label = Label3D.new()
	_act1_label.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	_act1_label.font_size = 34
	_act1_label.pixel_size = 0.0080
	_act1_label.outline_size = 8
	_act1_label.position = Vector3(0.0, 3.65, 0.0)
	root.add_child(_act1_label)

	var console := TidalInteractable.new()
	console.name = "Act1RegularizationConsole"
	console.position = Vector3(0.0, 0.0, 1.75)
	console.interact_radius = 4.6
	console.prompt_dict = {
		"id": "tidal-act1-reg",
		"title": "第一幕 · 正则化平顺调谐台",
		"subtitle": "切换 L2 惩罚强度 λ，将锯齿过拟合压平为光滑泛化曲线",
		"action": "调谐正则 λ",
		"key": "F",
		"type": "tidal_act1",
		"accent": "3cf0d8",
	}
	console.on_interact_cb = func(_actor: Node3D) -> void:
		cycle_act1_regularization()
	root.add_child(console)


func _build_lora_gyro_ring_node(ring_idx: int, radius: float, lora_mat: Material, bronze_mat: Material) -> Node3D:
	## Instantiates `@kit-sculptor`'s `kit_lora_ring.glb` if available, else builds a sculpted
	## concentric beveled antique-bronze astrolabe gyro-ring with engraved ticks & rune nodes!
	var wrapper := Node3D.new()
	wrapper.name = "LoraGyroRing_%d" % ring_idx

	if ResourceLoader.exists("res://assets/models/kit_lora_ring.glb"):
		var res: Resource = load("res://assets/models/kit_lora_ring.glb")
		if res is PackedScene:
			var inst: Node = (res as PackedScene).instantiate()
			if inst is Node3D:
				var inst3d := inst as Node3D
				# Verified `kit_lora_ring.glb`: outer ring R=2.55m (tips 3.30m), clear inner bore R=1.84m ->
				# exact concentric scales [0.66, 0.84, 1.02] clear the 0.86m frozen core & pedestal cleanly!
				var glb_scales: Array[float] = [0.66, 0.84, 1.02]
				var s_factor: float = glb_scales[clampi(ring_idx, 0, glb_scales.size() - 1)]
				inst3d.scale = Vector3.ONE * s_factor
				# Apply @shader-artisan's animated `create_lora_ring_material()` onto Mat_LoraBronze body
				# while preserving @kit-sculptor's hand-painted Mat_LoraGold ticks & glowing Mat_Lora_glow crystal nodes!
				MeshBatcher.apply_material_to_named_submeshes(inst3d, "lorabronze", lora_mat)
				MeshBatcher.apply_material_to_named_submeshes(inst3d, "lora_glow",
					_make_glow_mat(Color.html("#bc86cc"), 0.52))
				wrapper.add_child(inst3d)
				return wrapper

	# Sculpted antique-bronze astrolabe ring fallback with 8 tick lugs + 4 luminous rune nodes
	var ring_mi := MeshInstance3D.new()
	var t := TorusMesh.new()
	t.inner_radius = radius - 0.11
	t.outer_radius = radius + 0.11
	t.rings = 36
	t.ring_segments = 10
	ring_mi.mesh = t
	ring_mi.material_override = lora_mat
	ring_mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	wrapper.add_child(ring_mi)

	var detail_m := MeshBatcher.StaticMeshMerger.new()
	var rune_glow: StandardMaterial3D = _make_glow_mat(
		Color.html("#ffcf66") if (ring_idx % 2 == 0) else Color.html("#c490ff"), 2.4
	)
	for k in range(8):
		var a: float = float(k) * TAU / 8.0
		var lp := Vector3(cos(a) * radius, 0.0, sin(a) * radius)
		detail_m.add_box(lp, Vector3(0.18, 0.24, 0.14), bronze_mat, Vector3(0.0, -rad_to_deg(a), 0.0), false)
		if k % 2 == 0:
			var rp := Vector3(cos(a) * (radius + 0.24), 0.0, sin(a) * (radius + 0.24))
			detail_m.add_prism(rp, Vector3(0.22, 0.34, 0.22), rune_glow, Vector3(0.0, -rad_to_deg(a), 0.0), false)
	detail_m.commit_to(wrapper, "LoraRingDetails")
	return wrapper


func _build_act2_lora_bypass_monument(
	pos: Vector3,
	travertine: Material,
	dark_stone: Material,
	bronze_mat: Material,
	violet_crystal: Material,
	lora_ring_mat: Material
) -> void:
	## Act II — LoRA 低秩旁路 (Frozen Backbone + Low-Rank Bypass): Monumental violet crystal core
	## surrounded by 3 smoothly rotating antique-bronze `kit_lora_ring.glb` gyro-rings!
	var root := Node3D.new()
	root.name = "Act2LoraBypassMonument"
	root.position = pos
	add_child(root)

	AmbientLifeVFX.attach_contact_shadow(root, 3.2, 0.03)

	var m := MeshBatcher.StaticMeshMerger.new()
	var c := MeshBatcher.StaticColliderBatch.new("Act2LoraCollider")
	# Turned obsidian foot, brass fillets and a chamfered marble neck.
	for band in [
		[0.00, 0.14, 2.74, 2.72, dark_stone], [0.14, 0.20, 2.74, 2.70, bronze_mat],
		[0.20, 0.43, 2.70, 2.46, dark_stone], [0.43, 0.49, 2.46, 2.40, bronze_mat],
		[0.49, 0.57, 2.40, 2.13, dark_stone], [0.57, 0.83, 2.13, 1.94, travertine],
		[0.83, 0.91, 1.94, 1.88, bronze_mat], [0.91, 1.01, 1.88, 1.62, dark_stone],
		[1.01, 1.09, 1.65, 1.60, bronze_mat],
	]:
		var bottom: float = band[0]
		var top: float = band[1]
		m.add_cylinder(Vector3.UP * (bottom + top) * 0.5, band[3], band[2], top - bottom, band[4], 32, Vector3.ZERO, false)
	for flute in range(24):
		var angle := TAU * flute / 24.0
		var foot := Vector3(cos(angle) * 2.03, 0.70, sin(angle) * 2.03)
		m.add_cylinder(foot, 0.047, 0.080, 0.29, bronze_mat, 6, Vector3.ZERO, false)
	c.add_cylinder(Vector3(0.0, 2.4, 0.0), 2.35, 4.8)

	# 4 slim antique-bronze cradle ribs locking the Frozen Backbone Crystal Core (`W_0`)
	for k in range(4):
		var a: float = float(k) * PI * 0.5 + PI * 0.25
		var rx: float = cos(a) * 0.92
		var rz: float = sin(a) * 0.92
		m.add_cylinder(Vector3(rx, 2.75, rz), 0.055, 0.075, 3.5, bronze_mat, 8, Vector3.ZERO, false)
	m.commit_to(root, "Act2LoraPedestal")
	c.attach_to(root)

	# Monumental Frozen Backbone Faceted Violet Crystal Core (`W_0`)
	_lora_core_crystal = MeshInstance3D.new()
	_lora_core_crystal.name = "FrozenBackboneCrystalCore"
	var core_cyl := CylinderMesh.new()
	core_cyl.top_radius = 0.08
	core_cyl.bottom_radius = 0.86
	core_cyl.height = 4.4
	core_cyl.radial_segments = 14
	_lora_core_crystal.mesh = core_cyl
	_lora_core_crystal.material_override = violet_crystal
	_lora_core_crystal.position = Vector3(0.0, 3.35, 0.0)
	_lora_core_crystal.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	root.add_child(_lora_core_crystal)

	# 3 Concentric Counter-Rotating LoRA Low-Rank Bypass Gyro-Rings (`kit_lora_ring.glb` + `create_lora_ring_material()`)
	_lora_rings.clear()
	var radii: Array[float] = [1.85, 2.42, 3.00]
	var tilts: Array[Vector3] = [
		Vector3(22.0, 0.0, -14.0),
		Vector3(-28.0, 42.0, 18.0),
		Vector3(16.0, -38.0, -24.0),
	]
	for idx in range(3):
		var ring_node: Node3D = _build_lora_gyro_ring_node(idx, radii[idx], lora_ring_mat, bronze_mat)
		ring_node.position = Vector3(0.0, 4.25, 0.0)
		ring_node.rotation_degrees = tilts[idx]
		root.add_child(ring_node)
		_lora_rings.append(ring_node)

	_act2_label = Label3D.new()
	_act2_label.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	_act2_label.font_size = 34
	_act2_label.pixel_size = 0.0080
	_act2_label.outline_size = 8
	_act2_label.position = Vector3(0.0, 7.25, 0.0)
	root.add_child(_act2_label)

	var console := TidalInteractable.new()
	console.name = "Act2LoraConsole"
	console.position = Vector3(-2.4, 0.0, 2.2)
	console.interact_radius = 4.8
	console.prompt_dict = {
		"id": "tidal-act2-lora",
		"title": "第二幕 · LoRA 低秩旁路星环",
		"subtitle": "冻结主干 W₀，切换低秩旁路秩 r = 0 / 4 / 8 观察收敛增益",
		"action": "切换 LoRA 秩 r",
		"key": "F",
		"type": "tidal_act2",
		"accent": "fbbf24",
	}
	console.on_interact_cb = func(_actor: Node3D) -> void:
		cycle_act2_lora_rank()
	root.add_child(console)


func _build_act3_convergence_and_astrolabe(
	dark_stone: Material,
	bronze_mat: Material,
	violet_bronze_mat: Material,
	amber_crystal: Material
) -> void:
	## Act III — 收敛稳定态 (Convergence Basin, 3 Rune Medallions, Hovering 残响星盘印 & Celestial Rings!)
	_conv_medallion_mats.clear()
	var pad_specs: Array[Array] = [
		[Vector3(-5.2, DAIS_LOCAL_Y, -39.4), Color.html("#3cf0d8"), "一幕·正则"],
		[Vector3(0.0,  DAIS_LOCAL_Y, -38.6), Color.html("#a78bfa"), "二幕·LoRA"],
		[Vector3(5.2,  DAIS_LOCAL_Y, -39.4), Color.html("#fbbf24"), "三幕·收敛"],
	]
	var pm := MeshBatcher.StaticMeshMerger.new()
	for idx in range(pad_specs.size()):
		var p: Vector3 = pad_specs[idx][0]
		var col: Color = pad_specs[idx][1]
		pm.add_cylinder(p + Vector3(0.0, 0.08, 0.0), 1.32, 1.48, 0.16, dark_stone, 24, Vector3.ZERO, false)
		pm.add_cylinder(p + Vector3(0.0, 0.17, 0.0), 1.18, 1.24, 0.06, bronze_mat, 24, Vector3.ZERO, false)
		var ring_mi := MeshInstance3D.new()
		var rt := TorusMesh.new()
		rt.inner_radius = 0.94
		rt.outer_radius = 1.08
		rt.rings = 28
		rt.ring_segments = 8
		ring_mi.mesh = rt
		var rmat := _make_glow_mat(col, 2.1)
		ring_mi.material_override = rmat
		ring_mi.position = p + Vector3(0.0, 0.22, 0.0)
		ring_mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		add_child(ring_mi)
		_conv_medallion_mats.append(rmat)

	# Sculpted Convergence Basin Pedestal bearing the hovering 「残响星盘印」 (`relic-astrolabe-seal`)
	var basin_pos := Vector3(0.0, DAIS_LOCAL_Y, -51.2)
	pm.add_cylinder(basin_pos + Vector3(0.0, 0.28, 0.0), 1.65, 1.95, 0.56, dark_stone, 16, Vector3.ZERO, false)
	pm.add_cylinder(basin_pos + Vector3(0.0, 0.72, 0.0), 1.22, 1.45, 0.34, bronze_mat, 16, Vector3.ZERO, false)
	pm.commit_to(self, "Act3ConvergenceBasin")

	# Hovering Relic: 「残响星盘印」 (`AstrolabeSealRelic`) gently rotating & bobbing over the Convergence Basin!
	_astrolabe_seal_root = Node3D.new()
	_astrolabe_seal_root.name = "AstrolabeSealRelic"
	_astrolabe_seal_root.position = basin_pos + Vector3(0.0, 2.55, 0.0)
	add_child(_astrolabe_seal_root)

	var core_star := MeshInstance3D.new()
	var star_m := PrismMesh.new()
	star_m.size = Vector3(0.62, 1.10, 0.62)
	core_star.mesh = star_m
	core_star.material_override = amber_crystal
	core_star.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	_astrolabe_seal_root.add_child(core_star)

	_astrolabe_seal_rings.clear()
	for r_i in range(2):
		var sring := MeshInstance3D.new()
		var st := TorusMesh.new()
		var sr: float = 0.92 + float(r_i) * 0.34
		st.inner_radius = sr - 0.055
		st.outer_radius = sr + 0.055
		st.rings = 32
		st.ring_segments = 8
		sring.mesh = st
		sring.material_override = _make_glow_mat(Color.html("#ffd464") if r_i == 0 else Color.html("#c496ff"), 2.4)
		sring.rotation_degrees = Vector3(float(r_i) * 58.0 + 22.0, float(r_i) * 40.0, 0.0)
		sring.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		_astrolabe_seal_root.add_child(sring)
		_astrolabe_seal_rings.append(sring)

	# 3 Monumental Counter-Rotating Celestial Sanctuary Astrolabe Rings crowning the Act III Dais (`SanctuaryStage.ts:2006`)
	_celestial_rings.clear()
	var cel_center := Vector3(0.0, DAIS_LOCAL_Y + 11.4, -47.0)
	var cel_specs: Array[Array] = [
		[8.6, 0.18, bronze_mat, Vector3(26.0, 18.0, 0.0)],
		[6.8, 0.14, violet_bronze_mat, Vector3(-34.0, 42.0, 18.0)],
		[5.1, 0.12, bronze_mat, Vector3(44.0, -28.0, -22.0)],
	]
	for idx in range(cel_specs.size()):
		var cs: Array = cel_specs[idx]
		var crm := MeshInstance3D.new()
		crm.name = "CelestialAstrolabeRing_%d" % idx
		var crt := TorusMesh.new()
		var rr: float = float(cs[0])
		var tube: float = float(cs[1])
		crt.inner_radius = rr - tube
		crt.outer_radius = rr + tube
		crt.rings = 48
		crt.ring_segments = 8
		crm.mesh = crt
		crm.material_override = cs[2] as Material
		crm.position = cel_center
		crm.rotation_degrees = cs[3] as Vector3
		crm.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		add_child(crm)
		_celestial_rings.append(crm)

	_act3_label = Label3D.new()
	_act3_label.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	_act3_label.font_size = 34
	_act3_label.pixel_size = 0.0080
	_act3_label.outline_size = 8
	_act3_label.position = Vector3(0.0, DAIS_LOCAL_Y + 4.45, -51.2)
	add_child(_act3_label)

	var conv_console := TidalInteractable.new()
	conv_console.name = "Act3ConvergenceConsole"
	conv_console.position = Vector3(0.0, DAIS_LOCAL_Y, -38.6)
	conv_console.interact_radius = 4.6
	conv_console.prompt_dict = {
		"id": "tidal-act3-conv",
		"title": "第三幕 · 收敛稳定态校验阵",
		"subtitle": "校验正则 + LoRA 低秩 + 冻结主干三幕闭环，唤醒残响星盘印",
		"action": "切换收敛校验方案",
		"key": "F",
		"type": "tidal_act3",
		"accent": "fbbf24",
	}
	conv_console.on_interact_cb = func(_actor: Node3D) -> void:
		cycle_act3_convergence()
	add_child(conv_console)


# ==============================================================================
# 9. Guardian Boss: 「曜冠狮鹫」 (`sanctuary-elite-ruins`)
# ==============================================================================

func _load_boss_data() -> Dictionary:
	var gd: Node = _gd()
	if gd != null:
		var s_def: Dictionary = gd.call("get_sanctuary", SANCTUARY_ID) as Dictionary
		if s_def.has("eliteEnemy") and s_def["eliteEnemy"] is Dictionary:
			return s_def["eliteEnemy"] as Dictionary
	return {
		"id": "sanctuary-elite-ruins",
		"name": "曜冠狮鹫",
		"level": 9,
		"isBoss": true,
		"archetype": "sentinel",
		"accent": "#fbbf24",
	}


func _spawn_tidal_griffin_boss() -> void:
	_boss_actor = WorldEnemy.new()
	_boss_actor.name = "TidalBossGriffin"
	_boss_actor.position = Vector3(0.0, DAIS_LOCAL_Y + 0.13, -45.2)
	_boss_actor.scale = Vector3(1.55, 1.55, 1.55)
	_boss_actor.patrol_radius = 0.4
	_boss_actor.configure("sanctuary-elite-ruins", _load_boss_data(), true)
	add_child(_boss_actor)
	# Orient native -Z boss_tidal_griffin.glb VisualRoot to face +Z toward approaching Hero & Sea-Gate axis
	var vroot: Node3D = _boss_actor.get_node_or_null("VisualRoot") as Node3D
	if vroot != null:
		vroot.rotation.y = PI


# ==============================================================================
# 10. Return & Victory Portals
# ==============================================================================

func _spawn_return_portal(pos: Vector3, title: String, col: Color, initially_active: bool) -> Node3D:
	var portal := TidalInteractable.new()
	portal.name = "TidalReturnPortal_" + title
	portal.position = pos
	portal.interact_radius = 4.6
	portal.active_flag = initially_active
	portal.prompt_dict = {
		"id": "tidal-return-" + title,
		"title": title,
		"subtitle": "离开潮汐圣殿，返回暮潮遗境",
		"action": "返回原野",
		"key": "F",
		"type": "sanctuary_exit",
		"accent": col.to_html(false),
	}
	portal.on_interact_cb = func(actor: Node3D) -> void:
		exit_requested.emit(actor)
	add_child(portal)

	var ring := MeshInstance3D.new()
	var torus := TorusMesh.new()
	torus.inner_radius = 1.50
	torus.outer_radius = 1.72
	torus.rings = 28
	torus.ring_segments = 8
	ring.mesh = torus
	ring.material_override = _make_glow_mat(col, 2.5)
	ring.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	ring.position = Vector3(0.0, 1.95, 0.0)
	ring.rotation_degrees = Vector3(90.0, 0.0, 0.0)
	portal.add_child(ring)
	_portal_rings.append(ring)

	var veil := MeshInstance3D.new()
	var disk := CylinderMesh.new()
	disk.top_radius = 1.46
	disk.bottom_radius = 1.46
	disk.height = 0.08
	veil.mesh = disk
	veil.material_override = _make_glow_mat(col, 1.4, 0.34)
	veil.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	veil.position = Vector3(0.0, 1.95, 0.0)
	veil.rotation_degrees = Vector3(90.0, 0.0, 0.0)
	portal.add_child(veil)

	var lbl := Label3D.new()
	lbl.text = "%s\n[按 F 返回]" % title
	lbl.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	lbl.font_size = 34
	lbl.pixel_size = 0.0080
	lbl.outline_size = 8
	lbl.position = Vector3(0.0, 3.95, 0.0)
	portal.add_child(lbl)
	return portal


# ==============================================================================
# 11. Living Atmosphere VFX: Coastal Reeds/Rock Flowers, God-Rays, Ribbons & 1:1 Sea Swifts
# ==============================================================================

func _build_tidal_coastal_flora() -> void:
	## 1:1 `PainterlyMeadowRestorer` sea-breeze arching reeds, golden-core rock lilies,
	## ferns & coastal wildflowers flanking the causeway water-edge & Three-Act terraces!
	var riparian: Array[Dictionary] = []
	var coastal_flowers: Array[Dictionary] = []
	var court_c := Vector3(0.0, 0.0, -24.0)

	# A. Sea-breeze arching reeds hugging the tidal waterline beside causeway & outer amphitheater steps
	var reed_pts: Array[Vector3] = [
		Vector3(-5.6, WATER_LOCAL_Y + 0.04, 4.2),   Vector3(5.6, WATER_LOCAL_Y + 0.04, 3.8),
		Vector3(-6.2, WATER_LOCAL_Y + 0.04, 0.6),   Vector3(6.0, WATER_LOCAL_Y + 0.04, 0.2),
		Vector3(-5.8, WATER_LOCAL_Y + 0.04, -3.2),  Vector3(5.9, WATER_LOCAL_Y + 0.04, -3.6),
		Vector3(-7.4, WATER_LOCAL_Y + 0.04, -6.4),  Vector3(7.4, WATER_LOCAL_Y + 0.04, -6.6),
		Vector3(-5.4, WATER_LOCAL_Y + 0.04, -34.8), Vector3(5.4, WATER_LOCAL_Y + 0.04, -34.8),
		Vector3(-8.8, WATER_LOCAL_Y + 0.04, -36.0), Vector3(8.8, WATER_LOCAL_Y + 0.04, -36.0),
		Vector3(-11.4, WATER_LOCAL_Y + 0.04, -36.8), Vector3(11.4, WATER_LOCAL_Y + 0.04, -36.8),
	]
	for deg_v in [46.0, 68.0, 92.0, 114.0, 136.0, 152.0, -46.0, -68.0, -92.0, -114.0, -136.0, -152.0]:
		var a: float = deg_to_rad(deg_v)
		reed_pts.append(court_c + Vector3(sin(a) * 19.6, -0.26, cos(a) * 19.6))

	for i in range(reed_pts.size()):
		var rp: Vector3 = reed_pts[i]
		riparian.append({
			"local_pos": rp,
			"world_pos": CELL_ORIGIN + rp,
			"kind": "reed",
			"scale": 0.94 + fposmod(float(i) * 0.23, 0.34),
			"yaw": float(i) * 1.67,
			"indoor": false,
		})

	# B. Golden-core rock lilies & coastal ferns tucked along colonnade curbs, causeway head & Act III flanks
	var lily_pts: Array[Vector3] = [
		Vector3(-4.9, 0.02, -6.8), Vector3(4.9, 0.02, -7.0),
		Vector3(-13.8, 0.02, -16.2), Vector3(13.8, 0.02, -16.5),
		Vector3(-16.2, 0.02, -22.5), Vector3(16.2, 0.02, -22.8),
		Vector3(-14.6, 0.02, -30.5), Vector3(14.6, 0.02, -30.2),
		Vector3(-9.8, DAIS_LOCAL_Y + 0.02, -39.8), Vector3(9.8, DAIS_LOCAL_Y + 0.02, -39.8),
		Vector3(-11.2, DAIS_LOCAL_Y + 0.02, -44.2), Vector3(11.2, DAIS_LOCAL_Y + 0.02, -44.2),
		Vector3(-10.4, DAIS_LOCAL_Y + 0.02, -50.2), Vector3(10.4, DAIS_LOCAL_Y + 0.02, -50.2),
	]
	for i in range(lily_pts.size()):
		var lp: Vector3 = lily_pts[i]
		riparian.append({
			"local_pos": lp,
			"world_pos": CELL_ORIGIN + lp,
			"kind": "rock_lily",
			"scale": 0.88 + fposmod(float(i) * 0.19, 0.26),
			"yaw": float(i) * 2.13,
			"indoor": false,
		})

	var fern_pts: Array[Vector3] = [
		Vector3(-5.1, 0.02, -8.2), Vector3(5.1, 0.02, -8.2),
		Vector3(-15.0, 0.02, -18.8), Vector3(15.0, 0.02, -19.0),
		Vector3(-16.6, 0.02, -26.4), Vector3(16.6, 0.02, -26.0),
		Vector3(-13.2, 0.02, -33.2), Vector3(13.2, 0.02, -33.0),
		Vector3(-11.4, DAIS_LOCAL_Y + 0.02, -41.4), Vector3(11.4, DAIS_LOCAL_Y + 0.02, -41.4),
		Vector3(-11.6, DAIS_LOCAL_Y + 0.02, -47.6), Vector3(11.6, DAIS_LOCAL_Y + 0.02, -47.6),
		Vector3(-9.4, DAIS_LOCAL_Y + 0.02, -52.4), Vector3(9.4, DAIS_LOCAL_Y + 0.02, -52.4),
	]
	for i in range(fern_pts.size()):
		var fp: Vector3 = fern_pts[i]
		riparian.append({
			"local_pos": fp,
			"world_pos": CELL_ORIGIN + fp,
			"kind": "fern",
			"scale": 0.92 + fposmod(float(i) * 0.29, 0.30),
			"yaw": float(i) * 1.91,
			"indoor": false,
		})

	var tidal_riparian_mmi: MultiMeshInstance3D = PainterlyMeadowRestorer.build_riparian_flora_multimesh(riparian)
	tidal_riparian_mmi.name = "TidalCoastalReedsAndLilies"
	add_child(tidal_riparian_mmi)

	# C. Twilight coastal rock-flower clusters (golden buttercup, crimson poppy, coral cosmos) tucked in masonry verges (1 DC!)
	var flower_species: Array[int] = [3, 0, 4, 2]
	var flower_pts: Array[Vector3] = [
		Vector3(-4.6, 0.02, -5.8), Vector3(4.6, 0.02, -6.0),
		Vector3(-12.6, 0.02, -14.8), Vector3(12.6, 0.02, -15.0),
		Vector3(-15.6, 0.02, -20.5), Vector3(15.6, 0.02, -20.8),
		Vector3(-16.4, 0.02, -24.5), Vector3(16.4, 0.02, -24.2),
		Vector3(-15.2, 0.02, -28.8), Vector3(15.2, 0.02, -28.5),
		Vector3(-12.2, 0.02, -32.4), Vector3(12.2, 0.02, -32.2),
		Vector3(-9.2, DAIS_LOCAL_Y + 0.02, -38.8), Vector3(9.2, DAIS_LOCAL_Y + 0.02, -38.8),
		Vector3(-10.8, DAIS_LOCAL_Y + 0.02, -42.8), Vector3(10.8, DAIS_LOCAL_Y + 0.02, -42.8),
		Vector3(-11.0, DAIS_LOCAL_Y + 0.02, -46.2), Vector3(11.0, DAIS_LOCAL_Y + 0.02, -46.2),
		Vector3(-10.2, DAIS_LOCAL_Y + 0.02, -49.0), Vector3(10.2, DAIS_LOCAL_Y + 0.02, -49.0),
		Vector3(-8.6, DAIS_LOCAL_Y + 0.02, -53.2), Vector3(8.6, DAIS_LOCAL_Y + 0.02, -53.2),
	]
	for i in range(flower_pts.size()):
		var flp: Vector3 = flower_pts[i]
		coastal_flowers.append({
			"local_pos": flp,
			"world_pos": CELL_ORIGIN + flp,
			"species": flower_species[i % flower_species.size()],
			"scale": 0.90 + fposmod(float(i) * 0.27, 0.32),
			"yaw": float(i) * 1.37,
		})
	var tidal_flowers_mmi: MultiMeshInstance3D = PainterlyMeadowRestorer.build_wildflower_clusters_multimesh(coastal_flowers, "deep")
	tidal_flowers_mmi.name = "TidalCoastalRockFlowers"
	add_child(tidal_flowers_mmi)


func _build_living_vfx_and_lights() -> void:
	# 4 Slanted Molten-Gold Volumetric Sunset God-Rays pouring diagonally through Colonnade & Dais!
	var gold_ray_mat: Material = _make_godray_mat(Color(1.0, 0.78, 0.42, 0.072))
	var ray_specs: Array[Array] = [
		[Vector3(-6.2, 10.5, -18.5), 1.4, 4.0, 21.0, Vector3(8.0, 0.0, -24.0)],
		[Vector3(6.8,  10.8, -21.0), 1.5, 4.2, 21.5, Vector3(6.0, 0.0, -22.0)],
		[Vector3(-1.2, 12.2, -38.0), 1.8, 4.8, 23.0, Vector3(7.0, 0.0, -20.0)],
		[Vector3(1.8,  12.8, -47.5), 2.1, 5.4, 24.5, Vector3(6.0, 0.0, -18.0)],
	]
	for idx in range(ray_specs.size()):
		var rs: Array = ray_specs[idx]
		var rmi := MeshInstance3D.new()
		rmi.name = "TidalSunsetGodRay_%d" % idx
		var cyl := CylinderMesh.new()
		cyl.top_radius = float(rs[1])
		cyl.bottom_radius = float(rs[2])
		cyl.height = float(rs[3])
		cyl.radial_segments = 14
		cyl.cap_top = false
		cyl.cap_bottom = false
		rmi.mesh = cyl
		rmi.material_override = gold_ray_mat
		rmi.position = rs[0] as Vector3
		rmi.rotation_degrees = rs[4] as Vector3
		rmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		add_child(rmi)

	# 2 Gossamer Golden-Violet Harmonic Light Ribbons linking Act I & Act II -> Act III Convergence Dais!
	var ribbon_specs: Array[Array] = [
		[Vector3(-8.2, 2.85, -19.5), Vector3(-5.2, DAIS_LOCAL_Y + 0.5, -39.4), 4.6, Color.html("#52f0df")],
		[Vector3(7.8,  4.85, -20.5), Vector3(5.2,  DAIS_LOCAL_Y + 0.5, -39.4), 5.2, Color.html("#f6b84b")],
	]
	for idx in range(ribbon_specs.size()):
		var rb: Array = ribbon_specs[idx]
		var arc := MeshInstance3D.new()
		arc.name = "TidalEchoLightRibbon_%d" % idx
		arc.mesh = MeshBatcher.create_parabolic_arc_mesh(rb[0] as Vector3, rb[1] as Vector3, float(rb[2]), 0.042, 22)
		var rmat := _make_glow_mat(rb[3] as Color, 1.55, 0.44)
		rmat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
		rmat.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
		arc.material_override = rmat
		arc.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		add_child(arc)

	# Delicate Rising Golden-Violet Echo Motes (strictly over mid-courtyard & Act III Dais -> ZERO foreground camera lens blobs!)
	_spawn_echo_motes("TidalGoldenEchoMotes", Vector3(0.0, 3.8, -24.5), Vector3(11.0, 2.8, 9.5), Color(1.0, 0.84, 0.46, 0.72), 36)
	_spawn_echo_motes("TidalVioletEchoMotes", Vector3(0.0, 5.0, -45.5), Vector3(9.5, 3.2, 7.5), Color(0.78, 0.58, 1.0, 0.68), 32)

	# 1:1 Forked-Tail Twilight Coastal Sea Swifts soaring above the Sea-Gate & Colonnade (`PainterlyButterfliesRestorer`, 1 DC!)
	var tidal_swifts: Node3D = PainterlyButterfliesRestorer.create_sea_swift_flock(
		Vector3(0.0, 0.0, -42.0), 12, 22.0, 14.5
	)
	tidal_swifts.name = "TidalTwilightSwifts"
	add_child(tidal_swifts)

	# Balanced Warm Molten-Gold Hearth + Cool Twilight-Lavender Fill Lights (shadowless mobile-safe!)
	_hearth_lights.clear()
	_hearth_base_energy.clear()
	var light_defs: Array[Array] = [
		[Vector3(0.0, 3.2, -5.5),   Color(1.0, 0.72, 0.34), 3.0, 22.0],
		[Vector3(-8.2, 4.5, -19.5), Color(0.42, 0.94, 0.88), 2.4, 22.0],
		[Vector3(7.8, 5.8, -20.5),  Color(0.86, 0.64, 1.0),  3.0, 26.0],
		[Vector3(0.0, 8.2, -44.5),  Color(1.0, 0.80, 0.42),  3.8, 36.0],
		[Vector3(0.0, 6.0, -52.5),  Color(1.0, 0.66, 0.38),  3.2, 28.0],
	]
	for ld in light_defs:
		var l := OmniLight3D.new()
		l.position = ld[0] as Vector3
		l.light_color = ld[1] as Color
		l.light_energy = float(ld[2])
		l.omni_range = float(ld[3])
		l.omni_attenuation = 0.92
		l.shadow_enabled = false
		add_child(l)
		_hearth_lights.append(l)
		_hearth_base_energy.append(float(ld[2]))


func _spawn_echo_motes(node_name: String, pos: Vector3, extents: Vector3, col: Color, amount: int) -> void:
	var gp := AmbientLifeVFX.spawn_particles(self, node_name, "gold_dust", pos, extents, amount)
	if gp != null and gp.process_material is ParticleProcessMaterial:
		var pm := gp.process_material as ParticleProcessMaterial
		pm.gravity = Vector3(0.0, 0.24, 0.0)
		pm.scale_min = 0.08
		pm.scale_max = 0.16
		pm.color = col


# ==============================================================================
# Interactive Three-Act AI Knowledge State Machine
# ==============================================================================

func cycle_act1_regularization() -> Dictionary:
	_act1_mode_idx = (_act1_mode_idx + 1) % ACT1_L2_PRESETS.size()
	var detail: Dictionary = _refresh_act1_regularization()
	_refresh_act3_convergence()
	act_state_changed.emit(1, detail)
	return detail


func cycle_act2_lora_rank() -> Dictionary:
	_act2_mode_idx = (_act2_mode_idx + 1) % ACT2_RANK_PRESETS.size()
	var detail: Dictionary = _refresh_act2_lora()
	_refresh_act3_convergence()
	act_state_changed.emit(2, detail)
	return detail


func cycle_act3_convergence() -> Dictionary:
	_act3_mode_idx = (_act3_mode_idx + 1) % ACT3_PLAN_PRESETS.size()
	var detail: Dictionary = _refresh_act3_convergence()
	act_state_changed.emit(3, detail)
	return detail


func get_three_act_status() -> Dictionary:
	var l2: float = float(ACT1_L2_PRESETS[_act1_mode_idx]["l2"])
	var r: int = ACT2_RANK_PRESETS[_act2_mode_idx]
	var plan_id: String = str(ACT3_PLAN_PRESETS[_act3_mode_idx]["plan_id"])
	var res: Dictionary = {
		"act1_regularization_passed": absf(l2 - 0.25) < 0.1,
		"act2_lora_passed": r >= 4,
		"act3_freeze_passed": plan_id != "full",
		"passed": absf(l2 - 0.25) < 0.1 and r >= 4 and plan_id != "full",
	}
	if ResourceLoader.exists("res://core/KnowledgeLabEngine.gd"):
		var scr: Resource = load("res://core/KnowledgeLabEngine.gd")
		if scr is GDScript:
			var eval_v: Variant = scr.call("eval_sanctuary_puzzle", SANCTUARY_ID, {
				"l2": l2,
				"rank": r,
				"plan_id": "last-block" if plan_id == "lora-gated" else plan_id,
			})
			if eval_v is Dictionary:
				res = eval_v as Dictionary
	return res


func _refresh_act1_regularization() -> Dictionary:
	var preset: Dictionary = ACT1_L2_PRESETS[_act1_mode_idx]
	var l2: float = float(preset["l2"])
	var label_txt: String = str(preset["label"])
	var smooth_mix: float = float(preset["smooth_mix"])
	var val_loss: float = 0.24 if l2 < 0.05 else (0.052 if l2 < 0.5 else 0.18)
	var passed: bool = (l2 >= 0.15 and l2 <= 0.40)

	if ResourceLoader.exists("res://core/KnowledgeLabEngine.gd"):
		var scr: Resource = load("res://core/KnowledgeLabEngine.gd")
		if scr is GDScript:
			var r_var: Variant = scr.call("evaluate_knowledge_trial", "regularization", {"penalty": l2, "underfit": 1})
			if r_var is Dictionary:
				var d: Dictionary = r_var as Dictionary
				val_loss = float(d.get("final_validation", val_loss))
				passed = bool(d.get("passed", passed))

	if _act1_overfit_mat != null and _act1_overfit_mesh != null:
		var overfit_alpha: float = 0.96 if _act1_mode_idx == 0 else (0.28 if _act1_mode_idx == 1 else 0.12)
		_act1_overfit_mat.albedo_color = Color(1.0, 0.39, 0.49, overfit_alpha)
		_act1_overfit_mat.emission_energy_multiplier = 2.4 if _act1_mode_idx == 0 else 0.65
		_act1_overfit_mesh.visible = true

	if _act1_smooth_mat != null and _act1_smooth_mesh != null:
		var col_s: Color = Color.html("#3cf0d8").lerp(Color.html("#ffd464"), 0.35) if passed else Color.html("#7ab2d6")
		_act1_smooth_mat.albedo_color = Color(col_s.r, col_s.g, col_s.b, clampf(0.25 + smooth_mix * 0.75, 0.25, 1.0))
		_act1_smooth_mat.emission = col_s
		_act1_smooth_mat.emission_energy_multiplier = 0.6 + smooth_mix * 2.1
		_act1_smooth_mesh.scale.y = 1.0 if _act1_mode_idx != 2 else 0.58

	if _act1_label != null:
		_act1_label.text = "第一幕 · 正则化平顺\n%s\n验证 Loss = %.3f" % [label_txt, val_loss]

	return {"l2": l2, "final_validation": val_loss, "passed": passed}


func _refresh_act2_lora() -> Dictionary:
	var r: int = ACT2_RANK_PRESETS[_act2_mode_idx]
	var ratio: float = float(2 * r) / 512.0
	var loss: float = 1.0 if r == 0 else (0.068 if r == 4 else 0.014)
	var efficient: bool = (r >= 4)

	if ResourceLoader.exists("res://core/KnowledgeLabEngine.gd"):
		var scr: Resource = load("res://core/KnowledgeLabEngine.gd")
		if scr is GDScript:
			var l_var: Variant = scr.call("eval_chapter_3_5_lora", r, 512)
			if l_var is Dictionary:
				var d: Dictionary = l_var as Dictionary
				ratio = float(d.get("trainable_ratio", ratio))
				loss = float(d.get("final_loss", loss))
				efficient = bool(d.get("efficient", efficient))

	_lora_spin_speed = 0.15 if r == 0 else (1.15 if r == 4 else 2.10)
	if _lora_ring_mat is ShaderMaterial:
		var lsm := _lora_ring_mat as ShaderMaterial
		lsm.set_shader_parameter("rank_intensity", 0.06 if r == 0 else (0.56 if r == 4 else 0.90))
		lsm.set_shader_parameter("flow_speed", 0.25 if r == 0 else (1.25 if r == 4 else 2.10))
	for i in range(_lora_rings.size()):
		if r == 0:
			_lora_rings[i].visible = (i == 0)
		elif r == 4:
			_lora_rings[i].visible = (i < 2)
		else:
			_lora_rings[i].visible = true

	if _act2_label != null:
		_act2_label.text = "第二幕 · LoRA 低秩旁路 (ΔW = B·A)\n秩 r = %d · 可训参数 = %.2f%% · 末步 Loss = %.3f" % [r, ratio * 100.0, loss]

	return {"rank": r, "trainable_ratio": ratio, "final_loss": loss, "passed": efficient}


func _refresh_act3_convergence() -> Dictionary:
	var status: Dictionary = get_three_act_status()
	var a1_ok: bool = bool(status.get("act1_regularization_passed", false))
	var a2_ok: bool = bool(status.get("act2_lora_passed", false))
	var a3_ok: bool = bool(status.get("act3_freeze_passed", false))
	var all_ok: bool = bool(status.get("passed", false))
	var flags: Array[bool] = [a1_ok, a2_ok, a3_ok]

	for i in range(mini(flags.size(), _conv_medallion_mats.size())):
		_conv_medallion_mats[i].emission_energy_multiplier = 2.6 if flags[i] else 0.55

	if _court_mat is ShaderMaterial:
		(_court_mat as ShaderMaterial).set_shader_parameter("rank_intensity", 1.45 if all_ok else 0.78)

	var plan_label: String = str(ACT3_PLAN_PRESETS[_act3_mode_idx]["label"])
	if _act3_label != null:
		var cleared: int = (1 if a1_ok else 0) + (1 if a2_ok else 0) + (1 if a3_ok else 0)
		_act3_label.text = "第三幕 · 收敛稳定态与残响星盘印\n%s · 三幕共鸣 %d/3" % [plan_label, cleared]

	if all_ok and not _resonance_emitted:
		_resonance_emitted = true
		resonance_completed.emit()
	return status


# ==============================================================================
# Per-Frame Smooth Animation (Zero Allocation, <0.08ms CPU!)
# ==============================================================================

func _process(delta: float) -> void:
	if not _active:
		return
	_time += delta

	# Rotate Act II LoRA low-rank gyro-rings smoothly around frozen crystal backbone
	for i in range(_lora_rings.size()):
		var ring: Node3D = _lora_rings[i]
		if is_instance_valid(ring) and ring.visible:
			var dir: float = 1.0 if (i % 2 == 0) else -1.0
			ring.rotation.y += delta * _lora_spin_speed * dir * (0.72 + float(i) * 0.16)
			ring.rotation.x += delta * _lora_spin_speed * 0.28 * (-dir)

	if _lora_core_crystal != null and is_instance_valid(_lora_core_crystal):
		_lora_core_crystal.position.y = 3.35 + sin(_time * 1.4) * 0.08

	# Gently hover & counter-rotate the 「残响星盘印」 relic over Act III Convergence Basin
	if _astrolabe_seal_root != null and is_instance_valid(_astrolabe_seal_root):
		_astrolabe_seal_root.position.y = DAIS_LOCAL_Y + 2.55 + sin(_time * 1.8) * 0.16
		_astrolabe_seal_root.rotation.y += delta * 0.55
	for i in range(_astrolabe_seal_rings.size()):
		var sr: Node3D = _astrolabe_seal_rings[i]
		if is_instance_valid(sr):
			sr.rotation.x += delta * (0.75 if i == 0 else -0.95)
			sr.rotation.z += delta * (0.42 if i == 0 else -0.52)

	# Slowly counter-rotate overhead celestial astrolabe rings
	for i in range(_celestial_rings.size()):
		var cr: MeshInstance3D = _celestial_rings[i]
		if is_instance_valid(cr):
			var spd: float = 0.12 + float(i) * 0.055
			cr.rotation.y += delta * spd * (1.0 if i % 2 == 0 else -1.0)
			cr.rotation.z += delta * spd * 0.35

	# Spin active return/victory portal rings
	for pr in _portal_rings:
		if is_instance_valid(pr) and pr.is_visible_in_tree():
			pr.rotation.z += delta * 0.85

	# Subtle warm brazier hearth flicker
	for i in range(_hearth_lights.size()):
		var hl: OmniLight3D = _hearth_lights[i]
		if is_instance_valid(hl):
			hl.light_energy = _hearth_base_energy[i] * (0.94 + 0.08 * sin(_time * 5.2 + float(i) * 1.9))


## Tier-gated shadow casting for the temple's own geometry.
##
## Every colonnade member used to be pinned to SHADOW_CASTING_SETTING_OFF to save
## CSM draw calls, which is why shot 12 renders with no ground projection at all:
## the pillars, arches and braziers simply never entered the shadow map. The temple
## is its own sanctuary Cell (entered per camera position, never during the steady
## state sample), so casting from it costs the open-world budget nothing.
##
## High gets the full casters; Medium and Low keep the cheap path so the phone
## tiers stay inside their 180 DC / 55 FPS envelope.
static func _temple_shadow_setting() -> int:
	# GraphicsManager is an autoload, so it lives at /root/GraphicsManager — the same
	# path PainterlyAtmosphere.gd uses. Searching SceneTree.root for a child named
	# "GraphicsManager" never finds an autoload and silently returned OFF.
	var tree := Engine.get_main_loop() as SceneTree
	var gm: Node = tree.root.get_node_or_null("/root/GraphicsManager") if tree != null else null
	if gm == null:
		return GeometryInstance3D.SHADOW_CASTING_SETTING_ON
	var tier: int = int(gm.get("current_tier"))
	# GraphicsManager.Tier: LOW=0, MEDIUM=1, HIGH=2
	if tier >= 2:
		return GeometryInstance3D.SHADOW_CASTING_SETTING_ON
	return GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
