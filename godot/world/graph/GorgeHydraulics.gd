class_name GorgeHydraulics
extends RefCounted
## Cascade flow-lane hydraulics — ported from src/world/graph/gorgeHydraulics.ts.
## Consumes the RIVER_GORGES terrace data defined in WorldGraphNav.gd (which
## mirrors riverGorges.ts) and produces the per-tier water lanes, spill seams
## and spill dividers used by the waterfall ribbon geometry.

const WorldGraphNavScript := preload("res://world/graph/WorldGraphNav.gd")


## Flow lanes for one cascade tier at progress t (0..1).
## Returns an Array of {x, z, halfWidth} dictionaries — one per branch share.
static func flow_lanes(gorge: Dictionary, tier: int, progress: float) -> Array:
	var drops: Array = gorge["drops"]
	var drop: Dictionary = drops[tier]
	var shares: Array = drop.get("branches", [1.0])
	var t := clampf(progress, 0.0, 1.0)
	var phase := float(gorge["phase"]) + tier * 2.2
	var center_z := lerpf(float(drop["lip"]) - 0.65, float(drop["pool"]) + 0.9, progress)
	var span := float(drop["width"]) * (0.89 + 0.12 * sin(t * PI))
	var turn := sin(t * 3.5 + phase) * sin(PI * t) * 1.5
	var cleft := lerpf(1.03, 3.18, pow(sin(PI * t), 0.9))
	var lanes: Array = []
	var edge := -span * 0.5
	for i in range(shares.size()):
		var share := float(shares[i])
		var offset := float(i) - float(shares.size() - 1) * 0.5
		var left := edge + (cleft * 0.5 if i > 0 else 0.0)
		edge += span * share
		var right := edge - (cleft * 0.5 if i + 1 < shares.size() else 0.0)
		var z := center_z + offset * sin(PI * t) * (1.55 + sin(phase + float(i)) * 0.72)
		lanes.append({
			"x": WorldGraphNavScript.gorge_center_x(gorge, z) + (left + right) * 0.5 + turn,
			"z": z,
			"halfWidth": (right - left) * 0.5,
		})
	return lanes


## Connect the next cascade to the shape of the pool that feeds it
## (gorgeHydraulics.ts joinGorgeOutlet).
static func join_gorge_outlet(gorge: Dictionary, tier: int, x: float, z: float, progress: float) -> Dictionary:
	if tier == 0:
		return {"x": x, "z": z}
	var drop: Dictionary = gorge["drops"][tier]
	var cross := (x - WorldGraphNavScript.gorge_center_x(gorge, z)) / (float(drop["width"]) * 0.53)
	var inset := WorldGraphNavScript.gorge_pool_outlet_inset(gorge, tier - 1, cross)
	var feed_cross := cross * float(drop.get("inletFraction", 1.0))
	var edge_z := float(drop["lip"]) - WorldGraphNavScript.gorge_pool_outlet_inset(gorge, tier - 1, feed_cross)
	var u := clampf(progress / 0.38, 0.0, 1.0)
	var apron := 1.0 - u * u * (3.0 - 2.0 * u)
	var feed_x := WorldGraphNavScript.gorge_pool_shore_x(gorge, tier - 1, edge_z, feed_cross)
	return {
		"x": lerpf(x, feed_x, apron),
		"z": lerpf(z - inset * pow(1.0 - progress, 2), edge_z - 0.96, apron),
	}


## Wet seams between adjacent spill lanes (gorgeHydraulics.ts gorgeSpillSeams).
static func spill_seams(gorge: Dictionary, tier: int, t: float) -> Array:
	var lanes: Array = flow_lanes(gorge, tier, t)
	var seams: Array = []
	for i in range(1, lanes.size()):
		var lane: Dictionary = lanes[i]
		var previous: Dictionary = lanes[i - 1]
		var left_bank := float(previous["x"]) + float(previous["halfWidth"])
		var right_bank := float(lane["x"]) - float(lane["halfWidth"])
		var seam := join_gorge_outlet(gorge, tier, (left_bank + right_bank) * 0.5, (float(previous["z"]) + float(lane["z"])) * 0.5, t)
		seam["halfWidth"] = maxf(0.32, (right_bank - left_bank) * 0.51)
		seams.append(seam)
	return seams


## Standing-water dividers between spill lanes (gorgeHydraulics.ts gorgeSpillDividers).
static func spill_dividers(gorge: Dictionary, tier: int) -> Array:
	var seams := spill_seams(gorge, tier, 0.55)
	var dividers: Array = []
	for i in range(seams.size()):
		var seam: Dictionary = seams[i]
		var d := seam.duplicate()
		d["halfDepth"] = 2.3 + 0.95 * cos(float(gorge["phase"]) + float(tier) - float(i))
		dividers.append(d)
	return dividers