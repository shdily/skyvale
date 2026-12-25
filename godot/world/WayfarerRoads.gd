class_name WayfarerRoads
extends RefCounted
## Road control points in world metres (x, design elevation, z).
## Every second point is a stop or an existing gateway. Intermediate bends
## keep the path clear of Dawn Cavern, the harbor and the mirror lake basin.
const LINES := [
	[Vector3(26, 6.4, 2), Vector3(98, 8, 9), Vector3(166, 9, 59),
		Vector3(237, 13, 55), Vector3(311, 19, 25), Vector3(381, 21, -8),
		Vector3(448, 18, -15), Vector3(507, 14, -27), Vector3(568, 10.5, -53)],
	[Vector3(-28, 7, -16), Vector3(-101, 8, -40), Vector3(-158, 10, -99),
		Vector3(-187, 14, -166), Vector3(-237, 19, -225), Vector3(-298, 23, -254),
		Vector3(-364, 25, -302), Vector3(-404, 20, -372), Vector3(-452, 13.5, -437)],
	[Vector3(4, 7, -42), Vector3(64, 8, -106), Vector3(82, 13, -176),
		Vector3(102, 18, -238), Vector3(120, 27, -320)],
	[Vector3(120, 27, -320), Vector3(192, 29, -298), Vector3(258, 31, -254),
		Vector3(311, 28, -203), Vector3(374, 25, -165), Vector3(392, 21, -85), Vector3(448, 18, -15)],
	[Vector3(120, 27, -320), Vector3(41, 25, -344), Vector3(-41, 24, -347),
		Vector3(-123, 29, -336), Vector3(-204, 32, -330), Vector3(-284, 29, -327), Vector3(-364, 25, -302)],
]
const CELL := 64.0
const FADE := 94.0

# A read-only spatial index keeps the heightfield hot path independent of
# the total road count. No per-frame pathfinding or full-world prop nodes.
static var _cells: Dictionary = _index_lines()

static func _index_lines() -> Dictionary:
	var cells := {}
	for line in LINES:
		for i in range(1, line.size()):
			var a: Vector3 = line[i-1]
			var b: Vector3 = line[i]
			var start := Vector2(a.x, a.z)
			var end := Vector2(b.x, b.z)
			var step := end - start
			var segment := [start, step, 1.0 / step.length_squared(), a.y, b.y]
			var low := Vector2i(((start.min(end) - Vector2.ONE * FADE) / CELL).floor())
			var high := Vector2i(((start.max(end) + Vector2.ONE * FADE) / CELL).floor())
			for z in range(low.y, high.y + 1):
				for x in range(low.x, high.x + 1):
					var key := Vector2i(x, z)
					if not cells.has(key):
						cells[key] = []
					cells[key].append(segment)
	return cells


static func _section(p: Vector2, reach: float) -> Vector2:
	var key := Vector2i(floori(p.x / CELL), floori(p.y / CELL))
	var nearest := reach * reach
	var elevation := 0.0
	var w_sum := 0.0
	if _cells.has(key):
		for segment in _cells[key]:
			var start: Vector2 = segment[0]
			var step: Vector2 = segment[1]
			var t := clampf((p - start).dot(step) * float(segment[2]), 0.0, 1.0)
			var d2 := p.distance_squared_to(start + step * t)
			if d2 < reach * reach:
				nearest = minf(nearest,d2)
				if reach == FADE:
					# Continuous height through elbows and three-way junctions.
					var w := 1.0 / (20.0 + d2)
					w *= w * (1.0 - d2 / (FADE*FADE))
					elevation += lerpf(segment[3],segment[4],t) * w
					w_sum += w
	if w_sum > 0.0:
		elevation /= w_sum
	return Vector2(sqrt(nearest), elevation)


static func grade(p: Vector2, natural: float) -> float:
	var west := p.x < -27.0 and p.y < -14.0
	if not west and p.length_squared() < 74.0 * 74.0:
		return natural
	var cut := _section(p, FADE)
	if cut.x >= FADE:
		return natural
	# Bank the verge gently before the hills rise. End grades blend into
	# the established town and the two castle courtyards.
	var weight := smoothstep(74.0, 127.0, p.length()) * (1.0 - smoothstep(14.0, FADE, cut.x))
	if west and p.length_squared() < 127.0 * 127.0:
		var tie := smoothstep(28.0, 40.0, -p.x) * smoothstep(14.0, 19.0, -p.y)
		weight = maxf(weight, tie * (1.0 - smoothstep(5.0, 12.0, cut.x)))
	# Keep the established creek and wildlife pads at their surveyed elevation.
	if p.y > 0.0 and p.x > 10.0 and p.x < 470.0:
		var grove := minf(p.distance_to(Vector2(197,22)),p.distance_to(Vector2(244,96)))
		var perch := minf(p.distance_to(Vector2(423,35)),p.distance_to(Vector2(52,82)))
		weight *= smoothstep(19.0,33.0,minf(grove,perch))
	weight *= smoothstep(16.0, 52.0, p.distance_to(Vector2(568,-53)))
	weight *= smoothstep(16.0, 52.0, p.distance_to(Vector2(-452,-437)))
	var undulation := 0.19 * sin(p.x * 0.108 + p.y * 0.052) + 0.16 * cos(p.y * 0.11)
	return lerpf(natural, cut.y + undulation + 0.008 * cut.x, weight)


# Soil textures use world coordinates, leaving the terrain UV channel free.
# Store the 2D vector to the centreline, not its length: opposite offsets
# interpolate through zero even if the road crosses between grid vertices.
static func ground_uv(p: Vector2) -> Vector2:
	var key := Vector2i(floori(p.x / CELL), floori(p.y / CELL))
	var nearest := 16.0 * 16.0
	var uv := p * 0.0625
	if p.length_squared() > 70.0 * 70.0 and _cells.has(key):
		for segment in _cells[key]:
			var step: Vector2 = segment[1]
			var offset := p - (segment[0] as Vector2)
			offset -= step * clampf(offset.dot(step) * float(segment[2]), 0.0, 1.0)
			if offset.length_squared() < nearest:
				nearest = offset.length_squared()
				uv = offset + Vector2(256,256)
	return uv


static func mask(p: Vector2) -> float:
	# Slightly wider than the local town lanes: the active terrain lattice
	# is 5.33 m. This keeps both edge vertices covered at diagonal crossings.
	var d := _section(p, 7.4).x
	return (1.0 - smoothstep(1.55, 5.85, d)) * smoothstep(20.0, 26.0, p.length())
