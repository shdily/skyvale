class_name SanctuaryObservatory
extends Node3D
## 6th Sanctuary Cell: 「星穹天象台」 (starlight-observatory) at y = -1420.0.
## Cosmic starry aurora observatory sanctuary for Godot 4.8 Forward Mobile:
##   - Starry aurora night sky dome, undulating aurora borealis ribbons, twinkling MultiMesh starfield & deep nebula sea.
##   - Floating obsidian-marble South Arrival Deck & North Celestial Orrery Rotunda with carved underside corbels.
##   - Wind-Flight Chasm spanned by 3 counter-rotating concentric brass armillary sphere corridor rings,
##     twin `WindUpdraftRing` flight boosters, floating star-crystal monolith islets & ethereal stepping medallions.
##   - 3-mode interactive 「温度采样星仪」 Pedestal visualizing Softmax(z/T) over 24 MultiMesh probability star-beads.
##   - Elite Guardian 「星冕观测者」 (`sanctuary-elite-observatory`) & Return / Victory Portals.
##   - Mobile-first batched geometry (~38 DC, well below <160 DC cap), <=2 OmniLight3D, 100% Jolt 3D collisions.

signal exit_requested(actor: Node3D)
signal temperature_mode_changed(mode_idx: int, detail: Dictionary)

const CELL_ORIGIN := Vector3(0.0, -1420.0, 0.0)
const SANCTUARY_ID: String = "starlight-observatory"
const NEBULA_LOCAL_Y: float = -5.6

const RECOMMENDED_HERO_LOCAL := Vector3(-1.45, 0.08, -10.8)
const RECOMMENDED_COMPANION_LOCAL := Vector3(0.45, 0.28, -11.4)
const RECOMMENDED_CAM_LOCAL := Vector3(0.0, 5.10, -3.0)
const RECOMMENDED_LOOK_LOCAL := Vector3(0.0, 3.65, -44.5)
const RECOMMENDED_FOV: float = 58.0

var _built: bool = false
var _active: bool = false
var _time: float = 0.0

var _victory_portal: Node3D = null
var _boss_actor: WorldEnemy = null
var _portal_rings: Array[MeshInstance3D] = []

# 3 Counter-Rotating Concentric Brass Armillary Sphere Corridor Rings
var _armillary_rings: Array[Node3D] = []
## cosmos.ts:19-131 — world-tier starfield progress linkage. `_star_lit` caches the
## last lit count so repeated calls with the same progress are free.
var _star_total: int = 0
var _star_lit: int = -1
var _star_dim_base: Array = []

# 3-Mode 「温度采样星仪」 Interactive Pedestal (24 MultiMesh probability star-beads, zero allocs!)
var _temp_mode_idx: int = 1
var _temp_label: Label3D = null
var _temp_beads_mm: MultiMesh = null
var _temp_core_mat: StandardMaterial3D = null
var _temp_probs: Array[float] = [0.46, 0.24, 0.14, 0.08, 0.05, 0.03]
var _temp_calib_rings: Array[MeshInstance3D] = []

# Strictly <= 2 shadowless cosmic OmniLight3Ds
var _lights: Array[OmniLight3D] = []
var _light_base_energy: Array[float] = []


class ObservatoryInteractable extends Node3D:
	var prompt_dict: Dictionary = {}
	var interact_radius: float = 4.8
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
	add_to_group("sanctuary_observatory")
	build_observatory()


func _exit_tree() -> void:
	_portal_rings.clear()
	_armillary_rings.clear()
	_temp_calib_rings.clear()
	_lights.clear()
	_light_base_energy.clear()
	_temp_beads_mm = null


func is_active() -> bool:
	return _active


func set_active(enable: bool) -> void:
	_active = enable
	visible = enable
	process_mode = Node.PROCESS_MODE_INHERIT if enable else Node.PROCESS_MODE_DISABLED


func get_spawn_world_position() -> Vector3:
	return CELL_ORIGIN + Vector3(0.0, 0.45, 3.8)


func get_water_world_y() -> float:
	return CELL_ORIGIN.y + NEBULA_LOCAL_Y


func get_water_material() -> Material:
	return null


func get_victory_portal() -> Node3D:
	return _victory_portal


func activate_victory_portal() -> void:
	if _victory_portal != null and is_instance_valid(_victory_portal):
		_victory_portal.visible = true
		if _victory_portal is ObservatoryInteractable:
			(_victory_portal as ObservatoryInteractable).active_flag = true


static func get_shot_camera_config() -> Dictionary:
	return {
		"sanctuary_id": SANCTUARY_ID,
		"cell_origin": CELL_ORIGIN,
		"camera_pos": CELL_ORIGIN + RECOMMENDED_CAM_LOCAL,
		"look_target": CELL_ORIGIN + RECOMMENDED_LOOK_LOCAL,
		"fov": RECOMMENDED_FOV,
		"hero_pos": CELL_ORIGIN + RECOMMENDED_HERO_LOCAL,
		"companion_pos": CELL_ORIGIN + RECOMMENDED_COMPANION_LOCAL,
		"water_world_y": CELL_ORIGIN.y + NEBULA_LOCAL_Y,
	}


# ==============================================================================
# Safe Painterly Material Helpers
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


func _make_cut_stone_mat(tint: Color, surface: String = "wall") -> Material:
	var cs: Material = _call_factory_mat("create_cut_stone_material", [tint, surface, -9999.0])
	if cs != null:
		return cs
	var fb := StandardMaterial3D.new()
	fb.albedo_color = tint
	fb.roughness = 0.65
	return fb


func _make_joinery_mat(tint: Color, kind: String = "bronze") -> Material:
	var jm: Material = _call_factory_mat("create_joinery_material", [tint, kind, -9999.0])
	if jm != null:
		return jm
	var fb := StandardMaterial3D.new()
	fb.albedo_color = tint
	fb.metallic = 0.78 if kind == "bronze" else 0.0
	fb.roughness = 0.28 if kind == "bronze" else 0.72
	return fb


func _make_gorge_rock_mat(tint: Color) -> Material:
	var gr: Material = _call_factory_mat("create_gorge_rock_material", [tint, true, 0.04, -9999.0])
	if gr != null:
		return gr
	var fb := StandardMaterial3D.new()
	fb.albedo_color = tint
	fb.roughness = 0.85
	return fb


func _make_crystal_mat(core_col: Color, rim_col: Color, energy: float = 0.72, speed: float = 1.4) -> Material:
	return PainterlyMaterialFactory.create_crystal_material(core_col, rim_col, minf(energy, 0.80), speed)


func _make_glow_mat(col: Color, energy: float = 2.4, alpha: float = 1.0) -> StandardMaterial3D:
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(col.r, col.g, col.b, alpha)
	mat.emission_enabled = true
	mat.emission = col
	mat.emission_energy_multiplier = energy
	mat.roughness = 0.14
	if alpha < 0.99:
		mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	return mat


# ==============================================================================
# Custom Cosmic Night Sky Dome & Aurora Borealis Curtains (2 DCs total!)
# ==============================================================================

func _build_aurora_sky_dome_mesh(radius: float, height: float) -> ArrayMesh:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	const RINGS: int = 10
	const SEGS: int = 24
	var pts: Array[Vector3] = []
	var cols: Array[Color] = []
	pts.resize((RINGS + 1) * (SEGS + 1))
	cols.resize((RINGS + 1) * (SEGS + 1))

	for r in range(RINGS + 1):
		var v: float = float(r) / float(RINGS)
		var elev: float = lerpf(-0.26, PI * 0.495, v)
		var ring_r: float = cos(elev) * radius
		var y: float = sin(elev) * height
		var base_c: Color
		if v < 0.35:
			base_c = Color.html("#0d1538").lerp(Color.html("#1a2b68"), v / 0.35)
		elif v < 0.72:
			base_c = Color.html("#1a2b68").lerp(Color.html("#111942"), (v - 0.35) / 0.37)
		else:
			base_c = Color.html("#111942").lerp(Color.html("#06091e"), (v - 0.72) / 0.28)
		for s in range(SEGS + 1):
			var u: float = float(s) / float(SEGS)
			var ang: float = u * TAU
			var idx: int = r * (SEGS + 1) + s
			pts[idx] = Vector3(cos(ang) * ring_r, y, sin(ang) * ring_r)
			# Subtle milky-way & aurora glow band across northern sky (sin(ang) < 0)
			var north_band: float = clampf(-sin(ang) * 0.65 + 0.35, 0.0, 1.0)
			var mw: float = exp(-pow((v - 0.46 - 0.10 * cos(ang * 2.0)) * 5.2, 2.0)) * north_band
			var aur: Color = Color(0.18, 0.78, 0.84).lerp(Color(0.58, 0.34, 0.96), 0.5 + 0.5 * cos(ang * 3.0))
			cols[idx] = base_c.lerp(aur, mw * 0.42)

	for r in range(RINGS):
		for s in range(SEGS):
			var i00: int = r * (SEGS + 1) + s
			var i10: int = i00 + 1
			var i01: int = i00 + (SEGS + 1)
			var i11: int = i01 + 1
			st.set_color(cols[i00]); st.add_vertex(pts[i00])
			st.set_color(cols[i01]); st.add_vertex(pts[i01])
			st.set_color(cols[i10]); st.add_vertex(pts[i10])
			st.set_color(cols[i10]); st.add_vertex(pts[i10])
			st.set_color(cols[i01]); st.add_vertex(pts[i01])
			st.set_color(cols[i11]); st.add_vertex(pts[i11])
	return st.commit()


func _build_aurora_curtains_mesh() -> ArrayMesh:
	## 3 sweeping translucent Aurora Borealis ribbons arcing across the northern cosmic sky (1 DC!).
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var bands: Array[Array] = [
		[Vector3(0.0, 17.5, -58.0), 42.0, 9.5, Color(0.18, 0.96, 0.82, 0.42), Color(0.42, 0.46, 1.0, 0.0)],
		[Vector3(-6.0, 21.0, -52.0), 34.0, 8.0, Color(0.52, 0.44, 1.0, 0.36), Color(0.24, 0.86, 0.98, 0.0)],
		[Vector3(8.0, 15.5, -62.0), 38.0, 7.5, Color(0.32, 0.90, 0.98, 0.32), Color(0.76, 0.38, 0.98, 0.0)],
	]
	const SEGS: int = 20
	for b in bands:
		var orig: Vector3 = b[0] as Vector3
		var span_x: float = float(b[1])
		var h: float = float(b[2])
		var c_bot: Color = b[3] as Color
		var c_top: Color = b[4] as Color
		for i in range(SEGS):
			var u0: float = float(i) / float(SEGS)
			var u1: float = float(i + 1) / float(SEGS)
			var x0: float = orig.x + (u0 - 0.5) * span_x
			var x1: float = orig.x + (u1 - 0.5) * span_x
			var z0: float = orig.z + sin(u0 * TAU * 1.4) * 5.2 + cos(u0 * PI) * 4.0
			var z1: float = orig.z + sin(u1 * TAU * 1.4) * 5.2 + cos(u1 * PI) * 4.0
			var y0: float = orig.y + sin(u0 * PI) * 4.8
			var y1: float = orig.y + sin(u1 * PI) * 4.8
			var edge0: float = sin(u0 * PI)
			var edge1: float = sin(u1 * PI)
			var cb0 := Color(c_bot.r, c_bot.g, c_bot.b, c_bot.a * edge0)
			var cb1 := Color(c_bot.r, c_bot.g, c_bot.b, c_bot.a * edge1)
			var p00 := Vector3(x0, y0, z0)
			var p10 := Vector3(x1, y1, z1)
			var p01 := Vector3(x0, y0 + h, z0 - 2.0)
			var p11 := Vector3(x1, y1 + h, z1 - 2.0)
			st.set_color(cb0); st.add_vertex(p00)
			st.set_color(cb1); st.add_vertex(p10)
			st.set_color(c_top); st.add_vertex(p01)
			st.set_color(cb1); st.add_vertex(p10)
			st.set_color(c_top); st.add_vertex(p11)
			st.set_color(c_top); st.add_vertex(p01)
	return st.commit()


# ==============================================================================
# Master Build Pipeline (~38 Draw Calls + 100% Jolt 3D Static Collisions)
# ==============================================================================

func build_observatory() -> void:
	if _built:
		return
	_built = true
	position = CELL_ORIGIN

	var obsidian_wall: Material = _make_cut_stone_mat(Color.html("#313a5c"), "wall")
	var obsidian_col: Material = _make_cut_stone_mat(Color.html("#434f78"), "column")
	var moon_arch_mat: Material = _make_cut_stone_mat(Color.html("#6879a8"), "moonArch")
	var brass_mat: Material = _make_joinery_mat(Color.html("#dca84e"), "bronze")
	var basalt_islet := ShaderMaterial.new()
	basalt_islet.shader = preload("res://shaders/astral_stone.gdshader")
	var indigo_crystal := basalt_islet.duplicate() as ShaderMaterial
	indigo_crystal.set_shader_parameter("quartz", true)
	indigo_crystal.set_shader_parameter("mineral", Color.html("#6061dc"))
	var cyan_crystal := indigo_crystal.duplicate() as ShaderMaterial
	cyan_crystal.set_shader_parameter("mineral", Color.html("#289ddb"))
	var star_gold_glow: StandardMaterial3D = _make_glow_mat(Color(0.95, 0.78, 0.36), 0.68)
	star_gold_glow.albedo_color = Color(0.62, 0.48, 0.20)
	star_gold_glow.roughness = 0.24
	var star_dial := ShaderMaterial.new()
	star_dial.shader = preload("res://shaders/celestial_dial.gdshader")

	# 1. STARRY AURORA NIGHT SKY DOME + AURORA CURTAINS + 140 TWINKLING STARFIELD (3 DCs!)
	var sky_dome := MeshInstance3D.new()
	sky_dome.name = "ObservatoryAuroraSkyDome"
	sky_dome.mesh = _build_aurora_sky_dome_mesh(82.0, 48.0)
	var sky_mat := StandardMaterial3D.new()
	sky_mat.vertex_color_use_as_albedo = true
	sky_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	sky_mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	sky_mat.disable_fog = true
	sky_dome.material_override = sky_mat
	sky_dome.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	sky_dome.position = Vector3(0.0, -6.0, -26.0)
	add_child(sky_dome)

	var aurora_mi := MeshInstance3D.new()
	aurora_mi.name = "ObservatoryAuroraCurtains"
	aurora_mi.mesh = _build_aurora_curtains_mesh()
	var aur_mat := StandardMaterial3D.new()
	aur_mat.vertex_color_use_as_albedo = true
	aur_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	aur_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	aur_mat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	aur_mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	aur_mat.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
	aur_mat.disable_fog = true
	aurora_mi.material_override = aur_mat
	aurora_mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(aurora_mi)

	_build_twinkling_starfield()

	# Deep swirling cosmic nebula sea below floating decks + safety catch collider
	var nebula_mi := MeshInstance3D.new()
	nebula_mi.name = "ObservatoryNebulaSea"
	var neb_plane := PlaneMesh.new()
	neb_plane.size = Vector2(150.0, 150.0)
	nebula_mi.mesh = neb_plane
	var neb_mat := ShaderMaterial.new()
	neb_mat.shader = preload("res://shaders/observatory_sea.gdshader")
	nebula_mi.material_override = neb_mat
	nebula_mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	nebula_mi.position = Vector3(0.0, NEBULA_LOCAL_Y, -26.0)
	add_child(nebula_mi)

	# Soft overlapping curtains sit behind the flight lane, in a single draw.
	var curtain := QuadMesh.new()
	curtain.size = Vector2(12.0, 6.4)
	var veil := ShaderMaterial.new()
	veil.shader = preload("res://shaders/painterly_moon_veil.gdshader")
	var bands: Array[Transform3D] = []
	for side in [-1.0, 1.0]:
		for station in range(3):
			var at := Vector3(side * (9.0 + 2.2 * station), 1.1 + 1.4 * station, -15.5 - station * 10.0)
			bands.append(Transform3D(Basis(Vector3.UP, -side * 0.72), at))
	MeshBatcher.spawn_mesh_multimesh_batch(self, "StarVeils", curtain, veil, bands,
		GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 0.0, 0.0, 1)

	var static_m := MeshBatcher.StaticMeshMerger.new()
	var colliders := MeshBatcher.StaticColliderBatch.new("ObservatoryJoltColliders")

	# 2. FLOATING OBSIDIAN-MARBLE SOUTH ARRIVAL DECK (z = +10..-13, width 11.4m) + DEEP CORBELS
	static_m.add_box(Vector3(0.0, -0.58, -1.5), Vector3(11.6, 0.96, 23.2), obsidian_wall, Vector3.ZERO, false)
	static_m.add_box(Vector3(0.0, -1.45, -1.5), Vector3(9.4, 0.95, 20.6), obsidian_wall, Vector3.ZERO, false)
	static_m.add_box(Vector3(0.0, -2.35, -1.5), Vector3(6.8, 0.90, 17.4), obsidian_wall, Vector3.ZERO, false)
	colliders.add_box(Vector3(0.0, -0.35, -1.5), Vector3(11.6, 0.70, 23.4))
	# South parapet & flanking openwork balustrades (keeping northern flight launch edge z=-13 open!)
	static_m.add_box(Vector3(0.0, 0.55, 9.9), Vector3(11.8, 1.10, 0.65), obsidian_wall, Vector3.ZERO, false)
	static_m.add_box(Vector3(0.0, 1.14, 9.9), Vector3(12.0, 0.14, 0.80), brass_mat, Vector3.ZERO, false)
	colliders.add_box(Vector3(0.0, 2.0, 10.2), Vector3(12.4, 4.0, 1.0))
	for side in [-1.0, 1.0]:
		static_m.add_box(Vector3(side * 5.65, 0.45, -1.2), Vector3(0.42, 0.90, 21.8), obsidian_wall, Vector3.ZERO, false)
		static_m.add_box(Vector3(side * 5.65, 0.96, -1.2), Vector3(0.52, 0.12, 22.0), brass_mat, Vector3.ZERO, false)
		colliders.add_box(Vector3(side * 5.8, 1.5, -1.2), Vector3(0.70, 3.0, 22.0))
		# Brass obelisk star-lanterns at launch edge (z = -12.2)
		var bp := Vector3(side * 4.8, 0.0, -12.2)
		static_m.add_cylinder(bp + Vector3(0.0, 1.25, 0.0), 0.28, 0.42, 2.5, obsidian_col, 8, Vector3.ZERO, false)
		static_m.add_cylinder(bp + Vector3(0.0, 2.56, 0.0), 0.42, 0.34, 0.14, brass_mat, 8, Vector3.ZERO, false)
		static_m.add_prism(bp + Vector3(0.0, 3.08, 0.0), Vector3(0.36, 0.82, 0.36), star_gold_glow, Vector3(0.0, 45.0, 0.0), false)

	# 3. WIND-FLIGHT CHASM (z = -13..-31): ETHEREAL STEPPING MEDALLIONS + FLOATING MONOLITH ISLETS
	var step_zs: Array[float] = [-16.2, -20.2, -24.2, -28.2]
	for si in range(step_zs.size()):
		var sz: float = step_zs[si]
		var sy: float = sin(float(si + 1) / 5.0 * PI) * 0.65
		static_m.add_cylinder(Vector3(0.0, sy - 0.32, sz), 2.15, 1.65, 0.56, obsidian_wall, 12, Vector3.ZERO, false)
		static_m.add_cylinder(Vector3(0.0, sy - 0.01, sz), 2.22, 2.22, 0.06, brass_mat, 16, Vector3.ZERO, false)
		static_m.add_cylinder(Vector3(0.0, sy + 0.03, sz), 1.45, 1.45, 0.04, star_dial, 32, Vector3.ZERO, false)
		colliders.add_cylinder(Vector3(0.0, sy - 0.30, sz), 2.25, 0.65)
	# Invisible soft safety catch floor above nebula sea so player never falls infinitely
	colliders.add_box(Vector3(0.0, NEBULA_LOCAL_Y + 0.25, -26.0), Vector3(90.0, 0.5, 90.0))

	# 4. FLOATING NORTH CELESTIAL ORRERY ROTUNDA (center (0, 0, -45), r = 14.4m) + DEEP CORBELS
	var rot_center := Vector3(0.0, 0.0, -45.0)
	static_m.add_cylinder(rot_center + Vector3(0.0, -0.62, 0.0), 14.6, 13.8, 1.05, obsidian_wall, 32, Vector3.ZERO, false)
	static_m.add_cylinder(rot_center + Vector3(0.0, -1.65, 0.0), 12.2, 9.8, 1.15, obsidian_wall, 24, Vector3.ZERO, false)
	static_m.add_cylinder(rot_center + Vector3(0.0, -2.75, 0.0), 8.2, 5.2, 1.10, obsidian_wall, 18, Vector3.ZERO, false)
	static_m.add_cylinder(rot_center + Vector3(0.0, 0.03, 0.0), 14.68, 14.68, 0.09, brass_mat, 32, Vector3.ZERO, false)
	colliders.add_cylinder(rot_center + Vector3(0.0, -0.35, 0.0), 14.6, 0.70)

	# 8 Fluted Obsidian Colonnade Pillars + Soaring MoonArch Arcade around North Rotunda (leaving South chasm entry clear!)
	var col_degs: Array[float] = [-142.0, -110.0, -76.0, -38.0, 38.0, 76.0, 110.0, 142.0]
	var col_pts: Array[Vector3] = []
	var col_tfs: Array[Transform3D] = []
	var arch_tfs: Array[Transform3D] = []
	for deg_v in col_degs:
		var a: float = deg_to_rad(deg_v)
		var p := rot_center + Vector3(sin(a) * 12.6, 0.0, -cos(a) * 12.6)
		col_pts.append(p)
		static_m.add_box(p + Vector3(0.0, 0.38, 0.0), Vector3(1.65, 0.76, 1.65), obsidian_wall, Vector3.ZERO, false)
		static_m.add_cylinder(p + Vector3(0.0, 0.82, 0.0), 0.62, 0.70, 0.14, brass_mat, 10, Vector3.ZERO, false)
		col_tfs.append(Transform3D(Basis.IDENTITY, p + Vector3(0.0, 4.35, 0.0)))
		static_m.add_cylinder(p + Vector3(0.0, 7.82, 0.0), 0.78, 0.56, 0.28, obsidian_col, 10, Vector3.ZERO, false)
		static_m.add_box(p + Vector3(0.0, 8.05, 0.0), Vector3(1.58, 0.18, 1.58), brass_mat, Vector3.ZERO, false)
		static_m.add_prism(p + Vector3(0.0, 8.68, 0.0), Vector3(0.42, 0.92, 0.42), star_gold_glow, Vector3(0.0, deg_v, 0.0), false)
		colliders.add_cylinder(p + Vector3(0.0, 4.0, 0.0), 0.82, 8.0)

	# Connect adjacent pairs on West and East arcs + Grand North Arch directly behind 星冕观测者!
	var arch_pairs: Array[Array] = [[0, 1], [1, 2], [2, 3], [4, 5], [5, 6], [6, 7]]
	for pr in arch_pairs:
		var pa: Vector3 = col_pts[int(pr[0])]
		var pb: Vector3 = col_pts[int(pr[1])]
		var mid: Vector3 = (pa + pb) * 0.5
		var d: Vector3 = pb - pa
		var yaw: float = atan2(-d.z, d.x)
		arch_tfs.append(Transform3D(Basis(Vector3.UP, yaw), Vector3(mid.x, 8.05, mid.z)))

	static_m.commit_to(self, "ObservatoryArchitecture")
	colliders.attach_to(self)

	# 5. SCULPTED OBSIDIAN PAVING DECKS (South Deck + North Radial Celestial Mosaic, 2 DCs!)
	var south_deck: MeshInstance3D = PainterlyPavingRestorer.build_bridge_deck_paving(
		11.0, 22.8, 0.0, PainterlyPavingRestorer.MODE_CASTLE_HALL, Color.WHITE, true
	)
	south_deck.name = "ObservatorySouthStarDeck"
	south_deck.position = Vector3(0.0, 0.0, -1.5)
	if south_deck.material_override is ShaderMaterial:
		var sd_mat := south_deck.material_override as ShaderMaterial
		sd_mat.set_shader_parameter("stone_tint", Color.html("#3e486e"))
		sd_mat.set_shader_parameter("mortar_tint", Color.html("#151a30"))
		sd_mat.set_shader_parameter("inlay_tint", Color.html("#52a8ff"))
		sd_mat.set_shader_parameter("brass_tint", Color.html("#ecc05e"))
		sd_mat.set_shader_parameter("moss_amount", 0.0)
		sd_mat.set_shader_parameter("wetness", 0.14)
		sd_mat.set_shader_parameter("edge_softness", 0.0)
		sd_mat.set_shader_parameter("inlay_strength", 0.78)
		sd_mat.set_shader_parameter("sheen_strength", 0.74)
	add_child(south_deck)

	var north_mosaic: MeshInstance3D = PainterlyPavingRestorer.build_flagstone_plaza(
		13.8, PainterlyPavingRestorer.MODE_PORTAL_MOSAIC, 4.5, true, Color.WHITE
	)
	north_mosaic.name = "ObservatoryNorthOrreryMosaic"
	north_mosaic.position = Vector3(0.0, -0.04, -45.0)
	if north_mosaic.material_override is ShaderMaterial:
		var nm_mat := north_mosaic.material_override as ShaderMaterial
		nm_mat.set_shader_parameter("stone_tint", Color.html("#2e395e"))
		nm_mat.set_shader_parameter("mortar_tint", Color.html("#11162a"))
		nm_mat.set_shader_parameter("inlay_tint", Color.html("#4da8ff"))
		nm_mat.set_shader_parameter("brass_tint", Color.html("#cfa04a"))
		nm_mat.set_shader_parameter("moss_amount", 0.0)
		nm_mat.set_shader_parameter("wetness", 0.16)
		nm_mat.set_shader_parameter("edge_softness", 0.0)
		nm_mat.set_shader_parameter("inlay_strength", 0.56)
		nm_mat.set_shader_parameter("sheen_strength", 0.72)
		nm_mat.set_shader_parameter("mosaic_radius", 13.8)
	add_child(north_mosaic)

	# 6. FLUTED OBSIDIAN COLUMNS & LUNAR POINTED ARCHES (2 MultiMesh DCs!)
	var col_mesh: ArrayMesh = CutStoneGeometry.build_fluted_column_mesh(0.46, 0.56, 6.9, 16)
	MeshBatcher.spawn_mesh_multimesh_batch(
		self, "ObservatoryFlutedColumns", col_mesh, obsidian_col, col_tfs,
		GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 0.0, 0.0, 1
	)
	var arc_span: float = col_pts[0].distance_to(col_pts[1]) * 0.5
	var arc_mesh: ArrayMesh = CutStoneGeometry.build_arch_mesh(arc_span, 0.64, 0.94, "lunar")
	MeshBatcher.spawn_mesh_multimesh_batch(
		self, "ObservatoryMoonArches", arc_mesh, moon_arch_mat, arch_tfs,
		GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 0.0, 0.0, 1
	)

	# 7. FLOATING STAR-CRYSTAL MONOLITH ISLETS FLANKING THE ABYSS (2 MultiMesh DCs!)
	var islet_tfs: Array[Transform3D] = []
	var crys_indigo_tfs: Array[Transform3D] = []
	var crys_cyan_tfs: Array[Transform3D] = []
	var islet_specs: Array[Array] = [
		[Vector3(-12.5, 1.2, -16.0), Vector3(3.2, 3.8, 3.0), false],
		[Vector3(12.5, 1.8, -17.5),  Vector3(3.4, 4.2, 3.1), true],
		[Vector3(-14.5, 3.2, -26.0), Vector3(3.6, 4.6, 3.4), true],
		[Vector3(14.5, 2.6, -27.5),  Vector3(3.5, 4.4, 3.2), false],
		[Vector3(-18.5, 4.8, -42.0), Vector3(4.2, 5.4, 3.8), false],
		[Vector3(18.5, 4.4, -44.0),  Vector3(4.0, 5.2, 3.8), true],
	]
	for idx in range(islet_specs.size()):
		var isp: Array = islet_specs[idx]
		var ip: Vector3 = isp[0] as Vector3
		var isz: Vector3 = isp[1] as Vector3
		islet_tfs.append(Transform3D(Basis(Vector3.UP, float(idx) * 1.15).scaled_local(isz), ip))
		var ctf := Transform3D(Basis(Vector3.UP, float(idx) * 0.9).scaled_local(Vector3(1.65, 1.65, 1.65)), ip + Vector3(0.0, isz.y * 0.68, 0.0))
		if bool(isp[2]):
			crys_cyan_tfs.append(ctf)
		else:
			crys_indigo_tfs.append(ctf)
	MeshBatcher.spawn_mesh_multimesh_batch(
		self, "ObservatoryFloatingIslets", MeshBatcher.create_faceted_crag_mesh(), basalt_islet, islet_tfs,
		GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 0.0, 0.0, 1
	)
	MeshBatcher.spawn_glb_multimesh_batch(
		self, "ObservatoryIndigoCrystals", "res://assets/models/kit_crystal_cluster.glb", crys_indigo_tfs,
		GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 0.0, 0.0, 1, indigo_crystal
	)
	MeshBatcher.spawn_glb_multimesh_batch(
		self, "ObservatoryCyanCrystals", "res://assets/models/kit_crystal_cluster.glb", crys_cyan_tfs,
		GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 0.0, 0.0, 1, cyan_crystal
	)

	# 8. THREE COUNTER-ROTATING CONCENTRIC BRASS ARMILLARY SPHERE CORRIDOR RINGS + WIND UPDRAFTS!
	_build_armillary_corridor(brass_mat, star_gold_glow)
	_build_wind_flight_rings()

	# 9. INTERACTIVE 3-MODE 「温度采样星仪」 PEDESTAL (24 MultiMesh probability star-beads!)
	_build_temperature_orrery_pedestal(Vector3(0.0, 0.0, -37.2), obsidian_wall, brass_mat)

	# 10. ELITE GUARDIAN: 「星冕观测者」 (sanctuary-elite-observatory) at North Celestial Apex
	_spawn_observatory_guardian(brass_mat, star_gold_glow)

	# 11. RETURN & VICTORY PORTALS
	_spawn_return_portal(Vector3(0.0, 0.0, 7.6), "返回暮潮高崖", Color(0.54, 0.62, 1.0), true)
	_victory_portal = _spawn_return_portal(Vector3(0.0, 0.0, -56.6), "星穹凯旋传送门", Color(0.32, 0.88, 1.0), false)
	_victory_portal.visible = false

	# 12. DRIFTING STARLIGHT MOTES & MOBILE LIGHTING BUDGET (strictly 2 shadowless OmniLight3Ds!)
	AmbientLifeVFX.spawn_particles(self, "ObservatoryStarMotes", "cavern_motes", Vector3(0.0, 4.2, -28.0), Vector3(11.0, 3.8, 18.0), 42)
	_lights.clear()
	_light_base_energy.clear()
	var light_defs: Array[Array] = [
		[Vector3(0.0, 8.8, -14.0), Color(0.56, 0.76, 1.0), 3.0, 42.0],
		[Vector3(0.0, 9.2, -44.0), Color(0.74, 0.82, 1.0), 3.2, 42.0],
	]
	for ld in light_defs:
		var l := OmniLight3D.new()
		l.position = ld[0] as Vector3
		l.light_color = ld[1] as Color
		l.light_energy = float(ld[2])
		l.omni_range = float(ld[3])
		l.omni_attenuation = 0.88
		l.shadow_enabled = false
		add_child(l)
		_lights.append(l)
		_light_base_energy.append(float(ld[2]))


func _build_twinkling_starfield() -> void:
	var star_mesh := SphereMesh.new()
	star_mesh.radius = 0.16
	star_mesh.height = 0.32
	star_mesh.radial_segments = 6
	star_mesh.rings = 3
	var star_tfs: Array[Transform3D] = []
	var star_cols: Array[Color] = []
	var star_palette: Array[Color] = [
		Color(0.95, 0.98, 1.0),
		Color(0.76, 0.88, 1.0),
		Color(1.0, 0.92, 0.72),
		Color(0.84, 0.76, 1.0),
	]
	for i in range(140):
		var fi: float = float(i)
		var az: float = fposmod(fi * 2.399963, TAU)
		var elev: float = lerpf(0.08, 1.38, fposmod(fi * 0.618034, 1.0))
		var dist: float = 64.0 + fposmod(fi * 7.13, 12.0)
		var p := Vector3(cos(az) * cos(elev) * dist, -4.0 + sin(elev) * 42.0, -26.0 + sin(az) * cos(elev) * dist)
		var sc: float = 0.75 + fposmod(fi * 0.43, 1.15)
		star_tfs.append(Transform3D(Basis.IDENTITY.scaled_local(Vector3(sc, sc, sc)), p))
		star_cols.append(star_palette[i % star_palette.size()])

	var star_mat := StandardMaterial3D.new()
	star_mat.vertex_color_use_as_albedo = true
	star_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	star_mat.disable_fog = true
	MeshBatcher.spawn_mesh_multimesh_batch(
		self, "ObservatoryStarfield", star_mesh, star_mat, star_tfs,
		GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 0.0, 0.0, 1, star_cols
	)
	# cosmos.ts:19-131 DataStarfield.setProgress — the world-tier starfield lights up
	# as chapters are completed (`target = floor(completed/total * count)`). The port
	# had a static starfield with no progress linkage at all, so the sky never
	# reflected how far the player had got.
	_star_total = star_tfs.size()
	_star_lit = -1
	_star_dim_base = star_cols.duplicate()


func _build_armillary_corridor(brass_mat: Material, glow_mat: Material) -> void:
	_armillary_rings.clear()
	var specs: Array[Array] = [
		[Vector3(0.0, 3.8, -17.5), 5.8, 6.12, Vector3(90.0, 0.0, 14.0)],
		[Vector3(0.0, 4.4, -22.2), 7.2, 7.56, Vector3(78.0, 18.0, -16.0)],
		[Vector3(0.0, 3.8, -26.9), 5.8, 6.12, Vector3(90.0, -12.0, 18.0)],
	]
	for idx in range(specs.size()):
		var sp: Array = specs[idx]
		var pivot := Node3D.new()
		pivot.name = "BrassArmillaryRing_%d" % idx
		pivot.position = sp[0] as Vector3
		pivot.rotation_degrees = sp[3] as Vector3
		add_child(pivot)

		var r_in: float = float(sp[1])
		var r_out: float = float(sp[2])
		var main_ring := MeshInstance3D.new()
		var t := TorusMesh.new()
		t.inner_radius = r_in
		t.outer_radius = r_out
		t.rings = 40
		t.ring_segments = 8
		main_ring.mesh = t
		main_ring.material_override = brass_mat
		main_ring.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		pivot.add_child(main_ring)

		var inner_glow := MeshInstance3D.new()
		var tg := TorusMesh.new()
		tg.inner_radius = r_in - 0.14
		tg.outer_radius = r_in - 0.06
		tg.rings = 32
		tg.ring_segments = 6
		inner_glow.mesh = tg
		inner_glow.material_override = glow_mat
		inner_glow.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		pivot.add_child(inner_glow)

		_armillary_rings.append(pivot)


func _build_wind_flight_rings() -> void:
	var r1 := WindUpdraftRing.new()
	r1.starlight = true
	r1.name = "ObservatoryFlightRingSouth"
	r1.position = Vector3(0.0, 1.75, -14.8)
	r1.rotation_degrees = Vector3(90.0, 0.0, 0.0)
	r1.configure(Vector3(0.0, 11.5, -14.5), 1.95, Color(0.28, 0.78, 1.0), "借星风气流滑翔穿过三环天象星廊！")
	add_child(r1)

	var r2 := WindUpdraftRing.new()
	r2.starlight = true
	r2.name = "ObservatoryFlightRingNorth"
	r2.position = Vector3(0.0, 1.95, -24.0)
	r2.rotation_degrees = Vector3(90.0, 0.0, 0.0)
	r2.configure(Vector3(0.0, 10.5, -12.5), 1.95, Color(0.56, 0.50, 1.0), "")
	add_child(r2)


# ==============================================================================
# 3-Mode Interactive Mechanism: 「温度采样星仪」 (24 MultiMesh Star-Beads)
# ==============================================================================

func _build_temperature_orrery_pedestal(pos: Vector3, stone_mat: Material, brass_mat: Material) -> void:
	var console := ObservatoryInteractable.new()
	console.name = "TemperatureSamplingOrrery"
	console.position = pos
	console.interact_radius = 5.4
	console.prompt_dict = {
		"id": "observatory-temp-orrery",
		"title": "温度采样星仪 · Softmax(z/T)",
		"subtitle": "切换 T=0.2 (塌缩) / T=0.8 (平衡) / T=1.8 (混沌) 观察 24 颗概率星珠",
		"action": "调节采样温度 T",
		"key": "F",
		"type": "temperature_console",
		"accent": "818cf8",
	}
	console.on_interact_cb = func(_actor: Node3D) -> void:
		cycle_temperature_mode()
	add_child(console)

	var m := MeshBatcher.StaticMeshMerger.new()
	var c := MeshBatcher.StaticColliderBatch.new("OrreryPedestalCollider")
	m.add_cylinder(Vector3(0.0, 0.22, 0.0), 2.05, 2.38, 0.44, stone_mat, 16, Vector3.ZERO, false)
	m.add_cylinder(Vector3(0.0, 0.48, 0.0), 1.92, 2.02, 0.10, brass_mat, 16, Vector3.ZERO, false)
	m.add_cylinder(Vector3(0.0, 0.98, 0.0), 0.44, 0.60, 0.92, stone_mat, 12, Vector3.ZERO, false)
	m.add_cylinder(Vector3(0.0, 1.48, 0.0), 0.62, 0.48, 0.14, brass_mat, 12, Vector3.ZERO, false)
	c.add_cylinder(Vector3(0.0, 0.60, 0.0), 2.15, 1.20)
	m.commit_to(console, "OrreryPedestalBase")
	c.attach_to(console)

	_temp_core_mat = _make_glow_mat(Color(0.54, 0.72, 1.0), 2.6)
	_temp_calib_rings.clear()
	for ri in range(2):
		var rm := MeshInstance3D.new()
		var t := TorusMesh.new()
		t.inner_radius = 1.65 + float(ri) * 0.42
		t.outer_radius = 1.75 + float(ri) * 0.42
		t.rings = 32
		t.ring_segments = 8
		rm.mesh = t
		rm.material_override = brass_mat if ri == 0 else _temp_core_mat
		rm.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		rm.position = Vector3(0.0, 2.85, 0.0)
		rm.rotation_degrees = Vector3(26.0 if ri == 0 else -32.0, 0.0, 18.0 if ri == 0 else -22.0)
		console.add_child(rm)
		_temp_calib_rings.append(rm)

	# 24 MultiMesh Probability Star-Beads (1 single GPU draw call!)
	var bead_mesh := SphereMesh.new()
	bead_mesh.radius = 0.21
	bead_mesh.height = 0.42
	bead_mesh.radial_segments = 10
	bead_mesh.rings = 5
	var bead_mat := StandardMaterial3D.new()
	bead_mat.vertex_color_use_as_albedo = true
	bead_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	bead_mat.disable_fog = true

	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_colors = true
	mm.mesh = bead_mesh
	mm.instance_count = 24
	_temp_beads_mm = mm

	var mmi := MultiMeshInstance3D.new()
	mmi.name = "TemperatureProbabilityBeads"
	mmi.multimesh = mm
	mmi.material_override = bead_mat
	mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	mmi.position = Vector3(0.0, 2.85, 0.0)
	console.add_child(mmi)

	_temp_label = Label3D.new()
	_temp_label.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	_temp_label.font_size = 32
	_temp_label.pixel_size = 0.0076
	_temp_label.outline_size = 7
	_temp_label.position = Vector3(0.0, 5.15, 0.0)
	console.add_child(_temp_label)

	_refresh_temperature_orrery()


func cycle_temperature_mode() -> Dictionary:
	_temp_mode_idx = (_temp_mode_idx + 1) % 3
	var detail: Dictionary = _refresh_temperature_orrery()
	temperature_mode_changed.emit(_temp_mode_idx, detail)
	var ws: Node = _ws()
	if ws != null:
		ws.emit_signal("toast_requested", "温度采样星仪：%s" % str(detail.get("mode_label", "")))
	return detail


func _refresh_temperature_orrery() -> Dictionary:
	var detail: Dictionary = SanctuaryQuestSystem.evaluate_observatory_temperature(_temp_mode_idx)
	var p_arr: Array = detail.get("probs", []) as Array
	if not p_arr.is_empty():
		_temp_probs.clear()
		for pv in p_arr:
			_temp_probs.append(float(pv))

	var core_col: Color = Color(0.32, 0.94, 1.0) if _temp_mode_idx == 0 else (Color(0.98, 0.80, 0.36) if _temp_mode_idx == 1 else Color(1.0, 0.44, 0.62))
	if _temp_core_mat != null:
		_temp_core_mat.albedo_color = core_col
		_temp_core_mat.emission = core_col
		_temp_core_mat.emission_energy_multiplier = 2.8 if _temp_mode_idx == 1 else 2.1

	if _temp_beads_mm != null:
		for i in range(24):
			var c: Color
			if _temp_mode_idx == 0:
				c = Color(0.75, 0.98, 1.0) if i < 20 else Color(0.36, 0.56, 0.92)
			elif _temp_mode_idx == 1:
				var f: float = float(i) / 23.0
				c = Color(1.0, 0.88, 0.48).lerp(Color(0.48, 0.72, 1.0), f)
			else:
				c = Color(1.0, 0.46, 0.58) if (i % 2 == 0) else Color(0.78, 0.44, 1.0)
			_temp_beads_mm.set_instance_color(i, c)
		_update_probability_beads(_time)

	if _temp_label != null:
		_temp_label.text = "温度采样星仪 · Softmax(z/T)\n%s\n熵 H = %.2f · Top-1 = %.0f%%" % [
			str(detail.get("mode_label", "")),
			float(detail.get("entropy", 1.2)),
			float(detail.get("top1_prob", 0.5)) * 100.0,
		]
	return detail


func _update_probability_beads(t: float) -> void:
	if _temp_beads_mm == null:
		return
	for i in range(24):
		var fi: float = float(i)
		var pos: Vector3
		var sc: float = 1.0
		if _temp_mode_idx == 0:
			# T = 0.2: Greedy collapse — tight piercing spike at top candidate + 4 faint stragglers
			if i < 20:
				var ang: float = fi * 0.62 + t * 2.4
				var r: float = 0.16 + fposmod(fi * 0.11, 0.24)
				pos = Vector3(cos(ang) * r, 0.35 + sin(fi * 0.9 + t * 3.0) * 0.35, sin(ang) * r)
				sc = 1.15
			else:
				var ang: float = fi * 1.57 + t * 0.5
				pos = Vector3(cos(ang) * 1.65, -0.45, sin(ang) * 1.65)
				sc = 0.55
		elif _temp_mode_idx == 1:
			# T = 0.8: Balanced creative harmonic golden spiral proportional to token probabilities
			var rank_f: float = fi / 23.0
			var ang: float = fi * 0.78 + t * (1.25 - rank_f * 0.45)
			var r: float = lerpf(0.52, 1.72, rank_f)
			var y: float = lerpf(0.55, -0.48, rank_f) + sin(t * 2.2 + fi * 0.6) * 0.14
			pos = Vector3(cos(ang) * r, y, sin(ang) * r)
			sc = lerpf(1.22, 0.68, rank_f)
		else:
			# T = 1.8: High-temp chaotic near-uniform scatter across wide erratic sphere
			var a1: float = fi * 2.3999 + t * 2.1 * (1.0 if (i % 2 == 0) else -1.0)
			var a2: float = fi * 1.31 + t * 1.65
			var r: float = 1.45 + sin(t * 3.5 + fi * 1.7) * 0.58
			pos = Vector3(cos(a1) * cos(a2) * r, sin(a2) * r * 0.72, sin(a1) * cos(a2) * r)
			sc = 0.92
		_temp_beads_mm.set_instance_transform(i, Transform3D(Basis.IDENTITY.scaled_local(Vector3(sc, sc, sc)), pos))


# ==============================================================================
# Elite Guardian & Portals
# ==============================================================================

func _spawn_observatory_guardian(brass_mat: Material, glow_mat: Material) -> void:
	var boss_data: Dictionary = {}
	var gd: Node = _gd()
	if gd != null:
		var sdef: Dictionary = gd.call("get_sanctuary", SANCTUARY_ID) as Dictionary
		if sdef.has("eliteEnemy") and sdef["eliteEnemy"] is Dictionary:
			boss_data = sdef["eliteEnemy"] as Dictionary

	_boss_actor = WorldEnemy.new()
	_boss_actor.name = "ObservatoryBossStarCrown"
	_boss_actor.position = Vector3(0.0, 0.0, -49.0)
	_boss_actor.scale = Vector3(1.14, 1.14, 1.14)
	_boss_actor.patrol_radius = 3.4
	_boss_actor.configure("sanctuary-elite-observatory", boss_data, true)
	add_child(_boss_actor)

	# Celestial Star-Crown Frame behind 星冕观测者
	var halo_ring := MeshInstance3D.new()
	halo_ring.name = "ObservatoryBossCrownRing"
	var ht := TorusMesh.new()
	ht.inner_radius = 4.6
	ht.outer_radius = 4.86
	ht.rings = 36
	ht.ring_segments = 8
	halo_ring.mesh = ht
	halo_ring.material_override = brass_mat
	halo_ring.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	halo_ring.position = Vector3(0.0, 5.2, -52.2)
	halo_ring.rotation_degrees = Vector3(90.0, 0.0, 0.0)
	add_child(halo_ring)
	_armillary_rings.append(halo_ring)

	var inner_star := MeshInstance3D.new()
	var it := TorusMesh.new()
	it.inner_radius = 3.2
	it.outer_radius = 3.34
	it.rings = 28
	it.ring_segments = 6
	inner_star.mesh = it
	inner_star.material_override = glow_mat
	inner_star.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	inner_star.position = Vector3(0.0, 5.2, -52.2)
	inner_star.rotation_degrees = Vector3(90.0, 0.0, 0.0)
	add_child(inner_star)
	_portal_rings.append(inner_star)


func _spawn_return_portal(pos: Vector3, title: String, col: Color, initially_active: bool) -> Node3D:
	var portal := ObservatoryInteractable.new()
	portal.name = "ObservatoryPortal_" + title
	portal.position = pos
	portal.interact_radius = 4.6
	portal.active_flag = initially_active
	portal.prompt_dict = {
		"id": "observatory-return-" + title,
		"title": title,
		"subtitle": "离开星穹天象台，返回暮潮高崖",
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
	torus.inner_radius = 1.55
	torus.outer_radius = 1.78
	torus.rings = 24
	torus.ring_segments = 8
	ring.mesh = torus
	ring.material_override = _make_glow_mat(col, 2.7)
	ring.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	ring.position = Vector3(0.0, 2.0, 0.0)
	ring.rotation_degrees = Vector3(90.0, 0.0, 0.0)
	portal.add_child(ring)
	_portal_rings.append(ring)

	var veil := MeshInstance3D.new()
	var disk := CylinderMesh.new()
	disk.top_radius = 1.50
	disk.bottom_radius = 1.50
	disk.height = 0.08
	veil.mesh = disk
	veil.material_override = _make_glow_mat(col, 1.5, 0.34)
	veil.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	veil.position = Vector3(0.0, 2.0, 0.0)
	veil.rotation_degrees = Vector3(90.0, 0.0, 0.0)
	portal.add_child(veil)

	var lbl := Label3D.new()
	lbl.text = "%s\n[按 F 返回]" % title
	lbl.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	lbl.font_size = 36
	lbl.pixel_size = 0.0082
	lbl.outline_size = 8
	lbl.position = Vector3(0.0, 4.1, 0.0)
	portal.add_child(lbl)
	return portal


# ==============================================================================
# Per-Frame Smooth Animation (Zero Allocations!)
# ==============================================================================

func _process(delta: float) -> void:
	if not _active:
		return
	_time += delta

	# Counter-rotate the 3 concentric brass armillary sphere corridor rings + boss crown
	for i in range(_armillary_rings.size()):
		var ar: Node3D = _armillary_rings[i]
		if is_instance_valid(ar):
			var dir: float = 1.0 if (i % 2 == 0) else -1.0
			ar.rotation.z += delta * (0.28 + float(i) * 0.08) * dir
			if i < 3:
				ar.rotation.y += delta * 0.10 * (-dir)

	# Spin temperature orrery calibration rings & animate 24 MultiMesh star-beads
	for i in range(_temp_calib_rings.size()):
		var cr: MeshInstance3D = _temp_calib_rings[i]
		if is_instance_valid(cr):
			var spd: float = 0.35 if _temp_mode_idx == 0 else (0.78 if _temp_mode_idx == 1 else 1.55)
			cr.rotation.y += delta * spd * (1.0 if i == 0 else -1.0)
	_update_probability_beads(_time)

	for pr in _portal_rings:
		if is_instance_valid(pr) and pr.is_visible_in_tree():
			pr.rotation.z += delta * 0.90

	for i in range(_lights.size()):
		var l: OmniLight3D = _lights[i]
		if is_instance_valid(l):
			l.light_energy = _light_base_energy[i] * (0.95 + 0.06 * sin(_time * 2.4 + float(i) * 2.1))


## cosmos.ts:123-131 setProgress — light a fraction of the starfield equal to the
## share of chapters completed. Idempotent: repeating the same progress is a no-op.
func set_star_progress(completed_count: int, total_count: int) -> void:
	if _star_total <= 0:
		return
	var target := int(floor(float(completed_count) / float(maxi(total_count, 1)) * float(_star_total)))
	if target == _star_lit:
		return
	_star_lit = target
	var mm := _find_star_multimesh()
	if mm == null:
		return
	var cols := _star_dim_base.duplicate()
	if cols.is_empty():
		return
	for i in range(cols.size()):
		var c: Color = cols[i]
		# Unlit stars stay faintly visible so the sky never looks empty; lit ones
		# run at full brightness, matching the source's aLit 0/1 attribute.
		c.a = 1.0 if i < target else 0.34
		cols[i] = c
	mm.multimesh.instance_count = cols.size()
	for i in range(cols.size()):
		mm.multimesh.set_instance_color(i, cols[i])


func _find_star_multimesh() -> MultiMeshInstance3D:
	var node := find_child("ObservatoryStarfield", true, false)
	return node as MultiMeshInstance3D
