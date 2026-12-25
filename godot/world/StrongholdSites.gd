class_name StrongholdSites
extends RefCounted
## 1:1 port of `src/world/render/strongholdSites.ts` — the fortress hall layout
## constants. The port had CastleHallBuilder's main hall only; the source's four
## hall builders (buildGreatHall / buildQuayCourt / buildStormCourt /
## buildStarBridge, strongholdHalls.ts:90/240/271/315) were entirely absent
## (PARTIAL_AUDIT.md item 54, P1). This module carries the geometry constants
## those builders consume.
##
## Source lines: QUAY_HALL (ts:29-32), LAKE_HALL (ts:33-35), STORM_HALL (ts:36-38),
## HALLS (ts:41), QUAY_RETURNS (ts:61-64), QUAY_STEPS (ts:68),
## STORM_STEPS (ts:69), firstRiser (ts:70).

const GATE_AXIS := 10.0
const COURT_Y := 0.0
const GATE_TREAD := -0.34

## Keep footprint shared by the quay hall (strongholdSites.ts KEEP spread).
const KEEP_X := -149.9
const KEEP_FLOOR := -2.81

## Observatory / lake anchors used by the orrery hall.
const OBSERVATORY_X := 246.0
const LAKE_AXIS := 10.0
const LAKE_Y := 0.0

## A hall: identity, placement, and the shell dimensions buildGreatHall reads.
const QUAY_HALL := {
	"id": "quay", "x": KEEP_X, "z": GATE_AXIS, "east": true, "floor": KEEP_FLOOR,
	"halfW": 8.45, "halfD": 8.5, "height": 11.6, "door": 2.26, "spring": 3.69,
	"wall": 1.12, "aisles": 4.45, "bays": 3, "table": -4.8,
}

const LAKE_HALL := {
	"id": "orrery", "x": OBSERVATORY_X, "z": LAKE_AXIS, "east": true, "floor": LAKE_Y,
	"halfW": 5.3, "halfD": 5.3, "height": 7.24, "door": 1.9, "spring": 3.0,
	"wall": 0.82, "aisles": 3.38, "bays": 2, "table": 0.0,
}

const STORM_HALL := {
	"id": "tempest", "x": 468.0, "z": -108.6, "east": false, "floor": COURT_Y + 0.84,
	"halfW": 12.1, "halfD": 8.9, "height": 14.1, "door": 3.05, "spring": 4.53,
	"wall": 1.36, "aisles": 6.63, "bays": 3, "table": -5.1,
}

const HALLS := [QUAY_HALL, LAKE_HALL, STORM_HALL]

## Rear return walls: [x, z, length, height, yaw, depth] (strongholdSites.ts:61-64).
const QUAY_RETURNS := [
	[-148.9, -3.62, 27.65, 6.9, 0.0, 1.03],
	[-148.9, 23.62, 27.65, 6.9, 0.0, 1.03],
	[-162.25, 10.0, 28.25, 6.9, PI / 2.0, 1.03],
]

const QUAY_STEPS := {"start": -138.66, "count": 4, "depth": 0.64, "rise": 0.12}
const STORM_STEPS := {"start": -95.21, "count": 6, "depth": 0.61, "rise": 0.14}

const LAKE_RAIL := 1.91
const LAKE_SPAN_START := 246.0
const LAKE_SPAN_END := 275.7

## strongholdSites.ts:70 — centre of the first riser.
static func first_riser(steps: Dictionary) -> float:
	return float(steps["start"]) + float(steps["depth"]) * 0.5