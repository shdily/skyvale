class_name LodgeSites
extends RefCounted
## 1:1 port of `src/world/render/lodgeSites.ts` (194 lines).
##
## Lodge site solving for 《晴岚物语》 camps: one local frame per masonry body,
## raised foundations, front stair apron, plus the four query kernels the rest of
## the settlement consumes (`near_lodge` / `lodge_floor` / `hits_lodge` /
## `crowds_lodge`) and the companion single-file folding pose (`guide_lodge_companion`).
##
## Coordinate contract: every query runs in the *house's own frame*
##   u = lateral (perpendicular to the door axis)
##   v = inward (along the stair axis, +v = in front of the door)
## so a rotated lake lodge keeps its porch exclusion honest.
##
## Source lines: LODGE_DOOR/PORCH_EDGE/LANDING (ts:4-6), site() (ts:12-38),
## CAMP_HOMES/LAKE_HOME (ts:40-53), near_lodge..desk_at (ts:55-108),
## lodge_floor (ts:110-121), hits_lodge (ts:123-152), guide_lodge_companion (ts:156-190).

const LODGE_DOOR := 1.06
const PORCH_EDGE := 1.37
const LANDING := 0.56
const WATER_LEVEL := 0.0

## Camp anchors re-based onto the Godot chunk grid (TS `ADVENTURE_CAMPS` x/z
## belong to the Three.js continent layout; the Godot world re-seats each camp
## beside its own region landmark so the settlement never floats over the sea).
const CAMP_ANCHORS: Dictionary = {
	"sector-start": Vector3(22.0, 0.0, 74.0),
	"sector-arch": Vector3(534.0, 0.0, 62.0),
	"sector-deep": Vector3(-470.0, 0.0, -470.0),
}
const CAMP_PREFIX: Dictionary = {
	"sector-start": "铃风",
	"sector-arch": "白汀",
	"sector-deep": "暮岩",
}
const ROOF_TINT: Dictionary = {
	"sector-start": Color(0.341, 0.318, 0.416),
	"sector-arch": Color(0.271, 0.349, 0.431),
	"sector-deep": Color(0.302, 0.322, 0.416),
}
const CLOTH_TINT: Dictionary = {
	"sector-start": Color(0.651, 0.314, 0.325),
	"sector-arch": Color(0.322, 0.557, 0.514),
	"sector-deep": Color(0.510, 0.376, 0.502),
}
## Mirror-lake observation lodge (TS `LAKE_HOME`): rotated, on stilts over water.
const LAKE_HOME_POS := Vector3(470.0, 0.0, -60.0)
const LAKE_HOME_YAW := 0.42

static var _lodges_cache: Array[Dictionary] = []


static func _default_height(x: float, z: float) -> float:
	return WorldHeightfield.sample_height(x, z)


## ts:12-38 `site()`. Raises only the foundations of the uphill cottages that sit
## across a contour instead of flattening a whole neighbourhood.
static func make_site(
	id: String, sector: String, display_name: String, use: String,
	x: float, z: float, half: float, yaw: float = 0.0
) -> Dictionary:
	var lake: bool = absf(yaw) > 0.0001
	var depth: float = 6.4 if lake else 7.4
	var d: float = depth * 0.5
	var c: float = cos(yaw)
	var s: float = sin(yaw)

	var low: float = _default_height(x, z)
	var floor_y: float = (maxf(WATER_LEVEL + 1.2, low - 0.4) + 1.75) if lake else (low + 0.67)
	for i in range(-2, 3):
		for j in range(-2, 3):
			var w := at_local(x, z, c, s, float(i) * half * 0.5, float(j) * d * 0.5)
			var h: float = _default_height(w.x, w.y)
			floor_y = maxf(floor_y, h + 0.23)
			low = minf(low, h)

	var stair_run: float = 3.58 if lake else 1.18
	var foot: float = d + LANDING + stair_run
	var foot_w := at_local(x, z, c, s, 0.0, foot)
	var apron: float = _default_height(foot_w.x, foot_w.y)
	var steps: int = maxi(3, int(ceil((floor_y - apron) / 0.225)))
	var rise: float = (floor_y - apron) / float(steps)
	var top: float = floor_y + (3.45 if lake else 3.73)
	var counter: float = -d + 1.56

	return {
		"id": id, "sector": sector, "name": display_name, "use": use,
		"lake": lake, "x": x, "z": z, "half": half, "depth": depth, "d": d,
		"c": c, "s": s, "yaw": yaw, "top": top, "floor_y": floor_y, "low": low,
		"stair_run": stair_run, "foot": foot, "steps": steps, "rise": rise,
		"apron": apron, "counter": counter,
	}


## ts:14-15 `at()` — house-local (u, v) to world (x, z).
static func at_local(x: float, z: float, c: float, s: float, u: float, v: float) -> Vector2:
	return Vector2(x + c * u + s * v, z + c * v - s * u)


## ts:40-47 `CAMP_HOMES`. Three houses per camp:育灵屋 / 工坊 / 驿站.
static func camp_homes() -> Array[Dictionary]:
	var out: Array[Dictionary] = []
	for sector in CAMP_ANCHORS.keys():
		var anchor: Vector3 = CAMP_ANCHORS[sector]
		var prefix: String = str(CAMP_PREFIX[sector])
		var is_start: bool = str(sector) == "sector-start"
		out.append(make_site(str(sector) + "-nest", str(sector), prefix + "育灵屋", "companions",
			anchor.x - 14.8, anchor.z - 8.0, 3.0))
		out.append(make_site(str(sector) + "-forge", str(sector), prefix + "工坊", "forge",
			anchor.x + (8.8 if str(sector) == "sector-deep" else 16.0), anchor.z - 12.7, 3.3))
		out.append(make_site(str(sector) + "-chart", str(sector), prefix + "驿站", "routes",
			anchor.x - (20.3 if is_start else 25.0),
			anchor.z - (19.0 if is_start else 22.0), 2.7))
	return out


static func lake_home() -> Dictionary:
	return make_site("mirror-lodge", "sector-arch", "镜湖观测所", "routes",
		LAKE_HOME_POS.x, LAKE_HOME_POS.z, 4.4, LAKE_HOME_YAW)


## ts:51-53 `LODGES`.
static func all_lodges() -> Array[Dictionary]:
	if _lodges_cache.is_empty():
		_lodges_cache = camp_homes()
		_lodges_cache.append(lake_home())
	return _lodges_cache


static func invalidate_cache() -> void:
	_lodges_cache.clear()


## ts:55-65 `nearLodge`. The Three.js rejection window belongs to its own
## continent; the Godot envelope is re-derived from `CAMP_ANCHORS` + `LAKE_HOME`
## so open sea, dungeons and mountains are still rejected before any local
## transform, but no legitimate camp is.
const ENVELOPE_MIN_X := -520.0
const ENVELOPE_MAX_X := 580.0
const ENVELOPE_MIN_Z := -520.0
const ENVELOPE_MAX_Z := 90.0


static func near_lodge(x: float, z: float, span: float = 8.0) -> Dictionary:
	if x < ENVELOPE_MIN_X - span or x > ENVELOPE_MAX_X + span \
			or z < ENVELOPE_MIN_Z - span or z > ENVELOPE_MAX_Z + span:
		return {}
	var found: Dictionary = {}
	var best := INF
	for a_v in all_lodges():
		var a: Dictionary = a_v
		var dx: float = x - float(a["x"])
		var dz: float = z - float(a["z"])
		if absf(dx) >= span or absf(dz) >= span:
			continue
		var dist := dx * dx + dz * dz
		if dist < best:
			best = dist
			found = a
	return found


static func _lateral(a: Dictionary, x: float, z: float) -> float:
	return (x - float(a["x"])) * float(a["c"]) - (z - float(a["z"])) * float(a["s"])


static func _inward(a: Dictionary, x: float, z: float) -> float:
	return (z - float(a["z"])) * float(a["c"]) + (x - float(a["x"])) * float(a["s"])


## ts:67-73 `lodgeApproach`.
static func lodge_approach(x: float, z: float) -> Dictionary:
	for a_v in all_lodges():
		var a: Dictionary = a_v
		if absf(x - float(a["x"])) > 12.0 or absf(z - float(a["z"])) > 12.0:
			continue
		var v: float = _inward(a, x, z)
		if v >= -float(a["d"]) - 1.0 and v <= float(a["d"]) + 6.25 and absf(_lateral(a, x, z)) < 1.7:
			return a
	return {}


## ts:77-89 `crowdsLodge`.
static func crowds_lodge(x: float, z: float, scale: float) -> bool:
	var reach: float = 5.6 * scale + 0.34
	for a_v in all_lodges():
		var a: Dictionary = a_v
		if absf(x - float(a["x"])) > reach + 8.0 or absf(z - float(a["z"])) > reach + 8.0:
			continue
		var u: float = absf(_lateral(a, x, z))
		var v: float = _inward(a, x, z)
		var side: float = maxf(0.0, u - float(a["half"]) - 0.6)
		var end_d: float = maxf(0.0, absf(v) - float(a["d"]) - 0.62)
		if side * side + end_d * end_d < reach * reach:
			return true
		if v > float(a["d"]):
			var du: float = maxf(0.0, u - PORCH_EDGE)
			var dv: float = maxf(0.0, v - float(a["foot"]))
			if du * du + dv * dv < reach * reach:
				return true
	return false


## ts:91-94 `underLodge`.
static func under_lodge(x: float, z: float) -> bool:
	var a := near_lodge(x, z)
	if a.is_empty():
		return false
	return absf(_lateral(a, x, z)) < float(a["half"]) + 0.58 \
		and absf(_inward(a, x, z)) < float(a["d"]) + 0.55


## ts:96-101 `deskAt`.
static func desk_at(x: float, z: float) -> Dictionary:
	var a := near_lodge(x, z)
	if a.is_empty():
		return {}
	var v: float = _inward(a, x, z) - float(a["counter"])
	if v > 0.34 and v < 2.39 and absf(_lateral(a, x, z)) < 1.68:
		return a
	return {}


## ts:103-114 `lodgeFloor` — follows the nosing of each tread with no
## discontinuity where the apron meets the path.
static func lodge_floor(x: float, z: float) -> float:
	var a := near_lodge(x, z)
	if a.is_empty():
		return NAN
	var u: float = absf(_lateral(a, x, z))
	var v: float = _inward(a, x, z)
	if u <= float(a["half"]) and absf(v) <= float(a["d"]):
		return float(a["floor_y"])
	if u > PORCH_EDGE or v < float(a["d"]) or v > float(a["foot"]):
		return NAN
	return float(a["floor_y"]) - maxf(0.0, v - float(a["d"]) - LANDING) \
		/ float(a["stair_run"]) * (float(a["floor_y"]) - float(a["apron"]))


## ts:116-145 `hitsLodge`. Side walls, gable ends, jambs, the counter,
## the shelving and the roof slab are tested separately so a single exclusion
## circle can neither close the door nor admit the player at a corner.
static func hits_lodge(x: float, z: float, r: float, y: float = NAN) -> bool:
	var a := near_lodge(x, z)
	if a.is_empty():
		return false
	var u: float = absf(_lateral(a, x, z))
	var v: float = _inward(a, x, z)
	var hw: float = float(a["half"])
	var d: float = float(a["d"])
	var floor_y: float = float(a["floor_y"])
	var has_y: bool = not is_nan(y)
	var h: float = 0.0 if not has_y else y - floor_y

	if bool(a["lake"]) and v > d + 0.04 - r and v < float(a["foot"]) + 0.09 + r \
			and absf(u - PORCH_EDGE) < 0.166 + r:
		var t: float = clampf((v - d - LANDING) / float(a["stair_run"]), 0.0, 1.0)
		if not has_y or h <= 1.11 + (float(a["apron"]) - floor_y) * t + r:
			return true
	if u > hw + r + 0.82 or v < -d - r - 0.72 or v > d + r + 1.38:
		return false
	if has_y:
		var top: float = float(a["top"])
		if y > top + 1.5 + (2.3 if bool(a["lake"]) else 0.76) + r:
			return false
		if y > top - r - 0.24 and u < hw + 0.64 + r and absf(v) < d + 0.48 + r:
			return true
		if h > 2.43 - r and u < 1.9 + r and v > d - 0.46 - r:
			return true
		if y < floor_y - r and u < hw + r + 0.26 and absf(v) < d + 0.38 + r:
			return true
	if absf(v) < d + 0.22 + r and u > hw - 0.25 - r and u < hw + 0.27 + r:
		return true
	if u < hw + 0.23 + r and v < -d + 0.24 + r and v > -d - 0.27 - r:
		return true
	if v > d - 0.26 - r and v < d + 0.28 + r and u > LODGE_DOOR - r and u < hw + 0.24 + r:
		return true
	if u > LODGE_DOOR - r and u < LODGE_DOOR + 0.21 + r and v > d - 1.14 - r and v < d + 0.12 + r:
		return true
	if u < 1.49 + r and absf(v - float(a["counter"])) < 0.46 + r and h < 1.31 + r:
		return true
	if u < hw and u > hw - 0.62 - r and absf(v + 0.46) < 1.62 + r and h < 1.97 + r:
		return true
	if v < -d + 0.62 + r and v > -d and u < 1.81 + r and h < 2.35 + r:
		return true
	return false


## ts:150-178 `guideLodgeCompanion` — folds companions single-file at a narrow
## entrance. A pose adjustment only: it never steers the player or mutates a save.
static func guide_lodge_companion_at(
	owner_pos: Vector2, owner_yaw: float, offset: Vector2, span: float = 10.0
) -> Vector2:
	var a := near_lodge(owner_pos.x, owner_pos.y, span)
	if a.is_empty():
		return offset
	var u := _lateral(a, owner_pos.x, owner_pos.y)
	var v := _inward(a, owner_pos.x, owner_pos.y)
	if absf(u) > float(a["half"]) + 0.6 or v < -float(a["d"]) or v > float(a["foot"]) + 2.65:
		return offset
	var angle: float = owner_yaw - float(a["yaw"])
	var ca := cos(angle)
	var sa := sin(angle)
	var du := ca * offset.x + sa * offset.y
	var dv := ca * offset.y - sa * offset.x
	var ease := func(t: float) -> float:
		var k: float = clampf(t, 0.0, 1.0)
		return k * k * (3.0 - 2.0 * k)
	var is_lake: bool = bool(a["lake"])
	var gate: float = ease.call((v - float(a["d"]) + 3.67) / 1.22) * ease.call((float(a["d"]) + 2.34 - v) / 1.32)
	var stair: float = 0.0
	if is_lake:
		stair = ease.call((float(a["foot"]) + 2.64 - v) / 1.51) * ease.call((v - float(a["d"]) + 0.38) / 0.79)
	var trail: float = maxf(gate, 0.79 * stair) * ease.call((1.72 - absf(u)) / 0.84)
	if trail > 0.0:
		var place: float = clampf(u * 0.14 + du * 0.58, -0.46, 0.46)
		var gap: float = (0.91 - 0.52 * ease.call((v - float(a["d"]) + 0.5) / 1.22)) if is_lake else 0.91
		du += (place - u - du) * trail
		dv += (gap - dv) * trail
	if absf(u) < float(a["half"]) - 0.26 and v < float(a["d"]) - 0.44:
		var bound: float = float(a["half"]) - 0.83 - 0.36 * ease.call((2.22 - absf(v + dv + 0.46)) / 0.62)
		du = clampf(du, -bound - u, bound - u)
		if absf(u + du) < 1.89 and v > float(a["counter"]) + 0.4:
			dv = maxf(float(a["counter"]) + 0.91 - v, dv)
	return Vector2(ca * du - sa * dv, sa * du + ca * dv)


## ts:181-194 `lodgeShelterShader`. Godot has no on-the-fly GLSL injection here,
## so the shelter volume is answered per site in the same world-metre terms the
## particle shader would have used: a point is sheltered when it sits under the
## eaves box of a nearby lodge.
static func is_sheltered(p: Vector3, span: float = 8.0) -> bool:
	var a := near_lodge(p.x, p.z, span)
	return not a.is_empty() and _inside_eaves(a, p)


static func _inside_eaves(a: Dictionary, p: Vector3) -> bool:
	if p.y > float(a["top"]) + 0.08:
		return false
	var u: float = absf(_lateral(a, p.x, p.z))
	var v: float = _inward(a, p.x, p.z)
	return u < float(a["half"]) + 0.3 and absf(v) < float(a["d"]) + 0.28