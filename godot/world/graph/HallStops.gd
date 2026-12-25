class_name HallStops
extends RefCounted
## Hall stop points — ported from src/world/graph/hallStops.ts.
## A pin marks the room; a warp stops outside, lined up with the entrance, so
## the compass and checkpoints stay meaningful after a return trip.
##
## Site anchors (resolved from the Three.js reference):
##   QUAY_HALL  = harborFort.ts KEEP {x:-151} + GATE_AXIS {z:10}, table:-4.8
##   SUMMIT     = heroSites.ts {x:12, z:-96, yaw:-0.08}
##   LAKE_HALL  = strongholdSites.ts OBSERVATORY {x:238} + LAKE_AXIS {z:-94.6}, table:0
##   STORM_HALL = strongholdSites.ts {x:468, z:-108.6}, table:-5.1
##   LAKE_BANK  = 276

const HALL_REACH := 1.42

const QUAY_HALL := {"x": -151.0, "z": 10.0, "table": -4.8}
const SUMMIT := {"x": 12.0, "z": -96.0, "yaw": -0.08}
const LAKE_HALL := {"x": 238.0, "z": -94.6, "table": 0.0}
const STORM_HALL := {"x": 468.0, "z": -108.6, "table": -5.1}
const LAKE_BANK := 276.0

const HALL_STOPS: Array[Dictionary] = [
	{
		"id": "hall-harbor", "hall": "quay", "sectorId": "sector-start", "name": "逐帆海堡",
		"x": QUAY_HALL["x"] - 1.4, "z": QUAY_HALL["z"],
		"landing": Vector2(-121.0, QUAY_HALL["z"]),
		"hint": "沿海上栈桥穿过双扇门，登上石阶，在金色花窗下找到航海罗盘。",
	},
	{
		"id": "hall-summit-east", "hall": "summit", "sectorId": "sector-start", "name": "双曦山城",
		"x": SUMMIT["x"] + 7.0, "z": SUMMIT["z"] + 4.0,
		"landing": Vector2(SUMMIT["x"], SUMMIT["z"] + 19.0),
		"hint": "穿过南门向右走进琥珀厅。隔着中央拱廊，对面是蓝晶厅。",
	},
	{
		"id": "hall-orrery", "hall": "orrery", "sectorId": "sector-arch", "name": "星汐天文塔",
		"x": LAKE_HALL["x"] + 2.52, "z": LAKE_HALL["z"],
		"landing": Vector2(LAKE_BANK + 1.9, LAKE_HALL["z"]),
		"hint": "从镜湖东岸走过青灯石桥，进入塔底，寻找星仪。",
	},
	{
		"id": "hall-tempest", "hall": "tempest", "sectorId": "sector-deep", "name": "雷庭王城",
		"x": STORM_HALL["x"], "z": STORM_HALL["z"] - 2.0,
		"landing": Vector2(STORM_HALL["x"], -77.0),
		"hint": "通过南面的城门，越过前庭，沿紫金地纹走到雷晶前。",
	},
]

## hallAt — interior-bounded stop lookup (hallStops.ts hallAt).
## Uses interior bounds as well as distance: the rear of the tempest crystal is
## only a few metres from the opposite side of the wall.
static func hall_at(x: float, z: float) -> Dictionary:
	# Harbor keep hall (west cliff).
	if x < -141.0 and absf(z - float(QUAY_HALL["z"])) < 5.2 and x > -158.08 \
			and Vector2(x - float(QUAY_HALL["x"]) - float(QUAY_HALL["table"]), z - float(QUAY_HALL["z"])).length() < 5.62:
		return HALL_STOPS[0]
	# Summit east hall — rotated room bounds around SUMMIT.yaw.
	if absf(x - float(SUMMIT["x"])) < 13.0 and absf(z - float(SUMMIT["z"])) < 8.0:
		var dx := x - float(SUMMIT["x"])
		var dz := z - float(SUMMIT["z"])
		var yaw := float(SUMMIT["yaw"])
		var along := dx * sin(yaw) + dz * cos(yaw)
		var across := dx * cos(yaw) - dz * sin(yaw)
		if absf(across) > 4.97 and absf(across) < 11.24 and absf(along) < 5.62:
			return HALL_STOPS[1]
	# Orrery lake hall.
	if absf(x - float(LAKE_HALL["x"])) < 4.0 \
			and Vector2(x - float(LAKE_HALL["x"]), z - float(LAKE_HALL["z"])).length() < 3.97:
		return HALL_STOPS[2]
	# Storm hall (tempest) — south of the court, bounded by the crystal table.
	if absf(x - float(STORM_HALL["x"])) < 5.9 and z > -116.1 \
			and Vector2(x - float(STORM_HALL["x"]), z - float(STORM_HALL["z"]) - float(STORM_HALL["table"])).length() < 5.8:
		return HALL_STOPS[3]
	return {}

static func stop_by_id(id: String) -> Dictionary:
	for s in HALL_STOPS:
		if str(s["id"]) == id:
			return s
	return {}