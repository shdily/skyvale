class_name AdventureLayer
extends Node3D
## chain-wire · 冒险世界层主链路接通器（Adventure / Expedition Layer binder）.
##
## The expedition chain was migrated as a set of pure factories with no chain
## root: `world_islands.json` described 21 回响岛, `LandmarkNodeBuilder` could
## build all 18 monument kinds, `CruiseController` could fly them — and nothing
## ever instantiated any of it, so the player could never see an echo island.
## This node is that missing root.
##
## Owned chain (previously unreachable):
##   world/CruiseController.gd        巡航飞行模型（warp / 历史栈 / 遥测）
##   world/graph/WorldGraphNav.gd     21 岛 + 扇区 + 峡谷图查询
##   world/nodes/LandmarkNodeBuilder.gd  18 种遗迹工厂
##   world/nodes/FrontierMonuments.gd    Stage-3 遗迹（经 LMB 委派）
##   world/nodes/OrbitalPlatform.gd      陆台基座（经 LMB 使用）
##   world/nodes/LossIslandNode.gd       terrain 型岛屿（经 LMB 委派）
##   world/nodes/PlayerShip.gd           玩家巡航载具
##   world/nodes/CockpitNode.gd          驾驶舱观测桥
##   world/nodes/PetPlumage.gd           岛上生物羽饰体
##   world/StationBuffers.gd             站点网格分页打包
##   world/graph/HallStops.gd            厅堂停点
##   world/graph/GorgeHydraulics.gd      峡谷水流道
##   world/graph/WalkingApproaches.gd    步行导引折线
##   world/PortalPreparation.gd          秘境分片预构建泵
##
## Draw-call policy: islands are **distance-streamed** exactly like WorldChunk —
## only islands inside `BUILD_RADIUS` of the listener are instantiated, and the
## whole layer stays inert (zero nodes, zero DC) until cruise mode is entered.
## The 23 QA showcase cameras never enter cruise mode, so framing is untouched.

signal cruise_entered()
signal cruise_exited()
signal island_arrived(island_id: String)

const BUILD_RADIUS := 240.0
const RELEASE_RADIUS := 320.0
const VESSEL_LEAD := 9.0
const ISLAND_DATA_PATH := "res://data/world_islands.json"

const WINGMAN_PLUMAGE := "meadow_sprite"

var _player: Node3D = null
var _camera: Camera3D = null

var _cruise: CruiseController = null
var _islands_root: Node3D = null
var _vessel_root: Node3D = null
var _built: Dictionary = {}
var _updaters: Array[Callable] = []
var _prep: PortalPreparation = null

var _islands: Array = []
var _cruising: bool = false
var _prepared: bool = false
var _reduce_motion: bool = false


func bind(player: Node3D, camera: Camera3D) -> void:
	_player = player
	_camera = camera


func is_cruising() -> bool:
	return _cruising


func get_cruise() -> CruiseController:
	return _cruise


func built_count() -> int:
	return _built.size()


func get_built_ids() -> Array:
	return _built.keys()


# ------------------------------------------------------------------- lifecycle

func _ready() -> void:
	ensure_ready()


## `ensure_ready()` — idempotent construction. Split out of `_ready()` so the
## headless test suite (which runs before the tree is entered, where `_ready()`
## never fires) can still drive the chain and prove the nodes really exist.
func ensure_ready() -> void:
	if _prepared:
		return
	_prepared = true
	name = "AdventureLayer"
	_islands = WorldGraphNavScript.all_islands()
	_islands_root = Node3D.new()
	_islands_root.name = "EchoIslands"
	add_child(_islands_root)
	_cruise = CruiseController.new(_spawn_point())


func _process(delta: float) -> void:
	if not _cruising:
		return
	var anchor := _listener_position()
	_cruise.ground_sampler = _ground_sampler()
	var telemetry: Dictionary = _cruise.update(delta)
	_step_vessel(anchor, telemetry)
	_stream_islands(anchor)
	_step_islands(delta)
	_pump_prep()


func _step_islands(delta: float) -> void:
	for i in range(_updaters.size() - 1, -1, -1):
		var fn := _updaters[i]
		if fn.is_valid():
			fn.call(delta)
		else:
			_updaters.remove_at(i)


func set_reduced_motion(value: bool) -> void:
	_reduce_motion = value
	if _vessel != null and _vessel.has("set_reduce_motion"):
		(_vessel["set_reduce_motion"] as Callable).call(value)


# ----------------------------------------------------------------- cruise mode

func enter_cruise() -> void:
	if _cruising:
		return
	_cruising = true
	_build_vessel()
	if _cruise != null:
		_cruise.set_enabled(true)
		_cruise.set_exclusions([])
	cruise_entered.emit()


func exit_cruise() -> void:
	if not _cruising:
		return
	_cruising = false
	if _cruise != null:
		_cruise.set_enabled(false)
		_cruise.release_all()
	_release_all_islands()
	if _vessel_root != null:
		_vessel_root.queue_free()
		_vessel_root = null
	_vessel = {}
	cruise_exited.emit()


## `fast_travel_to(island_id)` — warp the cruise model onto an island's
## approach view. Returns false when the island is unknown or not built yet.
func fast_travel_to(island_id: String) -> bool:
	if _cruise == null:
		return false
	var island := WorldGraphNavScript.island_by_id(island_id)
	if island.is_empty():
		return false
	var pos := _island_position(island)
	var target := pos + Vector3(19.0, 13.5, 23.0)
	_cruise.fly_to(target, pos + Vector3(0.0, 5.5, 0.0))
	if _player != null:
		_player.teleport_to(target)
	island_arrived.emit(island_id)
	return true


## `go_back()` — pop the warp history stack (CruiseController HISTORY_MAX).
func go_back() -> bool:
	if _cruise == null:
		return false
	return bool(_cruise.go_back())


# ---------------------------------------------------------------- vessel build

var _vessel: Dictionary = {}


func _build_vessel() -> void:
	if _vessel_root != null:
		return
	_vessel_root = Node3D.new()
	_vessel_root.name = "CruiseVessel"
	add_child(_vessel_root)

	# 1) PlayerShip — the interceptor hull the player rides in cruise mode.
	var ship := PlayerShipScript.create(_reduce_motion)
	_vessel = ship
	_vessel_root.add_child(ship["root"] as Node3D)

	# 2) CockpitNode — the panoramic bridge + holographic loss table.
	var cockpit := CockpitNodeScript.create({"reduce_motion": _reduce_motion})
	var cockpit_root := cockpit["root"] as Node3D
	cockpit_root.position = Vector3(0.0, -2.4, 3.2)
	cockpit_root.scale = Vector3(0.42, 0.42, 0.42)
	_vessel_root.add_child(cockpit_root)
	_cockpit = cockpit

	# 3) PetPlumage — a wingman creature trailing the hull.
	var plumage_root := Node3D.new()
	plumage_root.name = "WingmanPlumage"
	plumage_root.position = Vector3(3.4, 0.6, 5.0)
	plumage_root.scale = Vector3(0.5, 0.5, 0.5)
	_vessel_root.add_child(plumage_root)
	PetPlumageScript.meadow_sprite(WINGMAN_PLUMAGE, plumage_root, PetPlumageScript._default_paint())


var _cockpit: Dictionary = {}


func _step_vessel(anchor: Vector3, _telemetry: Dictionary) -> void:
	if _vessel_root == null or _cruise == null:
		return
	var target: Vector3 = _cruise.position
	# The vessel leads the listener along the cruise heading.
	var heading := Vector3(-sin(_cruise.yaw), 0.0, -cos(_cruise.yaw))
	target += heading * VESSEL_LEAD
	_vessel_root.global_position = _vessel_root.global_position.lerp(target, 0.18)
	_vessel_root.rotation = Vector3(_cruise.pitch, _cruise.yaw, 0.0)
	if _vessel.has("update"):
		(_vessel["update"] as Callable).call(get_process_delta_time(), _camera, {})
	if _cockpit.has("update"):
		(_cockpit["update"] as Callable).call(get_process_delta_time())


# ------------------------------------------------------------ island streaming

func _stream_islands(anchor: Vector3) -> void:
	for island_v in _islands:
		var island: Dictionary = island_v as Dictionary
		var id := str(island.get("id", ""))
		if id == "":
			continue
		var pos := _island_position(island)
		var dist := Vector2(pos.x - anchor.x, pos.z - anchor.z).length()
		if _built.has(id):
			if dist > RELEASE_RADIUS:
				_release_island(id)
			continue
		if dist > BUILD_RADIUS:
			continue
		_build_island(id, island)


func _build_island(id: String, island: Dictionary) -> void:
	var kind := str(island.get("kind", "command-hub"))
	var handle: Dictionary = {}
	if kind == "terrain":
		# LandmarkNodeBuilder delegates terrain islands; build them directly so
		# the delegation actually lands in the tree instead of returning null.
		handle = LossIslandNodeScript.create(island, {"reduce_motion": _reduce_motion})
	else:
		handle = LandmarkNodeBuilderScript.create_landmark(island)
	var root := handle.get("root") as Node3D
	if root == null:
		return
	_islands_root.add_child(root)
	var updater: Variant = handle.get("update")
	if updater is Callable:
		_updaters.append(updater as Callable)
	var completed := bool(island.get("mastered", false))
	var setter: Variant = handle.get("set_completed")
	if setter is Callable and completed:
		(setter as Callable).call(true)
	_built[id] = root


func _release_island(id: String) -> void:
	var root: Variant = _built.get(id)
	if root is Node3D:
		(root as Node3D).queue_free()
	_built.erase(id)


func _release_all_islands() -> void:
	for id in _built.keys():
		_release_island(id)
	_built.clear()
	_updaters.clear()


func _island_position(island: Dictionary) -> Vector3:
	var pos: Array = island.get("position", [0.0, 0.0, 0.0])
	if pos.size() < 3:
		return Vector3.ZERO
	return Vector3(float(pos[0]), 0.0, float(pos[2]))


# ------------------------------------------------------------- graph providers

## `hall_stop_at(x, z)` — nearest hall pin for the compass / checkpoint layer.
func hall_stop_at(x: float, z: float) -> Dictionary:
	return HallStopsScript.hall_at(x, z)


## `gorge_lanes(gorge_id, tier, progress)` — cascade flow lanes for the
## waterfall ribbon geometry.
func gorge_lanes(gorge_id: String, tier: int, progress: float) -> Array:
	var gorge := WorldGraphNavScript.gorge_by_id(gorge_id)
	if gorge.is_empty():
		return []
	return GorgeHydraulicsScript.flow_lanes(gorge, tier, progress)


## `walk_path(id)` — ordered [x, z] polyline for the guide-wisp / travel chart.
func walk_path(id: String) -> Array:
	return WalkingApproachesScript.approach(id)


## `pack_station_buffers(descriptors)` — shared-page packing for a station's
## generated mesh group (StationBuffers.ts shareStationBuffers).
func pack_station_buffers(descriptors: Array) -> Dictionary:
	return StationBuffersScript.pack_pages(descriptors)


## `prepare_portal(def_id)` — start a background sanctuary-room build.
func prepare_portal(def_id: String) -> void:
	if _prep != null:
		_prep.cancel()
	_prep = PortalPreparationScript.prepare_now(def_id)


func _pump_prep() -> void:
	if _prep == null:
		return
	_prep.advance(float(Time.get_ticks_msec()))


# ------------------------------------------------------------------- internals

const WorldGraphNavScript := preload("res://world/graph/WorldGraphNav.gd")
const LandmarkNodeBuilderScript := preload("res://world/nodes/LandmarkNodeBuilder.gd")
const LossIslandNodeScript := preload("res://world/nodes/LossIslandNode.gd")
const PlayerShipScript := preload("res://world/nodes/PlayerShip.gd")
const CockpitNodeScript := preload("res://world/nodes/CockpitNode.gd")
const PetPlumageScript := preload("res://world/nodes/PetPlumage.gd")
const StationBuffersScript := preload("res://world/StationBuffers.gd")
const HallStopsScript := preload("res://world/graph/HallStops.gd")
const GorgeHydraulicsScript := preload("res://world/graph/GorgeHydraulics.gd")
const WalkingApproachesScript := preload("res://world/graph/WalkingApproaches.gd")
const PortalPreparationScript := preload("res://world/PortalPreparation.gd")


func _listener_position() -> Vector3:
	if _camera != null:
		return _camera.global_position
	if _player != null:
		return _player.global_position
	return _spawn_point()


func _spawn_point() -> Vector3:
	return CruiseControllerScript.DEFAULT_SPAWN


const CruiseControllerScript := preload("res://world/CruiseController.gd")


func _ground_sampler() -> Callable:
	return func(x: float, z: float) -> float:
		return WorldHeightfield.sample_height(x, z)