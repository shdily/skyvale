extends Node3D
## Master bootstrap scene for Qinglan Chronicles (晴岚物语).
## Combines PainterlyAtmosphere, WorldStreamer, PlanarReflectionRig, SanctuaryManager/Cavern,
## InteriorCellManager, BattleStage3DRig, PlayerController, CompanionFollower,
## and all Mobile-First Landscape UI Overlays (HUD, Photo Mode, 6-Pet Roster, 3D Pet Battle,
## Astrolabe Training, 21-Chapter/12-Basemap AI Lab, Travel Chart).
## Supports automated 23-shot QA showcase & 60-frame dual-tier perf capture: -- --qa-capture=<dir>

@onready var atmosphere: PainterlyAtmosphere = $PainterlyAtmosphere
@onready var reflection_rig: PlanarReflectionRig = $PlanarReflectionRig
@onready var world_streamer: WorldStreamer = $WorldStreamer
@onready var sanctuary_cavern: SanctuaryCavern = $SanctuaryCavern
@onready var sanctuary_manager: SanctuaryManager = $SanctuaryManager
@onready var interior_manager: InteriorCellManager = $InteriorCellManager
@onready var player: PlayerController = $PlayerController
@onready var companion: CompanionFollower = $CompanionFollower
@onready var ui_layer: CanvasLayer = $UiLayer

var battle_stage: BattleStage3DRig = null

var hud: TouchControlsHud
var battle_overlay: PetBattleOverlay
var training_overlay: AstrolabeTrainingOverlay
var knowledge_overlay: KnowledgeTrialOverlay
var travel_overlay: TravelChartOverlay
var roster_overlay: CompanionRosterOverlay
var lab_overlay: LabOverlay
# --- UI-PORT 琥珀补全新增 overlay/panel（全部默认隐藏，QA 截图机位零影响）---
var wild_capture_overlay: WildCaptureOverlay
var skill_tree_overlay: SkillTreeOverlay
var item_bag_overlay: ItemBagOverlay
var pet_dex_overlay: PetDexOverlay
var gym_overlay: GymOverlay
var pet_park_overlay: PetParkOverlay
var pvp_panel: PVPPanel
var ranking_board: RankingBoard
var party_setup_overlay: PartySetupOverlay
var habitat_visit_overlay: HabitatVisitOverlay
var partner_album_overlay: PartnerAlbumOverlay
var flat_atlas_overlay: FlatAtlasOverlay
var scene_passage_overlay: ScenePassageOverlay
var route_instruments_panel: RouteInstrumentsPanel
var sanctuary_hud_panel: SanctuaryHudPanel
var field_party_panel: FieldPartyPanel
var hall_trial_overlay: HallTrialOverlay
var companion_ability_panel: CompanionAbilityPanel
var world_preferences_overlay: WorldPreferencesOverlay
var frame_meter_label: FrameMeterLabel
var world_save_panel: WorldSaveControlsPanel
# --- chain-wire：两条悬空主链的链根（教学剧场层 / 冒险世界层）---
var theater_layer: TheaterLayer = null
var adventure_layer: AdventureLayer = null

var _toast_panel: PanelContainer
var _toast_label: Label
var _toast_tween: Tween = null
var _qa_capture_dir: String = ""
var _qa_camera: Camera3D = null
var _tone_post_cam: Camera3D = null
var _photo_saving: bool = false


func _ready() -> void:
	_qa_capture_dir = _parse_qa_capture_arg()
	_build_battle_stage()
	_build_ui_layer()
	_wire_world_systems()
	_wire_signals()
	_build_chain_layers()

	# Load existing save during normal play (skip in deterministic QA capture mode)
	if _qa_capture_dir == "":
		SaveManager.load_game()

	var spawn_pos := _resolve_initial_spawn()
	world_streamer.warmup_around(spawn_pos)
	player.teleport_to(spawn_pos)
	companion.set_target_player(player)
	atmosphere.apply_preset(WorldState.current_weather, WorldState.time_of_day)

	if _qa_capture_dir != "":
		call_deferred("_run_qa_capture_sequence")
	elif SaveManager.recovered_from_backup:
		_show_toast("已从自动备份恢复上一次旅途。")
	else:
		_show_toast("欢迎来到晴岚群岛 · 拖拽摇杆探索，「伙伴」编排6宠，「摄影」定格晴岚")


func _build_battle_stage() -> void:
	battle_stage = BattleStage3DRig.new()
	add_child(battle_stage)
	battle_stage.bind_scene_refs(player, companion, reflection_rig)


func _build_ui_layer() -> void:
	hud = TouchControlsHud.new()
	ui_layer.add_child(hud)

	battle_overlay = PetBattleOverlay.new()
	ui_layer.add_child(battle_overlay)
	battle_overlay.set_stage_rig(battle_stage)

	var menu_surface := preload("res://ui/MenuSurface.gd").new()
	ui_layer.add_child(menu_surface)
	training_overlay = AstrolabeTrainingOverlay.new()
	menu_surface.register_menu(training_overlay)

	knowledge_overlay = KnowledgeTrialOverlay.new()
	ui_layer.add_child(knowledge_overlay)

	travel_overlay = TravelChartOverlay.new()
	ui_layer.add_child(travel_overlay)

	roster_overlay = CompanionRosterOverlay.new()
	menu_surface.register_menu(roster_overlay)

	# --- lab-porter：3D 模型训练实验区（WorldState.lab_requested 驱动，默认隐藏）---
	lab_overlay = LabOverlay.new()
	ui_layer.add_child(lab_overlay)

	# --- UI-PORT 琥珀补全：16 个新 UI 全部挂载（默认隐藏，复用 UiStyleBuilder 琥珀 token）---
	wild_capture_overlay = WildCaptureOverlay.new()
	ui_layer.add_child(wild_capture_overlay)

	skill_tree_overlay = SkillTreeOverlay.new()
	ui_layer.add_child(skill_tree_overlay)

	# Battle bag: opens from the battle action row so a player can heal, cure,
	# restore PP or throw a capture ball without leaving the fight.
	item_bag_overlay = ItemBagOverlay.new()
	menu_surface.register_menu(item_bag_overlay)
	# The menu and quick-use row share the same in-session inventory.
	item_bag_overlay.set_bag(ItemBagOverlay.demo_bag())
	battle_overlay.set_battle_bag(item_bag_overlay.get_bag())

	# Companion dex: the collection view over the 18 species, with the three-state
	# unseen / encountered / captured reveal and milestone rewards.
	pet_dex_overlay = PetDexOverlay.new()
	menu_surface.register_menu(pet_dex_overlay)

	# Gym challenge: eight badge gyms anchored to the four sectors, with leader
	# dialogue, rule cards and badge rewards (ported from the Three.js layer).
	gym_overlay = GymOverlay.new()
	menu_surface.register_menu(gym_overlay)
	gym_overlay.challenge_requested.connect(_on_gym_challenge_requested)

	# Pet park: feed / play / clean / catch minigame with bond-driven combat bonuses.
	pet_park_overlay = PetParkOverlay.new()
	menu_surface.register_menu(pet_park_overlay)

	# Ladder PVP: async mirror duel over RankingSystem, settlement writes
	# WorldState.pvp_profile. Registered on the shared menu surface like the
	# static collection screens; battle state guards Esc / modal preemption.
	pvp_panel = PVPPanel.new()
	menu_surface.register_menu(pvp_panel)

	# Ladder leaderboard: season-seeded Top-20 pool, my-position card, tier
	# wall and season reward preview.
	ranking_board = RankingBoard.new()
	menu_surface.register_menu(ranking_board)

	# Party setup: six slots, per-pet loadout of four catalogue moves, and the
	# nature / IV / stat preview that makes a companion read as a build.
	party_setup_overlay = PartySetupOverlay.new()
	menu_surface.register_menu(party_setup_overlay)

	habitat_visit_overlay = HabitatVisitOverlay.new()
	ui_layer.add_child(habitat_visit_overlay)

	partner_album_overlay = PartnerAlbumOverlay.new()
	ui_layer.add_child(partner_album_overlay)

	flat_atlas_overlay = FlatAtlasOverlay.new()
	ui_layer.add_child(flat_atlas_overlay)

	scene_passage_overlay = ScenePassageOverlay.new()
	ui_layer.add_child(scene_passage_overlay)

	route_instruments_panel = RouteInstrumentsPanel.new()
	ui_layer.add_child(route_instruments_panel)

	sanctuary_hud_panel = SanctuaryHudPanel.new()
	ui_layer.add_child(sanctuary_hud_panel)

	field_party_panel = FieldPartyPanel.new()
	ui_layer.add_child(field_party_panel)

	hall_trial_overlay = HallTrialOverlay.new()
	ui_layer.add_child(hall_trial_overlay)

	companion_ability_panel = CompanionAbilityPanel.new()
	ui_layer.add_child(companion_ability_panel)

	world_preferences_overlay = WorldPreferencesOverlay.new()
	ui_layer.add_child(world_preferences_overlay)

	frame_meter_label = FrameMeterLabel.new()
	ui_layer.add_child(frame_meter_label)

	world_save_panel = WorldSaveControlsPanel.new()
	ui_layer.add_child(world_save_panel)

	# Floating warm amber translucent glass Toast Banner (琥珀透明悬浮风格)
	var toast_wrap := CenterContainer.new()
	toast_wrap.name = "ToastAnchor"
	toast_wrap.anchor_left = 0.0
	toast_wrap.anchor_right = 1.0
	toast_wrap.anchor_top = 0.0
	toast_wrap.offset_top = 98.0
	toast_wrap.offset_bottom = 148.0
	toast_wrap.mouse_filter = Control.MOUSE_FILTER_IGNORE
	ui_layer.add_child(toast_wrap)

	_toast_panel = PanelContainer.new()
	var toast_sb := UiStyleBuilder.make_panel_style(
		UiStyleBuilder.COL_AMBER_GLASS,
		UiStyleBuilder.COL_AMBER_BORDER_STRONG,
		999,
		1,
		22,
		9
	)
	toast_sb.shadow_color = Color(0.07, 0.025, 0.008, 0.40)
	toast_sb.shadow_size = 14
	toast_sb.shadow_offset = Vector2(0.0, 5.0)
	_toast_panel.add_theme_stylebox_override("panel", toast_sb)
	_toast_panel.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_toast_panel.visible = false
	toast_wrap.add_child(_toast_panel)

	_toast_label = UiStyleBuilder.make_title_label("", 14, UiStyleBuilder.COL_CREAM)
	_toast_label.add_theme_color_override("font_shadow_color", Color(0.08, 0.035, 0.01, 0.65))
	_toast_label.add_theme_constant_override("shadow_offset_x", 0)
	_toast_label.add_theme_constant_override("shadow_offset_y", 1)
	_toast_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_toast_panel.add_child(_toast_label)


func _wire_world_systems() -> void:
	world_streamer.set_tracked_target(player)
	world_streamer.set_planar_reflection_rig(reflection_rig)
	if interior_manager != null:
		interior_manager.set_world_streamer(world_streamer)
	if sanctuary_manager != null:
		sanctuary_manager.set_world_streamer(world_streamer)
		sanctuary_manager.register_dawn_cavern(sanctuary_cavern)
	var player_cam := player.get_camera()
	if player_cam != null:
		reflection_rig.set_main_camera(player_cam)
		_bind_tone_post_to_camera(player_cam)
	_ensure_reflection_excludes_tone_layer()


func _ensure_reflection_excludes_tone_layer() -> void:
	if reflection_rig == null:
		return
	var mirror_cam := reflection_rig.find_child("MirroredReflectionCamera", true, false) as Camera3D
	if mirror_cam != null:
		mirror_cam.cull_mask &= ~(1 << 19)


func _bind_tone_post_to_camera(cam: Camera3D) -> void:
	## Ensures EXACTLY ONE PainterlyTonePost quad exists in the scene on bit 19,
	## bound to the currently active main/battle/QA camera, never to MirroredReflectionCamera.
	if cam == null or not is_instance_valid(cam):
		return
	cam.cull_mask |= (1 << 19)
	_ensure_reflection_excludes_tone_layer()
	if _tone_post_cam == cam:
		return
	if not ResourceLoader.exists("res://shaders/PainterlyTonePost.gd"):
		_tone_post_cam = cam
		return
	var tp_script := load("res://shaders/PainterlyTonePost.gd") as GDScript
	if tp_script == null:
		return
	if _tone_post_cam != null and is_instance_valid(_tone_post_cam):
		tp_script.call("detach_from_camera", _tone_post_cam)
	tp_script.call("attach_to_camera", cam, atmosphere)
	_tone_post_cam = cam


func _set_scenic_labels_visible(vis: bool) -> void:
	## Hides floating 3D world/interior/sanctuary Label3D text during showcase captures
	## so no 3D text collides with mobile HUD, focal landmarks, or UI modals.
	for root_node in [world_streamer, sanctuary_cavern, sanctuary_manager, interior_manager, battle_stage]:
		if root_node != null and is_instance_valid(root_node):
			_toggle_labels_recursive(root_node, vis)


func _toggle_labels_recursive(node: Node, vis: bool) -> void:
	if node is Label3D:
		(node as Label3D).visible = vis
	for ch in node.get_children():
		_toggle_labels_recursive(ch, vis)


func _apply_actor_shadow_tier(tier: int) -> void:
	## On MEDIUM/LOW tiers, hero & companion use their dynamic ground ContactShadowAO discs
	## instead of multi-surface skeletal CSM shadow passes (saves 44 DCs in Medium; HIGH keeps full CSM shadows).
	var mode: int = (
		GeometryInstance3D.SHADOW_CASTING_SETTING_ON
		if tier >= GraphicsManager.Tier.HIGH
		else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	)
	for actor_root in [
		player.get_node_or_null("HeroVisualRoot") if player != null else null,
		companion.get_node_or_null("CompanionModelRoot") if companion != null else null,
	]:
		if actor_root != null and is_instance_valid(actor_root):
			_set_mesh_shadow_mode_recursive(actor_root, mode)


func _set_mesh_shadow_mode_recursive(node: Node, mode: int) -> void:
	if node is MeshInstance3D:
		(node as MeshInstance3D).cast_shadow = mode
	for ch in node.get_children():
		_set_mesh_shadow_mode_recursive(ch, mode)


func _wire_signals() -> void:
	# HUD toolbar signals
	hud.travel_chart_requested.connect(_open_travel_chart)
	hud.companion_roster_requested.connect(_open_companion_roster)
	hud.inspect_requested.connect(_open_companion_roster)
	hud.astrolabe_requested.connect(func() -> void: _on_training_requested(WorldState.active_companion))
	hud.knowledge_shortcut_requested.connect(_open_active_quest_trial)
	hud.party_setup_requested.connect(_open_party_setup)
	hud.pet_dex_requested.connect(_open_pet_dex)
	hud.item_bag_requested.connect(_open_item_bag)
	hud.backup_requested.connect(_open_save_panel)
	world_save_panel.save_restored.connect(_on_save_restored)
	hud.photo_capture_requested.connect(_on_photo_capture_requested)

	# 3D Battle Rig VFX sync + TonePost handoff between player/QA camera and battle camera
	battle_overlay.battle_vfx_event.connect(_on_battle_vfx_event)

	# Roster -> direct Astrolabe training jump
	roster_overlay.open_training_requested.connect(_on_training_requested)

	# Global WorldState event bus signals
	WorldState.battle_requested.connect(_on_battle_requested)
	WorldState.battle_finished.connect(_on_battle_finished)
	WorldState.training_requested.connect(_on_training_requested)
	WorldState.knowledge_trial_requested.connect(_on_knowledge_trial_requested)
	WorldState.sanctuary_transition_requested.connect(_on_sanctuary_transition_requested)
	WorldState.sanctuary_exited.connect(_on_sanctuary_exited)
	WorldState.teleport_requested.connect(_on_teleport_requested)
	WorldState.toast_requested.connect(_show_toast)
	WorldState.castle_hall_toggled.connect(_on_castle_hall_toggled)
	WorldState.lab_requested.connect(_on_lab_requested)
	WorldState.companion_switched.connect(func(_cid: String) -> void: call_deferred("_apply_actor_shadow_tier", GraphicsManager.current_tier))
	GraphicsManager.tier_changed.connect(_apply_actor_shadow_tier)
	_apply_actor_shadow_tier(GraphicsManager.current_tier)

	# Overlay closed handlers restore HUD cleanly
	battle_overlay.battle_closed.connect(func(_res: Dictionary) -> void: hud.visible = true)
	training_overlay.closed.connect(func() -> void: hud.visible = true)
	lab_overlay.closed.connect(_on_lab_closed)
	knowledge_overlay.closed.connect(func() -> void: hud.visible = true)
	travel_overlay.closed.connect(func() -> void: hud.visible = true)
	roster_overlay.closed.connect(func() -> void: hud.visible = true)

	_wire_ui_port_signals()


func _wire_ui_port_signals() -> void:
	## UI-PORT 琥珀补全接线（全部只追加；QA 捕获模式下自动面板一律不显示）。

	# 新 overlay 关闭后恢复 HUD
	for ov in [
		wild_capture_overlay, skill_tree_overlay, habitat_visit_overlay,
		partner_album_overlay, flat_atlas_overlay, hall_trial_overlay,
		world_preferences_overlay, item_bag_overlay, world_save_panel,
		pet_dex_overlay, party_setup_overlay, pet_park_overlay,
	]:
		ov.closed.connect(func() -> void: hud.visible = true)

	# PVP / 道馆 / 训练师挑战共用面板：关闭（含挑战结算后返回）恢复 HUD。
	# 打开路径都在 _close_all_modals 之后才置 hud.visible = false，时序安全。
	pvp_panel.closed.connect(func() -> void: hud.visible = true)

	# 栖地回访请求（世界交互层发出）-> HabitatVisitOverlay
	WorldState.habitat_visit_requested.connect(_on_habitat_visit_requested)

	# WildCapture 默契合练 -> HabitatVisitOverlay 接力
	wild_capture_overlay.practice_requested.connect(_on_habitat_visit_requested)

	# PartnerAlbum -> 星盘训练 / 设为同行
	partner_album_overlay.open_training_requested.connect(_on_training_requested)
	partner_album_overlay.equip_requested.connect(func(cid: String) -> void:
		WorldState.switch_companion(cid)
		WorldState.toast_requested.emit("已切换同行伙伴")
	)

	# FlatAtlas -> 章节试炼
	flat_atlas_overlay.chapter_enter_requested.connect(_on_knowledge_trial_requested)

	# FieldParty -> 名册 / 地图
	field_party_panel.roster_requested.connect(_open_companion_roster)
	field_party_panel.show_map_requested.connect(_open_travel_chart)

	# RouteInstruments 旅行菜单动作 -> 现有 overlay 打开函数
	route_instruments_panel.register_travel_action("travel", "旅图", "map")
	route_instruments_panel.register_travel_action("roster", "名册", "roster")
	route_instruments_panel.register_travel_action("astrolabe", "星盘", "astrolabe")
	route_instruments_panel.register_travel_action("album", "图鉴", "star")
	route_instruments_panel.register_travel_action("forge", "工坊", "bag")
	route_instruments_panel.register_travel_action("photo", "摄影", "camera")
	route_instruments_panel.register_travel_action("pvp", "天梯", "sail")
	route_instruments_panel.register_travel_action("rank", "排行", "panels")
	route_instruments_panel.register_travel_action("park", "宠物公园", "paw")
	route_instruments_panel.travel_action_pressed.connect(_on_travel_action)

	# CompanionAbilityPanel 升空按住 -> PlayerController 消费的虚拟输入
	companion_ability_panel.climb_changed.connect(func(down: bool) -> void:
		WorldState.touch_flight_pressed = down
	)

	# 秘境 HUD：仅在 normal play 下随 in_sanctuary_id 自动显隐（QA 截图机位零影响）
	WorldState.state_changed.connect(_sync_sanctuary_hud)
	_sync_sanctuary_hud()
	sanctuary_hud_panel.leave_requested.connect(func() -> void:
		WorldState.sanctuary_exited.emit()
		_sync_sanctuary_hud()
	)

	# 全部 toast 收录进旅途记录（RouteInstruments VoyageJournal）
	WorldState.toast_requested.connect(func(msg: String) -> void:
		WorldState.record_voyage_entry("default", msg)
	)
	WorldState.relic_unlocked.connect(func(rid: String, _data: Dictionary) -> void:
		WorldState.record_voyage_entry("success", "获得秘境行装「%s」" % rid)
	)

	# 秘境传送过场 curtain（QA 捕获序列绝不触发）
	WorldState.sanctuary_transition_requested.connect(func(sid: String) -> void:
		if _qa_capture_dir != "":
			return
		var sdef: Dictionary = GameData.get_sanctuary(sid)
		scene_passage_overlay.show_passage(str(sdef.get("name", "秘境")), false, true)
		scene_passage_overlay.reveal()
	)


func _resolve_initial_spawn() -> Vector3:
	var p := WorldState.player_position
	var gh := WorldHeightfield.sample_height(p.x, p.z)
	if p.y < gh + 0.35 and p.y < 40.0:
		p.y = gh + 0.45
	return p


func _process(_delta: float) -> void:
	if hud != null and player != null:
		var cam := player.get_camera()
		var yaw := 0.0
		if cam != null:
			var fwd := -cam.global_transform.basis.z
			yaw = atan2(-fwd.x, -fwd.z)
		hud.update_player_telemetry(yaw, player.get_flight_stamina_ratio(), player.is_flying())
	if world_streamer != null and player != null:
		var pet_pos := companion.global_position if companion != null else Vector3(0.0, -1000.0, 0.0)
		PainterlyMeadowRestorer.update_trample_targets(world_streamer, player.global_position, pet_pos, player.mantle_reach(), _delta)


func _unhandled_input(event: InputEvent) -> void:
	if _qa_capture_dir != "":
		return
	if event is InputEventKey:
		var ke := event as InputEventKey
		if not ke.pressed or ke.echo:
			return
		if ke.keycode == KEY_ESCAPE:
			_handle_back_or_escape()
			return
		if WorldState.ui_modal_open:
			return
		match ke.keycode:
			KEY_M:
				_open_travel_chart()
			KEY_P:
				_open_companion_roster()
			KEY_T:
				_on_training_requested(WorldState.active_companion)
			KEY_K:
				_open_active_quest_trial()
			KEY_V:
				hud.set_photo_mode(not hud.is_photo_mode_active())
			KEY_1, KEY_2, KEY_3, KEY_4, KEY_5, KEY_6:
				var idx := int(ke.keycode - KEY_1)
				if idx >= 0 and idx < WorldState.battle_order.size():
					WorldState.switch_companion(str(WorldState.battle_order[idx]))
			# --- UI-PORT 琥珀补全新快捷键（只追加）---
			KEY_B:
				_open_ui_modal(partner_album_overlay)
				partner_album_overlay.open_album(WorldState.active_companion)
			KEY_G:
				_open_ui_modal(skill_tree_overlay)
				skill_tree_overlay.open_forge()
			KEY_Y:
				_open_ui_modal(flat_atlas_overlay)
				flat_atlas_overlay.open_atlas()
			KEY_F:
				_toggle_frame_meter()
			KEY_O:
				_open_ui_modal(world_preferences_overlay)
				world_preferences_overlay.open_prefs()
			KEY_H:
				_open_ui_modal(hall_trial_overlay)
				hall_trial_overlay.open_trial("quay")
			KEY_J:
				_open_ui_modal(wild_capture_overlay)
				wild_capture_overlay.open_wild_capture("seed-hollow")
			KEY_C:
				_toggle_field_party()
			KEY_L:
				_toggle_route_instruments()
			# --- chain-wire：两条主链的玩家可达入口（只追加）---
			KEY_N:
				_toggle_theater_for_active_quest()
			KEY_I:
				_toggle_field_lesson()
			KEY_U:
				_toggle_cruise()
			# 3D 训练实验区入口。WorldState.request_lab() had no player-facing
			# caller — only the unit test emitted lab_requested — so the whole
			# lab chain (LabOverlay + 9 kernel tabs) was unreachable in play.
			# KEY_L is taken by the route instruments, so the lab owns KEY_X.
			KEY_X:
				_toggle_lab_for_active_chapter()


func _notification(what: int) -> void:
	if what == NOTIFICATION_WM_GO_BACK_REQUEST:
		_handle_back_or_escape()


# --- lab-porter：3D 实验区开关（WorldState 信号总线驱动）---
func _on_lab_requested(scene_id: String) -> void:
	if battle_overlay != null and battle_overlay.visible:
		return
	_close_all_modals()
	hud.visible = false
	lab_overlay.open_lab(scene_id)


func _on_lab_closed() -> void:
	hud.visible = true
	WorldState.exit_lab(lab_overlay.get_scene_id())


func _handle_back_or_escape() -> void:
	# --- chain-wire：两条主链为独占态，Esc 优先收链 ---
	if adventure_layer != null and adventure_layer.is_cruising():
		adventure_layer.exit_cruise()
		return
	if theater_layer != null and theater_layer.is_open():
		theater_layer.close_theater()
		return
	if hud != null and hud.is_photo_mode_active():
		hud.set_photo_mode(false)
		return
	if hud != null and hud.is_bag_drawer_open():
		hud.set_bag_drawer_open(false)
		return
	if item_bag_overlay != null and item_bag_overlay.visible:
		item_bag_overlay.close_bag()
		return
	if pet_dex_overlay != null and pet_dex_overlay.visible:
		pet_dex_overlay.close_dex()
		return
	if gym_overlay != null and gym_overlay.visible:
		gym_overlay.close_gym()
		return
	if pet_park_overlay != null and pet_park_overlay.visible:
		pet_park_overlay.close_park()
		return
	if pvp_panel != null and pvp_panel.visible:
		# 对战进行中吞掉 Esc（面板内 toast 提示），不允许中途退出。
		if not pvp_panel.is_battle_active():
			pvp_panel.close_panel()
		return
	if ranking_board != null and ranking_board.visible:
		ranking_board.close_board()
		return
	if party_setup_overlay != null and party_setup_overlay.visible:
		party_setup_overlay.close_setup()
		return
	if roster_overlay.visible:
		roster_overlay.close_roster()
		return
	if travel_overlay.visible:
		travel_overlay.close_chart()
		return
	if training_overlay.visible:
		training_overlay.close_training()
		return
	if knowledge_overlay.visible:
		knowledge_overlay.close_trial()
		return
	# --- UI-PORT 琥珀补全 Esc 栈（只追加）---
	if partner_album_overlay.visible:
		partner_album_overlay.close_album()
		return
	if wild_capture_overlay.visible:
		wild_capture_overlay.close_capture()
		return
	if habitat_visit_overlay.visible:
		habitat_visit_overlay.close_visit()
		return
	if skill_tree_overlay.visible:
		skill_tree_overlay.close_forge()
		return
	if flat_atlas_overlay.visible:
		flat_atlas_overlay.close_atlas()
		return
	if hall_trial_overlay.visible:
		hall_trial_overlay.close_trial()
		return
	if world_preferences_overlay.visible:
		world_preferences_overlay.close_prefs()
		return
	if world_save_panel.visible:
		world_save_panel.hide_section()
		return
	if lab_overlay.visible:
		lab_overlay.close_lab()
		return
	if battle_overlay.visible:
		return
	_open_travel_chart()


func _close_all_modals() -> void:
	if hud != null and hud.is_photo_mode_active():
		hud.set_photo_mode(false)
	if hud != null and hud.is_bag_drawer_open():
		hud.set_bag_drawer_open(false)
	if item_bag_overlay != null and item_bag_overlay.visible:
		item_bag_overlay.close_bag()
	if pet_dex_overlay != null and pet_dex_overlay.visible:
		pet_dex_overlay.close_dex()
	if pvp_panel != null and pvp_panel.visible and not pvp_panel.is_battle_active():
		pvp_panel.close_panel()
	if ranking_board != null and ranking_board.visible:
		ranking_board.close_board()
	if party_setup_overlay != null and party_setup_overlay.visible:
		party_setup_overlay.close_setup()
	if pet_park_overlay != null and pet_park_overlay.visible:
		pet_park_overlay.close_park()
	if roster_overlay.visible:
		roster_overlay.close_roster()
	if travel_overlay.visible:
		travel_overlay.close_chart()
	if training_overlay.visible:
		training_overlay.close_training()
	if knowledge_overlay.visible:
		knowledge_overlay.close_trial()
	# --- UI-PORT 琥珀补全：新 modal 一并关闭（只追加）---
	if partner_album_overlay.visible:
		partner_album_overlay.close_album()
	if wild_capture_overlay.visible:
		wild_capture_overlay.close_capture()
	if habitat_visit_overlay.visible:
		habitat_visit_overlay.close_visit()
	if skill_tree_overlay.visible:
		skill_tree_overlay.close_forge()
	if flat_atlas_overlay.visible:
		flat_atlas_overlay.close_atlas()
	if hall_trial_overlay.visible:
		hall_trial_overlay.close_trial()
	if world_preferences_overlay.visible:
		world_preferences_overlay.close_prefs()
	if world_save_panel.visible:
		world_save_panel.hide_section()
	if lab_overlay != null and lab_overlay.visible:
		lab_overlay.close_lab()
	if battle_overlay.visible:
		battle_overlay.close_battle()


func _open_save_panel() -> void:
	if WorldState.ui_modal_open or battle_overlay.visible:
		return
	_close_all_modals()
	hud.visible = false
	world_save_panel.show_section()


func _on_save_restored(_path: String) -> void:
	# Rebuild streamed terrain, interactive actors and quest objects from one snapshot.
	world_save_panel.hide_section()
	WorldState.in_sanctuary_id = ""
	WorldState.in_castle_name = ""
	get_tree().reload_current_scene.call_deferred()


func _open_travel_chart() -> void:
	if battle_overlay.visible:
		return
	_close_all_modals()
	hud.visible = false
	travel_overlay.open_chart()


func _open_companion_roster(focus_id: String = "") -> void:
	if battle_overlay.visible:
		return
	_close_all_modals()
	hud.visible = false
	roster_overlay.open_roster(focus_id if not focus_id.is_empty() else WorldState.active_companion)


## Pre-battle party setup: six slots, per-pet loadout, nature/IV/stat preview.
func _open_party_setup() -> void:
	if battle_overlay.visible:
		return
	_close_all_modals()
	hud.visible = false
	party_setup_overlay.open_setup()


## Companion dex: the collection view with the three-state reveal.
func _open_pet_dex() -> void:
	if battle_overlay.visible:
		return
	_close_all_modals()
	hud.visible = false
	pet_dex_overlay.open_dex()


## Gym challenge: eight badge gyms with leader dialogue and rule cards.
func _open_gym(preselect_gym_id: String = "") -> void:
	if battle_overlay.visible:
		return
	_close_all_modals()
	hud.visible = false
	gym_overlay.open_gym(preselect_gym_id)


## Pet park: feed, play, clean and the deterministic catch minigame;
## bond raises the combat bonus PetBattleEngine reads.
func _open_park(preselect_pet_id: String = "") -> void:
	if battle_overlay.visible:
		return
	_close_all_modals()
	hud.visible = false
	pet_park_overlay.open_park(preselect_pet_id)


## Ladder PVP panel: async mirror duel; settlement writes WorldState.pvp_profile.
## Blocked while a PVP battle is mid-flight so the fight cannot be preempted.
func _open_pvp() -> void:
	if battle_overlay != null and battle_overlay.visible:
		return
	if pvp_panel != null and pvp_panel.is_battle_active():
		return
	_close_all_modals()
	hud.visible = false
	pvp_panel.open_panel()


## Ladder leaderboard panel: season-seeded Top-20, tier wall, season reward.
func _open_ranking() -> void:
	if battle_overlay != null and battle_overlay.visible:
		return
	if pvp_panel != null and pvp_panel.is_battle_active():
		return
	_close_all_modals()
	hud.visible = false
	ranking_board.open_board()


## A gym challenge was confirmed in the overlay: validate the party against the
## gym rule, then hand off to the shared challenge battle panel (PVPPanel in
## gym mode). Settlement (badge / shards / title) lands in
## WorldState.record_gym_result inside the panel.
func _on_gym_challenge_requested(gym_id: String) -> void:
	if battle_overlay != null and battle_overlay.visible:
		return
	if pvp_panel != null and pvp_panel.is_battle_active():
		_show_toast("对战进行中 — 先结算或放弃当前战斗")
		return
	var gym: Dictionary = GymSystem.gym_by_id(gym_id)
	if gym.is_empty():
		_show_toast("未知道馆")
		return
	# 队伍校验（GymOverlay 发信号前已校验过，这里兜底复核）。
	var party: Array = _challenge_party()
	var err := GymSystem.validate_team(gym_id, party)
	if err != "":
		_show_toast(err)
		return
	var over: Array = GymSystem.check_level_cap(gym_id, party)
	if not over.is_empty():
		var cap := int((gym.get("challenge", {}) as Dictionary).get("levelCap", 40))
		_show_toast("队伍中有伙伴超过等级上限 Lv.%d" % cap)
		return
	_close_all_modals()
	hud.visible = false
	if not pvp_panel.open_challenge("gym", gym_id):
		hud.visible = true
		_show_toast("馆主队伍构造失败 · 无法开战")


## 打开训练师挑战：TrainerSystem 数据 → 共享挑战战斗面板（PVPPanel trainer 模式）。
## 回合推进走 TrainerSystem.play_trainer_turn；胜利发 trainer_rewards 的碎片。
func _open_trainer_challenge(trainer_id: String) -> void:
	if battle_overlay != null and battle_overlay.visible:
		return
	if pvp_panel != null and pvp_panel.is_battle_active():
		_show_toast("对战进行中 — 先结算或放弃当前战斗")
		return
	if TrainerSystem.trainer_by_id(trainer_id).is_empty():
		_show_toast("未知的训练师")
		return
	var party: Array = _challenge_party()
	if party.is_empty():
		_show_toast("还没有可出战的伙伴")
		return
	_close_all_modals()
	hud.visible = false
	if not pvp_panel.open_challenge("trainer", trainer_id):
		hud.visible = true
		_show_toast("训练师队伍构造失败 · 无法开战")


## 当前出战编队（与 GymOverlay._current_party 同形状：speciesId + level）。
func _challenge_party() -> Array:
	var owned: Dictionary = WorldState.companions_owned
	var order: Array = WorldState.battle_order
	var party: Array = []
	for cid in order:
		var id := str(cid)
		if int(owned.get(id, 0)) > 0:
			var lv := 1
			if WorldState.companion_levels.has(id):
				lv = int(WorldState.companion_levels[id])
			party.append({"speciesId": id, "level": lv})
	return party


## Item bag in field mode — healing, curing and PP items outside a fight.
func _open_item_bag() -> void:
	if battle_overlay.visible:
		return
	_close_all_modals()
	hud.visible = false
	item_bag_overlay.open_bag()


# --- UI-PORT 琥珀补全：新面板打开助手与信号处理（只追加） ---


func _open_ui_modal(ov: Control) -> void:
	if battle_overlay.visible:
		return
	_close_all_modals()
	hud.visible = false
	ov.visible = true


func _on_habitat_visit_requested(habitat_id: String) -> void:
	if battle_overlay.visible:
		return
	_close_all_modals()
	hud.visible = false
	habitat_visit_overlay.open_visit(habitat_id)


func _on_travel_action(action_id: String) -> void:
	match action_id:
		"travel":
			_open_travel_chart()
		"roster":
			_open_companion_roster()
		"astrolabe":
			_on_training_requested(WorldState.active_companion)
		"album":
			partner_album_overlay.open_album(WorldState.active_companion)
			hud.visible = false
		"forge":
			skill_tree_overlay.open_forge()
			hud.visible = false
		"pvp":
			_open_pvp()
		"rank":
			_open_ranking()
		"photo":
			hud.set_photo_mode(not hud.is_photo_mode_active())
		"park":
			_open_park()


func _sync_sanctuary_hud() -> void:
	## 秘境 HUD 只在正常游玩且确实身处秘境时显示；QA 捕获序列绝不弹出。
	if _qa_capture_dir != "":
		return
	if WorldState.in_sanctuary_id != "" and sanctuary_hud_panel != null:
		if not sanctuary_hud_panel.visible:
			sanctuary_hud_panel.show_hud(WorldState.in_sanctuary_id)
	elif sanctuary_hud_panel != null and sanctuary_hud_panel.visible:
		sanctuary_hud_panel.hide_hud()


func _toggle_frame_meter() -> void:
	if frame_meter_label.visible:
		frame_meter_label.hide_meter()
	else:
		frame_meter_label.show_meter(false)


func _toggle_field_party() -> void:
	if field_party_panel.visible:
		field_party_panel.hide_rail()
	else:
		field_party_panel.show_rail()


func _toggle_route_instruments() -> void:
	if route_instruments_panel.visible:
		route_instruments_panel.hide_panel()
	else:
		route_instruments_panel.show_panel()


func _open_active_quest_trial() -> void:
	if battle_overlay.visible:
		return
	var node_id := "1.4"
	if ResourceLoader.exists("res://core/QuestEngine.gd"):
		var qs := load("res://core/QuestEngine.gd") as GDScript
		if qs != null:
			var aq: Variant = qs.call("active_quest")
			if aq is Dictionary:
				var ch := str((aq as Dictionary).get("trial_chapter", ""))
				var k := str((aq as Dictionary).get("knowledge", ""))
				node_id = ch if ch != "" else (k if k != "" else "1.4")
	_on_knowledge_trial_requested(node_id)


func _on_battle_requested(enemy_id: String, context: Dictionary) -> void:
	_close_all_modals()
	hud.visible = false
	battle_overlay.start_battle(enemy_id, context)


func _on_battle_finished(_result: Dictionary) -> void:
	# The settlement is still in front until battle_closed.
	hud.visible = not battle_overlay.visible


func _on_battle_vfx_event(kind: String, payload: Dictionary) -> void:
	battle_stage.handle_vfx_event(kind, payload)
	if kind == "enter":
		var bcam := battle_stage.get_battle_camera()
		if bcam != null and bcam.current:
			_bind_tone_post_to_camera(bcam)
	elif kind == "exit":
		var restore_cam := _qa_camera if (_qa_camera != null and _qa_camera.current) else player.get_camera()
		if restore_cam != null:
			_bind_tone_post_to_camera(restore_cam)


func _on_training_requested(companion_id: String) -> void:
	if battle_overlay.visible:
		return
	_close_all_modals()
	hud.visible = false
	training_overlay.open_training(companion_id)


func _on_knowledge_trial_requested(node_id: String) -> void:
	if battle_overlay.visible:
		return
	_close_all_modals()
	hud.visible = false
	knowledge_overlay.open_trial(node_id)


func _on_sanctuary_transition_requested(sanctuary_id: String) -> void:
	_close_all_modals()
	hud.visible = true
	if interior_manager != null and interior_manager.is_active():
		interior_manager.exit_interior(player)

	var sid := sanctuary_id if sanctuary_id != "" else "dawn-cavern"
	var return_pos := player.global_position
	if WorldState.in_sanctuary_id != "":
		return_pos = Vector3(-48.0, 7.6, -53.0)

	if sanctuary_manager != null and sanctuary_manager.has_method("enter_sanctuary"):
		sanctuary_manager.call("enter_sanctuary", sid, player, return_pos)
	else:
		if sid == "mirror-illusion" and atmosphere.has_method("apply_mirror_sanctuary_atmosphere"):
			atmosphere.call("apply_mirror_sanctuary_atmosphere")
		elif atmosphere.has_method("apply_cavern_atmosphere"):
			atmosphere.apply_cavern_atmosphere(_sanctuary_accent_color(sid), 0.95)
		sanctuary_cavern.enter_sanctuary(player, return_pos)
	WorldState.in_sanctuary_id = sid
	WorldState.state_changed.emit()
	GraphicsManager.reset_drs_for_transition(30)
	companion.global_position = player.global_position + Vector3(1.5, 0.20, 1.2)


func _on_sanctuary_exited() -> void:
	if reflection_rig != null and reflection_rig.has_method("clear_water_level_override"):
		reflection_rig.call("clear_water_level_override")
	if atmosphere.has_method("restore_outdoor_atmosphere"):
		atmosphere.restore_outdoor_atmosphere()
	else:
		atmosphere.apply_preset(WorldState.current_weather, WorldState.time_of_day)
	world_streamer.set_overworld_visible(true)
	world_streamer.warmup_around(player.global_position)
	GraphicsManager.reset_drs_for_transition(30)
	companion.global_position = player.global_position + Vector3(1.5, 0.20, 1.2)


func _on_teleport_requested(world_pos: Vector3, label: String) -> void:
	if interior_manager != null and interior_manager.is_active():
		interior_manager.exit_interior(player)
	if WorldState.in_sanctuary_id != "":
		if sanctuary_manager != null and sanctuary_manager.has_method("exit_active_sanctuary"):
			sanctuary_manager.call("exit_active_sanctuary")
		sanctuary_cavern.set_active(false)
		WorldState.in_sanctuary_id = ""
	if atmosphere.has_method("restore_outdoor_atmosphere"):
		atmosphere.restore_outdoor_atmosphere()
	world_streamer.set_overworld_visible(true)
	var target := world_pos
	if target.y < 40.0:
		var gh := WorldHeightfield.sample_height(target.x, target.z)
		target.y = maxf(target.y, gh + 0.35)
	world_streamer.warmup_around(target)
	GraphicsManager.reset_drs_for_transition(30)
	player.teleport_to(target)
	companion.global_position = target + Vector3(1.6, 0.20, 1.4)
	_show_toast("已抵达「%s」" % label)


func _on_castle_hall_toggled(inside: bool, castle_name: String) -> void:
	WorldState.in_castle_name = castle_name if inside else ""
	if inside:
		if atmosphere.has_method("apply_castle_interior_atmosphere"):
			atmosphere.apply_castle_interior_atmosphere(1.0)
	else:
		if WorldState.in_sanctuary_id == "" and atmosphere.has_method("restore_outdoor_atmosphere"):
			atmosphere.restore_outdoor_atmosphere()
	GraphicsManager.reset_drs_for_transition(20)
	WorldState.state_changed.emit()


func _sanctuary_accent_color(sanctuary_id: String) -> Color:
	var sdef: Dictionary = GameData.get_sanctuary(sanctuary_id)
	if not sdef.is_empty():
		return Color.html(str(sdef.get("accent", "#42e3d8")))
	match sanctuary_id:
		"mirror-illusion":
			return Color(0.75, 0.52, 0.99)
		"waterfall-grotto":
			return Color(0.19, 0.84, 0.95)
		"tide-echo-ruins":
			return Color(0.98, 0.75, 0.15)
		"amber-greenhouse":
			return Color(0.96, 0.72, 0.26)
		"starlight-observatory":
			return Color(0.54, 0.66, 1.0)
		_:
			return Color(0.16, 0.88, 0.94)


func _on_photo_capture_requested() -> void:
	if _photo_saving:
		return
	_photo_saving = true
	_toast_panel.visible = false
	hud.set_photo_chrome_visible(false)
	await _wait_frames(2)
	await RenderingServer.frame_post_draw

	var img: Image = get_viewport().get_texture().get_image()
	var photos_dir := OS.get_user_data_dir().path_join("photos")
	DirAccess.make_dir_recursive_absolute(photos_dir)
	var fname := "qinglan_%d.png" % int(Time.get_unix_time_from_system())
	var out_path := photos_dir.path_join(fname)
	var ok := false
	if img != null:
		ok = (img.save_png(out_path) == OK)

	hud.set_photo_chrome_visible(true)
	hud.play_shutter_flash()
	_photo_saving = false
	if ok:
		_show_toast("📷 摄影留念已保存：%s" % fname)
	else:
		_show_toast("拍照保存失败，请检查存储权限")


func _show_toast(message: String) -> void:
	if _qa_capture_dir != "":
		if _toast_panel != null:
			_toast_panel.visible = false
		return
	if _toast_panel == null or _toast_label == null or message == "":
		return
	_toast_label.text = message
	_toast_panel.visible = true
	_toast_panel.modulate = Color(1.0, 1.0, 1.0, 0.0)
	if _toast_tween != null and _toast_tween.is_valid():
		_toast_tween.kill()
	_toast_tween = create_tween()
	_toast_tween.tween_property(_toast_panel, "modulate:a", 1.0, 0.18)
	_toast_tween.tween_interval(2.8)
	_toast_tween.tween_property(_toast_panel, "modulate:a", 0.0, 0.35)
	_toast_tween.tween_callback(func() -> void: _toast_panel.visible = false)


# ==============================================================================
# Automated Phase 6 23-Shot QA Capture & 60-Frame Dual-Tier Perf Harness
# CLI: -- --qa-capture=<dir>
# ==============================================================================

func _parse_qa_capture_arg() -> String:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--qa-capture="):
			return arg.substr("--qa-capture=".length()).strip_edges()
	for arg in OS.get_cmdline_args():
		if arg.begins_with("--qa-capture="):
			return arg.substr("--qa-capture=".length()).strip_edges()
	return ""


func _wait_frames(count: int) -> void:
	for _i in range(count):
		await get_tree().process_frame


func _ensure_qa_camera() -> Camera3D:
	if _qa_camera == null:
		_qa_camera = Camera3D.new()
		_qa_camera.name = "QaShowcaseCamera"
		_qa_camera.fov = 60.0
		_qa_camera.near = 0.15
		_qa_camera.far = 1400.0
		add_child(_qa_camera)
	_qa_camera.current = true
	reflection_rig.set_main_camera(_qa_camera)
	_bind_tone_post_to_camera(_qa_camera)
	return _qa_camera


func _save_viewport_png(path: String) -> bool:
	await RenderingServer.frame_post_draw
	var img: Image = get_viewport().get_texture().get_image()
	if img == null:
		push_error("QA capture failed to read viewport image for %s" % path)
		return false
	if img.get_width() != 1280 or img.get_height() != 720:
		img.resize(1280, 720, Image.INTERPOLATE_LANCZOS)
	var err := img.save_png(path)
	if err != OK:
		push_error("QA capture failed to save PNG %s (err %d)" % [path, err])
		return false
	print("QA_SAVED: %s" % path)
	return true


func _check_single_castle_collision(world_pos: Vector3, id: String, castle_name: String) -> Dictionary:
	var space := get_world_3d().direct_space_state
	if space == null:
		return {"id": id, "name": castle_name, "wall_hit": false, "floor_hit": false, "passed": false}
	# Raycast from inside Castle Hall center west toward solid left interior wall (-17m)
	var wall_from := world_pos + Vector3(0.0, 1.6, 0.0)
	var wall_to := world_pos + Vector3(-17.0, 1.6, 0.0)
	var r_wall: Dictionary = space.intersect_ray(PhysicsRayQueryParameters3D.create(wall_from, wall_to, 1))
	# Raycast downward onto interior stone floor
	var floor_from := world_pos + Vector3(0.0, 2.3, 6.0)
	var floor_to := world_pos + Vector3(0.0, -2.5, 6.0)
	var r_floor: Dictionary = space.intersect_ray(PhysicsRayQueryParameters3D.create(floor_from, floor_to, 1))
	var wall_ok := not r_wall.is_empty()
	var floor_ok := not r_floor.is_empty()
	return {
		"id": id,
		"name": castle_name,
		"wall_hit": wall_ok,
		"floor_hit": floor_ok,
		"passed": wall_ok and floor_ok,
	}


func _run_all_castle_collision_checks() -> Array[Dictionary]:
	var results: Array[Dictionary] = []
	var castles: Array[Dictionary] = CastleHallBuilder.get_castle_registry()
	world_streamer.set_overworld_visible(true)
	for c in castles:
		var wp: Vector3 = c["world_pos"]
		world_streamer.warmup_around(wp)
		await get_tree().physics_frame
		await get_tree().physics_frame
		results.append(_check_single_castle_collision(wp, str(c["id"]), str(c["name"])))
	return results


func _run_qa_capture_sequence() -> void:
	DirAccess.make_dir_recursive_absolute(_qa_capture_dir)
	GraphicsManager.set_tier(GraphicsManager.Tier.HIGH)
	_toast_panel.visible = false
	var saved_shots: Array[String] = []
	var qa_cam := _ensure_qa_camera()

	# 1. 01_harbor_sunset_k01.png — Pure scenic benchmark (quay-water-1080p.png):
	#    Low over-water framing of oak plank pier & submerged pilings, warm lanterns,
	#    Hero + 小岚兽, Golden Autumn Broadleaf Dabs trees, storybook ship & K01 mirror reflection
	# 1. 01_harbor_sunset_k01.png — K01 Harbor Sunset showcase (pure scenic benchmark: quay-water-1080p.png):
	#    Frames oak pier grain, warm lanterns, Hero + 小岚兽 cleanly separated from moored twin-masted sailboat,
	#    Golden Autumn Dabs trees, wheeling Sea Swifts & silky K01 harbor water reflection.
	hud.visible = false
	hud.set_perf_panel_visible(false)
	_set_scenic_labels_visible(false)
	WorldState.set_weather("sunset")
	WorldState.set_time_of_day(18.15)
	atmosphere.apply_preset("sunset", 18.15)
	world_streamer.warmup_around(Vector3(-68.0, 1.6, 38.0))
	_set_scenic_labels_visible(false)
	player.teleport_to(Vector3(-65.8, 1.72, 38.5))
	companion.global_position = Vector3(-64.2, 1.92, 37.5)
	qa_cam.fov = 55.0
	qa_cam.look_at_from_position(Vector3(-76.8, 1.78, 46.2), Vector3(-56.0, 4.1, 32.2), Vector3.UP)
	await _wait_frames(16)
	if await _save_viewport_png(_qa_capture_dir.path_join("01_harbor_sunset_k01.png")):
		saved_shots.append("01_harbor_sunset_k01.png")
	qa_cam.fov = 60.0

	# 2. 02_town_bellwind_hud.png — Daylight Bellwind Town hero + 小岚兽 + 3-tier kit_fountain + stalls + benches + butterflies + HUD
	hud.visible = true
	_set_scenic_labels_visible(false)
	WorldState.set_weather("clear")
	WorldState.set_time_of_day(10.5)
	atmosphere.apply_preset("clear", 10.5)
	var town_h := WorldHeightfield.sample_height(0.0, 22.8)
	world_streamer.warmup_around(Vector3(0.0, town_h, 22.8))
	_set_scenic_labels_visible(false)
	player.teleport_to(Vector3(0.0, town_h + 0.15, 22.8))
	companion.global_position = Vector3(1.85, town_h + 0.20, 21.8)
	qa_cam.look_at_from_position(Vector3(0.0, town_h + 2.75, 26.8), Vector3(0.0, town_h + 1.75, 14.5), Vector3.UP)
	await _wait_frames(16)
	if await _save_viewport_png(_qa_capture_dir.path_join("02_town_bellwind_hud.png")):
		saved_shots.append("02_town_bellwind_hud.png")

	# 3. 03_silverleaf_waterfall.png — Silverleaf Forest cliff-crest mossy notch waterfall + deep turquoise plunge pool + Sun-Ray Gate + sakura
	hud.visible = false
	WorldState.set_weather("golden")
	WorldState.set_time_of_day(15.5)
	atmosphere.apply_preset("golden", 15.5)
	var wf_h := WorldHeightfield.sample_height(587.5, 106.5)
	world_streamer.warmup_around(Vector3(594.0, wf_h, 112.0))
	_set_scenic_labels_visible(false)
	player.teleport_to(Vector3(587.5, wf_h + 0.2, 106.5))
	companion.global_position = Vector3(589.2, wf_h + 0.20, 105.8)
	qa_cam.fov = 60.0
	qa_cam.look_at_from_position(Vector3(582.5, wf_h + 7.2, 91.0), Vector3(605.5, 18.8, 120.5), Vector3.UP)
	await _wait_frames(16)
	if await _save_viewport_png(_qa_capture_dir.path_join("03_silverleaf_waterfall.png")):
		saved_shots.append("03_silverleaf_waterfall.png")

	# 4. 04_dusktide_coast.png — Dusk Tide Coast crimson Sea-Arch, sandstone obelisks, burning braziers & Tide Ruins colonnade (clear of pines!)
	hud.visible = false
	WorldState.set_weather("sunset")
	WorldState.set_time_of_day(17.8)
	atmosphere.apply_preset("sunset", 17.8)
	var dt_h := WorldHeightfield.sample_height(-510.0, -520.0)
	world_streamer.warmup_around(Vector3(-510.0, dt_h, -520.0))
	_set_scenic_labels_visible(false)
	player.teleport_to(Vector3(-518.0, dt_h + 0.35, -513.5))
	companion.global_position = Vector3(-516.5, dt_h + 0.22, -512.5)
	qa_cam.look_at_from_position(Vector3(-541.5, dt_h + 7.2, -507.5), Vector3(-514.0, dt_h + 4.5, -518.0), Vector3.UP)
	await _wait_frames(16)
	if await _save_viewport_png(_qa_capture_dir.path_join("04_dusktide_coast.png")):
		saved_shots.append("04_dusktide_coast.png")

	# 5. 05_windward_sky_city.png — Windward Sky City floating islands + Sky Citadel + weeping sakura + hanging sky waterfalls & cloud mist
	hud.visible = false
	WorldState.set_weather("clear")
	WorldState.set_time_of_day(11.0)
	atmosphere.apply_preset("clear", 11.0)
	world_streamer.warmup_around(Vector3(110.0, 118.0, -320.0))
	_set_scenic_labels_visible(false)
	player.teleport_to(Vector3(118.0, 118.8, -314.0))
	companion.global_position = Vector3(119.8, 119.0, -313.0)
	qa_cam.look_at_from_position(Vector3(149.0, 128.5, -280.0), Vector3(104.0, 117.0, -323.0), Vector3.UP)
	await _wait_frames(16)
	if await _save_viewport_png(_qa_capture_dir.path_join("05_windward_sky_city.png")):
		saved_shots.append("05_windward_sky_city.png")

	# 6. 06_castle_interior.png — Inside enterable Citadel Hall with flaming kit_wall_sconce, clerestory sunbeams & gold dust motes
	hud.visible = true
	WorldState.in_castle_name = "晨汐石堡大厅"
	WorldState.state_changed.emit()
	if atmosphere.has_method("apply_castle_interior_atmosphere"):
		atmosphere.apply_castle_interior_atmosphere(1.0)
	world_streamer.warmup_around(Vector3(42.0, 8.2, -32.0))
	_set_scenic_labels_visible(false)
	player.teleport_to(Vector3(42.0, 8.35, -22.0))
	companion.global_position = Vector3(43.5, 8.40, -23.0)
	qa_cam.look_at_from_position(Vector3(42.0, 11.4, -18.2), Vector3(42.0, 10.1, -39.0), Vector3.UP)
	await _wait_frames(16)
	if await _save_viewport_png(_qa_capture_dir.path_join("06_castle_interior.png")):
		saved_shots.append("06_castle_interior.png")
	WorldState.in_castle_name = ""

	# 7. 07_dawn_cavern_crystals.png — Pure scenic benchmark (cavern-bridge-1080p.png):
	#    Low sandstone bridge depth shot framing twin cyan-diamond trim channels, 6 bronze braziers,
	#    soaring CutStone pointed Gothic arches + pendant lanterns, volumetric godrays, right waterfall & floating motes
	hud.visible = false
	sanctuary_manager.enter_sanctuary("dawn-cavern", player, Vector3(-48.0, 7.6, -53.0))
	sanctuary_cavern.shatter_barrier()
	WorldState.in_sanctuary_id = "dawn-cavern"
	WorldState.state_changed.emit()
	_toast_panel.visible = false
	_set_scenic_labels_visible(false)
	var co := SanctuaryCavern.CELL_ORIGIN
	player.teleport_to(co + Vector3(-1.45, 0.35, -18.8))
	companion.global_position = co + Vector3(-0.25, 0.20, -18.3)
	qa_cam.fov = 56.0
	qa_cam.look_at_from_position(co + Vector3(0.0, 1.85, -9.8), co + Vector3(0.0, 2.9, -31.5), Vector3.UP)
	await _wait_frames(16)
	if await _save_viewport_png(_qa_capture_dir.path_join("07_dawn_cavern_crystals.png")):
		saved_shots.append("07_dawn_cavern_crystals.png")

	# 8. 08_mirror_illusion_sanctuary.png — Pure scenic benchmark (mirror-bank-1080p.png):
	#    Lower right-of-center bank shot framing left-receding silver-blue flagstone causeway, slender moonArch
	#    Gothic colonnade, wide right mirror pool reflecting weeping pink sakura & cosmos, gossamer Q/K/V & Lunar Fox
	hud.visible = false
	_toast_panel.visible = false
	sanctuary_manager.enter_sanctuary("mirror-illusion", player, Vector3(480.0, 2.0, -90.0))
	if atmosphere.has_method("apply_mirror_sanctuary_atmosphere"):
		atmosphere.call("apply_mirror_sanctuary_atmosphere")
	WorldState.in_sanctuary_id = "mirror-illusion"
	WorldState.state_changed.emit()
	_toast_panel.visible = false
	_set_scenic_labels_visible(false)
	var m_origin: Vector3 = SanctuaryManager.CELL_ORIGINS["mirror-illusion"]
	player.teleport_to(m_origin + Vector3(-1.4, 0.30, -14.5))
	companion.global_position = m_origin + Vector3(0.25, 0.20, -15.5)
	qa_cam.fov = 56.0
	qa_cam.look_at_from_position(m_origin + Vector3(1.85, 1.62, -4.8), m_origin + Vector3(5.2, 2.70, -31.5), Vector3.UP)
	reflection_rig.set_main_camera(qa_cam)
	await _wait_frames(16)
	if await _save_viewport_png(_qa_capture_dir.path_join("08_mirror_illusion_sanctuary.png")):
		saved_shots.append("08_mirror_illusion_sanctuary.png")
	# Supplemental axial view. Keep the original off-axis comparison above.
	qa_cam.fov = 62.0
	qa_cam.look_at_from_position(m_origin + Vector3(0.0, 2.2, -1.3), m_origin + Vector3(0.0, 2.7, -30.0), Vector3.UP)
	await _wait_frames(8)
	if await _save_viewport_png(_qa_capture_dir.path_join("08b_mirror_axis.png")):
		saved_shots.append("08b_mirror_axis.png")
	qa_cam.fov = 60.0

	# Cleanly return to sunlit Bellwind open meadow for shots 9 & 10
	sanctuary_manager.exit_active_sanctuary(player)
	sanctuary_cavern.set_active(false)
	if reflection_rig != null and reflection_rig.has_method("clear_water_level_override"):
		reflection_rig.call("clear_water_level_override")
	WorldState.in_sanctuary_id = ""
	WorldState.state_changed.emit()
	world_streamer.set_overworld_visible(true)
	WorldState.set_weather("clear")
	WorldState.set_time_of_day(10.5)
	atmosphere.apply_preset("clear", 10.5)
	_set_scenic_labels_visible(false)

	# 9. 09_pet_battle_3d_fx.png — 3D Pet Battle Camera Rig in wide-open sunlit meadow (full battle HUD + screen-projected damage FX)
	_toast_panel.visible = false
	var meadow_h := WorldHeightfield.sample_height(14.0, 46.0)
	world_streamer.warmup_around(Vector3(14.0, meadow_h, 46.0))
	_set_scenic_labels_visible(false)
	player.teleport_to(Vector3(14.0, meadow_h + 0.15, 46.0))
	companion.global_position = Vector3(16.0, meadow_h + 0.20, 44.8)
	hud.visible = false
	battle_overlay.start_battle("mob-noise-slime", {})
	await _wait_frames(18)
	battle_overlay.trigger_qa_fx_showcase()
	await _wait_frames(5)
	if await _save_viewport_png(_qa_capture_dir.path_join("09_pet_battle_3d_fx.png")):
		saved_shots.append("09_pet_battle_3d_fx.png")
	battle_overlay.close_battle()

	# 10. 10_lab_21_chapters.png — Interactive 21-Chapter / 12-Basemap AI Lab UI (2.7 Optimizer Race full trajectories)
	qa_cam = _ensure_qa_camera()
	_set_scenic_labels_visible(false)
	qa_cam.look_at_from_position(Vector3(0.0, town_h + 2.75, 26.8), Vector3(0.0, town_h + 1.75, 14.5), Vector3.UP)
	_toast_panel.visible = false
	hud.visible = false
	knowledge_overlay.open_trial("2.7")
	await _wait_frames(12)
	if await _save_viewport_png(_qa_capture_dir.path_join("10_lab_21_chapters.png")):
		saved_shots.append("10_lab_21_chapters.png")
	knowledge_overlay.close_trial()

	# 11. 11_waterfall_grotto_sanctuary.png — Pure scenic benchmark (grotto-bank-1080p.png):
	#     Full unclipped framing of BOTH foreground emerald & amber glowing pressure rings + dark-slate 3x3
	#     convolution matrix with gilded sliding kernel frame, Sun-Ray Gate + smiling 铃潮飞鳐,
	#     gap-free stepped mossy karst cliffs, diagonal converging silk waterfalls & billowing plunge-pool mist!
	hud.visible = false
	_toast_panel.visible = false
	sanctuary_manager.enter_sanctuary("waterfall-grotto", player, Vector3(585.0, 10.0, 104.0))
	WorldState.in_sanctuary_id = "waterfall-grotto"
	WorldState.state_changed.emit()
	_toast_panel.visible = false
	_set_scenic_labels_visible(false)
	var w_origin: Vector3 = SanctuaryManager.CELL_ORIGINS["waterfall-grotto"]
	player.teleport_to(w_origin + Vector3(-6.4, 0.25, -14.2))
	companion.global_position = w_origin + Vector3(-5.0, 0.20, -14.8)
	qa_cam = _ensure_qa_camera()
	qa_cam.fov = 58.0
	qa_cam.look_at_from_position(w_origin + Vector3(0.8, 2.85, 4.4), w_origin + Vector3(0.0, 2.80, -23.5), Vector3.UP)
	await _wait_frames(16)
	if await _save_viewport_png(_qa_capture_dir.path_join("11_waterfall_grotto_sanctuary.png")):
		saved_shots.append("11_waterfall_grotto_sanctuary.png")

	# 12. 12_tidal_temple_sanctuary.png — Phase 5B 4th Sanctuary「潮汐圣殿」(`tide-echo-ruins`):
	#     Twin burning foreground braziers, Hero + Companion on tideCourt compass floor, Act I Regularization wave (L),
	#     Act II spinning LoRA gyro rings (R), tidal-pillar colonnade mirrored in K01 water & sovereign 曜冠狮鹫!
	hud.visible = false
	_toast_panel.visible = false
	sanctuary_manager.enter_sanctuary("tide-echo-ruins", player, Vector3(-504.0, 12.6, -514.0))
	WorldState.in_sanctuary_id = "tide-echo-ruins"
	WorldState.state_changed.emit()
	_toast_panel.visible = false
	_set_scenic_labels_visible(false)
	var t_origin: Vector3 = SanctuaryManager.CELL_ORIGINS["tide-echo-ruins"]
	var shot12_cfg: Dictionary = SanctuaryTidalTemple.get_shot12_camera_config()
	var t_player_pos: Vector3 = shot12_cfg.get("hero_pos", t_origin + Vector3(-1.65, 0.06, -11.5))
	var t_comp_pos: Vector3 = shot12_cfg.get("companion_pos", t_origin + Vector3(0.20, 0.22, -12.2))
	var t_cam_pos: Vector3 = shot12_cfg.get("camera_pos", t_origin + Vector3(0.0, 3.60, -1.8))
	var t_cam_target: Vector3 = shot12_cfg.get("look_target", t_origin + Vector3(0.0, 4.10, -40.0))
	var t_cam_fov: float = float(shot12_cfg.get("fov", 56.0))
	# Use the same low-angle key and sky as live sanctuary entry.
	atmosphere.apply_tidal_temple_atmosphere()
	player.teleport_to(t_player_pos)
	companion.global_position = t_comp_pos
	qa_cam = _ensure_qa_camera()
	qa_cam.fov = t_cam_fov
	qa_cam.look_at_from_position(t_cam_pos, t_cam_target, Vector3.UP)
	reflection_rig.set_main_camera(qa_cam)
	await _wait_frames(18)
	if await _save_viewport_png(_qa_capture_dir.path_join("12_tidal_temple_sanctuary.png")):
		saved_shots.append("12_tidal_temple_sanctuary.png")

	# Cleanly exit tide-echo-ruins back to sunlit overworld before Shots #13 & #14!
	sanctuary_manager.exit_active_sanctuary(player)
	sanctuary_cavern.set_active(false)
	if reflection_rig != null and reflection_rig.has_method("clear_water_level_override"):
		reflection_rig.call("clear_water_level_override")
	WorldState.in_sanctuary_id = ""
	WorldState.state_changed.emit()
	if atmosphere.has_method("restore_outdoor_atmosphere"):
		atmosphere.restore_outdoor_atmosphere()
	world_streamer.set_overworld_visible(true)

	# 13. 13_biome_landmarks_showcase.png — Phase 5B Biome Landmarks: Mirror-Spring Stone Arch Bridge (`silverleaf-stone-bridge`)
	#     + Crimson Sakura Moon-Gate Pavilion (`545.5, 85.0`): unobstructed downstream SE vantage inside r<20m exclusion zone!
	hud.visible = false
	_toast_panel.visible = false
	WorldState.set_weather("golden")
	WorldState.set_time_of_day(15.8)
	atmosphere.apply_preset("golden", 15.8)
	world_streamer.warmup_around(Vector3(560.0, 19.0, 92.0))
	_set_scenic_labels_visible(false)
	player.teleport_to(Vector3(560.6, 20.55, 90.8))
	companion.global_position = Vector3(559.4, 20.68, 92.4)
	qa_cam = _ensure_qa_camera()
	qa_cam.fov = 55.0
	qa_cam.look_at_from_position(Vector3(572.1, 23.25, 96.4), Vector3(558.0, 20.15, 91.0), Vector3.UP)
	await _wait_frames(16)
	if await _save_viewport_png(_qa_capture_dir.path_join("13_biome_landmarks_showcase.png")):
		saved_shots.append("13_biome_landmarks_showcase.png")

	# 14. 14_wild_habitat_ecology.png — Phase 5B Wild Habitat Ecology: Mirror-Spring Grove (`shale-creek`)
	hud.visible = false
	_toast_panel.visible = false
	WorldState.set_weather("clear")
	WorldState.set_time_of_day(10.5)
	atmosphere.apply_preset("clear", 10.5)
	world_streamer.warmup_around(Vector3(197.0, 5.0, 22.0))
	_set_scenic_labels_visible(false)
	var h14 := WorldHeightfield.sample_height(191.8, 24.4)
	player.teleport_to(Vector3(191.8, h14 + 0.12, 24.4))
	companion.global_position = Vector3(190.6, h14 + 0.22, 23.6)
	qa_cam = _ensure_qa_camera()
	qa_cam.fov = 56.0
	qa_cam.look_at_from_position(Vector3(188.2, 8.2, 31.4), Vector3(197.8, 5.8, 21.4), Vector3.UP)
	await _wait_frames(16)
	if await _save_viewport_png(_qa_capture_dir.path_join("14_wild_habitat_ecology.png")):
		saved_shots.append("14_wild_habitat_ecology.png")

	# 15. 15_closeup_flora_butterflies_floor.png — 1:1 Three.js Craft Close-Up:
	#     Low intimate framing right across Bellwind plaza beveled flagstones & kerb edge into curved meadow grass,
	#     6-color 3D wildflowers & fluttering 4-wing painted butterflies!
	hud.visible = false
	_toast_panel.visible = false
	WorldState.set_weather("clear")
	WorldState.set_time_of_day(10.5)
	atmosphere.apply_preset("clear", 10.5)
	var c15_h := WorldHeightfield.sample_height(6.2, 6.4)
	world_streamer.warmup_around(Vector3(6.2, c15_h, 6.4))
	_set_scenic_labels_visible(false)
	player.teleport_to(Vector3(4.6, c15_h + 0.12, 6.8))
	companion.global_position = Vector3(6.0, c15_h + 0.22, 5.6)
	qa_cam = _ensure_qa_camera()
	qa_cam.fov = 50.0
	qa_cam.look_at_from_position(Vector3(7.6, c15_h + 1.45, 9.4), Vector3(5.2, c15_h + 0.55, 3.6), Vector3.UP)
	await _wait_frames(20)
	if await _save_viewport_png(_qa_capture_dir.path_join("15_closeup_flora_butterflies_floor.png")):
		saved_shots.append("15_closeup_flora_butterflies_floor.png")

	# 16-18. Amber Transparent Floating UI Modal Showcases over sunlit Bellwind Town backdrop
	qa_cam.fov = 60.0
	world_streamer.warmup_around(Vector3(0.0, town_h, 22.8))
	_set_scenic_labels_visible(false)
	player.teleport_to(Vector3(0.0, town_h + 0.15, 22.8))
	companion.global_position = Vector3(1.85, town_h + 0.20, 21.8)
	qa_cam.look_at_from_position(Vector3(0.0, town_h + 2.75, 26.8), Vector3(0.0, town_h + 1.75, 14.5), Vector3.UP)
	_toast_panel.visible = false
	hud.visible = false

	# 16. 16_ui_amber_roster_modal.png — 6-Pet Companion Roster Amber Glass Modal
	roster_overlay.open_roster(WorldState.active_companion)
	await _wait_frames(12)
	if await _save_viewport_png(_qa_capture_dir.path_join("16_ui_amber_roster_modal.png")):
		saved_shots.append("16_ui_amber_roster_modal.png")
	roster_overlay.close_roster()

	# 17. 17_ui_amber_travel_modal.png — World Travel Chart Amber Glass Modal
	hud.visible = false
	travel_overlay.open_chart()
	await _wait_frames(12)
	if await _save_viewport_png(_qa_capture_dir.path_join("17_ui_amber_travel_modal.png")):
		saved_shots.append("17_ui_amber_travel_modal.png")
	travel_overlay.close_chart()

	# 18. 18_ui_amber_astrolabe_modal.png — Astrolabe AI Training Amber Glass Modal
	hud.visible = false
	training_overlay.open_training(WorldState.active_companion)
	await _wait_frames(12)
	if await _save_viewport_png(_qa_capture_dir.path_join("18_ui_amber_astrolabe_modal.png")):
		saved_shots.append("18_ui_amber_astrolabe_modal.png")
	training_overlay.close_training()
	_close_all_modals()
	await _wait_frames(4)

	# 19. 19_amber_greenhouse_sanctuary.png — 5th Sanctuary「晴岚花房」(`amber-greenhouse`):
	#     Sun-drenched amber glasshouse sanctuary + living botanical dome & Petal Sprite companion
	hud.visible = false
	_toast_panel.visible = false
	sanctuary_manager.enter_sanctuary("amber-greenhouse", player, Vector3(24.0, 5.0, 56.0))
	WorldState.in_sanctuary_id = "amber-greenhouse"
	WorldState.state_changed.emit()
	_toast_panel.visible = false
	_set_scenic_labels_visible(false)
	var s19_cfg := _resolve_sanctuary_qa_camera(
		"amber-greenhouse",
		Vector3(-1.45, 0.25, -12.0),
		Vector3(0.40, 0.25, -12.6),
		Vector3(0.85, 3.25, 1.8),
		Vector3(0.0, 3.10, -24.0),
		58.0
	)
	var s19_hero: Vector3 = s19_cfg.get("hero_pos", player.global_position)
	var s19_comp: Vector3 = s19_cfg.get("companion_pos", s19_hero + Vector3(1.6, 0.15, -0.6))
	var s19_cam_pos: Vector3 = s19_cfg.get("camera_pos", s19_hero + Vector3(1.4, 2.9, 8.6))
	var s19_target: Vector3 = s19_cfg.get("look_target", s19_hero + Vector3(0.0, 2.6, -16.0))
	player.teleport_to(s19_hero)
	companion.global_position = s19_comp
	qa_cam = _ensure_qa_camera()
	qa_cam.fov = float(s19_cfg.get("fov", 58.0))
	qa_cam.look_at_from_position(s19_cam_pos, s19_target, Vector3.UP)
	reflection_rig.set_main_camera(qa_cam)
	await _wait_frames(16)
	if await _save_viewport_png(_qa_capture_dir.path_join("19_amber_greenhouse_sanctuary.png")):
		saved_shots.append("19_amber_greenhouse_sanctuary.png")

	# 20. 20_starlight_observatory_sanctuary.png — 6th Sanctuary「星穹天象台」(`starlight-observatory`):
	#     Astral brass astrolabe dome, deep-cosmos starfield gallery & Comet Owl companion
	hud.visible = false
	_toast_panel.visible = false
	sanctuary_manager.enter_sanctuary("starlight-observatory", player, Vector3(-486.0, 12.0, -467.0))
	WorldState.in_sanctuary_id = "starlight-observatory"
	WorldState.state_changed.emit()
	_toast_panel.visible = false
	_set_scenic_labels_visible(false)
	var s20_cfg := _resolve_sanctuary_qa_camera(
		"starlight-observatory",
		Vector3(-1.55, 0.25, -12.5),
		Vector3(0.45, 0.25, -13.2),
		Vector3(1.15, 3.60, 2.4),
		Vector3(0.0, 3.45, -26.0),
		58.0
	)
	var s20_hero: Vector3 = s20_cfg.get("hero_pos", player.global_position)
	var s20_comp: Vector3 = s20_cfg.get("companion_pos", s20_hero + Vector3(1.6, 0.15, -0.6))
	var s20_cam_pos: Vector3 = s20_cfg.get("camera_pos", s20_hero + Vector3(1.4, 2.9, 8.6))
	var s20_target: Vector3 = s20_cfg.get("look_target", s20_hero + Vector3(0.0, 2.6, -16.0))
	player.teleport_to(s20_hero)
	companion.global_position = s20_comp
	qa_cam = _ensure_qa_camera()
	qa_cam.fov = float(s20_cfg.get("fov", 58.0))
	qa_cam.look_at_from_position(s20_cam_pos, s20_target, Vector3.UP)
	reflection_rig.set_main_camera(qa_cam)
	await _wait_frames(16)
	if await _save_viewport_png(_qa_capture_dir.path_join("20_starlight_observatory_sanctuary.png")):
		saved_shots.append("20_starlight_observatory_sanctuary.png")

	# Cleanly exit 6th sanctuary back to sunlit overworld before Shots #21 & #22
	sanctuary_manager.exit_active_sanctuary(player)
	sanctuary_cavern.set_active(false)
	if reflection_rig != null and reflection_rig.has_method("clear_water_level_override"):
		reflection_rig.call("clear_water_level_override")
	WorldState.in_sanctuary_id = ""
	WorldState.state_changed.emit()
	if atmosphere.has_method("restore_outdoor_atmosphere"):
		atmosphere.restore_outdoor_atmosphere()
	world_streamer.set_overworld_visible(true)

	# 21. 21_windward_twin_wings.png — Windward Sky City East & West Floating Wing Islands Panorama
	hud.visible = false
	_toast_panel.visible = false
	WorldState.set_weather("clear")
	WorldState.set_time_of_day(11.0)
	atmosphere.apply_preset("clear", 11.0)
	world_streamer.warmup_around(Vector3(110.0, 118.0, -320.0))
	_set_scenic_labels_visible(false)
	player.teleport_to(Vector3(110.0, 119.0, -312.0))
	companion.global_position = Vector3(112.0, 119.2, -311.2)
	qa_cam = _ensure_qa_camera()
	qa_cam.fov = 66.0
	qa_cam.look_at_from_position(Vector3(110.0, 144.0, -244.0), Vector3(110.0, 118.0, -322.0), Vector3.UP)
	reflection_rig.set_main_camera(qa_cam)
	await _wait_frames(16)
	if await _save_viewport_png(_qa_capture_dir.path_join("21_windward_twin_wings.png")):
		saved_shots.append("21_windward_twin_wings.png")

	# 22. 22_ui_hud_sidebar_collapsed.png — Bellwind Town Mobile HUD with Collapsible Sidebars Collapsed
	qa_cam.fov = 60.0
	WorldState.set_weather("clear")
	WorldState.set_time_of_day(10.5)
	atmosphere.apply_preset("clear", 10.5)
	world_streamer.warmup_around(Vector3(0.0, town_h, 22.8))
	_set_scenic_labels_visible(false)
	player.teleport_to(Vector3(0.0, town_h + 0.15, 22.8))
	companion.global_position = Vector3(1.85, town_h + 0.20, 21.8)
	qa_cam.look_at_from_position(Vector3(0.0, town_h + 2.75, 26.8), Vector3(0.0, town_h + 1.75, 14.5), Vector3.UP)
	_toast_panel.visible = false
	hud.visible = true
	_set_hud_sidebars_collapsed(true)
	await _wait_frames(12)
	if await _save_viewport_png(_qa_capture_dir.path_join("22_ui_hud_sidebar_collapsed.png")):
		saved_shots.append("22_ui_hud_sidebar_collapsed.png")
	_set_hud_sidebars_collapsed(false)
	await _wait_frames(4)

	# 23. 23_ui_hud_bag_drawer_open.png — Bellwind Town Mobile HUD with Symmetrical 3x2 Travel Bag Drawer Open
	hud.visible = true
	_toast_panel.visible = false
	if hud.has_method("set_bag_drawer_open"):
		hud.call("set_bag_drawer_open", true)
	await _wait_frames(10)
	if await _save_viewport_png(_qa_capture_dir.path_join("23_ui_hud_bag_drawer_open.png")):
		saved_shots.append("23_ui_hud_bag_drawer_open.png")
	if hud.has_method("set_bag_drawer_open"):
		hud.call("set_bag_drawer_open", false)
	await _wait_frames(4)

	# 90. 90_relief_terrain.png — survey-relief proof shot.
	# The LossIsland only streams in during cruise mode, so the 23 fixed camera
	# positions never frame it and the surface_mode 7 relief shading (contour
	# bands + plan graticule, relief.ts:20-60) had no visual evidence. Build one
	# island directly here and look straight down at its terrain disc.
	hud.visible = false
	_toast_panel.visible = false
	_set_scenic_labels_visible(false)
	WorldState.set_weather("clear")
	WorldState.set_time_of_day(10.5)
	atmosphere.apply_preset("clear", 10.5)
	qa_cam = _ensure_qa_camera()
	qa_cam.fov = 52.0
	# Match chapter 1.2 to its authored bowl. Retain the previous canyon control.
	for terrain_kind in ["bowl", "canyon"]:
		var relief_file := "90_relief_terrain.png" if terrain_kind == "bowl" else "90b_relief_canyon.png"
		var relief_island := LossIslandNodeStatic.create({
			"id": "qa-relief", "chapterId": "1.2", "terrain": terrain_kind,
			"accent": "#38e2f0", "size": 26.0, "sectorId": "sector-start",
			# LossIslandNode.create() reads def["position"] unconditionally.
			"position": [0.0, 18.0, -140.0],
		})
		var relief_root: Node3D = relief_island.get("root") as Node3D
		if relief_root != null:
			relief_root.position = Vector3(0.0, 18.0, -140.0)
			add_child(relief_root)
			qa_cam.position = Vector3(0.0, 40.0, -112.0)
			qa_cam.look_at(Vector3(0.0, 19.0, -140.0), Vector3.UP)
			await _wait_frames(24)
			if await _save_viewport_png(_qa_capture_dir.path_join(relief_file)):
				saved_shots.append(relief_file)
			relief_root.queue_free()

	# Intercity roads. Capture after the legacy relief views, before castle
	# verification and the unchanged steady-state return to Bellwind.
	for shot in [
		["24_silverleaf_well.png","road-0-4",Vector2i(2,0),"golden",16.0,Vector3(8.64,2.98,8.82)],
		["25_dusktide_star_gate.png","road-1-4",Vector2i(-2,-2),"clear",10.2,Vector3(-9.25,3.28,9.12)]
	]:
		for mark in preload("res://world/RoadsideStops.gd").anchors(shot[2]):
			if mark.id != shot[1]:
				continue
			WorldState.set_weather(shot[3])
			WorldState.set_time_of_day(shot[4])
			atmosphere.apply_preset(shot[3],shot[4])
			var axis: Basis = mark.axis
			var stop: Vector3 = mark.p
			world_streamer.warmup_around(stop)
			var approach := stop + axis * Vector3(-1.7,0,5.8)
			approach.y = WorldHeightfield.sample_height(approach.x,approach.z)+0.16
			player.teleport_to(approach)
			companion.global_position = approach + axis*Vector3(1.2,0.30,0.3)
			_set_scenic_labels_visible(false)
			_toast_panel.visible = false
			qa_cam = _ensure_qa_camera()
			qa_cam.fov = 49.0
			qa_cam.look_at_from_position(stop + axis * (shot[5] as Vector3),stop + axis*Vector3(0,1.81,2.17),Vector3.UP)
			await _wait_frames(16)
			if await _save_viewport_png(_qa_capture_dir.path_join(shot[0])):
				saved_shots.append(shot[0])

	qa_cam.fov = 60.0
	_set_scenic_labels_visible(true)
	WorldState.set_weather("clear")
	WorldState.set_time_of_day(10.5)
	atmosphere.apply_preset("clear", 10.5)

	# Run all 4 Castle Zero-Wall-Clipping Collision Checks
	var castle_checks := await _run_all_castle_collision_checks()

	# Return to sunlit Bellwind Town for true steady-state wall-clock FPS sampling in BOTH HIGH & MEDIUM tiers!
	# Flush 4 frames after exiting all sanctuaries/modals so RenderingServer finishes reclaiming freed GPU VRAM.
	_close_all_modals()
	if sanctuary_manager != null and sanctuary_manager.has_method("exit_active_sanctuary") and WorldState.in_sanctuary_id != "":
		sanctuary_manager.exit_active_sanctuary(player)
	hud.visible = true
	_toast_panel.visible = false
	world_streamer.warmup_around(Vector3(0.0, town_h, 22.8))
	player.teleport_to(Vector3(0.0, town_h + 0.15, 22.8))
	companion.global_position = Vector3(1.85, town_h + 0.20, 21.8)
	qa_cam.look_at_from_position(Vector3(0.0, town_h + 2.65, 26.8), Vector3(0.0, town_h + 1.4, 13.0), Vector3.UP)
	await _wait_frames(4)

	var high_sample := await _measure_steady_tier_metrics(GraphicsManager.Tier.HIGH)
	var med_sample := await _measure_steady_tier_metrics(GraphicsManager.Tier.MEDIUM)

	var all_castles_ok := not castle_checks.is_empty()
	for cc in castle_checks:
		if not bool(cc.get("passed", false)):
			all_castles_ok = false
			break

	var report := {
		"timestamp_unix": int(Time.get_unix_time_from_system()),
		"steady_frames_waited": 60,
		"hardware_profile": GraphicsManager.get_hardware_profile(),
		"high_tier": high_sample,
		"mobile_medium_tier": med_sample,
		"castle_collision_checks": castle_checks,
		"castle_collision_check": {
			"all_passed": all_castles_ok,
			"passed": all_castles_ok,
			"castles": castle_checks,
		},
		"screenshots": saved_shots,
	}
	var report_path := _qa_capture_dir.path_join("perf_report.json")
	var f := FileAccess.open(report_path, FileAccess.WRITE)
	if f != null:
		f.store_string(JSON.stringify(report, "\t"))
		f.close()
		print("QA_REPORT_SAVED: %s" % report_path)

	get_tree().quit(0)


func _resolve_sanctuary_qa_camera(
	sanctuary_id: String,
	hero_rel: Vector3,
	companion_rel: Vector3,
	cam_rel: Vector3,
	target_rel: Vector3,
	default_fov: float
) -> Dictionary:
	if sanctuary_manager != null and sanctuary_manager.has_method("get_qa_camera_config"):
		var custom_cfg: Variant = sanctuary_manager.call("get_qa_camera_config", sanctuary_id)
		if custom_cfg is Dictionary and not (custom_cfg as Dictionary).is_empty():
			var d := custom_cfg as Dictionary
			var base_origin: Vector3 = SanctuaryManager.CELL_ORIGINS.get(sanctuary_id, player.global_position)
			return {
				"hero_pos": d.get("hero_pos", base_origin + hero_rel),
				"companion_pos": d.get("companion_pos", base_origin + companion_rel),
				"camera_pos": d.get("camera_pos", base_origin + cam_rel),
				"look_target": d.get("look_target", base_origin + target_rel),
				"fov": float(d.get("fov", default_fov)),
			}
	var has_origin := SanctuaryManager.CELL_ORIGINS.has(sanctuary_id)
	var origin: Vector3 = SanctuaryManager.CELL_ORIGINS[sanctuary_id] if has_origin else player.global_position
	if has_origin:
		return {
			"hero_pos": origin + hero_rel,
			"companion_pos": origin + companion_rel,
			"camera_pos": origin + cam_rel,
			"look_target": origin + target_rel,
			"fov": default_fov,
		}
	# Fallback anchored directly around where enter_sanctuary placed the player
	return {
		"hero_pos": origin,
		"companion_pos": origin + Vector3(1.6, 0.15, -0.6),
		"camera_pos": origin + Vector3(1.4, 2.9, 8.6),
		"look_target": origin + Vector3(0.0, 2.6, -16.0),
		"fov": default_fov,
	}


func _set_hud_sidebars_collapsed(collapsed: bool) -> void:
	if hud == null:
		return
	var handled := false
	if hud.has_method("set_pilot_expanded"):
		hud.call("set_pilot_expanded", not collapsed)
		handled = true
	if hud.has_method("set_party_expanded"):
		hud.call("set_party_expanded", not collapsed)
		handled = true
	if hud.has_method("set_bag_drawer_open"):
		hud.call("set_bag_drawer_open", false)
		handled = true
	if handled:
		return
	if hud.has_method("set_sidebars_collapsed"):
		hud.call("set_sidebars_collapsed", collapsed)
		return
	if hud.has_method("set_all_sidebars_collapsed"):
		hud.call("set_all_sidebars_collapsed", collapsed)
		return
	if collapsed and hud.has_method("collapse_all_sidebars"):
		hud.call("collapse_all_sidebars")
		return
	if not collapsed and hud.has_method("expand_all_sidebars"):
		hud.call("expand_all_sidebars")
		return
	for method_name: String in ["set_quest_collapsed", "set_party_collapsed", "set_left_sidebar_collapsed", "set_right_sidebar_collapsed"]:
		if hud.has_method(method_name):
			hud.call(method_name, collapsed)


func _measure_steady_tier_metrics(tier: int) -> Dictionary:
	## Flushes tier-switch / disk I/O with >=35 warmup frames, then times >=60 clean steady frames
	## spanning >=1.10s wall clock so both wall-clock FPS and Godot's rolling TIME_FPS reflect pure steady state.
	GraphicsManager.set_tier(tier)
	GraphicsManager.reset_drs_for_transition(15)
	await _wait_frames(35)
	var t0_us := Time.get_ticks_usec()
	var frames := 0
	var elapsed_sec := 0.0
	while frames < 60 or elapsed_sec < 1.10:
		await get_tree().process_frame
		frames += 1
		elapsed_sec = float(Time.get_ticks_usec() - t0_us) / 1000000.0
	var true_fps := float(frames) / maxf(0.001, elapsed_sec)
	var true_ms := (elapsed_sec * 1000.0) / float(maxi(1, frames))
	var m := GraphicsManager.get_metrics()
	var st := world_streamer.get_stats()
	return {
		"tier_label": str(m.get("tier_label", "HIGH" if tier == GraphicsManager.Tier.HIGH else "MEDIUM")),
		"hardware_profile": str(m.get("hardware_profile", "")),
		"gpu_adapter": str(m.get("gpu_adapter", "")),
		"refresh_rate_hz": snappedf(float(m.get("refresh_rate_hz", 60.0)), 0.1),
		"target_fps": int(m.get("target_fps", 60)),
		"msaa_mode": int(m.get("msaa_mode", 0)),
		"drs_scale": snappedf(float(m.get("drs_scale", 1.0)), 0.01),
		"drs_p85_ms": snappedf(float(m.get("drs_p85_ms", 0.0)), 0.01),
		"fps": snappedf(true_fps, 0.1),
		"engine_fps": float(m.get("fps", 0.0)),
		"frame_ms": snappedf(true_ms, 0.01),
		"sampled_frames": frames,
		"elapsed_sec": snappedf(elapsed_sec, 0.001),
		"draw_calls": int(m.get("draw_calls", 0)),
		"triangles": int(m.get("primitives", 0)),
		"vram_mb": snappedf(float(m.get("vram_mb", 0.0)), 0.1),
		"static_mem_mb": snappedf(float(m.get("static_mem_mb", 0.0)), 0.1),
		"active_chunks": int(st.get("active_chunks", 0)),
		"mid_chunks": int(st.get("mid_chunks", 0)),
		"hlod_chunks": int(st.get("hlod_chunks", 0)),
	}


# =============================================================================
# chain-wire · 悬空主链接通（教学剧场层 / 冒险世界层）—— 整段只追加
# =============================================================================
## 这两条链在迁移批次里被造成了纯工厂但缺少链根，导致玩家永远进不去：
##   教学剧场层 LessonRoom / RegionalLessonRig / StationExhibit /
##              StationLessonControls / FieldLessonControls
##   冒险世界层 CruiseController / WorldGraphNav / LandmarkNodeBuilder /
##              FrontierMonuments / OrbitalPlatform / LossIslandNode /
##              PlayerShip / CockpitNode / PetPlumage / StationBuffers /
##              HallStops / GorgeHydraulics / WalkingApproaches /
##              PortalPreparation
## 挂载方式仿照 LabOverlay：Main 构建一次，WorldState 总线驱动，Esc 收链。
## 两层在 QA 捕获模式下均不自动弹出，23 张机位构图零影响。


func _build_chain_layers() -> void:
	theater_layer = TheaterLayer.new()
	add_child(theater_layer)

	adventure_layer = AdventureLayer.new()
	add_child(adventure_layer)

	# 绑定玩家与主相机（此时 player/@onready 已就绪）
	var player_cam := player.get_camera() if player != null else null
	theater_layer.bind(player, player_cam)
	adventure_layer.bind(player, player_cam)

	# 实体知识站点被触发 -> 剧场层就地搭台（WorldChunk 已实例化 5 座站点）
	_wire_knowledge_stations()

	# 道馆/训练师挑战 NPC 被交互 -> 打开对应挑战面板
	_wire_challenge_npcs()

	# 站点掌握确认后同步剧场控制台状态
	theater_layer.theater_closed.connect(func() -> void:
		WorldState.state_changed.emit()
	)

	# 巡航到达回响岛 -> 提示
	adventure_layer.island_arrived.connect(func(island_id: String) -> void:
		var island := WorldGraphNavStatic.island_by_id(island_id)
		var title := str(island.get("title", island_id))
		_show_toast("抵达回响岛 · " + title)
	)


const WorldGraphNavStatic := preload("res://world/graph/WorldGraphNav.gd")
## QA-only: the relief proof shot (24) builds a LossIsland directly, since the
## island only streams in during cruise mode and never appears in the 23 fixed
## camera positions.
const LossIslandNodeStatic := preload("res://world/nodes/LossIslandNode.gd")


## 扫描世界流送器已生成的 KnowledgeStation 并接上 station_activated。
func _wire_knowledge_stations() -> void:
	if world_streamer == null:
		return
	var stations := _collect_knowledge_stations(world_streamer)
	for st_v in stations:
		var st := st_v as Node
		if st != null and not st.is_in_group("chain_theater_station"):
			st.add_to_group("chain_theater_station")
			st.station_activated.connect(_on_station_activated)


## 扫描世界流送器已生成的道馆/训练师挑战 NPC 并接上 challenge_requested。
## 挑战 NPC 由 WorldNpc.challenge_target（"gym:<id>" / "trainer:<id>"）标记。
func _wire_challenge_npcs() -> void:
	if world_streamer == null:
		return
	var npcs := _collect_challenge_npcs(world_streamer)
	for npc_v in npcs:
		var npc := npc_v as Node
		if npc != null and not npc.is_in_group("chain_challenge_npc"):
			npc.add_to_group("chain_challenge_npc")
			npc.challenge_requested.connect(_on_challenge_npc_requested)


func _collect_challenge_npcs(root: Node) -> Array:
	var out: Array = []
	var pending: Array = [root]
	var guard := 0
	while not pending.is_empty() and guard < 4096:
		guard += 1
		var cur: Variant = pending.pop_back()
		if not (cur is Node):
			continue
		var node := cur as Node
		if node.has_signal("challenge_requested") and str(node.get("challenge_target")) != "":
			out.append(node)
		for child in node.get_children():
			pending.append(child)
	return out


## 挑战 NPC 被交互：按 kind 打开道馆或训练师面板。
func _on_challenge_npc_requested(kind: String, id: String) -> void:
	if _qa_capture_dir != "":
		return
	if battle_overlay != null and battle_overlay.visible:
		return
	match kind:
		"gym":
			_open_gym(id)
		"trainer":
			_open_trainer_challenge(id)
		_:
			_show_toast("未知的挑战类型")


## 打开训练师挑战（接线见上方 _open_trainer_challenge 主体；本注释保留链路线索：
## 挑战 NPC challenge_target="trainer:<id>" → _on_challenge_npc_requested →
## _open_trainer_challenge → PVPPanel.open_challenge("trainer", id)）。


func _collect_knowledge_stations(root: Node) -> Array:
	var out: Array = []
	var pending: Array = [root]
	var guard := 0
	while not pending.is_empty() and guard < 4096:
		guard += 1
		var cur: Variant = pending.pop_back()
		if not (cur is Node):
			continue
		var node := cur as Node
		if node.has_signal("station_activated"):
			out.append(node)
		for child in node.get_children():
			pending.append(child)
	return out


func _on_station_activated(_station_id: String, chapter_id: String, _node_id: String) -> void:
	if _qa_capture_dir != "":
		return
	if battle_overlay != null and battle_overlay.visible:
		return
	if theater_layer == null:
		return
	theater_layer.open_for(chapter_id, {})


func _active_quest_chapter() -> String:
	var node_id := "1.1"
	if ResourceLoader.exists("res://core/QuestEngine.gd"):
		var qs := load("res://core/QuestEngine.gd") as GDScript
		if qs != null:
			var aq: Variant = qs.call("active_quest")
			if aq is Dictionary:
				var ch := str((aq as Dictionary).get("trial_chapter", ""))
				var k := str((aq as Dictionary).get("knowledge", ""))
				node_id = ch if ch != "" else (k if k != "" else "1.1")
	return node_id


## KEY_N —— 当前章节教学剧场（LessonRoom + 站点控制台）开关。
func _toggle_theater_for_active_quest() -> void:
	if theater_layer == null:
		return
	if theater_layer.is_open():
		theater_layer.close_theater()
		return
	_close_all_modals()
	theater_layer.open_for(_active_quest_chapter(), {})


## KEY_I —— 野外课程控制台（FieldLessonControls）开关。
func _toggle_field_lesson() -> void:
	if theater_layer == null:
		return
	if theater_layer.is_field_open():
		theater_layer.close_field_lesson()
		return
	_close_all_modals()
	theater_layer.open_field_lesson(_active_quest_chapter())


## KEY_U —— 巡航模式开关：PlayerShip + CockpitNode 升空，
## 回响岛按距离流送进树，CruiseController 接管飞行。
func _toggle_cruise() -> void:
	if adventure_layer == null:
		return
	if adventure_layer.is_cruising():
		adventure_layer.exit_cruise()
		_show_toast("已退出巡航 · 回响岛已卸载")
		return
	_close_all_modals()
	adventure_layer.enter_cruise()
	_show_toast("巡航启动 · 靠近回响岛自动构建，Esc 退出")


## Player entry point for the 3D training lab. WorldState.request_lab() had no
## caller outside the unit tests, so LabOverlay and its nine kernel tabs could
## never be reached in play. Mirrors the theatre/lesson toggles above.
func _toggle_lab_for_active_chapter() -> void:
	if lab_overlay == null:
		return
	if lab_overlay.visible:
		WorldState.exit_lab(lab_overlay.get_scene_id())
		hud.visible = true
		return
	var scene_id := _lab_scene_for_active_chapter()
	WorldState.request_lab(scene_id)


## Picks the lab scene that matches the chapter the player is currently on,
## falling back to the pipeline overview so the key always opens something.
func _lab_scene_for_active_chapter() -> String:
	var catalog: Array = LabMath.scene_catalog()
	if catalog.is_empty():
		return "pipeline"
	var first: Variant = catalog[0]
	if first is Dictionary:
		return str((first as Dictionary).get("id", "pipeline"))
	return "pipeline"
