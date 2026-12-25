class_name WalkingApproaches
extends RefCounted
## Walking approach guidance — ported from src/world/graph/walkingApproaches.json.
## Each entry is an ordered polyline of [x, z] waypoints leading on foot from a
## hub (harbor plaza / sky-windward landing / gate) to a hall, sanctuary or
## knowledge island. Used by the guide-wisp, checkpoint recovery and the
## travel chart's "walk me there" affordance.

const DATA_PATH := "res://data/walkingApproaches.json"

static var _cache: Dictionary = {}

static func _load() -> Dictionary:
	if _cache.is_empty():
		var text := FileAccess.get_file_as_string(DATA_PATH)
		var parsed: Variant = JSON.parse_string(text)
		if parsed is Dictionary:
			_cache = parsed
	return _cache

## Raw waypoint list for an approach id (Array of Vector2), empty when missing.
static func approach(id: String) -> Array:
	var out: Array = []
	var raw: Variant = _load().get(id, null)
	if raw is Array:
		for p_v in raw:
			var p: Array = p_v
			if p.size() >= 2:
				out.append(Vector2(float(p[0]), float(p[1])))
	return out

static func has_approach(id: String) -> bool:
	return _load().has(id)

static func all_approach_ids() -> Array:
	return _load().keys()

## Total polyline length in metres.
static func approach_length(id: String) -> float:
	var pts := approach(id)
	var total := 0.0
	for i in range(1, pts.size()):
		total += (pts[i] as Vector2).distance_to(pts[i - 1] as Vector2)
	return total

## Point along the polyline at normalized progress t in [0, 1].
static func point_at(id: String, t: float) -> Vector2:
	var pts := approach(id)
	if pts.is_empty():
		return Vector2.ZERO
	if pts.size() == 1:
		return pts[0]
	var total := approach_length(id)
	if total <= 0.0:
		return pts[0]
	var target := clampf(t, 0.0, 1.0) * total
	var walked := 0.0
	for i in range(1, pts.size()):
		var a: Vector2 = pts[i - 1]
		var b: Vector2 = pts[i]
		var seg := a.distance_to(b)
		if walked + seg >= target:
			return a.lerp(b, (target - walked) / seg)
		walked += seg
	return pts[pts.size() - 1]

## Nearest point on the polyline (for snapping a lost walker back on trail).
static func nearest_point(id: String, pos: Vector2) -> Dictionary:
	var pts := approach(id)
	var best := {"point": Vector2.ZERO, "t": 0.0, "dist": INF}
	if pts.size() < 2:
		return best
	var total := approach_length(id)
	if total <= 0.0:
		return best
	var walked := 0.0
	for i in range(1, pts.size()):
		var a: Vector2 = pts[i - 1]
		var b: Vector2 = pts[i]
		var seg := a.distance_to(b)
		if seg <= 0.0:
			continue
		var ab := b - a
		var t := clampf((pos - a).dot(ab) / (seg * seg), 0.0, 1.0)
		var proj := a + ab * t
		var d := pos.distance_to(proj)
		if d < float(best["dist"]):
			best = {"point": proj, "t": (walked + seg * t) / total, "dist": d}
		walked += seg
	return best

## Heading (radians, atan2 style) of the trail at normalized progress t.
static func heading_at(id: String, t: float) -> float:
	var pts := approach(id)
	if pts.size() < 2:
		return 0.0
	var p0 := point_at(id, clampf(t - 0.02, 0.0, 1.0))
	var p1 := point_at(id, clampf(t + 0.02, 0.0, 1.0))
	var dir := p1 - p0
	if dir.length_squared() < 1e-6:
		return 0.0
	return atan2(dir.x, dir.y)