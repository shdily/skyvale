class_name SanctuaryManager
extends Node3D
## Master manager for ALL 6 seamless instanced Sanctuary Cells in Qinglan Chronicles:
##   1. dawn-cavern           (y = -420)  萤晶洞窟 — Sandstone bridge, bronze braziers, gothic arches, god-rays & crystals
##   2. waterfall-grotto      (y = -620)  飞瀑花庭 — Recessed 3x3 slate conv matrix, emerald/amber pressure rings, kit_sun_gate & multi-layer silky waterfalls
##   3. mirror-illusion       (y = -820)  月镜水廊 — Open-air starlit galaxy sky, gothic colonnade, true planar-reflected water, weeping pink sakura & soft Q/K/V light arcs
##   4. tide-echo-ruins       (y = -1020) 潮汐圣殿 — Three-act training echo hall + LoRA rotating crystal rings + 曜冠狮鹫
##   5. amber-greenhouse      (y = -1220) 晴岚花房 — Sunlit glass conservatory dome, glowing canals, amber flowerbeds & Data Augmentation Bed + 琥珀花冠兽
##   6. starlight-observatory (y = -1420) 星穹天象台 — Aurora night sky dome, floating obsidian decks, 3-ring brass armillary corridor & Temperature Orrery + 星冕观测者

signal sanctuary_entered(sanctuary_id: String)
signal sanctuary_exited(sanctuary_id: String)

const CELL_ORIGINS: Dictionary = {
	"dawn-cavern": Vector3(0.0, -420.0, 0.0),
	"waterfall-grotto": Vector3(0.0, -620.0, 0.0),
	"mirror-illusion": Vector3(0.0, -820.0, 0.0),
	"tide-echo-ruins": Vector3(0.0, -1020.0, 0.0),
	"amber-greenhouse": Vector3(0.0, -1220.0, 0.0),
	"starlight-observatory": Vector3(0.0, -1420.0, 0.0),
}

const DEFAULT_RETURN_POS: Dictionary = {
	"dawn-cavern": Vector3(-48.0, 7.6, -53.0),
	"waterfall-grotto": Vector3(585.0, 10.0, 104.0),
	"mirror-illusion": Vector3(475.0, 1.8, -84.0),
	"tide-echo-ruins": Vector3(-504.0, 12.6, -514.0),
	"amber-greenhouse": Vector3(24.0, 9.2, 56.0),
	"starlight-observatory": Vector3(-486.0, 14.0, -467.0),
}

const _GreenhouseScript := preload("res://world/SanctuaryGreenhouse.gd")
const _ObservatoryScript := preload("res://world/SanctuaryObservatory.gd")

var _world_streamer: WorldStreamer = null
var _dawn_cavern: SanctuaryCavern = null
var _tidal_temple: SanctuaryTidalTemple = null
var _greenhouse: _GreenhouseScript = null
var _observatory: _ObservatoryScript = null
var _cells: Dictionary = {}
var _active_id: String = ""
var _active_player: Node3D = null
var _return_world_pos: Vector3 = Vector3(-48.0, 7.6, -53.0)
var _mirror_water_mat: Material = null
var _time: float = 0.0

var _conv_pads: Array[MeshInstance3D] = []
var _conv_pad_mats: Array[StandardMaterial3D] = []
var _conv_label: Label3D = null
var _conv_mode_idx: int = 1

var _attn_beams: Array[MeshInstance3D] = []
var _attn_beam_mats: Array[StandardMaterial3D] = []
var _attn_label: Label3D = null
var _attn_mode_idx: int = 1

var _lora_rings: Array[MeshInstance3D] = []
var _lora_label: Label3D = null
var _lora_mode_idx: int = 1
var _lora_spin_speed: float = 1.6

var _victory_portals: Dictionary = {}
var _animated_rings: Array[MeshInstance3D] = []


class SanctuaryInteractable extends Node3D:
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


func _find_scene_node(node_name: String) -> Node:
	var tree := Engine.get_main_loop() as SceneTree
	if tree == null:
		return null
	if tree.current_scene != null:
		var found: Node = tree.current_scene.find_child(node_name, true, false)
		if found != null:
			return found
	return tree.root.find_child(node_name, true, false) if tree.root != null else null


func _ready() -> void:
	add_to_group("sanctuary_manager")
	var ws: Node = _ws()
	if ws != null and not ws.is_connected("battle_finished", _on_battle_finished):
		ws.connect("battle_finished", _on_battle_finished)


func _exit_tree() -> void:
	var ws: Node = _ws()
	if ws != null and is_instance_valid(ws) and ws.is_connected("battle_finished", _on_battle_finished):
		ws.disconnect("battle_finished", _on_battle_finished)
	_cells.clear()
	_victory_portals.clear()
	_animated_rings.clear()
	_conv_pads.clear()
	_conv_pad_mats.clear()
	_attn_beams.clear()
	_attn_beam_mats.clear()
	_lora_rings.clear()
	_active_player = null


func set_world_streamer(streamer: WorldStreamer) -> void:
	_world_streamer = streamer


func register_dawn_cavern(cavern: SanctuaryCavern) -> void:
	_dawn_cavern = cavern
	_cells["dawn-cavern"] = cavern


func list_sanctuary_ids() -> Array[String]:
	return [
		"dawn-cavern",
		"waterfall-grotto",
		"mirror-illusion",
		"tide-echo-ruins",
		"amber-greenhouse",
		"starlight-observatory",
	]


func get_active_sanctuary_id() -> String:
	return _active_id


func get_sanctuary_spawn(sanctuary_id: String) -> Vector3:
	if sanctuary_id == "tide-echo-ruins":
		if _tidal_temple != null and is_instance_valid(_tidal_temple):
			return _tidal_temple.get_spawn_world_position()
		return CELL_ORIGINS["tide-echo-ruins"] + Vector3(0.0, 0.45, 5.2)
	if sanctuary_id == "amber-greenhouse":
		if _greenhouse != null and is_instance_valid(_greenhouse):
			return _greenhouse.get_spawn_world_position()
		return CELL_ORIGINS["amber-greenhouse"] + Vector3(0.0, 0.45, 3.2)
	if sanctuary_id == "starlight-observatory":
		if _observatory != null and is_instance_valid(_observatory):
			return _observatory.get_spawn_world_position()
		return CELL_ORIGINS["starlight-observatory"] + Vector3(0.0, 0.45, 3.8)
	var origin: Vector3 = CELL_ORIGINS.get(sanctuary_id, CELL_ORIGINS["dawn-cavern"])
	return origin + Vector3(0.0, 0.45, 2.0)


func get_sanctuary_cell(sanctuary_id: String) -> Node3D:
	return ensure_cell_built(sanctuary_id)


func ensure_cell_built(sanctuary_id: String) -> Node3D:
	if not CELL_ORIGINS.has(sanctuary_id):
		return null
	if sanctuary_id == "dawn-cavern":
		if _dawn_cavern == null or not is_instance_valid(_dawn_cavern):
			_dawn_cavern = SanctuaryCavern.new()
			_dawn_cavern.name = "DawnCavernCell"
			add_child(_dawn_cavern)
		_cells["dawn-cavern"] = _dawn_cavern
		return _dawn_cavern

	var existing: Node3D = _cells.get(sanctuary_id, null)
	if existing != null and is_instance_valid(existing):
		return existing

	var cell: Node3D = null
	match sanctuary_id:
		"waterfall-grotto":
			cell = _build_waterfall_grotto_cell()
		"mirror-illusion":
			cell = _build_mirror_illusion_cell()
		"tide-echo-ruins":
			var temple := SanctuaryTidalTemple.new()
			temple.name = "TidalTempleCell"
			temple.exit_requested.connect(exit_active_sanctuary)
			_tidal_temple = temple
			cell = temple
		"amber-greenhouse":
			var gh: _GreenhouseScript = _GreenhouseScript.new()
			gh.name = "AmberGreenhouseCell"
			gh.exit_requested.connect(exit_active_sanctuary)
			gh.build_greenhouse()
			_greenhouse = gh
			cell = gh
		"starlight-observatory":
			var obs: _ObservatoryScript = _ObservatoryScript.new()
			obs.name = "StarlightObservatoryCell"
			obs.exit_requested.connect(exit_active_sanctuary)
			obs.build_observatory()
			_observatory = obs
			cell = obs

	if cell != null:
		cell.visible = false
		cell.process_mode = Node.PROCESS_MODE_DISABLED
		add_child(cell)
		if sanctuary_id == "tide-echo-ruins" and _tidal_temple != null:
			_tidal_temple.set_active(false)
			var vp_node: Node3D = _tidal_temple.get_victory_portal()
			if vp_node != null:
				_victory_portals["tide-echo-ruins"] = vp_node
		elif sanctuary_id == "amber-greenhouse" and _greenhouse != null:
			_greenhouse.set_active(false)
			var vp_gh: Node3D = _greenhouse.get_victory_portal()
			if vp_gh != null:
				_victory_portals["amber-greenhouse"] = vp_gh
		elif sanctuary_id == "starlight-observatory" and _observatory != null:
			_observatory.set_active(false)
			var vp_obs: Node3D = _observatory.get_victory_portal()
			if vp_obs != null:
				_victory_portals["starlight-observatory"] = vp_obs
		_cells[sanctuary_id] = cell
		_restore_victory_portal_if_cleared(sanctuary_id)
	return cell


func _restore_victory_portal_if_cleared(sanctuary_id: String) -> void:
	var ws: Node = _ws()
	if ws == null or not (ws.get("cleared_sanctuaries") is Dictionary):
		return
	if int((ws.get("cleared_sanctuaries") as Dictionary).get(sanctuary_id, 0)) <= 0:
		return
	if sanctuary_id == "tide-echo-ruins" and _tidal_temple != null and is_instance_valid(_tidal_temple):
		_tidal_temple.activate_victory_portal()
	elif sanctuary_id == "amber-greenhouse" and _greenhouse != null and is_instance_valid(_greenhouse):
		_greenhouse.activate_victory_portal()
	elif sanctuary_id == "starlight-observatory" and _observatory != null and is_instance_valid(_observatory):
		_observatory.activate_victory_portal()
	else:
		var vp: Node3D = _victory_portals.get(sanctuary_id, null)
		if vp != null and is_instance_valid(vp):
			vp.visible = true
			if vp is SanctuaryInteractable:
				(vp as SanctuaryInteractable).active_flag = true


func _release_sanctuary_cell(sanc_id: String) -> void:
	## Releases GPU mesh/MultiMesh/skeleton/texture VRAM for inactive non-dawn-cavern sanctuaries
	## so cumulative sanctuary visits never bloat overworld Medium VRAM (> 300 MB budget!).
	if sanc_id == "" or sanc_id == "dawn-cavern":
		return
	var cell: Node3D = _cells.get(sanc_id, null)
	var rig := _find_scene_node("PlanarReflectionRig") as PlanarReflectionRig
	if rig:
		if sanc_id == "mirror-illusion":
			rig.unbind_water_material(_mirror_water_mat)
		elif sanc_id == "tide-echo-ruins" and is_instance_valid(_tidal_temple):
			rig.unbind_water_material(_tidal_temple.get_water_material())
	_cells.erase(sanc_id)
	_victory_portals.erase(sanc_id)
	match sanc_id:
		"waterfall-grotto":
			_conv_pads.clear()
			_conv_pad_mats.clear()
			_conv_label = null
		"mirror-illusion":
			_mirror_water_mat = null
			_attn_beams.clear()
			_attn_beam_mats.clear()
			_attn_label = null
		"tide-echo-ruins":
			_tidal_temple = null
			_lora_rings.clear()
			_lora_label = null
		"amber-greenhouse":
			_greenhouse = null
		"starlight-observatory":
			_observatory = null
	if cell != null and is_instance_valid(cell):
		var kept_rings: Array[MeshInstance3D] = []
		for r in _animated_rings:
			if is_instance_valid(r) and not cell.is_ancestor_of(r):
				kept_rings.append(r)
		_animated_rings = kept_rings
		_set_cell_active(cell, false)
		cell.queue_free()


func _release_dawn_cavern_geometry() -> void:
	## Drops the 萤晶洞窟 cell's GPU meshes once the player has left it. The cell node
	## itself is owned by `Main` and is never freed — `SanctuaryCavern.release_geometry()`
	## only frees its children and resets `_built`, so the next `enter_sanctuary()`
	## transparently rebuilds it via `build_cavern()`.
	if _dawn_cavern == null or not is_instance_valid(_dawn_cavern):
		return
	if _dawn_cavern.has_method("release_geometry"):
		_dawn_cavern.call("release_geometry")


func _set_cell_active(cnode: Node3D, enable: bool) -> void:
	if cnode == null or not is_instance_valid(cnode):
		return
	if cnode.has_method("set_active"):
		cnode.call("set_active", enable)
	else:
		cnode.visible = enable
		cnode.process_mode = Node.PROCESS_MODE_INHERIT if enable else Node.PROCESS_MODE_DISABLED


func enter_sanctuary(sanctuary_id: String, player: Node3D, return_pos: Vector3) -> bool:
	var target_id: String = sanctuary_id if CELL_ORIGINS.has(sanctuary_id) else "dawn-cavern"

	# Release all other inactive cells BEFORE building the next cell so peak VRAM stays minimal!
	var other_ids: Array = _cells.keys()
	for cid_v in other_ids:
		var cid: String = str(cid_v)
		if cid == target_id:
			continue
		if cid == "dawn-cavern":
			_set_cell_active(_cells.get(cid, null) as Node3D, false)
			_release_dawn_cavern_geometry()
		else:
			_release_sanctuary_cell(cid)

	var cell: Node3D = ensure_cell_built(target_id)
	if cell == null:
		return false

	_active_id = target_id
	_active_player = player
	if return_pos != Vector3.ZERO:
		_return_world_pos = return_pos
	else:
		var def_rp: Vector3 = DEFAULT_RETURN_POS.get(target_id, Vector3(-48.0, 7.6, -53.0))
		if target_id == "amber-greenhouse" or target_id == "starlight-observatory":
			def_rp.y = WorldHeightfield.sample_height(def_rp.x, def_rp.z) + 0.55
		_return_world_pos = def_rp

	if _world_streamer != null:
		_world_streamer.set_overworld_visible(false)

	# Configure PlanarReflectionRig water level for open-air Mirror Illusion & Tidal Temple reflections!
	var rig: Node = _find_scene_node("PlanarReflectionRig")
	if rig != null:
		if target_id == "mirror-illusion":
			if rig.has_method("set_water_level_override"):
				rig.call("set_water_level_override", CELL_ORIGINS["mirror-illusion"].y - 0.35, true)
			if _mirror_water_mat != null and rig.has_method("bind_water_material"):
				rig.call("bind_water_material", _mirror_water_mat)
		elif target_id == "tide-echo-ruins" and _tidal_temple != null:
			if rig.has_method("set_water_level_override"):
				rig.call("set_water_level_override", _tidal_temple.get_water_world_y())
			var tw_mat: Material = _tidal_temple.get_water_material()
			if tw_mat != null and rig.has_method("bind_water_material"):
				rig.call("bind_water_material", tw_mat)
		elif rig.has_method("clear_water_level_override"):
			rig.call("clear_water_level_override")

	if target_id == "dawn-cavern" and _dawn_cavern != null:
		_dawn_cavern.enter_sanctuary(player, _return_world_pos)
	else:
		_set_cell_active(cell, true)
		var atmo: Node = _find_scene_node("PainterlyAtmosphere")
		if atmo != null:
			if (target_id == "mirror-illusion" or target_id == "starlight-observatory") and atmo.has_method("apply_mirror_sanctuary_atmosphere"):
				atmo.call("apply_mirror_sanctuary_atmosphere")
			elif target_id == "tide-echo-ruins":
				if atmo.has_method("apply_tidal_temple_atmosphere"):
					atmo.call("apply_tidal_temple_atmosphere")
				elif atmo.has_method("apply_preset"):
					atmo.call("apply_preset", "sunset", 17.85)
			elif target_id == "amber-greenhouse":
				if atmo.has_method("apply_preset"):
					atmo.call("apply_preset", "golden", 15.2)
			elif atmo.has_method("apply_cavern_atmosphere"):
				var accent_by_sanc: Dictionary = {
					"waterfall-grotto": Color(0.24, 0.90, 0.94),
					"mirror-illusion": Color(0.76, 0.54, 1.0),
					"tide-echo-ruins": Color(1.0, 0.78, 0.30),
					"amber-greenhouse": Color(0.96, 0.72, 0.24),
					"starlight-observatory": Color(0.51, 0.55, 0.97),
				}
				atmo.call("apply_cavern_atmosphere", accent_by_sanc.get(target_id, Color(0.28, 0.94, 0.94)), 0.95)
		var ws: Node = _ws()
		if ws != null:
			ws.set("in_sanctuary_id", target_id)
			ws.emit_signal("toast_requested", _entry_toast_for(target_id))
		var spawn: Vector3 = get_sanctuary_spawn(target_id)
		if player != null:
			if player.has_method("teleport_to"):
				player.call("teleport_to", spawn)
			else:
				player.global_position = spawn

	sanctuary_entered.emit(target_id)
	return true


func exit_active_sanctuary(player: Node3D = null) -> void:
	if _active_id == "":
		return
	var prev_id: String = _active_id
	_active_id = ""

	var rig: Node = _find_scene_node("PlanarReflectionRig")
	if rig != null and rig.has_method("clear_water_level_override"):
		rig.call("clear_water_level_override")

	if _world_streamer != null:
		_world_streamer.set_overworld_visible(true)

	if prev_id == "dawn-cavern" and _dawn_cavern != null:
		_dawn_cavern.exit_sanctuary(player if player != null else _active_player)
		_release_dawn_cavern_geometry()
	else:
		_release_sanctuary_cell(prev_id)
		var atmo: Node = _find_scene_node("PainterlyAtmosphere")
		if atmo != null and atmo.has_method("restore_outdoor_atmosphere"):
			atmo.call("restore_outdoor_atmosphere")
		var ws: Node = _ws()
		if ws != null:
			ws.set("in_sanctuary_id", "")
			ws.emit_signal("sanctuary_exited")
			ws.emit_signal("toast_requested", "已离开秘境，返回晴岚原野。")
		var target: Node3D = player if player != null else _active_player
		if target != null:
			if target.has_method("teleport_to"):
				target.call("teleport_to", _return_world_pos)
			else:
				target.global_position = _return_world_pos

	sanctuary_exited.emit(prev_id)


func trigger_assist_break(origin: Vector3, radius: float = 12.0) -> bool:
	if _active_id == "dawn-cavern" and _dawn_cavern != null:
		return _dawn_cavern.trigger_assist_break(origin, radius)
	if _active_id == "amber-greenhouse" and _greenhouse != null:
		return _greenhouse.trigger_assist_break(origin, radius)
	return false


func _entry_toast_for(sanc_id: String) -> String:
	match sanc_id:
		"waterfall-grotto":
			return "已进入「飞瀑花庭秘境」— 调谐 3×3 青玉卷积砖阵，挑战日轮门下的铃潮飞鳐！"
		"mirror-illusion":
			return "已进入「月镜水廊秘境」— 漫步星河月夜长堤，观察 Q/K/V 折光弧，直面月镜灵狐！"
		"tide-echo-ruins":
			return "已进入「潮汐圣殿秘境」— 调谐 LoRA 低秩星环，迎战终焉守护者曜冠狮鹫！"
		"amber-greenhouse":
			return "已进入「晴岚花房秘境」— 击碎琥珀藤晶障，调谐数据增广温床，迎战琥珀花冠兽！"
		"starlight-observatory":
			return "已进入「星穹天象台秘境」— 乘星风穿过三环星廊，调谐温度采样星仪，直面星冕观测者！"
		_:
			return "已进入秘境。"


# ==============================================================================
# Shared Phase 3 Sanctuary Materials & Helpers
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
	var mat: Material = _call_factory_mat("create_solid_material", [tint, 0.14, is_rock, 0.62])
	if mat != null:
		return mat
	var fallback := StandardMaterial3D.new()
	fallback.albedo_color = tint
	fallback.roughness = 0.80 if is_rock else 0.45
	return fallback


func _make_flagstone_mat(tint: Color, moss: float = 0.04, scale_uv: float = 0.24) -> Material:
	var cs: Material = _call_factory_mat("create_cut_stone_material", [tint, "flags", -9999.0])
	if cs != null:
		return cs
	var mat: Material = _call_factory_mat("create_cobble_material", [tint, moss, scale_uv])
	return mat if mat != null else _make_solid_mat(tint, true)


func _make_cut_stone_mat(tint: Color, surface: String = "wall", waterline: float = -9999.0) -> Material:
	var cs: Material = _call_factory_mat("create_cut_stone_material", [tint, surface, waterline])
	return cs if cs != null else _make_flagstone_mat(tint, 0.04, 0.24)


func _make_gorge_rock_mat(tint: Color, layered: bool = true) -> Material:
	var gr: Material = _call_factory_mat("create_gorge_rock_material", [tint, layered])
	return gr if gr != null else _make_solid_mat(tint, true)


func _make_joinery_mat(tint: Color, kind: String = "bronze") -> Material:
	var j: Material = _call_factory_mat("create_joinery_material", [tint, kind])
	return j if j != null else _make_solid_mat(tint, false)


func _make_harbor_water_mat(is_mirror_pool: bool = false) -> Material:
	var hw: Material = _call_factory_mat("create_harbor_water_material", [is_mirror_pool])
	if hw != null:
		return hw
	return _call_factory_mat("create_water_material", [true])


func _make_waterfall_mat() -> Material:
	var cmat: Material = _call_factory_mat("create_cascade_material", [])
	if cmat != null:
		return cmat
	var mat: Material = _call_factory_mat("create_waterfall_material", [])
	return mat if mat != null else _make_glow_mat(Color(0.32, 0.86, 0.96), 0.7, 0.78)


func _make_flame_mat() -> Material:
	var bmat: Material = _call_factory_mat("create_brazier_flame_material", [])
	if bmat != null:
		return bmat
	var mat: Material = _call_factory_mat("create_flame_material", [])
	return mat if mat != null else _make_glow_mat(Color(1.0, 0.68, 0.20), 2.8, 1.0)


func _make_bridge_trim_mat(col: Color) -> Material:
	var mat: Material = _call_factory_mat("create_bridge_trim_material", [col])
	return mat if mat != null else _make_glow_mat(col, 2.0, 1.0)


func _make_godray_mat(tint: Color) -> Material:
	var mat: Material = _call_factory_mat("create_godray_material", [tint])
	if mat != null:
		return mat
	var fb := StandardMaterial3D.new()
	fb.albedo_color = tint
	fb.emission_enabled = true
	fb.emission = Color(tint.r, tint.g, tint.b)
	fb.emission_energy_multiplier = 1.0
	fb.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	fb.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	fb.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	fb.cull_mode = BaseMaterial3D.CULL_DISABLED
	fb.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
	return fb


func _make_glow_mat(col: Color, energy: float = 2.6, alpha: float = 1.0) -> StandardMaterial3D:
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


func _spawn_glb_node(res_path: String) -> Node3D:
	if ResourceLoader.exists(res_path):
		var res: Resource = load(res_path)
		if res is PackedScene:
			var inst: Node = (res as PackedScene).instantiate()
			if inst is Node3D:
				return inst as Node3D
	return null


func _add_omni(parent: Node3D, pos: Vector3, col: Color, energy: float, rng: float) -> void:
	var l := OmniLight3D.new()
	l.position = pos
	l.light_color = col
	l.light_energy = energy
	l.omni_range = rng
	l.omni_attenuation = 0.90
	l.shadow_enabled = false
	parent.add_child(l)


func _spawn_sanctuary_return_portal(parent: Node3D, pos: Vector3, title: String, col: Color, initially_active: bool) -> Node3D:
	var portal := SanctuaryInteractable.new()
	portal.name = "ReturnPortal_" + title
	portal.position = pos
	portal.interact_radius = 4.6
	portal.active_flag = initially_active
	portal.prompt_dict = {
		"id": "sanc-return-" + parent.name,
		"title": title,
		"subtitle": "离开秘境，返回晴岚原野",
		"action": "返回原野",
		"key": "F",
		"type": "sanctuary_exit",
		"accent": col.to_html(false),
	}
	portal.on_interact_cb = func(actor: Node3D) -> void:
		exit_active_sanctuary(actor)
	parent.add_child(portal)

	var ring := MeshInstance3D.new()
	var torus := TorusMesh.new()
	torus.inner_radius = 1.55
	torus.outer_radius = 1.78
	torus.rings = 24
	torus.ring_segments = 8
	ring.mesh = torus
	ring.material_override = _make_glow_mat(col, 2.8)
	ring.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	ring.position = Vector3(0.0, 2.0, 0.0)
	ring.rotation_degrees = Vector3(90.0, 0.0, 0.0)
	portal.add_child(ring)
	_animated_rings.append(ring)

	var veil := MeshInstance3D.new()
	var disk := CylinderMesh.new()
	disk.top_radius = 1.50
	disk.bottom_radius = 1.50
	disk.height = 0.08
	veil.mesh = disk
	veil.material_override = _make_glow_mat(col, 1.6, 0.36)
	veil.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	veil.position = Vector3(0.0, 2.0, 0.0)
	veil.rotation_degrees = Vector3(90.0, 0.0, 0.0)
	portal.add_child(veil)

	var lbl := Label3D.new()
	lbl.text = "%s\n[按 F 返回]" % title
	lbl.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	lbl.font_size = 36
	lbl.pixel_size = 0.0085
	lbl.outline_size = 8
	lbl.position = Vector3(0.0, 4.1, 0.0)
	portal.add_child(lbl)
	return portal


func _load_boss_data(sanc_id: String) -> Dictionary:
	var gd: Node = _gd()
	if gd != null:
		var s_def: Dictionary = gd.call("get_sanctuary", sanc_id) as Dictionary
		if s_def.has("eliteEnemy") and s_def["eliteEnemy"] is Dictionary:
			return s_def["eliteEnemy"] as Dictionary
	return {}


func _create_grotto_mist_dome_mesh(radius: float, height: float) -> ArrayMesh:
	## Hemispherical misty cavern-teal atmosphere shell enclosing Waterfall Grotto (matches grotto-bank-1080p.png).
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	const RINGS: int = 8
	const SEGS: int = 18
	var pts: Array[Vector3] = []
	var cols: Array[Color] = []
	pts.resize((RINGS + 1) * (SEGS + 1))
	cols.resize((RINGS + 1) * (SEGS + 1))
	for r in range(RINGS + 1):
		var v: float = float(r) / float(RINGS)  # 0 at lower skirt -> 1 at misty skylight zenith
		var elev: float = lerpf(-0.12, PI * 0.495, v)
		var ring_r: float = cos(elev) * radius
		var y: float = sin(elev) * height
		# Rich misty cavern-teal horizon fading into luminous aqua-jade waterfall mist above
		var col: Color
		if v < 0.45:
			col = Color(0.06, 0.21, 0.25).lerp(Color(0.16, 0.44, 0.48), v / 0.45)
		else:
			col = Color(0.16, 0.44, 0.48).lerp(Color(0.36, 0.68, 0.70), (v - 0.45) / 0.55)
		for s in range(SEGS + 1):
			var u: float = float(s) / float(SEGS)
			var ang: float = u * TAU
			var idx: int = r * (SEGS + 1) + s
			pts[idx] = Vector3(cos(ang) * ring_r, y, sin(ang) * ring_r)
			# Subtle horizontal atmospheric mist variation so vault never looks flat
			var mist_var: float = 1.0 + sin(ang * 3.0 + v * 4.0) * 0.06
			cols[idx] = Color(clampf(col.r * mist_var, 0.0, 1.0), clampf(col.g * mist_var, 0.0, 1.0), clampf(col.b * mist_var, 0.0, 1.0))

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


# ==============================================================================
# Sanctuary #2: 飞瀑花庭 (waterfall-grotto, y = -620)
# Matching grotto-bank-1080p.png: Recessed 3x3 Jade-Slate Convolution Matrix,
# Emerald & Amber Pressure Rings, Raised Sun-Ray Gate Terrace, Multi-Strand
# Curved Silk Waterfalls, Mossy Chiseled Cliffs & White-Gold Wildflowers!
# ==============================================================================

func _build_waterfall_grotto_cell() -> Node3D:
	var cell := Node3D.new()
	cell.name = "WaterfallGrottoCell"
	var grotto_origin: Vector3 = CELL_ORIGINS["waterfall-grotto"]
	var grotto_wl: float = grotto_origin.y - 0.55
	cell.position = grotto_origin

	# 1:1 PainterlyPavingRestorer irregular hand-chiseled jade-slate flagstones with mossy crevices & mist sheen!
	var court_stone: ShaderMaterial = PainterlyPavingRestorer.create_paving_material(
		PainterlyPavingRestorer.MODE_TOWN_FLAGSTONE, Color.WHITE, 0.42, 0.14
	)
	court_stone.set_shader_parameter("stone_tint", Color.html("#7aa29d"))
	court_stone.set_shader_parameter("mortar_tint", Color.html("#243b3d"))
	court_stone.set_shader_parameter("edge_softness", 0.0)
	court_stone.set_shader_parameter("pattern_scale", 0.92)
	court_stone.set_shader_parameter("sheen_strength", 0.34)
	court_stone.set_shader_parameter("waterline", grotto_wl)

	var terrace_stone: ShaderMaterial = PainterlyPavingRestorer.create_paving_material(
		PainterlyPavingRestorer.MODE_TOWN_FLAGSTONE, Color.WHITE, 0.34, 0.18
	)
	terrace_stone.set_shader_parameter("stone_tint", Color.html("#8db0a9"))
	terrace_stone.set_shader_parameter("mortar_tint", Color.html("#274042"))
	terrace_stone.set_shader_parameter("edge_softness", 0.0)
	terrace_stone.set_shader_parameter("pattern_scale", 0.96)
	terrace_stone.set_shader_parameter("wetness", 0.48)
	terrace_stone.set_shader_parameter("sheen_strength", 0.64)
	terrace_stone.set_shader_parameter("waterline", grotto_wl)

	var moss_cliff: Material = _make_gorge_rock_mat(Color.html("#34555c"), true)
	var terrace_ashlar: Material = _make_cut_stone_mat(Color.html("#729692"), "wall", grotto_wl)
	var terrace_coping: Material = _make_cut_stone_mat(Color.html("#97b7b0"), "flags", grotto_wl)
	var bronze_ring_mat: Material = _make_joinery_mat(Color.html("#b68e56"), "bronze")
	var trim_gold: Material = _make_bridge_trim_mat(Color(0.95, 0.78, 0.32))
	var emerald_ring_mat: StandardMaterial3D = _make_glow_mat(Color(0.16, 0.86, 0.62), 0.92)
	emerald_ring_mat.albedo_color = Color(0.12, 0.62, 0.44)
	emerald_ring_mat.roughness = 0.24
	var amber_ring_mat: StandardMaterial3D = _make_glow_mat(Color(0.96, 0.74, 0.22), 0.92)
	amber_ring_mat.albedo_color = Color(0.68, 0.50, 0.14)
	amber_ring_mat.roughness = 0.24
	var flame_mat: Material = _make_flame_mat()
	var pool_glow: Material = _make_harbor_water_mat(false)
	if pool_glow == null:
		var pg := _make_glow_mat(Color(0.10, 0.56, 0.68), 0.55, 0.86)
		pg.metallic = 0.50
		pg.roughness = 0.05
		pool_glow = pg

	var m := MeshBatcher.StaticMeshMerger.new()
	var c := MeshBatcher.StaticColliderBatch.new("WaterfallColliders")

	# 1. Main Foreground Flagstone Convolution Courtyard (z = +9..-20, x = -18..+18)
	m.add_box(Vector3(0.0, -0.35, -5.5), Vector3(36.0, 0.70, 29.0), court_stone, Vector3.ZERO, false)
	c.add_box(Vector3(0.0, -0.35, -5.5), Vector3(36.0, 0.70, 29.0))
	# Recessed dark slate bed & sculpted dressed jade-stone curb + flush inlaid bronze trim framing 3x3 Matrix at (-2.2, 0, -10.5)
	m.add_box(Vector3(-2.2, -0.02, -10.5), Vector3(7.6, 0.06, 7.6), moss_cliff, Vector3.ZERO, false)
	for side in [-1.0, 1.0]:
		m.add_box(Vector3(-2.2, 0.030, -10.5 + side * 3.92), Vector3(8.16, 0.08, 0.34), terrace_coping, Vector3.ZERO, false)
		m.add_box(Vector3(-2.2 + side * 3.92, 0.030, -10.5), Vector3(0.34, 0.08, 7.54), terrace_coping, Vector3.ZERO, false)
		# Flush inlaid outer bronze frame hugging the 3x3 matrix curb (y=+0.014, 100% grounded & 3m clear of stairs!)
		m.add_box(Vector3(-2.2, 0.014, -10.5 + side * 4.22), Vector3(8.62, 0.04, 0.14), bronze_ring_mat, Vector3.ZERO, false)
		m.add_box(Vector3(-2.2 + side * 4.22, 0.014, -10.5), Vector3(0.14, 0.04, 8.32), bronze_ring_mat, Vector3.ZERO, false)
	# Golden inlay lines running across courtyard toward Boss Terrace
	m.add_box(Vector3(0.0, 0.02, -17.5), Vector3(32.0, 0.03, 0.18), trim_gold, Vector3.ZERO, false)
	m.add_box(Vector3(0.0, 0.02, -18.2), Vector3(32.0, 0.03, 0.14), trim_gold, Vector3.ZERO, false)

	# 2. Raised Stone Guardian Terrace (y = +1.2, z = -20..-36): dressed ashlar retaining wall + beveled cornice + stepped stairs!
	# Retaining fascia uses dressed ashlar masonry (ZERO stretched-Voronoi vertical seams!) + horizontal top flagstone slab
	m.add_box(Vector3(0.0, 0.48, -28.0), Vector3(32.0, 1.12, 16.0), terrace_ashlar, Vector3.ZERO, false)
	m.add_box(Vector3(0.0, 1.12, -28.0), Vector3(32.2, 0.18, 16.2), terrace_stone, Vector3.ZERO, false)
	# Projecting beveled capstone coping lip along front terrace fascia (z = -19.92) + carved stone buttress pilasters
	m.add_box(Vector3(0.0, 1.16, -19.92), Vector3(32.5, 0.16, 0.42), terrace_coping, Vector3.ZERO, false)
	m.add_box(Vector3(0.0, 1.04, -19.96), Vector3(32.3, 0.08, 0.28), bronze_ring_mat, Vector3.ZERO, false)
	for pil_x in [-14.2, -9.8, -5.4, 5.4, 9.8, 14.2]:
		m.add_box(Vector3(pil_x, 0.56, -19.92), Vector3(0.82, 1.24, 0.56), terrace_ashlar, Vector3.ZERO, false)
		m.add_box(Vector3(pil_x, 1.22, -19.90), Vector3(0.96, 0.14, 0.68), terrace_coping, Vector3.ZERO, false)
	c.add_box(Vector3(0.0, 0.55, -28.0), Vector3(32.0, 1.30, 16.0))
	# Sculpted 5-step dressed stone staircase + flanking cheek balustrades (with smooth sloped Jolt ramp collider!)
	for st_i in range(5):
		var st_frac: float = float(st_i + 1) / 5.0
		var st_h: float = st_frac * 1.20
		var st_z: float = lerpf(-17.7, -19.9, float(st_i) / 4.0)
		m.add_box(Vector3(0.0, st_h * 0.5 - 0.04, st_z), Vector3(8.2, st_h, 0.62), terrace_ashlar, Vector3.ZERO, false)
		m.add_box(Vector3(0.0, st_h - 0.01, st_z), Vector3(8.32, 0.09, 0.66), terrace_coping, Vector3.ZERO, false)
	for sx in [-4.32, 4.32]:
		m.add_box(Vector3(sx, 0.68, -18.85), Vector3(0.56, 1.38, 3.15), terrace_ashlar, Vector3.ZERO, false)
		m.add_box(Vector3(sx, 1.40, -18.85), Vector3(0.68, 0.14, 3.28), terrace_coping, Vector3.ZERO, false)
		m.add_box(Vector3(sx, 1.50, -17.38), Vector3(0.46, 0.16, 0.46), bronze_ring_mat, Vector3.ZERO, false)
	c.add_box(Vector3(0.0, 0.45, -19.0), Vector3(8.4, 0.40, 3.8), Vector3(18.0, 0.0, 0.0))

	# Turquoise Waterfall Plunge Lagoon behind & beside the courtyard (z = -20..-44)
	m.add_box(Vector3(0.0, -1.6, -34.0), Vector3(48.0, 0.5, 28.0), moss_cliff, Vector3.ZERO, false)
	m.add_box(Vector3(0.0, -0.55, -34.0), Vector3(46.0, 0.10, 26.0), pool_glow, Vector3.ZERO, false)

	# Two Raised Circular Mossy Sage-Stone Pressure-Pad Pedestals with Patinated Bronze Bezels (brightened sage stone!)
	var pad_moss_stone: Material = _make_gorge_rock_mat(Color.html("#688e7e"), false)
	var pad_left := Vector3(-5.8, 0.0, -4.1)
	var pad_right := Vector3(5.8, 0.0, -5.6)
	m.add_cylinder(pad_left + Vector3(0.0, 0.14, 0.0), 2.12, 2.56, 0.30, pad_moss_stone, 28, Vector3.ZERO, false)
	m.add_cylinder(pad_right + Vector3(0.0, 0.14, 0.0), 2.12, 2.56, 0.30, pad_moss_stone, 28, Vector3.ZERO, false)
	m.add_cylinder(pad_left + Vector3(0.0, 0.28, 0.0), 1.98, 2.10, 0.08, bronze_ring_mat, 28, Vector3.ZERO, false)
	m.add_cylinder(pad_right + Vector3(0.0, 0.28, 0.0), 1.98, 2.10, 0.08, bronze_ring_mat, 28, Vector3.ZERO, false)
	# Dressed stone cap inset & carved inner bronze medallion so pressure pads never look flat
	m.add_cylinder(pad_left + Vector3(0.0, 0.31, 0.0), 1.72, 1.76, 0.05, terrace_coping, 24, Vector3.ZERO, false)
	m.add_cylinder(pad_right + Vector3(0.0, 0.31, 0.0), 1.72, 1.76, 0.05, terrace_coping, 24, Vector3.ZERO, false)
	m.add_cylinder(pad_left + Vector3(0.0, 0.34, 0.0), 0.56, 0.62, 0.04, bronze_ring_mat, 16, Vector3.ZERO, false)
	m.add_cylinder(pad_right + Vector3(0.0, 0.34, 0.0), 0.56, 0.62, 0.04, bronze_ring_mat, 16, Vector3.ZERO, false)

	# Solid perimeter boundary colliders so player stays safely inside the grotto
	c.add_box(Vector3(-18.5, 6.0, -16.0), Vector3(1.5, 14.0, 56.0))
	c.add_box(Vector3(18.5, 6.0, -16.0), Vector3(1.5, 14.0, 56.0))
	c.add_box(Vector3(0.0, 6.0, 9.5), Vector3(38.0, 14.0, 1.5))
	c.add_box(Vector3(0.0, 6.0, -37.0), Vector3(38.0, 14.0, 1.5))

	m.commit_to(cell, "WaterfallGrottoCourt")
	c.attach_to(cell)

	# 1:1 Sculpted Beveled Jade-Slate Garden Stepping Path framing the right botanical verge (1 DC, clear of 3x3 matrix & pads!)
	var grotto_step_path: MeshInstance3D = PainterlyPavingRestorer.build_stepping_stone_path(
		PackedVector3Array([
			Vector3(8.9, 0.01, 2.2),
			Vector3(9.7, 0.01, -4.6),
			Vector3(9.5, 0.01, -12.0),
			Vector3(7.1, 0.01, -17.4),
		]),
		2.05,
		PainterlyPavingRestorer.MODE_TOWN_FLAGSTONE
	)
	grotto_step_path.name = "GrottoGardenSteppingPath"
	if grotto_step_path.material_override is ShaderMaterial:
		var gsp_mat := grotto_step_path.material_override as ShaderMaterial
		gsp_mat.set_shader_parameter("stone_tint", Color.html("#86ada8"))
		gsp_mat.set_shader_parameter("mortar_tint", Color.html("#22393b"))
		gsp_mat.set_shader_parameter("moss_amount", 0.46)
		gsp_mat.set_shader_parameter("wetness", 0.18)
		gsp_mat.set_shader_parameter("edge_softness", 0.25)
		gsp_mat.set_shader_parameter("waterline", grotto_wl)
	cell.add_child(grotto_step_path)

	# 1:1 `PainterlyMeadowRestorer` Riparian Flora (White Gold-Core Rock Lilies, Emerald Ferns & Plunge-Pool Reeds)
	# replacing legacy `CutStoneGeometry.build_grotto_lilies_mesh` with zero duplication!
	var grotto_riparian: Array[Dictionary] = []
	var grotto_butterfly_anchors := PackedVector3Array()
	var grotto_lily_specs: Array[Array] = [
		[Vector3(10.6, 0.02, -11.4), 0.98], [Vector3(12.1, 0.02, -13.2), 1.12],
		[Vector3(13.4, 0.02, -11.0), 0.92], [Vector3(11.4, 0.02, -15.4), 1.04],
		[Vector3(13.7, 0.02, -16.1), 0.94], [Vector3(9.4, 0.02, -14.8), 0.86],
		[Vector3(11.8, 0.02, -7.2),  0.96], [Vector3(13.0, 0.02, -4.6), 0.90],
		[Vector3(-11.4, 0.02, -8.5), 0.94], [Vector3(-12.6, 0.02, -12.8), 1.06],
		[Vector3(-12.2, 0.02, -15.4), 0.98], [Vector3(-13.8, 0.02, -5.2), 0.92],
		[Vector3(-10.5, 1.22, -22.5), 1.02], [Vector3(-12.4, 1.22, -24.8), 0.96],
		[Vector3(8.4, 1.22, -23.0),  1.08], [Vector3(4.6, 1.22, -24.6), 0.94],
		[Vector3(10.8, 1.22, -24.5), 1.02], [Vector3(6.8, 1.22, -21.2), 0.90],
	]
	for i in range(grotto_lily_specs.size()):
		var lp: Vector3 = grotto_lily_specs[i][0]
		var ls: float = float(grotto_lily_specs[i][1])
		grotto_riparian.append({
			"local_pos": lp,
			"world_pos": grotto_origin + lp,
			"kind": "rock_lily",
			"scale": ls,
			"yaw": float(i) * 1.43,
			"indoor": true,
		})
		if lp.z <= -7.0:
			grotto_butterfly_anchors.append(lp + Vector3(0.0, 0.45, 0.0))

	var grotto_fern_specs: Array[Array] = [
		[Vector3(14.6, 0.02, -3.5),  1.15], [Vector3(15.2, 0.02, -8.2), 1.22],
		[Vector3(14.8, 0.02, -13.0), 1.18], [Vector3(14.4, 0.02, -17.2), 1.26],
		[Vector3(11.8, 0.02, -18.2), 1.08], [Vector3(13.2, 0.02, -1.2), 1.04],
		[Vector3(-14.6, 0.02, -3.0), 1.14], [Vector3(-15.0, 0.02, -7.8), 1.20],
		[Vector3(-14.5, 0.02, -13.5), 1.22], [Vector3(-13.8, 0.02, -17.5), 1.16],
		[Vector3(-11.2, 0.02, -18.0), 1.02], [Vector3(-13.4, 0.02, 1.5), 1.05],
		[Vector3(3.4, 1.22, -25.4),  1.12], [Vector3(7.4, 1.22, -25.8), 1.24],
		[Vector3(11.6, 1.22, -22.0), 1.16], [Vector3(12.8, 1.22, -26.2), 1.28],
		[Vector3(-9.6, 1.22, -25.5), 1.15], [Vector3(-13.2, 1.22, -22.2), 1.20],
		[Vector3(1.8, 1.22, -24.2),  0.96], [Vector3(9.4, 1.22, -20.8), 1.04],
	]
	for i in range(grotto_fern_specs.size()):
		var fp: Vector3 = grotto_fern_specs[i][0]
		var fs: float = float(grotto_fern_specs[i][1])
		grotto_riparian.append({
			"local_pos": fp,
			"world_pos": grotto_origin + fp,
			"kind": "fern",
			"scale": fs,
			"yaw": float(i) * 2.11,
			"indoor": true,
		})

	var grotto_reed_specs: Array[Array] = [
		[Vector3(6.2, -0.45, -24.2), 1.10], [Vector3(8.2, -0.45, -25.2), 1.18],
		[Vector3(10.0, -0.45, -23.8), 1.12], [Vector3(12.4, -0.45, -21.2), 1.06],
		[Vector3(4.0, -0.45, -26.8), 1.04], [Vector3(7.2, -0.45, -27.4), 1.16],
		[Vector3(11.2, -0.45, -27.2), 1.20], [Vector3(14.0, -0.45, -24.8), 1.14],
		[Vector3(-12.6, -0.45, -20.8), 1.08], [Vector3(-14.2, -0.45, -24.2), 1.16],
		[Vector3(-13.4, -0.45, -27.4), 1.14], [Vector3(-10.8, -0.45, -28.0), 1.05],
	]
	for i in range(grotto_reed_specs.size()):
		var rp: Vector3 = grotto_reed_specs[i][0]
		var rs: float = float(grotto_reed_specs[i][1])
		grotto_riparian.append({
			"local_pos": rp,
			"world_pos": grotto_origin + rp,
			"kind": "reed",
			"scale": rs,
			"yaw": float(i) * 1.77,
			"indoor": true,
		})

	var grotto_flora_mmi: MultiMeshInstance3D = PainterlyMeadowRestorer.build_riparian_flora_multimesh(grotto_riparian)
	grotto_flora_mmi.name = "GrottoRiparianFlora"
	cell.add_child(grotto_flora_mmi)

	# 1:1 Mossy Emerald Grass Tufts hugging karst cliff bases & terrace ledges (1 DC!)
	var grotto_grass: Array[Dictionary] = []
	for side in [-1.0, 1.0]:
		for gi in range(28):
			var gz: float = lerpf(2.8, -18.5, float(gi) / 27.0)
			var gx: float = side * (11.2 + fposmod(float(gi) * 1.93, 4.4))
			var gp := Vector3(gx, 0.01, gz)
			grotto_grass.append({
				"local_pos": gp,
				"world_pos": grotto_origin + gp,
				"scale": 0.92 + fposmod(float(gi) * 0.37, 0.42),
				"yaw": float(gi) * 2.4 + side,
			})
	for ti in range(26):
		var tx: float = lerpf(-13.5, 13.5, float(ti) / 25.0)
		if absf(tx + 4.2) < 3.6:
			continue
		var tz: float = -20.8 - fposmod(float(ti) * 1.61, 5.4)
		var tp := Vector3(tx, 1.21, tz)
		grotto_grass.append({
			"local_pos": tp,
			"world_pos": grotto_origin + tp,
			"scale": 0.88 + fposmod(float(ti) * 0.29, 0.38),
			"yaw": float(ti) * 1.85,
		})
	var grotto_grass_mmi: MultiMeshInstance3D = PainterlyMeadowRestorer.build_meadow_grass_multimesh(
		grotto_origin,
		grotto_grass,
		{"biome": "grotto", "max_distance": 62.0, "wind_amp": 0.24, "flutter_amp": 0.045, "frost_response": 0.0},
		"medium"
	)
	grotto_grass_mmi.name = "GrottoMossyGrass"
	cell.add_child(grotto_grass_mmi)

	# 1:1 Sculpted 4-Wing Emerald-Jade & Sakura-Pink/Cream Painted Butterflies over the Grotto Floral Bank (1 DC!)
	var grotto_butterflies: Node3D = PainterlyButterfliesRestorer.create_butterfly_flock(
		Vector3(4.5, 0.45, -14.0), 14, 10.5, grotto_butterfly_anchors, "grotto"
	)
	grotto_butterflies.name = "GrottoPaintedButterflies"
	if grotto_butterflies is PainterlyButterfliesRestorer.ButterflyFlockNode:
		var bf_grotto := grotto_butterflies as PainterlyButterfliesRestorer.ButterflyFlockNode
		var grotto_sp: Array[int] = [5, 3, 1, 5, 3, 2, 1]
		for bi in range(bf_grotto.instances.size()):
			bf_grotto.instances[bi]["species"] = grotto_sp[bi % grotto_sp.size()]
		bf_grotto.set_simulation_time(3.6)
	cell.add_child(grotto_butterflies)

	# Softened Emerald/Amber Circular Pressure Rings + Gentle Ground Glow Halos (floating outer torus replaced by flush square bronze curb!)
	for r_spec in [
		[pad_left + Vector3(0.0, 0.34, 0.0), 1.80, 1.96, emerald_ring_mat],
		[pad_right + Vector3(0.0, 0.34, 0.0), 1.80, 1.96, amber_ring_mat],
	]:
		var rmi := MeshInstance3D.new()
		var t := TorusMesh.new()
		t.inner_radius = float(r_spec[1])
		t.outer_radius = float(r_spec[2])
		t.rings = 32
		t.ring_segments = 8
		rmi.mesh = t
		rmi.material_override = r_spec[3]
		rmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		rmi.position = r_spec[0]
		cell.add_child(rmi)

	# Soft translucent emerald & amber ground glow halos hugging the two pressure-pad rings!
	for halo_sp in [
		[pad_left + Vector3(0.0, 0.36, 0.0), Color(0.16, 0.90, 0.64, 0.16)],
		[pad_right + Vector3(0.0, 0.36, 0.0), Color(0.98, 0.76, 0.22, 0.16)],
	]:
		var hmi := MeshInstance3D.new()
		var hq := QuadMesh.new()
		hq.size = Vector2(5.4, 5.4)
		hmi.mesh = hq
		var hmat := StandardMaterial3D.new()
		hmat.albedo_texture = AmbientLifeVFX._get_radial_texture(false, false)
		hmat.albedo_color = halo_sp[1]
		hmat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		hmat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
		hmat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		hmat.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
		hmi.material_override = hmat
		hmi.rotation_degrees = Vector3(-90.0, 0.0, 0.0)
		hmi.position = halo_sp[0]
		hmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		cell.add_child(hmi)

	# Delicate Slim Matte Antique-Brass Sliding 2x2 Kernel Window over the Recessed 3x3 Slate Grid (`grotto-bank-1080p.png` — zero chunky gold wall or glare!)
	var kframe_m := MeshBatcher.StaticMeshMerger.new()
	var sub_c := Vector3(-1.01, 0.105, -9.31)
	var sub_h: float = 2.34
	kframe_m.add_box(sub_c + Vector3(0.0, 0.0, -sub_h), Vector3(sub_h * 2.0 + 0.06, 0.032, 0.055), bronze_ring_mat, Vector3.ZERO, false)
	kframe_m.add_box(sub_c + Vector3(0.0, 0.0,  sub_h), Vector3(sub_h * 2.0 + 0.06, 0.032, 0.055), bronze_ring_mat, Vector3.ZERO, false)
	kframe_m.add_box(sub_c + Vector3(-sub_h, 0.0, 0.0), Vector3(0.055, 0.032, sub_h * 2.0 + 0.06), bronze_ring_mat, Vector3.ZERO, false)
	kframe_m.add_box(sub_c + Vector3( sub_h, 0.0, 0.0), Vector3(0.055, 0.032, sub_h * 2.0 + 0.06), bronze_ring_mat, Vector3.ZERO, false)
	kframe_m.commit_to(cell, "GrottoGildedKernelFrame")

	# 3. 100% GAP-FREE OVERLAPPING `grottoGarden.ts` STEPPED KARST MOSSY CLIFFS + MISTY TEAL VAULT!
	var grotto_dome := MeshInstance3D.new()
	grotto_dome.name = "GrottoMistySkyVault"
	grotto_dome.mesh = _create_grotto_mist_dome_mesh(54.0, 34.0)
	var dome_mat := StandardMaterial3D.new()
	dome_mat.vertex_color_use_as_albedo = true
	dome_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	dome_mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	dome_mat.disable_fog = true
	grotto_dome.material_override = dome_mat
	grotto_dome.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	grotto_dome.position = Vector3(0.0, -3.0, -16.0)
	cell.add_child(grotto_dome)

	# Continuous overlapping 220-degree ring of wide karst buttresses + rear backing wall (ZERO sky leaks!)
	var karst_mi := MeshInstance3D.new()
	karst_mi.name = "GrottoKarstCliffs"
	karst_mi.mesh = CutStoneGeometry.build_grotto_karst_cliffs_mesh([
		[-20.5, -5.0,  6.8, 7.2, 16.5, 5,  false],
		[-19.5, -14.5, 7.2, 7.5, 19.0, 9,  false],
		[-18.2, -24.5, 7.5, 7.6, 21.5, 13, false],
		[-14.5, -33.5, 7.8, 7.4, 23.0, 17, false],
		[-7.2,  -37.5, 8.2, 7.2, 24.5, 21, false],
		[1.0,   -38.5, 8.4, 7.2, 25.0, 25, false],
		[9.0,   -36.5, 8.2, 7.4, 24.5, 29, false],
		[18.9,  -30.5, 7.8, 7.5, 23.5, 33, false],
		[19.2,  -22.0, 7.6, 7.4, 21.5, 37, false],
		[20.2,  -12.5, 7.2, 7.4, 18.5, 41, false],
		[20.5,  -3.5,  6.8, 7.0, 15.5, 45, false],
		# Stepped mossy inner terrace shoulders framing the waterfalls & left wing
		[-15.2, -29.0, 5.2, 4.8, 12.0, 51, true],
		[18.5,  -24.0, 5.4, 5.0, 13.5, 55, true],
		[8.5,   -35.5, 5.8, 4.6, 15.8, 59, true],
		[-17.2, -11.5, 4.8, 5.2, 8.8,  63, true],
	])
	karst_mi.material_override = moss_cliff
	karst_mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	cell.add_child(karst_mi)

	# 4. MULTI-LAYER SILKY WATERFALL CURTAIN + CONVERGING SCULPTED SILK RILLS + BILLOWING MIST CUSHION!
	var wf_mat: Material = _make_waterfall_mat()
	if wf_mat is ShaderMaterial:
		wf_mat.set_shader_parameter("fall_height", 20.6)
		wf_mat.set_shader_parameter("curtain", true)
	# Layer A: Broad translucent arching main water curtain anchoring the cascade silhouette cleanly into the cliff cleft
	var grotto_veil_mi := MeshInstance3D.new()
	grotto_veil_mi.name = "GrottoWaterfallMainCurtain"
	grotto_veil_mi.mesh = MeshBatcher.create_curved_waterfall_mesh(12.8, 20.6, 5.6, 14, 20)
	grotto_veil_mi.material_override = wf_mat
	grotto_veil_mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	grotto_veil_mi.position = Vector3(8.3, 19.8, -29.5)
	grotto_veil_mi.rotation_degrees = Vector3(0.0, -8.0, 0.0)
	cell.add_child(grotto_veil_mi)

	# Layer B: 13 Graceful diagonal converging silky water ribbons shimmering over the broad curtain
	var grotto_rills_mi := MeshInstance3D.new()
	grotto_rills_mi.name = "GrottoSilkRills"
	grotto_rills_mi.mesh = CutStoneGeometry.build_slender_waterfall_rills_mesh([
		[Vector3(4.1, 17.5, -32.8), Vector3(2.7, -0.4, -27.1), 0.72, 0.5, 1.1],
		[Vector3(5.4, 18.7, -32.6), Vector3(3.6, -0.4, -26.3), 0.90, 2.5, 1.4],
		[Vector3(11.2, 19.8, -31.1), Vector3(8.1, -0.4, -25.2), 0.88, 3.7, 1.6],
		[Vector3(12.4, 18.2, -30.8), Vector3(9.8, -0.4, -25.6), 0.75, 5.2, 1.3],
		[Vector3(13.8, 16.7, -30.6), Vector3(11.2, -0.4, -26.1), 0.58, 7.1, 2.0],
		[Vector3(8.2, 19.6, -32.8), Vector3(4.5, -0.4, -26.8), 0.38, 0.8, 1.85],
		[Vector3(8.7, 20.2, -32.6), Vector3(5.0, -0.4, -26.6), 0.48, 2.1, 2.05],
		[Vector3(9.2, 20.4, -32.4), Vector3(5.5, -0.4, -26.4), 0.52, 3.4, 2.10],
		[Vector3(9.7, 19.8, -32.0), Vector3(6.0, -0.4, -26.1), 0.44, 4.7, 1.95],
		[Vector3(10.2, 19.2, -31.6), Vector3(6.4, -0.4, -25.8), 0.34, 6.0, 1.80],
		[Vector3(7.7, 18.8, -33.0), Vector3(4.1, -0.4, -27.1), 0.30, 7.2, 1.70],
		[Vector3(10.7, 18.4, -31.2), Vector3(6.8, -0.4, -25.4), 0.28, 8.4, 1.65],
		[Vector3(9.0, 19.4, -32.2), Vector3(5.3, -0.4, -26.2), 0.42, 9.6, 1.90],
	])
	grotto_rills_mi.material_override = wf_mat
	grotto_rills_mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	cell.add_child(grotto_rills_mi)

	# Layer C: Luminous plunge-pool foam cushion halo & multi-layer silky waterfall mist particles!
	var plunge_foam := MeshInstance3D.new()
	plunge_foam.name = "GrottoWaterfallPlungeFoam"
	var pf_quad := QuadMesh.new()
	pf_quad.size = Vector2(12.6, 5.2)
	plunge_foam.mesh = pf_quad
	var pf_mat := StandardMaterial3D.new()
	pf_mat.albedo_texture = AmbientLifeVFX._get_radial_texture(false, false)
	pf_mat.albedo_color = Color(0.76, 0.98, 0.98, 0.46)
	pf_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	pf_mat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	pf_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	pf_mat.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
	plunge_foam.material_override = pf_mat
	plunge_foam.rotation_degrees = Vector3(-90.0, 0.0, 0.0)
	plunge_foam.position = Vector3(5.5, 1.24, -26.2)
	plunge_foam.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	cell.add_child(plunge_foam)

	# Multi-layer silky mist particles: dense billowing plunge cushion + mid-cascade rising spray veil + air motes
	var mist_base: GPUParticles3D = AmbientLifeVFX.spawn_particles(cell, "GrottoWaterfallMistBase", "waterfall_mist", Vector3(7.1, 1.28, -24.0), Vector3(6.4, 1.15, 1.9), 84)
	if mist_base != null and mist_base.draw_pass_1 is QuadMesh:
		(mist_base.draw_pass_1 as QuadMesh).size = Vector2(1.75, 1.75)
		if mist_base.process_material is ParticleProcessMaterial:
			(mist_base.process_material as ParticleProcessMaterial).color = Color(0.84, 0.98, 0.99, 0.28)
	var mist_mid: GPUParticles3D = AmbientLifeVFX.spawn_particles(cell, "GrottoWaterfallMistMid", "waterfall_mist", Vector3(6.8, 6.2, -28.4), Vector3(4.0, 3.6, 1.4), 28)
	if mist_mid != null and mist_mid.draw_pass_1 is QuadMesh:
		(mist_mid.draw_pass_1 as QuadMesh).size = Vector2(1.35, 1.35)
		if mist_mid.process_material is ParticleProcessMaterial:
			(mist_mid.process_material as ParticleProcessMaterial).color = Color(0.78, 0.97, 0.98, 0.18)
	AmbientLifeVFX.spawn_particles(cell, "GrottoAirMotes", "cavern_motes", Vector3(-1.0, 4.4, -18.0), Vector3(9.0, 3.0, 9.0), 28)

	# Phase 5B Addendum — 反射池 (PainterlyReflectedPool, 1:1 reflectedPool.ts grotto scene):
	# a true-reflection lagoon skin laid 5 mm above the existing plunge lagoon slab. The
	# half-resolution local mirror camera comes from PlanarReflectionRig.create_local_pool_
	# reflection (K01 main path untouched); submerged geometry is near-plane-clipped out of
	# the reflection. Rill-impact foam zones anchor to the central rills' convergence
	# point (5.5, -26.2 cell-local -> pool-local (5.5, 7.8)); the court SDF is scaled to the
	# 46x26 m lagoon footprint. +1 draw call.
	var grotto_pool := PainterlyReflectedPool.build("grotto", {
		"size": Vector2(46.0, 26.0),
		"center_xz": Vector2(0.0, -34.0),
		"courts": [[6.5, 4.5], [0.0, 4.0], [-6.5, 4.5]],
		"rill_impacts": [[5.5, 7.8, 4.2], [9.2, 8.4, 3.1], [2.6, 7.0, 2.4]],
	})
	grotto_pool.name = "GrottoReflectedLagoon"
	grotto_pool.position = Vector3(0.0, -0.495, -34.0)
	cell.add_child(grotto_pool)

	# Soft slanted sunlit god-ray shaft grazing the Sun-Ray Guardian Gate!
	var ray := MeshInstance3D.new()
	var rcyl := CylinderMesh.new()
	rcyl.top_radius = 1.6
	rcyl.bottom_radius = 4.2
	rcyl.height = 19.0
	rcyl.radial_segments = 14
	rcyl.cap_top = false
	rcyl.cap_bottom = false
	ray.mesh = rcyl
	ray.material_override = _make_godray_mat(Color(0.56, 0.94, 0.88, 0.16))
	ray.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	ray.position = Vector3(-4.2, 9.8, -23.0)
	ray.rotation_degrees = Vector3(6.0, 0.0, -16.0)
	cell.add_child(ray)

	# 5. SUN-RAY GOLD/CYAN GUARDIAN GATE (kit_sun_gate.glb) + Turned Bronze Brazier & Dancing Flame Plume!
	var sun_gate: Node3D = _spawn_glb_node("res://assets/models/kit_sun_gate.glb")
	if sun_gate != null:
		sun_gate.position = Vector3(-4.2, 1.2, -23.8)
		sun_gate.scale = Vector3(1.18, 1.18, 1.18)
		cell.add_child(sun_gate)
	var grotto_ped := MeshInstance3D.new()
	var ped_bm := BoxMesh.new()
	ped_bm.size = Vector3(0.86, 1.05, 0.86)
	grotto_ped.mesh = ped_bm
	grotto_ped.material_override = terrace_stone
	grotto_ped.position = Vector3(0.8, 1.72, -21.8)
	grotto_ped.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	cell.add_child(grotto_ped)
	var grotto_bowl := MeshInstance3D.new()
	grotto_bowl.name = "GrottoBronzeBrazier"
	grotto_bowl.mesh = CutStoneGeometry.build_dawn_brazier_bowl_mesh(16)
	grotto_bowl.material_override = bronze_ring_mat
	grotto_bowl.position = Vector3(0.8, 2.24, -21.8)
	grotto_bowl.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	cell.add_child(grotto_bowl)
	var grotto_flame := MeshInstance3D.new()
	grotto_flame.name = "GrottoBrazierFlame"
	grotto_flame.mesh = CutStoneGeometry.build_brazier_flame_plume_mesh()
	grotto_flame.material_override = flame_mat
	grotto_flame.position = Vector3(0.8, 2.52, -21.8)
	grotto_flame.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	cell.add_child(grotto_flame)

	# 6. INTERACTIVE 3x3 RECESSED CONVOLUTION TILE MATRIX centered at (-2.2, 0.02, -10.5)
	_conv_pads.clear()
	_conv_pad_mats.clear()
	for r in range(3):
		for col_i in range(3):
			var pad := MeshInstance3D.new()
			var bm := BoxMesh.new()
			bm.size = Vector3(2.15, 0.14, 2.15)
			pad.mesh = bm
			var pmat := _make_glow_mat(Color(0.14, 0.34, 0.44), 0.22)
			pmat.roughness = 0.88
			pmat.metallic = 0.0
			pmat.metallic_specular = 0.05
			pad.material_override = pmat
			pad.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			pad.position = Vector3(-2.2 + (float(col_i) - 1.0) * 2.38, 0.02, -10.5 + (float(r) - 1.0) * 2.38)
			cell.add_child(pad)
			_conv_pads.append(pad)
			_conv_pad_mats.append(pmat)

	_conv_label = Label3D.new()
	_conv_label.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	_conv_label.font_size = 30
	_conv_label.pixel_size = 0.0070
	_conv_label.outline_size = 7
	# Positioned cleanly to the left of the Sun-Ray Guardian Gate & 铃潮飞鳐 so nothing overlaps!
	_conv_label.position = Vector3(-8.8, 2.75, -10.5)
	cell.add_child(_conv_label)

	var conv_console := SanctuaryInteractable.new()
	conv_console.name = "ConvolutionBridgeConsole"
	conv_console.position = pad_right
	conv_console.prompt_dict = {
		"id": "grotto-conv-console",
		"title": "卷积焦散礁池 · 核参数调谐阵",
		"subtitle": "切换 1×1 / 3×3 边缘核 / 2×2 池化观察砖阵激活强度",
		"action": "切换卷积核",
		"key": "F",
		"type": "conv_console",
		"accent": "30d5f2",
	}
	conv_console.on_interact_cb = func(_actor: Node3D) -> void:
		_conv_mode_idx = (_conv_mode_idx + 1) % 3
		_refresh_convolution_pads()
	cell.add_child(conv_console)
	_refresh_convolution_pads()

	# 7. BOSS: 铃潮飞鳐 (sanctuary-elite-grotto) hovering majestically inside the Sun-Ray Guardian Gate!
	var boss := WorldEnemy.new()
	boss.name = "GrottoBossRay"
	boss.position = Vector3(-4.2, 1.35, -23.5)
	boss.patrol_radius = 2.6
	boss.configure("sanctuary-elite-grotto", _load_boss_data("waterfall-grotto"), true)
	cell.add_child(boss)

	# 8. RETURN PORTALS
	_spawn_sanctuary_return_portal(cell, Vector3(0.0, 0.0, 6.5), "返回银叶飞瀑", Color(0.24, 0.90, 1.0), true)
	var vp := _spawn_sanctuary_return_portal(cell, Vector3(-4.2, 1.2, -32.5), "花庭凯旋传送门", Color(0.55, 0.98, 0.84), false)
	vp.visible = false
	_victory_portals["waterfall-grotto"] = vp

	# Balanced sunlit-grotto aqua + warm brazier lighting
	_add_omni(cell, Vector3(0.0, 8.5, -5.0), Color(0.68, 0.96, 0.94), 3.6, 36.0)
	_add_omni(cell, Vector3(0.8, 3.2, -21.8), Color(1.0, 0.72, 0.30), 3.2, 18.0)
	_add_omni(cell, Vector3(-4.2, 7.5, -24.0), Color(0.52, 0.94, 0.96), 3.8, 36.0)
	return cell


func _refresh_convolution_pads() -> void:
	var mode_names: Array[String] = ["1×1 孤立点测", "3×3 局部边缘核", "2×2 池化降采样"]
	var kernel_keys: Array[String] = ["sharpen", "vertical_edge", "horizontal_edge"]
	var sample_grid: Array = [
		[0.0, 0.0, 1.0, 1.0, 1.0],
		[0.0, 0.0, 1.0, 1.0, 1.0],
		[0.0, 1.0, 1.0, 1.0, 0.0],
		[0.0, 1.0, 1.0, 0.0, 0.0],
		[0.0, 0.0, 1.0, 1.0, 1.0],
	]
	var fmap: Array = [[1.0, 3.5, 0.8], [0.9, 4.0, 1.2], [1.1, 3.8, 0.6]]
	if ResourceLoader.exists("res://core/KnowledgeLabEngine.gd"):
		var scr: Resource = load("res://core/KnowledgeLabEngine.gd")
		if scr is GDScript:
			var res: Variant = scr.call("eval_chapter_2_2_conv", sample_grid, kernel_keys[_conv_mode_idx])
			if res is Dictionary and (res as Dictionary).has("feature_map"):
				fmap = (res as Dictionary)["feature_map"] as Array

	var peak: float = 0.0
	for r in range(mini(3, fmap.size())):
		var row: Array = fmap[r] as Array
		for col_i in range(mini(3, row.size())):
			var idx: int = r * 3 + col_i
			var val: float = absf(float(row[col_i]))
			peak = maxf(peak, val)
			var norm: float = clampf(val / 4.5, 0.12, 1.0)
			if idx < _conv_pad_mats.size():
				# Deep low-saturation matte slate-blue recessed stone tiles (`grotto-bank-1080p.png` — zero specular blowout!)
				var c_lo := Color.html("#152836")
				var c_hi := Color.html("#2a5e74") if _conv_mode_idx != 2 else Color.html("#7c683d")
				var col: Color = c_lo.lerp(c_hi, norm)
				_conv_pad_mats[idx].albedo_color = col
				_conv_pad_mats[idx].emission = col
				_conv_pad_mats[idx].emission_energy_multiplier = 0.06 + norm * 0.18
	if _conv_label != null:
		_conv_label.text = "卷积焦散礁池 · Ch 2.2\n%s · 峰值激活 = %.2f" % [mode_names[_conv_mode_idx], peak]


# ==============================================================================
# Sanctuary #3: 月镜水廊 (mirror-illusion, y = -820)
# Matching mirror-bank-1080p.png: Open-Air Starlit Galaxy Moon Sky (NO box room!),
# Silver-Blue Beveled Flagstone Causeway, Gothic Arch Colonnade, True Planar-Reflected
# Mirror Water Basin, Mossy Rock Islets with Weeping Pink Sakura, Graceful Q/K/V Arcs!
# ==============================================================================

func _build_mirror_illusion_cell() -> Node3D:
	var cell := Node3D.new()
	cell.name = "MirrorIllusionCell"
	cell.position = CELL_ORIGINS["mirror-illusion"]

	var mirror_wl: float = CELL_ORIGINS["mirror-illusion"].y - 0.35
	var causeway_stone: Material = _make_cut_stone_mat(Color.html("#8da0bc"), "flags", mirror_wl)
	var silver_marble: Material = _make_cut_stone_mat(Color.html("#9eadc4"), "column", mirror_wl)
	var moon_arch_mat: Material = _make_cut_stone_mat(Color.html("#a4b4cb"), "moonArch")
	var side_arch_mat: Material = _make_cut_stone_mat(Color.html("#95a4bd"), "arch")
	var dark_edge: Material = _make_cut_stone_mat(Color.html("#2f3e58"), "wall", mirror_wl)
	var gold_trim: Material = _make_joinery_mat(Color.html("#c89e5a"), "bronze")
	var moss_islet: Material = _make_gorge_rock_mat(Color.html("#2d5248"), true)
	var lantern_cyan: StandardMaterial3D = _make_glow_mat(Color(0.32, 0.94, 1.0), 2.2)

	# Both banks lie on the same plane. One disc, one reflected view shared with
	# the idle harbor rig; the causeway occludes the middle of the water sheet.
	#
	# VRAM history, recorded so nobody re-opens it: an earlier pass gave this ocean
	# its own local reflection viewport, which cost a fixed 6.5 MB and broke the
	# Medium <= 300 MB gate (measured 298.5 without / 305.0 with). Four attempts to
	# shrink that — footprint, disabling the viewport, an explicit radius, sharing the
	# grotto pool's id — all left the figure unchanged, so the cost was never the pool
	# quad. The rewrite below removed the local viewport entirely (`with_local_reflection:
	# false`, reflection shared with the harbor rig), which is why the gate now sits at
	# 263.4 MB with 36.6 MB of headroom. The original root cause was therefore never
	# located; it was made moot by not allocating the resource in the first place.
	var mirror_water := PainterlyReflectedPool.build("lunar", {
		"with_local_reflection": false, "center_xz": Vector2(0.0, -24.0),
		"lunar_bays": [[-13.2, 34.0, 2.32], [-28.8, -13.2, 7.8]],
	})
	mirror_water.name = "MirrorSanctuaryWater"
	mirror_water.layers = 2
	mirror_water.position = Vector3(0.0, -0.36, -24.0)
	_mirror_water_mat = mirror_water.material_override
	cell.add_child(mirror_water)

	var m := MeshBatcher.StaticMeshMerger.new()
	var c := MeshBatcher.StaticColliderBatch.new("MirrorColliders")

	# 2. BEVELED SILVER-BLUE FLAGSTONE CAUSEWAY (4.7m wide, z = +10..-37.2) + Sanctum Altar Plaza (z = -45)
	# Submerged dark masonry foundation descending cleanly below mirror water + 100% preserved Jolt 3D colliders!
	m.add_box(Vector3(0.0, -0.44, -13.6), Vector3(4.60, 0.72, 47.4), dark_edge, Vector3.ZERO, false)
	c.add_box(Vector3(0.0, -0.25, -22.0), Vector3(4.70, 0.50, 64.0))

	# Far Sanctum Altar Platform foundation & collider for 月镜灵狐
	m.add_box(Vector3(0.0, -0.44, -45.0), Vector3(15.6, 0.72, 15.6), dark_edge, Vector3.ZERO, false)
	c.add_box(Vector3(0.0, -0.25, -45.0), Vector3(16.0, 0.50, 16.0))
	# Glowing blue/gold altar tiles framing 月镜灵狐 (seated cleanly above radial moon-sanctum paving)
	m.add_box(Vector3(-4.2, 0.045, -43.0), Vector3(2.8, 0.05, 2.8), _make_glow_mat(Color(0.24, 0.72, 1.0), 1.8), Vector3.ZERO, false)
	m.add_box(Vector3(4.2, 0.045, -43.0), Vector3(2.8, 0.05, 2.8), _make_glow_mat(Color(1.0, 0.76, 0.24), 1.8), Vector3.ZERO, false)
	m.add_cylinder(Vector3(0.0, 0.055, -44.0), 2.4, 2.6, 0.08, _make_glow_mat(Color(0.36, 0.92, 1.0), 1.8), 18, Vector3.ZERO, false)

	# Subtle underwater safety floor so player can never fall into abyss if stepping off causeway
	c.add_box(Vector3(0.0, -0.75, -24.0), Vector3(120.0, 0.5, 120.0))

	# Flanking Openwork Wrought-Iron & Cyan-Crystal Stone Lantern Pillars lining the causeway (`mirror-bank-1080p.png`!)
	for lz in [-2.0, -11.5, -21.0, -30.5, -39.5]:
		for sx in [-4.5, 4.5]:
			m.add_cylinder(Vector3(sx, 0.90, lz), 0.20, 0.30, 2.2, silver_marble, 8, Vector3.ZERO, false)
			m.add_cylinder(Vector3(sx, 2.04, lz), 0.32, 0.26, 0.12, dark_edge, 8, Vector3.ZERO, false)
			# Delicate 4-post openwork iron cage framing small luminous cyan crystal core
			for ci in range(4):
				var ca: float = float(ci) * PI * 0.5 + PI * 0.25
				m.add_cylinder(Vector3(sx + cos(ca) * 0.22, 2.38, lz + sin(ca) * 0.22), 0.025, 0.025, 0.58, dark_edge, 5, Vector3.ZERO, false)
			m.add_prism(Vector3(sx, 2.38, lz), Vector3(0.18, 0.40, 0.18), lantern_cyan, Vector3(0.0, 45.0, 0.0), false)
			m.add_cylinder(Vector3(sx, 2.74, lz), 0.05, 0.36, 0.24, dark_edge, 8, Vector3.ZERO, false)

	# 6 Moonstone Self-Attention Token Pillars with Openwork Crystal Lantern Crowns (zero chunky cyan ovals!)
	var tokens: Array[String] = ["小猫", "追", "球", "因为", "它", "饿"]
	var pillar_pts: Array[Vector3] = [
		Vector3(-5.8, 0.0, -15.0),
		Vector3(-5.8, 0.0, -25.0),
		Vector3(-5.8, 0.0, -35.0),
		Vector3(5.8, 0.0, -15.0),
		Vector3(5.8, 0.0, -25.0),
		Vector3(5.8, 0.0, -35.0),
	]
	for i in range(tokens.size()):
		var pp: Vector3 = pillar_pts[i]
		m.add_cylinder(pp + Vector3(0.0, 2.1, 0.0), 0.44, 0.56, 4.6, silver_marble, 10, Vector3.ZERO, false)
		c.add_cylinder(pp + Vector3(0.0, 2.1, 0.0), 0.58, 4.8)
		m.add_cylinder(pp + Vector3(0.0, 4.46, 0.0), 0.46, 0.48, 0.14, dark_edge, 8, Vector3.ZERO, false)
		for ci in range(4):
			var ca: float = float(ci) * PI * 0.5 + PI * 0.25
			m.add_cylinder(pp + Vector3(cos(ca) * 0.28, 4.86, sin(ca) * 0.28), 0.03, 0.03, 0.68, dark_edge, 5, Vector3.ZERO, false)
		m.add_prism(pp + Vector3(0.0, 4.86, 0.0), Vector3(0.22, 0.44, 0.22), lantern_cyan, Vector3(0.0, 45.0, 0.0), false)
		m.add_cylinder(pp + Vector3(0.0, 5.26, 0.0), 0.05, 0.42, 0.26, dark_edge, 8, Vector3.ZERO, false)

	# Tall distant fluted marble temple columns rising out of the outer mirror water!
	for dcol in [Vector3(-19.0, 7.5, -10.0), Vector3(19.0, 7.5, -12.0), Vector3(-22.0, 8.5, -34.0), Vector3(22.0, 8.5, -36.0)]:
		m.add_cylinder(dcol, 1.05, 1.25, 16.5, silver_marble, 10, Vector3.ZERO, false)

	m.commit_to(cell, "MirrorCausewayAndPillars")
	c.attach_to(cell)

	# 1:1 Sculpted Silver-Blue Moonlit Causeway Deck (`PainterlyPavingRestorer`: inlaid sapphire channels + beveled coping kerbs, 1 DC!)
	var mirror_origin: Vector3 = CELL_ORIGINS["mirror-illusion"]
	var causeway_paving: MeshInstance3D = PainterlyPavingRestorer.build_bridge_deck_paving(
		4.7, 47.2, 0.0, PainterlyPavingRestorer.MODE_CASTLE_HALL, Color.WHITE, true
	)
	causeway_paving.name = "MirrorCausewayPainterlyDeck"
	causeway_paving.position = Vector3(0.0, 0.0, -13.6)
	if causeway_paving.material_override is ShaderMaterial:
		var cp_mat := causeway_paving.material_override as ShaderMaterial
		cp_mat.set_shader_parameter("stone_tint", Color.html("#abb3b4"))
		cp_mat.set_shader_parameter("mortar_tint", Color.html("#213049"))
		cp_mat.set_shader_parameter("inlay_tint", Color.html("#789faa"))
		cp_mat.set_shader_parameter("brass_tint", Color.html("#bcc8e0"))
		cp_mat.set_shader_parameter("moss_amount", 0.05)
		cp_mat.set_shader_parameter("wetness", 0.20)
		cp_mat.set_shader_parameter("edge_softness", 0.0)
		cp_mat.set_shader_parameter("inlay_strength", 0.56)
		cp_mat.set_shader_parameter("sheen_strength", 0.44)
		cp_mat.set_shader_parameter("waterline", mirror_wl)
	cell.add_child(causeway_paving)

	# 1:1 Radial Moon-Sanctum Flagstone Plaza around 月镜灵狐 Altar (`MODE_PORTAL_MOSAIC`, 1 DC!)
	var altar_plaza: MeshInstance3D = PainterlyPavingRestorer.build_flagstone_plaza(
		8.4, PainterlyPavingRestorer.MODE_PORTAL_MOSAIC, 2.55, true, Color.WHITE
	)
	altar_plaza.name = "MirrorAltarPainterlyPlaza"
	altar_plaza.position = Vector3(0.0, -0.05, -45.0)
	if altar_plaza.material_override is ShaderMaterial:
		var ap_mat := altar_plaza.material_override as ShaderMaterial
		ap_mat.set_shader_parameter("stone_tint", Color.html("#92a7c5"))
		ap_mat.set_shader_parameter("mortar_tint", Color.html("#202f48"))
		ap_mat.set_shader_parameter("inlay_tint", Color.html("#46b4f0"))
		ap_mat.set_shader_parameter("brass_tint", Color.html("#c6d2e8"))
		ap_mat.set_shader_parameter("moss_amount", 0.04)
		ap_mat.set_shader_parameter("wetness", 0.18)
		ap_mat.set_shader_parameter("edge_softness", 0.0)
		ap_mat.set_shader_parameter("inlay_strength", 0.72)
		ap_mat.set_shader_parameter("sheen_strength", 0.64)
		ap_mat.set_shader_parameter("waterline", mirror_wl)
	cell.add_child(altar_plaza)

	# 3. 1:1 `mirrorCauseway.ts` + `cutStone.ts` SLENDER `moonArch` GOTHIC POINTED COLONNADE
	#    (Navy recessed grooves, warm-gold diamond studs, projecting intrados roll-moulding & fluted piers!)
	var arch_z_coords: Array[float] = [-4.0, -14.0, -24.0, -34.0, -44.0]
	var moon_arch_mesh: ArrayMesh = CutStoneGeometry.build_arch_mesh(5.85, 0.78, 1.12, "lunar")
	var side_arch_mesh: ArrayMesh = CutStoneGeometry.build_arch_mesh(5.0, 0.52, 0.76, "pointed")
	var pier_col_mesh: ArrayMesh = CutStoneGeometry.build_fluted_column_mesh(0.44, 0.54, 6.2, 16)
	var moon_arch_tfs: Array[Transform3D] = []
	var side_arch_tfs: Array[Transform3D] = []
	var pier_col_tfs: Array[Transform3D] = []
	var pier_cap_merger := MeshBatcher.StaticMeshMerger.new()

	for a_idx in range(arch_z_coords.size()):
		var az: float = arch_z_coords[a_idx]
		moon_arch_tfs.append(Transform3D(Basis.IDENTITY, Vector3(0.0, 5.95, az)))
		for side in [-1.0, 1.0]:
			var px: float = side * 5.85
			pier_col_tfs.append(Transform3D(Basis.IDENTITY, Vector3(px, 2.85, az)))
			# Submerged plinth + base + projecting impost abacus (`mirrorCauseway.ts:95-101`)
			pier_cap_merger.add_box(Vector3(px, -0.55, az), Vector3(1.48, 1.30, 1.48), dark_edge, Vector3.ZERO, false)
			pier_cap_merger.add_box(Vector3(px, 0.14, az), Vector3(1.32, 0.22, 1.32), causeway_stone, Vector3.ZERO, false)
			pier_cap_merger.add_box(Vector3(px, 5.88, az), Vector3(1.42, 0.18, 1.42), causeway_stone, Vector3.ZERO, false)
			pier_cap_merger.add_box(Vector3(px, 6.02, az), Vector3(1.62, 0.14, 1.62), gold_trim, Vector3.ZERO, false)
			if a_idx > 0:
				var prev_z: float = arch_z_coords[a_idx - 1]
				var mid_z: float = (prev_z + az) * 0.5
				side_arch_tfs.append(Transform3D(Basis(Vector3.UP, PI * 0.5), Vector3(px, 5.95, mid_z)))

	pier_cap_merger.commit_to(cell, "MirrorPierImposts")

	# Translucent light between the arches. Keep the foreground, interaction
	# silhouettes and water reflection pass clear. Four quads, one draw.
	var veil := QuadMesh.new()
	veil.size = Vector2(11.65, 9.25)
	var veil_mat := ShaderMaterial.new()
	veil_mat.shader = preload("res://shaders/painterly_moon_veil.gdshader")
	var curtains: Array[Transform3D] = []
	for i in range(1, arch_z_coords.size()):
		curtains.append(Transform3D(Basis.IDENTITY, Vector3(0, 4.28, arch_z_coords[i] - 0.32)))
	MeshBatcher.spawn_mesh_multimesh_batch(cell, "MoonVeils", veil, veil_mat, curtains, GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 0.0, 0.0, 1)
	MeshBatcher.spawn_mesh_multimesh_batch(cell, "MirrorFlutedPiers", pier_col_mesh, silver_marble, pier_col_tfs, GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 0.0, 0.0, 1)
	MeshBatcher.spawn_mesh_multimesh_batch(cell, "MirrorMoonArches", moon_arch_mesh, moon_arch_mat, moon_arch_tfs, GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 0.0, 0.0, 1)
	MeshBatcher.spawn_mesh_multimesh_batch(cell, "MirrorSideArcade", side_arch_mesh, side_arch_mat, side_arch_tfs, GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 0.0, 0.0, 1)

	# 4. MOSSY KARST ISLETS + 1:1 `cherry.ts` WEEPING PINK SAKURA `PainterlyCrowns` TREES reflected in Mirror Lake!
	var islet_spots: Array[Array] = [
		[Vector3(-10.2, -0.87, -15.7),  Vector3(3.45, 1.12, 3.1), 1.32],
		[Vector3(10.6, -0.87, -16.4),   Vector3(3.35, 1.16, 3.4), 1.42],
		[Vector3(-12.5, -0.87, -24.5), Vector3(4.4, 1.20, 4.2), 1.36],
		[Vector3(12.0, -0.87, -25.5),  Vector3(4.6, 1.25, 4.0), 1.48],
		[Vector3(-14.0, -0.65, -33.0), Vector3(4.2, 1.15, 3.8), 1.30],
		[Vector3(14.5, -0.65, -34.5),  Vector3(4.4, 1.20, 4.0), 1.38],
		[Vector3(20.5, -0.65, -13.5),  Vector3(5.0, 1.40, 4.6), 1.56],
		[Vector3(-20.0, -0.65, -26.0), Vector3(4.8, 1.35, 4.4), 1.50],
	]
	var islet_tfs: Array[Transform3D] = []
	var sakura_tfs: Array[Transform3D] = []
	for idx in range(islet_spots.size()):
		var isp: Array = islet_spots[idx]
		var pos: Vector3 = isp[0]
		var sz: Vector3 = isp[1]
		var tree_s: float = float(isp[2])
		islet_tfs.append(Transform3D(Basis(Vector3.UP, float(idx) * 1.1).scaled_local(sz), pos))
		sakura_tfs.append(Transform3D(Basis(Vector3.UP, float(idx) * 1.7).scaled_local(Vector3(tree_s, tree_s, tree_s)), pos + Vector3(0.0, sz.y * 0.85, 0.0)))
	MeshBatcher.spawn_mesh_multimesh_batch(cell, "MirrorMossyIslets", MeshBatcher.create_faceted_crag_mesh(), moss_islet, islet_tfs, GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 0.0, 0.0, 1)
	PainterlyCrowns.spawn_tree_multimesh(cell, "MirrorWeepingSakura", "cherry", sakura_tfs, false, GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 0.0, 0.0, 1)

	# 4B. 1:1 Luminous Nocturnal Flora Clusters under Weeping Sakura Islets + Phantom-Violet Moonlight Butterflies (strictly z < -10!)
	var mirror_flowers: Array[Dictionary] = []
	var mirror_riparian: Array[Dictionary] = []
	var mirror_grass: Array[Dictionary] = []
	var mirror_butterfly_anchors := PackedVector3Array()
	var mirror_species_cycle: Array[int] = [1, 2, 4, 5]  # Forget-me-not, luminous cream daisy, sakura cosmos, lavender bell

	for idx in range(islet_spots.size()):
		var isp: Array = islet_spots[idx]
		var ipos: Vector3 = isp[0]
		var isz: Vector3 = isp[1]
		var crown_y: float = ipos.y + isz.y * 0.78

		# 5-6 nocturnal wildflower tufts orbiting each weeping sakura trunk
		for fi in range(6):
			var fa: float = float(fi) * (TAU / 6.0) + float(idx) * 0.73
			var fr: float = lerpf(1.15, minf(isz.x, isz.z) * 0.68, fposmod(float(fi * 3 + idx) * 0.31, 1.0))
			var fp := Vector3(ipos.x + cos(fa) * fr, crown_y - 0.04, ipos.z + sin(fa) * fr)
			mirror_flowers.append({
				"local_pos": fp,
				"world_pos": mirror_origin + fp,
				"species": mirror_species_cycle[(idx + fi) % mirror_species_cycle.size()],
				"scale": 0.92 + fposmod(float(fi + idx) * 0.27, 0.34),
				"yaw": fa + 0.4,
			})
			if fp.z <= -13.5 and fp.x > 6.0 and fi < 2:
				mirror_butterfly_anchors.append(fp + Vector3(0.0, 0.38, 0.0))

		# 2-3 glowing white-gold rock lilies + 2 emerald ferns ringing each mossy islet rim
		for li in range(3):
			var la: float = float(li) * (TAU / 3.0) + float(idx) * 1.15
			var lr: float = minf(isz.x, isz.z) * 0.56
			var lp := Vector3(ipos.x + cos(la) * lr, crown_y - 0.08, ipos.z + sin(la) * lr)
			mirror_riparian.append({
				"local_pos": lp,
				"world_pos": mirror_origin + lp,
				"kind": "rock_lily",
				"scale": 0.86 + fposmod(float(idx + li) * 0.19, 0.26),
				"yaw": la,
				"indoor": true,
			})
		for fei in range(2):
			var fea: float = float(fei) * PI + float(idx) * 0.92 + 0.5
			var fer: float = minf(isz.x, isz.z) * 0.62
			var fep := Vector3(ipos.x + cos(fea) * fer, crown_y - 0.10, ipos.z + sin(fea) * fer)
			mirror_riparian.append({
				"local_pos": fep,
				"world_pos": mirror_origin + fep,
				"kind": "fern",
				"scale": 0.95 + fposmod(float(idx + fei) * 0.23, 0.30),
				"yaw": fea,
				"indoor": true,
			})

		# 8 soft moonlit grass tufts carpeting the mossy islet beneath the weeping sakura
		for gi in range(8):
			var ga: float = float(gi) * (TAU / 8.0) + float(idx) * 0.45
			var gr: float = lerpf(0.75, minf(isz.x, isz.z) * 0.72, fposmod(float(gi * 5 + idx) * 0.23, 1.0))
			var gp := Vector3(ipos.x + cos(ga) * gr, crown_y - 0.06, ipos.z + sin(ga) * gr)
			mirror_grass.append({
				"local_pos": gp,
				"world_pos": mirror_origin + gp,
				"scale": 0.86 + fposmod(float(gi + idx) * 0.31, 0.34),
				"yaw": ga,
			})

	var mirror_flower_mmi: MultiMeshInstance3D = PainterlyMeadowRestorer.build_wildflower_clusters_multimesh(mirror_flowers, "mirror")
	mirror_flower_mmi.name = "MirrorNocturnalWildflowers"
	if mirror_flower_mmi.material_override is ShaderMaterial:
		(mirror_flower_mmi.material_override as ShaderMaterial).set_shader_parameter("flower_tint", Color(1.08, 1.06, 1.24))
	cell.add_child(mirror_flower_mmi)

	var mirror_riparian_mmi: MultiMeshInstance3D = PainterlyMeadowRestorer.build_riparian_flora_multimesh(mirror_riparian)
	mirror_riparian_mmi.name = "MirrorIsletLiliesAndFerns"
	cell.add_child(mirror_riparian_mmi)

	var mirror_grass_mmi: MultiMeshInstance3D = PainterlyMeadowRestorer.build_meadow_grass_multimesh(
		mirror_origin,
		mirror_grass,
		{"biome": "mirror", "max_distance": 66.0, "wind_amp": 0.22, "flutter_amp": 0.04, "frost_response": 0.0},
		"medium"
	)
	mirror_grass_mmi.name = "MirrorIsletGrass"
	cell.add_child(mirror_grass_mmi)

	# Delicate Phantom-Violet Moonlight Butterflies strictly bounded to z in [-33.5, -15.5] (100% z < -10, ZERO lens blur!)
	var mirror_butterflies: Node3D = PainterlyButterfliesRestorer.create_butterfly_flock(
		Vector3(11.0, 0.95, -24.5), 10, 9.0, mirror_butterfly_anchors, "mirror"
	)
	mirror_butterflies.name = "MirrorMoonlightButterflies"
	if mirror_butterflies is PainterlyButterfliesRestorer.ButterflyFlockNode:
		var bf_mirror := mirror_butterflies as PainterlyButterfliesRestorer.ButterflyFlockNode
		var mirror_sp: Array[int] = [4, 2, 3, 4, 2, 4, 3, 2, 4, 3]  # Lavender Moon-Moth, Morpho Azure, Sakura-Pink
		for bi in range(bf_mirror.instances.size()):
			bf_mirror.instances[bi]["species"] = mirror_sp[bi % mirror_sp.size()]
		bf_mirror.set_simulation_time(2.8)
	cell.add_child(mirror_butterflies)

	# 5. GOSSAMER TRANSLUCENT STARLIGHT Q/K/V SELF-ATTENTION RIBBONS + LUNAR MIST VEIL + DRIFTING SAKURA PETALS!
	_attn_beams.clear()
	_attn_beam_mats.clear()
	var q_pos: Vector3 = pillar_pts[4] + Vector3(0.0, 4.88, 0.0)
	for i in range(tokens.size()):
		var t_lbl := Label3D.new()
		t_lbl.text = tokens[i]
		t_lbl.billboard = BaseMaterial3D.BILLBOARD_ENABLED
		t_lbl.font_size = 38
		t_lbl.pixel_size = 0.0082
		t_lbl.outline_size = 8
		t_lbl.position = pillar_pts[i] + Vector3(0.0, 5.85, 0.0)
		cell.add_child(t_lbl)

		var k_pos: Vector3 = pillar_pts[i] + Vector3(0.0, 4.88, 0.0)
		var arc := MeshInstance3D.new()
		var dist: float = q_pos.distance_to(k_pos)
		if dist > 0.5:
			# Ultra-delicate gossamer translucent starlight ribbon (thickness 0.032, zero chunky white pipes!)
			arc.mesh = MeshBatcher.create_parabolic_arc_mesh(q_pos, k_pos, 1.85 + dist * 0.08, 0.032, 18)
		else:
			var sm := SphereMesh.new()
			sm.radius = 0.20
			sm.height = 0.40
			arc.mesh = sm
			arc.position = q_pos
		var bmat := _make_glow_mat(Color(0.88, 0.84, 1.0), 1.45, 0.42)
		bmat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
		bmat.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
		arc.material_override = bmat
		arc.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		cell.add_child(arc)
		_attn_beams.append(arc)
		_attn_beam_mats.append(bmat)

	# Soft descending lunar mist light veil framing 月镜灵狐 at the sanctum altar (`mirror-bank-1080p.png`!)
	var fox_veil := MeshInstance3D.new()
	fox_veil.name = "MirrorFoxLunarVeil"
	var fvc := CylinderMesh.new()
	fvc.top_radius = 2.8
	fvc.bottom_radius = 5.4
	fvc.height = 14.0
	fvc.radial_segments = 16
	fvc.cap_top = false
	fvc.cap_bottom = false
	fox_veil.mesh = fvc
	fox_veil.material_override = _make_godray_mat(Color(0.76, 0.68, 1.0, 0.16))
	fox_veil.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	fox_veil.position = Vector3(0.0, 7.0, -44.0)
	cell.add_child(fox_veil)
	var veils: Array[Transform3D] = []
	for z in [-24.0, -32.5, -40.0]:
		veils.append(Transform3D(Basis.IDENTITY.scaled_local(Vector3(1.16, 0.76, 0.36)), Vector3(0.0, 5.0, z)))
	MeshBatcher.spawn_mesh_multimesh_batch(cell, "LunarMist", fvc,
		_make_godray_mat(Color(0.72, 0.76, 1.0, 0.085)), veils, GeometryInstance3D.SHADOW_CASTING_SETTING_OFF)

	# Gently drifting tiny pink cherry-blossom petals kept strictly z < -12 (z in [-38, -14], 100% clear of camera lens!)
	AmbientLifeVFX.spawn_particles(cell, "MirrorSakuraPetalsLeft", "sakura_petals", Vector3(-13.5, 5.2, -26.0), Vector3(4.8, 2.6, 12.0), 30)
	AmbientLifeVFX.spawn_particles(cell, "MirrorSakuraPetalsRight", "sakura_petals", Vector3(13.5, 5.2, -26.0), Vector3(4.8, 2.6, 12.0), 30)

	_attn_label = Label3D.new()
	_attn_label.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	_attn_label.font_size = 36
	_attn_label.pixel_size = 0.0082
	_attn_label.outline_size = 8
	_attn_label.position = Vector3(0.0, 7.2, -25.0)
	cell.add_child(_attn_label)

	var attn_console := SanctuaryInteractable.new()
	attn_console.name = "AttentionRefractionConsole"
	attn_console.position = Vector3(-2.6, 0.0, -9.5)
	attn_console.prompt_dict = {
		"id": "mirror-attn-console",
		"title": "自注意力折光阵 · Q/K/V 调谐镜",
		"subtitle": "切换全局注意力 / 因果掩码，观察跨距星光弧权重",
		"action": "切换折光模式",
		"key": "F",
		"type": "attn_console",
		"accent": "c084fc",
	}
	attn_console.on_interact_cb = func(_actor: Node3D) -> void:
		_attn_mode_idx = (_attn_mode_idx + 1) % 3
		_refresh_attention_beams()
	cell.add_child(attn_console)
	_refresh_attention_beams()

	# 6. BOSS: 月镜灵狐 (sanctuary-elite-illusion) at far sanctum altar (0, 0, -44)
	var boss := WorldEnemy.new()
	boss.name = "MirrorBossFox"
	boss.position = Vector3(0.0, 0.0, -44.0)
	boss.patrol_radius = 3.2
	boss.configure("sanctuary-elite-illusion", _load_boss_data("mirror-illusion"), true)
	cell.add_child(boss)

	# 7. RETURN PORTALS
	_spawn_sanctuary_return_portal(cell, Vector3(0.0, 0.0, 6.8), "返回月镜湖畔", Color(0.76, 0.56, 1.0), true)
	var vp := _spawn_sanctuary_return_portal(cell, Vector3(0.0, 0.0, -51.5), "水廊凯旋传送门", Color(0.45, 0.92, 1.0), false)
	vp.visible = false
	_victory_portals["mirror-illusion"] = vp

	# Serene moonlit-indigo & magenta-sakura gallery fill lights
	_add_omni(cell, Vector3(0.0, 8.0, -6.0), Color(0.68, 0.78, 1.0), 3.4, 38.0)
	_add_omni(cell, Vector3(0.0, 8.5, -24.0), Color(0.78, 0.64, 1.0), 3.6, 42.0)
	_add_omni(cell, Vector3(0.0, 8.5, -43.0), Color(0.56, 0.88, 1.0), 3.8, 40.0)
	return cell


func _refresh_attention_beams() -> void:
	var mode_labels: Array[String] = ["仅邻近盲连 (局部)", "跨距自注意力 (Q='它' -> K='小猫')", "多头因果掩码 (屏蔽未来词)"]
	var causal: bool = (_attn_mode_idx == 2)
	var weights: Array = [0.52, 0.14, 0.10, 0.08, 0.10, 0.06]
	var top_tok: String = "小猫"

	if ResourceLoader.exists("res://core/KnowledgeLabEngine.gd"):
		var scr: Resource = load("res://core/KnowledgeLabEngine.gd")
		if scr is GDScript:
			var res: Variant = scr.call("eval_chapter_2_3_attention", 4, causal)
			if res is Dictionary:
				var d: Dictionary = res as Dictionary
				if d.has("query_weights"):
					weights = d["query_weights"] as Array
				top_tok = str(d.get("top_key_token", top_tok))

	for i in range(mini(weights.size(), _attn_beams.size())):
		var w: float = float(weights[i])
		if _attn_mode_idx == 0:
			w = 0.45 if (i == 3 or i == 5) else 0.02
		var beam: MeshInstance3D = _attn_beams[i]
		var mat: StandardMaterial3D = _attn_beam_mats[i]
		beam.visible = w > 0.015
		var col: Color = Color(0.84, 0.94, 1.0) if w > 0.30 else Color(0.86, 0.72, 1.0)
		mat.albedo_color = Color(col.r, col.g, col.b, clampf(0.18 + w * 0.45, 0.16, 0.54))
		mat.emission = col
		mat.emission_energy_multiplier = 0.85 + w * 1.15

	if _attn_label != null:
		_attn_label.text = "自注意力折光阵 · Ch 2.3\n%s\n最强聚焦 Key = 「%s」" % [mode_labels[_attn_mode_idx], top_tok]


# ==============================================================================
# Sanctuary #4: 潮汐圣殿 (tide-echo-ruins, y = -1020)
# Delegated to dedicated AAA SanctuaryTidalTemple cell (`SanctuaryTidalTemple.gd`)
# ==============================================================================

func get_tidal_temple() -> SanctuaryTidalTemple:
	if _tidal_temple == null or not is_instance_valid(_tidal_temple):
		ensure_cell_built("tide-echo-ruins")
	return _tidal_temple


func get_greenhouse() -> _GreenhouseScript:
	if _greenhouse == null or not is_instance_valid(_greenhouse):
		ensure_cell_built("amber-greenhouse")
	return _greenhouse


func get_observatory() -> _ObservatoryScript:
	if _observatory == null or not is_instance_valid(_observatory):
		ensure_cell_built("starlight-observatory")
	return _observatory


func get_qa_camera_config(sanctuary_id: String) -> Dictionary:
	match sanctuary_id:
		"tide-echo-ruins":
			return SanctuaryTidalTemple.get_shot12_camera_config()
		"amber-greenhouse":
			if _greenhouse != null and is_instance_valid(_greenhouse):
				_greenhouse.shatter_barrier()
			return _GreenhouseScript.get_shot_camera_config()
		"starlight-observatory":
			return _ObservatoryScript.get_shot_camera_config()
	return {}


func _on_battle_finished(result: Dictionary) -> void:
	var enemy_id: String = str(result.get("enemy_id", ""))
	var won: bool = bool(result.get("victory", result.get("won", false)))
	if not won:
		return
	var map: Dictionary = {
		"sanctuary-elite-grotto": ["waterfall-grotto", 230, 80, "foam-fin", "通关「飞瀑花庭」！获得专属伙伴【瀑影鳐】与 80 回响碎片！"],
		"sanctuary-elite-illusion": ["mirror-illusion", 260, 90, "prism-moth", "通关「月镜水廊」！获得专属伙伴【镜纱蛾】与 90 回响碎片！"],
		"sanctuary-elite-ruins": ["tide-echo-ruins", 380, 140, "astral-echo", "通关「潮汐圣殿」！获得专属伙伴【星穹残响】与 140 回响碎片！"],
		"sanctuary-elite-greenhouse": ["amber-greenhouse", 210, 75, "petal-sprite", "通关「晴岚花房」！获得专属伙伴【晴花灵】与花房暖阳露！"],
		"sanctuary-elite-observatory": ["starlight-observatory", 320, 120, "comet-owl", "通关「星穹天象台」！获得专属伙伴【星轨鸮】与天象星轨仪！"],
	}
	if not map.has(enemy_id):
		return
	var info: Array = map[enemy_id]
	var sanc_id: String = str(info[0])
	if sanc_id == "tide-echo-ruins" and _tidal_temple != null and is_instance_valid(_tidal_temple):
		_tidal_temple.activate_victory_portal()
	elif sanc_id == "amber-greenhouse" and _greenhouse != null and is_instance_valid(_greenhouse):
		_greenhouse.activate_victory_portal()
	elif sanc_id == "starlight-observatory" and _observatory != null and is_instance_valid(_observatory):
		_observatory.activate_victory_portal()
	else:
		var vp: Node3D = _victory_portals.get(sanc_id, null)
		if vp != null and is_instance_valid(vp):
			vp.visible = true
			if vp is SanctuaryInteractable:
				(vp as SanctuaryInteractable).active_flag = true
	var ws: Node = _ws()
	if ws != null:
		ws.call("record_sanctuary_clear", sanc_id, int(info[1]), int(info[2]), str(info[3]))
		ws.emit_signal("toast_requested", str(info[4]))


func _process(delta: float) -> void:
	if _active_id == "" or _active_id == "dawn-cavern" or _active_id == "tide-echo-ruins" or _active_id == "amber-greenhouse" or _active_id == "starlight-observatory":
		return
	_time += delta
	for r in _animated_rings:
		if is_instance_valid(r) and r.is_visible_in_tree():
			r.rotation.z += delta * 0.9
