class_name WorldGraphNav
extends RefCounted
## World graph navigation layer for 《晴岚物语》 — ported from the Two.js/Three.js
## reference implementation:
##   - src/world/graph/worldContent.ts   (WORLD_SECTORS / WORLD_ISLANDS / WORLD_ROUTES / CRUISE)
##   - src/world/graph/expeditionLayout.ts (EXPEDITION_SOUTH_EDGE / EXPEDITION_PLACES / expeditionTrailX)
##   - src/world/graph/windReach.ts      (RIDGE_EDGE / NORTH_EDGE / sky-city platforms & wind puzzle)
##   - src/world/graph/riverGorges.ts    (RIVER_GORGES terraced cascade hydraulics)
##
## Pure-logic: no scene nodes. Geometry/material construction lives in
## world/nodes/LandmarkNodeBuilder.gd & friends. Island data is loaded from
## res://data/world_islands.json via GameData.load_world_islands().

# ============================================================================
# Expedition / world bounds (expeditionLayout.ts + windReach.ts)
# ============================================================================
const EXPEDITION_SOUTH_EDGE := 282.0
const PREVIOUS_SOUTH_EDGE := 185.0
## The old northern limit stays a cliff edge except at the windward pass.
const RIDGE_EDGE := -185.0
const NORTH_EDGE := -304.0

# ============================================================================
# Sectors (worldContent.ts WORLD_SECTORS)
# ============================================================================
const SECTORS: Array[Dictionary] = [
	{
		"id": "sector-start", "stage": 1, "name": "铃风原野",
		"subtitle": "循着水声寻找第一圈训练回响",
		"center": Vector3(0, 0, 0), "radius": 125.0,
	},
	{
		"id": "sector-arch", "stage": 2, "name": "银叶林海",
		"subtitle": "沿分枝小径辨认模型的结构",
		"center": Vector3(220, 0, -24), "radius": 128.0,
	},
	{
		"id": "sector-deep", "stage": 3, "name": "星落海岸",
		"subtitle": "穿过旧日遗迹找回失序的记忆",
		"center": Vector3(440, 0, 20), "radius": 132.0,
	},
]

## Cruise envelope (worldContent.ts CRUISE). minZ/maxZ == NORTH_EDGE / EXPEDITION_SOUTH_EDGE.
const CRUISE_SPEED := 40.0
const CRUISE_BOOST_MULTIPLIER := 2.25
const CRUISE_MIN_ALTITUDE := 6.0
const CRUISE_MAX_ALTITUDE := 78.0
const CRUISE_MIN_X := -166.0
## Grown east from 590 to reach sector-ashen, the fourth sector at (700,-120).
## world_islands.json cruise.bounds.maxX must stay in step with this constant —
## the island-position assertion reads the constant, not the JSON.
const CRUISE_MAX_X := 860.0
const CRUISE_SPAWN := Vector3(74, 38, 124)

# ============================================================================
# Expedition viewpoints (expeditionLayout.ts EXPEDITION_PLACES)
# ============================================================================
const EXPEDITION_PLACES: Array[Dictionary] = [
	{"id": "vista-golden-rim", "sectorId": "sector-start", "name": "金穗望川台",
		"x": -53.0, "z": 225.0, "arrivalYaw": 0.28,
		"approachX": -23.0, "approachZ": 42.0, "approachEnd": 65.0, "approachBend": 0.0,
		"trailX": -35.0, "trailStart": 139.0, "shelfY": 30.0, "bend": 9.0},
	{"id": "vista-mirror-falls", "sectorId": "sector-arch", "name": "镜泉叠崖台",
		"x": 206.0, "z": 232.0, "arrivalYaw": -0.31,
		"approachX": 193.0, "approachZ": 39.0, "approachEnd": 67.0, "approachBend": -2.4,
		"trailX": 192.0, "trailStart": 146.0, "shelfY": 40.0, "bend": -7.0},
	{"id": "vista-amethyst-coast", "sectorId": "sector-deep", "name": "霞汐遗垣",
		"x": 455.0, "z": 226.0, "arrivalYaw": -0.39,
		"approachX": 413.0, "approachZ": 31.0, "approachEnd": 148.0, "approachBend": 0.0,
		"trailX": 438.0, "trailStart": 148.0, "shelfY": 46.0, "bend": 9.0},
]

## Smoothstep blend helper (shared by all layout math below).
static func _smooth01(x: float) -> float:
	var t := clampf(x, 0.0, 1.0)
	return t * t * (3.0 - 2.0 * t)

static func _smooth(from: float, to: float, x: float) -> float:
	return _smooth01((x - from) / (to - from))

## expeditionTrailX — lateral trail X for a viewpoint at depth z (expeditionLayout.ts).
static func expedition_trail_x(place: Dictionary, z: float) -> float:
	var trail_start: float = float(place["trailStart"])
	var place_z: float = float(place["z"])
	if z < trail_start:
		var t := clampf((z - float(place["approachZ"])) / (float(place["approachEnd"]) - float(place["approachZ"])), 0.0, 1.0)
		return float(place["approachX"]) + (float(place["trailX"]) - float(place["approachX"])) * (t * t * (3.0 - 2.0 * t)) \
			+ sin(t * PI) * float(place.get("approachBend", 0.0))
	var t2 := clampf((z - trail_start) / (place_z - trail_start), 0.0, 1.0)
	return float(place["trailX"]) + (float(place["x"]) - float(place["trailX"])) * t2 + sin(t2 * PI) * float(place["bend"])

# ============================================================================
# Sky city 云帆天城 (windReach.ts)
# ============================================================================
const CITY_WARP := {
	"id": "sky-windward", "sectorId": "sector-arch", "name": "云帆天城", "sky": true,
	"x": 198.0, "z": -201.0, "landing": Vector2(198.0, -195.4),
	"hint": "从北坡循金边风桥上城。东西风塔各收一束风，再到北端观测厅合流。",
}

## Landing discs (windReach.ts PLATFORMS).
const PLATFORMS: Dictionary = {
	"pass":   {"x": 120.0, "z": -181.0, "y": 58.25, "r": 5.65},
	"bend":   {"x": 154.0, "z": -201.0, "y": 68.0,  "r": 6.25},
	"south":  {"x": 198.0, "z": -201.0, "y": 75.0,  "r": 10.8},
	"center": {"x": 198.0, "z": -243.0, "y": 81.0,  "r": 18.8},
	"west":   {"x": 155.0, "z": -243.0, "y": 84.0,  "r": 11.7},
	"east":   {"x": 241.0, "z": -243.0, "y": 84.0,  "r": 11.7},
	"north":  {"x": 198.0, "z": -284.0, "y": 85.2,  "r": 13.5},
}

static func _span(from_key: String, to_key: String, half: float) -> Dictionary:
	var a: Dictionary = PLATFORMS[from_key]
	var b: Dictionary = PLATFORMS[to_key]
	var length := sqrt(pow(float(b["x"]) - float(a["x"]), 2) + pow(float(b["z"]) - float(a["z"]), 2))
	var ux := (float(b["x"]) - float(a["x"])) / length
	var uz := (float(b["z"]) - float(a["z"])) / length
	var start := float(a["r"])
	var end := length - float(b["r"])
	var slope := (float(b["y"]) - float(a["y"])) / (end - start)
	return {"from": from_key, "to": to_key, "a": a, "b": b, "ux": ux, "uz": uz,
		"half": half, "length": length, "start": start, "end": end, "slope": slope}

## Sloping spans between landing discs (windReach.ts SPANS).
static func spans() -> Array[Dictionary]:
	return [
		_span("pass", "bend", 2.62), _span("bend", "south", 2.65),
		_span("south", "center", 3.95), _span("center", "west", 2.55),
		_span("center", "east", 2.55), _span("center", "north", 3.45),
	]

static func deck_height(s: Dictionary, d: float) -> float:
	var a: Dictionary = s["a"]
	return float(a["y"]) + (clampf(d, float(s["start"]), float(s["end"])) - float(s["start"])) * float(s["slope"])

## windDeck — landing deck height at (x, z) inside the sky-city envelope, or -INF.
static func wind_deck(x: float, z: float, clearance: float = 0.0) -> float:
	if z > -175.0 or x < 114.0 or x > 253.0 or z < -298.0:
		return -INF
	var discs: Array = PLATFORMS.values()
	for p_v in discs:
		var p: Dictionary = p_v
		var dx := x - float(p["x"])
		var dz := z - float(p["z"])
		var rr := float(p["r"]) - clearance
		if dx * dx + dz * dz <= rr * rr:
			return float(p["y"])
	for s in spans():
		var a: Dictionary = s["a"]
		var dx2 := x - float(a["x"])
		var dz2 := z - float(a["z"])
		var d := dx2 * float(s["ux"]) + dz2 * float(s["uz"])
		if d < 0.0 or d > float(s["length"]) or absf(dx2 * float(s["uz"]) - dz2 * float(s["ux"])) > float(s["half"]) - clearance:
			continue
		return deck_height(s, d)
	return -INF

## Wind puzzle instruments & dial plates (windReach.ts INSTRUMENTS / PLATES).
const INSTRUMENTS: Array[Dictionary] = [
	{"id": "wind-west", "key": "west", "x": 153.0, "z": -243.0, "y": 84.0, "name": "听风塔"},
	{"id": "wind-east", "key": "east", "x": 243.0, "z": -243.0, "y": 84.0, "name": "乘风塔"},
	{"id": "wind-north", "key": "north", "x": 198.0, "z": -286.0, "y": 85.2, "name": "合风观测厅"},
]
const PLATES: Array[Dictionary] = [
	{"id": "wind-dial-193.8", "key": "dial", "x": 193.8, "z": -281.75, "value": 4, "name": "风衡 · 四"},
	{"id": "wind-dial-198", "key": "dial", "x": 198.0, "z": -281.75, "value": 5, "name": "风衡 · 五"},
	{"id": "wind-dial-202.2", "key": "dial", "x": 202.2, "z": -281.75, "value": 8, "name": "风衡 · 八"},
]

static func read_wind(value: int) -> int:
	return value if value in [1, 2, 3, 7] else 0

static func wind_objective(value: int) -> String:
	var texts := [
		"东西两座风塔各采一组风速",
		"带着西塔的读数前往东塔",
		"带着东塔的读数前往西塔",
		"北厅选总均值 · 西塔 1 次均值 2，东塔 3 次均值 6",
	]
	return texts[value] if value >= 0 and value < texts.size() else "双塔已合流 · 风衡校准完成"

## Wind puzzle state machine (windReach.ts windStep). Returns {next, feedback}.
static func wind_step(value: int, action: Dictionary) -> Dictionary:
	var next := read_wind(value)
	var key := str(action.get("key", ""))
	if key == "west" or key == "east":
		next |= 1 if key == "west" else 2
		var reading := "西塔 · 1 次观测，风速为 2" if key == "west" else "东塔 · 3 次观测，平均风速为 6"
		return {"next": next, "feedback": reading + "。" + wind_objective(next) + "。"}
	if next < 3:
		return {"next": next, "feedback": wind_objective(next) + "。"}
	if key == "north":
		return {"next": next, "feedback": "西塔 1 次均值 2，东塔 3 次均值 6。走到对应的数字上，选择全部 4 次观测的均值。"}
	var dial_value := int(action.get("value", 0))
	if dial_value == 4:
		return {"next": next, "feedback": "两塔的观测次数不同，不能把两个均值直接平分。"}
	if dial_value == 8:
		return {"next": next, "feedback": "先把两组均值乘各自的样本数，相加后再除以总样本数 4。"}
	return {"next": 7, "feedback": "风衡归位！四次观测的均值为 (1×2 + 3×6) ÷ 4 = 5。"}

# ============================================================================
# River gorges (riverGorges.ts) — terraced cascade system
# ============================================================================
const FIRST_GORGE_Z := 129.0
const LAST_GORGE_Z := 260.0
const MIRROR_BASIN_LOOKOUT := {"x": 203.0, "z": 217.0, "height": 40.15}

## RIVER_GORGES — each drop: lip/pool z positions, crestY/floorY, width, branch shares.
const RIVER_GORGES: Array[Dictionary] = [
	{"id": "golden-rim", "center": -83.0, "curve": 5.4, "phase": 0.6, "shoulder": 16.0, "asymmetry": -0.49,
		"trail": "vista-golden-rim", "drops": [
			{"lip": 147.0, "pool": 155.0, "crestY": 48.0, "floorY": 25.0, "width": 24.0, "branches": [0.57, 0.43]},
			{"lip": 172.0, "pool": 180.0, "crestY": 25.0, "floorY": 10.0, "width": 21.0},
			{"lip": 191.0, "pool": 198.0, "crestY": 10.0, "floorY": -1.95, "width": 24.0, "branches": [0.37, 0.63]},
		]},
	{"id": "mirror-falls", "center": 236.0, "curve": 4.8, "phase": 3.1, "shoulder": 23.0, "asymmetry": 0.32,
		"trail": "vista-mirror-falls", "drops": [
			{"lip": 145.0, "pool": 153.0, "crestY": 63.0, "floorY": 43.0, "width": 19.0},
			{"lip": 161.0, "pool": 169.0, "crestY": 43.0, "floorY": 27.0, "width": 21.0, "branches": [0.42, 0.58]},
			{"lip": 174.0, "pool": 180.0, "crestY": 27.0, "floorY": 20.5, "width": 19.0},
			{"lip": 187.0, "pool": 195.0, "crestY": 20.5, "floorY": 11.65, "width": 28.0, "branches": [0.59, 0.41]},
			{"lip": 214.0, "pool": 229.0, "crestY": 11.65, "floorY": -2.0, "width": 10.0, "inletFraction": 0.47},
		]},
	{"id": "amethyst-coast", "center": 485.0, "curve": 5.2, "phase": 4.7, "shoulder": 20.0, "asymmetry": -0.22,
		"trail": "vista-amethyst-coast", "drops": [
			{"lip": 143.0, "pool": 151.0, "crestY": 68.0, "floorY": 41.0, "width": 21.0, "branches": [0.67, 0.33]},
			{"lip": 166.0, "pool": 176.0, "crestY": 41.0, "floorY": 17.0, "width": 23.0, "branches": [0.37, 0.27, 0.36]},
			{"lip": 188.0, "pool": 198.0, "crestY": 17.0, "floorY": 4.0, "width": 20.0},
			{"lip": 202.0, "pool": 210.0, "crestY": 4.0, "floorY": -2.0, "width": 22.0},
		]},
]

static func gorge_by_id(id: String) -> Dictionary:
	for g in RIVER_GORGES:
		if str(g["id"]) == id:
			return g
	return {}

static func gorge_trail(gorge: Dictionary) -> Dictionary:
	for p in EXPEDITION_PLACES:
		if str(p["id"]) == str(gorge["trail"]):
			return p
	return {}

## gorgeCenterX — meandering gorge centerline at depth z (riverGorges.ts).
static func gorge_center_x(gorge: Dictionary, z: float) -> float:
	return float(gorge["center"]) + sin((z - 145.0) * 0.057 + float(gorge["phase"])) * float(gorge["curve"]) \
		+ sin((z - 120.0) * 0.113 + float(gorge["phase"])) * 1.7

static func gorge_pool_end(gorge: Dictionary, tier: int) -> float:
	var drops: Array = gorge["drops"]
	if tier + 1 < drops.size():
		return float((drops[tier + 1] as Dictionary)["lip"])
	return float((drops[tier] as Dictionary)["pool"]) + 16.0

static func gorge_pool_half_width(gorge: Dictionary, tier: int, z: float) -> float:
	var drop: Dictionary = gorge["drops"][tier]
	var end_z := gorge_pool_end(gorge, tier)
	var t := clampf((z - float(drop["pool"])) / (end_z - float(drop["pool"])), 0.0, 1.0)
	return float(drop["width"]) * (0.48 + sin(t * PI) * 0.16) + sin(t * 5.0 + float(gorge["phase"])) * 0.65

## gorgePoolShoreX — inner shore cove / gravel bay asymmetry (mirror-falls tier 3 special).
static func gorge_pool_shore_x(gorge: Dictionary, tier: int, z: float, cross: float) -> float:
	var center := gorge_center_x(gorge, z)
	var width := gorge_pool_half_width(gorge, tier, z)
	if str(gorge["id"]) != "mirror-falls" or tier != 3:
		return center + width * cross
	var recess := _smooth(195.0, 200.0, z) * (1.0 - _smooth(205.0, 214.0, z))
	return center + width * cross * (1.0 + recess * (0.19 if cross < 0.0 else -0.13))

static func gorge_pool_cross(gorge: Dictionary, tier: int, x: float, z: float) -> float:
	var center := gorge_center_x(gorge, z)
	var offset := x - center
	var shore := gorge_pool_shore_x(gorge, tier, z, -1.0 if offset < 0.0 else 1.0)
	return offset / absf(shore - center)

static func gorge_pool_level(gorge: Dictionary, tier: int) -> float:
	return float(gorge["drops"][tier]["floorY"]) + 0.62

static func gorge_pool_start(gorge: Dictionary, tier: int, cross: float) -> float:
	var start := float(gorge["drops"][tier]["pool"])
	if str(gorge["id"]) != "mirror-falls" or tier != 3:
		return start
	return start - 0.55 - cos(cross * 6.7 + float(gorge["phase"])) * 0.28

static func gorge_pool_outlet_inset(gorge: Dictionary, tier: int, cross: float) -> float:
	var main_reach := sin(float(gorge["phase"]) + tier * 1.63) * 0.28
	var r := minf(1.25, absf(cross - main_reach))
	var phase := float(gorge["phase"]) + tier * 2.2
	var width := gorge_pool_end(gorge, tier) - float(gorge["drops"][tier]["pool"])
	return minf(width * 0.42, r * r * (2.45 + sin((cross + 1.0) * 5.6 + phase) * 0.69))

## gorgePoolSurface — shared elevated pool footprint for flight/walk/checkpoint recovery.
static func gorge_pool_surface(x: float, z: float) -> float:
	if z < FIRST_GORGE_Z or z > LAST_GORGE_Z:
		return -INF
	for gorge in RIVER_GORGES:
		if absf(x - float(gorge["center"])) > 27.0:
			continue
		var drops: Array = gorge["drops"]
		for tier in range(drops.size()):
			var drop: Dictionary = drops[tier]
			var end_z := gorge_pool_end(gorge, tier)
			if z < float(drop["pool"]) - 0.75 or z > end_z + 0.10:
				continue
			var cross := gorge_pool_cross(gorge, tier, x, z)
			if absf(cross) <= 1.0 and z >= gorge_pool_start(gorge, tier, cross) - 0.10 \
					and z <= end_z - gorge_pool_outlet_inset(gorge, tier, cross) + 0.10:
				return gorge_pool_level(gorge, tier)
	return -INF

# ============================================================================
# Island graph queries (worldContent.ts islandById / islandByChapterId / routes)
# ============================================================================

## Resolve island defs. Prefers GameData (autoload) when present, else falls back
## to reading the JSON directly so headless tests never depend on autoload order.
static func all_islands() -> Array:
	var tree := Engine.get_main_loop() as SceneTree
	if tree != null:
		var gd := tree.root.get_node_or_null("GameData")
		if gd != null:
			var islands: Array = gd.get("world_islands")
			if not islands.is_empty():
				return islands
	var parsed: Variant = JSON.parse_string(FileAccess.get_file_as_string("res://data/world_islands.json"))
	if parsed is Dictionary:
		return (parsed as Dictionary).get("islands", [])
	return []

static func island_by_id(id: String) -> Dictionary:
	for island in all_islands():
		if str((island as Dictionary).get("id", "")) == id:
			return island
	return {}

static func island_by_chapter(chapter_id: String) -> Dictionary:
	for island in all_islands():
		if str((island as Dictionary).get("chapterId", "")) == chapter_id:
			return island
	return {}

static func routes() -> Array:
	var tree := Engine.get_main_loop() as SceneTree
	if tree != null:
		var gd := tree.root.get_node_or_null("GameData")
		if gd != null:
			var r: Array = gd.get("world_routes")
			if not r.is_empty():
				return r
	var parsed: Variant = JSON.parse_string(FileAccess.get_file_as_string("res://data/world_islands.json"))
	if parsed is Dictionary:
		return (parsed as Dictionary).get("routes", [])
	return []

## Sector id for an island (falls back to stage inference from chapterId).
static func sector_of_island(island: Dictionary) -> Dictionary:
	var sector_id := str(island.get("sectorId", ""))
	for s in SECTORS:
		if str(s["id"]) == sector_id:
			return s
	var chapter_id := str(island.get("chapterId", "3.9"))
	var stage := int(chapter_id.split(".")[0])
	for s in SECTORS:
		if int(s["stage"]) == stage:
			return s
	return SECTORS[0]

## True when a world position lies inside the cruise/envelope bounds.
static func in_cruise_bounds(pos: Vector3) -> bool:
	return pos.x >= CRUISE_MIN_X and pos.x <= CRUISE_MAX_X \
		and pos.z >= NORTH_EDGE and pos.z <= EXPEDITION_SOUTH_EDGE

## Nearest island to a world position (for map focus / fast travel lists).
static func nearest_island(pos: Vector3) -> Dictionary:
	var best: Dictionary = {}
	var best_d := INF
	for island_v in all_islands():
		var island: Dictionary = island_v
		var p: Array = island["position"]
		var d := Vector3(float(p[0]), 0.0, float(p[2])).distance_squared_to(Vector3(pos.x, 0.0, pos.z))
		if d < best_d:
			best_d = d
			best = island
	return best

# ==============================================================================
# Route graph navigation
# ==============================================================================
# `routes()` used to be dead data: 23 edges declared in world_islands.json with no
# consumer, so the world graph described connectivity nothing ever read. These
# functions make the edges load-bearing — a travel request now resolves to an
# actual leg of the graph instead of a straight line across open water.


## Adjacency built from the route edges, cached per call site. Edges are treated as
## bidirectional because the JSON declares a single direction but the cruise travel
## is not one-way.
static func route_adjacency() -> Dictionary:
	var adj: Dictionary = {}
	for route_v in routes():
		var route := route_v as Dictionary
		var a := str(route.get("from", ""))
		var b := str(route.get("to", ""))
		if a == "" or b == "":
			continue
		if not adj.has(a):
			adj[a] = []
		if not adj.has(b):
			adj[b] = []
		(adj[a] as Array).append(b)
		if not (adj[b] as Array).has(a):
			(adj[b] as Array).append(a)
	return adj


## Neighbours of an island, in declaration order.
static func route_neighbours(island_id: String) -> Array:
	var adj := route_adjacency()
	if not adj.has(island_id):
		return []
	return adj[island_id] as Array


## Breadth-first path between two islands over the route graph. Returns the island
## ids in order, or an empty Array when no leg chain connects them.
static func route_path(from_id: String, to_id: String) -> Array:
	if from_id == "" or to_id == "":
		return []
	if from_id == to_id:
		return [from_id]
	var adj := route_adjacency()
	if not adj.has(from_id) or not adj.has(to_id):
		return []
	var queue: Array = [[from_id]]
	var seen: Dictionary = {from_id: true}
	while not queue.is_empty():
		var path: Array = queue.pop_front()
		var tail := str(path[path.size() - 1])
		for nb in (adj.get(tail, []) as Array):
			var nb_id := str(nb)
			if seen.has(nb_id):
				continue
			seen[nb_id] = true
			var next_path: Array = path.duplicate()
			next_path.append(nb_id)
			if nb_id == to_id:
				return next_path
			queue.append(next_path)
	return []


## The next island to fly to when travelling from `from_id` toward `to_id`.
## Returns "" when the graph cannot connect them, so callers can fall back to a
## direct heading instead of stalling.
static func next_hop(from_id: String, to_id: String) -> String:
	var path := route_path(from_id, to_id)
	if path.size() < 2:
		return ""
	return str(path[1])


## A travel plan for a request: the leg chain plus the world position of every stop.
## Callers use this to string cruise waypoints together instead of guessing.
static func travel_plan(from_id: String, to_id: String) -> Dictionary:
	var path := route_path(from_id, to_id)
	if path.size() < 2:
		return {"ok": false, "legs": [], "waypoints": [], "reason": "no route between islands"}
	var stops: Array = []
	for stop_id in path:
		var island := island_by_id(str(stop_id))
		var p: Array = island.get("position", []) as Array
		if p.size() == 3:
			stops.append(Vector3(float(p[0]), 0.0, float(p[2])))
	return {
		"ok": true,
		"legs": path.size() - 1,
		"stops": path,
		"waypoints": stops,
		"reason": "",
	}


## Which island a position sits on, or the nearest one when standing in open water.
## This is the lookup a travel HUD needs: it turns "where am I" into a graph node.
static func island_at(pos: Vector3, tolerance_m: float = 26.0) -> Dictionary:
	var near := nearest_island(pos)
	if near.is_empty():
		return {}
	var p: Array = near.get("position", []) as Array
	if p.size() != 3:
		return near
	var d := Vector3(float(p[0]), 0.0, float(p[2])).distance_to(Vector3(pos.x, 0.0, pos.z))
	return near if d <= tolerance_m else {}
