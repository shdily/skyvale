class_name LakeRocks
extends RefCounted
## 1:1 port of `src/world/render/mirrorBasin.ts:10-17` — the 22 shoreline rocks
## ringing the observatory lake (16 on a ring plus 6 scattered outcrops).
## GrandWorldLandmarks.ts:1019 batches them as granite; the port had no lake rocks
## at all (PARTIAL_AUDIT.md item 38, sub-item LAKE_ROCKS).
##
## Generation mirrors the source exactly: ring angle `i*PI/8 + .2`, radius
## `11.8 + (i%3)*1.4`, lateral squash `*.9`, per-rock scale and rotation.

const WATER_LEVEL := 0.0
const OBSERVATORY_X := 246.0
const OBSERVATORY_Z := 10.0

const ROCKS: Array = [
	{"x": 257.5648, "z": 12.1099, "lift": 0.120, "yaw": 0.0000, "sx": 1.3500, "sy": 0.6200, "sz": 1.2000},
	{"x": 256.9486, "z": 16.6362, "lift": 0.120, "yaw": 1.1000, "sx": 1.8000, "sy": 0.7800, "sz": 1.2000},
	{"x": 254.0670, "z": 20.9521, "lift": 0.120, "yaw": 2.2000, "sx": 1.3500, "sy": 0.9400, "sz": 1.2000},
	{"x": 248.2598, "z": 20.4234, "lift": 0.120, "yaw": 3.3000, "sx": 1.8000, "sy": 0.6200, "sz": 1.2000},
	{"x": 243.3776, "z": 21.6432, "lift": 0.120, "yaw": 4.4000, "sx": 1.3500, "sy": 0.7800, "sz": 1.2000},
	{"x": 237.8444, "z": 20.8988, "lift": 0.120, "yaw": 5.5000, "sx": 1.8000, "sy": 0.9400, "sz": 1.2000},
	{"x": 236.1648, "z": 15.8679, "lift": 0.120, "yaw": 6.6000, "sx": 1.3500, "sy": 0.6200, "sz": 1.2000},
	{"x": 233.0443, "z": 12.2751, "lift": 0.120, "yaw": 7.7000, "sx": 1.8000, "sy": 0.7800, "sz": 1.2000},
	{"x": 231.6910, "z": 7.3895, "lift": 0.120, "yaw": 8.8000, "sx": 1.3500, "sy": 0.9400, "sz": 1.2000},
	{"x": 236.2127, "z": 4.0676, "lift": 0.120, "yaw": 9.9000, "sx": 1.8000, "sy": 0.6200, "sz": 1.2000},
	{"x": 238.7066, "z": 0.0981, "lift": 0.120, "yaw": 11.0000, "sx": 1.3500, "sy": 0.7800, "sz": 1.2000},
	{"x": 243.2040, "z": -2.8968, "lift": 0.120, "yaw": 12.1000, "sx": 1.8000, "sy": 0.9400, "sz": 1.2000},
	{"x": 248.3443, "z": -0.4083, "lift": 0.120, "yaw": 13.2000, "sx": 1.3500, "sy": 0.6200, "sz": 1.2000},
	{"x": 253.3735, "z": 0.1463, "lift": 0.120, "yaw": 14.3000, "sx": 1.8000, "sy": 0.7800, "sz": 1.2000},
	{"x": 258.1690, "z": 2.7397, "lift": 0.120, "yaw": 15.4000, "sx": 1.3500, "sy": 0.9400, "sz": 1.2000},
	{"x": 257.5816, "z": 7.9662, "lift": 0.120, "yaw": 16.5000, "sx": 1.8000, "sy": 0.6200, "sz": 1.2000},
	{"x": 188.0000, "z": -54.0000, "lift": 0.080, "yaw": 150.4000, "sx": 0.5980, "sy": 0.2184, "sz": 0.5200},
	{"x": 191.0000, "z": -59.0000, "lift": 0.080, "yaw": 152.8000, "sx": 0.5060, "sy": 0.1848, "sz": 0.4400},
	{"x": 251.0000, "z": -61.0000, "lift": 0.080, "yaw": 200.8000, "sx": 1.2075, "sy": 0.4410, "sz": 1.0500},
	{"x": 255.0000, "z": -63.0000, "lift": 0.080, "yaw": 204.0000, "sx": 1.3800, "sy": 0.5040, "sz": 1.2000},
	{"x": 262.0000, "z": -59.0000, "lift": 0.080, "yaw": 209.6000, "sx": 1.0925, "sy": 0.3990, "sz": 0.9500},
	{"x": 248.0000, "z": -58.0000, "lift": 0.080, "yaw": 198.4000, "sx": 1.0120, "sy": 0.3696, "sz": 0.8800},
]

## World-space placement for rock index `i`, matching mirrorBasin.ts:8 rock().
static func transform_at(index: int) -> Transform3D:
	if index < 0 or index >= ROCKS.size():
		return Transform3D.IDENTITY
	var r: Dictionary = ROCKS[index]
	var yaw := float(r["yaw"])
	return Transform3D(Basis(Vector3.UP, yaw),
		Vector3(float(r["x"]), WATER_LEVEL + float(r["lift"]), float(r["z"])))

static func scale_at(index: int) -> Vector3:
	if index < 0 or index >= ROCKS.size():
		return Vector3.ONE
	var r: Dictionary = ROCKS[index]
	return Vector3(float(r["sx"]), float(r["sy"]), float(r["sz"]))
