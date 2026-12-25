class_name MountainRidge
extends RefCounted
## 1:1 port of `src/world/render/mountainRidge.ts:13-57` (58 lines) — the ridged
## peak mesh the tide sector lays under its fortress halls. GrandWorldLandmarks.ts:1226
## calls it; the port had no ridge mesh at all (PARTIAL_AUDIT.md item 38).
##
## Each crest is [peakX, peakZ, radius, rise]. Height comes from the widest of an
## eroded shoulder and a directional spur, summed over every crest, then seated on
## the continent height field.

const PADDING := 1.31
const SEAT_OFFSET := -2.0


## Bounds of the ridge plate, matching mountainRidge.ts:14-21.
static func bounds(crests: Array) -> Dictionary:
	var min_x := 1e18
	var max_x := -1e18
	var min_z := 1e18
	var max_z := -1e18
	for c_v in crests:
		var c: Array = c_v
		var px := float(c[0])
		var pz := float(c[1])
		var pr := float(c[2]) * PADDING
		min_x = minf(min_x, px - pr)
		max_x = maxf(max_x, px + pr)
		min_z = minf(min_z, pz - pr)
		max_z = maxf(max_z, pz + pr)
	return {"min_x": min_x, "max_x": max_x, "min_z": min_z, "max_z": max_z}


## mountainRidge.ts:29-45 — height contributed by one crest at a world point.
static func crest_height(x: float, z: float, crest: Array) -> float:
	var peak_x := float(crest[0])
	var peak_z := float(crest[1])
	var radius := maxf(0.001, float(crest[2]))
	var rise := float(crest[3])
	var dx := (x - peak_x) / radius
	var dz := (z - peak_z) / radius
	var azimuth := atan2(dz, dx)
	var yaw := peak_x * 0.093
	var along := dx * cos(yaw) + dz * sin(yaw)
	var across := -dx * sin(yaw) + dz * cos(yaw)
	var distance := sqrt(along * along * 0.79 * 0.79 + across * across * 1.23 * 1.23)
	var shoulder := 1.0 - _smoothstep(0.07, 1.12, distance)
	var drainage := sin(azimuth * 5.0 + peak_x * 0.083 + distance * 1.7)
	var ribs := 0.32 * pow(maxf(0.0, drainage), 2.0) \
		+ 0.11 * pow(maxf(0.0, sin(azimuth * 11.0 - distance * 3.6 + yaw)), 2.0)
	var eroded := (rise - 5.0) * pow(shoulder, 1.29) \
		* (1.0 - ribs * sin(PI * shoulder))
	var spur := (rise - 9.0) * 0.70 * (1.0 - _smoothstep(0.0, 0.82,
		sqrt((along - 0.33) * (along - 0.33) * 0.99 * 0.99
			+ (across + 0.19) * (across + 0.19) * 2.02 * 2.02)))
	return maxf(eroded, spur)


## mountainRidge.ts:26-46 — total ridge height above the continent surface.
static func ridge_height(x: float, z: float, crests: Array) -> float:
	var height := 0.0
	for c_v in crests:
		height = maxf(height, crest_height(x, z, c_v as Array))
	return height


static func _smoothstep(edge0: float, edge1: float, x: float) -> float:
	if is_equal_approx(edge0, edge1):
		return 0.0 if x < edge0 else 1.0
	var t := clampf((x - edge0) / (edge1 - edge0), 0.0, 1.0)
	return t * t * (3.0 - 2.0 * t)


## Sample grid resolution: the source uses a 4 m step when compact, else 1.45 m.
static func step_for(compact: bool) -> float:
	return 4.0 if compact else 1.45


## Builds the ridged plate as an ArrayMesh seated on `height_at`.
static func build(crests: Array, height_at: Callable, compact: bool = false) -> ArrayMesh:
	if crests.is_empty():
		return ArrayMesh.new()
	var b := bounds(crests)
	var width := float(b["max_x"]) - float(b["min_x"])
	var depth := float(b["max_z"]) - float(b["min_z"])
	var step := step_for(compact)
	var cols := maxi(2, int(ceil(width / step)))
	var rows := maxi(2, int(ceil(depth / step)))
	var cx := (float(b["max_x"]) + float(b["min_x"])) * 0.5
	var cz := (float(b["max_z"]) + float(b["min_z"])) * 0.5

	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var grid: PackedVector3Array = PackedVector3Array()
	for r in range(rows + 1):
		for c in range(cols + 1):
			var x := float(b["min_x"]) + width * float(c) / float(cols)
			var z := float(b["min_z"]) + depth * float(r) / float(rows)
			var h := float(height_at.call(x, z)) + ridge_height(x, z, crests) + SEAT_OFFSET
			grid.append(Vector3(x + cx - cx, h, z))
	# Emit quads as two triangles each.
	for r in range(rows):
		for c in range(cols):
			var i0 := r * (cols + 1) + c
			var i1 := i0 + 1
			var i2 := i0 + cols + 1
			var i3 := i2 + 1
			for idx in [i0, i2, i1, i1, i2, i3]:
				var v := grid[idx]
				st.set_normal(Vector3.UP)
				st.set_uv(Vector2(v.x / maxf(width, 0.001), v.z / maxf(depth, 0.001)))
				st.add_vertex(v)
	st.generate_normals()
	return st.commit()