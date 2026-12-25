class_name PainterlyCells
extends RefCounted
## 1:1 port of `src/world/render/painterly/cells.ts` (24 lines).
##
## 画家内核 · 把表面切成不规则「面」的三维 Voronoi.
## 移植自 Small Magic v2.2.1 的 `src/air.js`（MIT，Copyright (c) 2026 Patch）中的 CELLS 段，
## 原样保留算法。用途：岩石、树干的色块与深色界线。
##
## 原文注释：The cells a surface is cut into (for cracks in bark, facets of rock):
## how far to the nearest wall, three numbers that are the cell's own, and where its middle is.
##
## `CELLS_GLSL` is included verbatim by the Godot shaders that need it; the GDScript
## mirror below lets CPU-side bakers (and the unit tests) evaluate the identical field.

const CELLS_GLSL := """
vec3 cHash3(vec3 p) { p = vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6))); return fract(sin(p) * 43758.5453); }
void cells3(vec3 p, out float edge, out vec3 id, out vec3 centre) {
  vec3 n = floor(p), f = fract(p), mg = vec3(0.0), mr = vec3(0.0); float md = 8.0;
  for (int k = -1; k <= 1; k++) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec3 g = vec3(float(i), float(j), float(k)), r = g + cHash3(n + g) - f; float d = dot(r, r);
    if (d < md) { md = d; mr = r; mg = g; }
  }
  md = 8.0;
  for (int k = -1; k <= 1; k++) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec3 g = mg + vec3(float(i), float(j), float(k)), r = g + cHash3(n + g) - f, dr = r - mr;
    if (dot(dr, dr) > 1e-5) md = min(md, dot(0.5 * (mr + r), normalize(dr)));
  }
  edge = md; id = cHash3(n + mg + 17.0); centre = mr;
}
"""


static func _fract(v: float) -> float:
	return v - floor(v)


static func _chash3(p: Vector3) -> Vector3:
	var x := _fract(sin(p.dot(Vector3(127.1, 311.7, 74.7))) * 43758.5453)
	var y := _fract(sin(p.dot(Vector3(269.5, 183.3, 246.1))) * 43758.5453)
	var z := _fract(sin(p.dot(Vector3(113.5, 271.9, 124.6))) * 43758.5453)
	return Vector3(x, y, z)


## CPU mirror of `cells3`. Returns `{"edge": float, "id": Vector3, "centre": Vector3}`.
static func cells3(p: Vector3) -> Dictionary:
	var n := Vector3(floor(p.x), floor(p.y), floor(p.z))
	var f := Vector3(_fract(p.x), _fract(p.y), _fract(p.z))
	var mg := Vector3.ZERO
	var mr := Vector3.ZERO
	var md := 8.0
	for k in range(-1, 2):
		for j in range(-1, 2):
			for i in range(-1, 2):
				var g := Vector3(float(i), float(j), float(k))
				var r: Vector3 = g + _chash3(n + g) - f
				var d := r.dot(r)
				if d < md:
					md = d
					mr = r
					mg = g
	md = 8.0
	for k in range(-1, 2):
		for j in range(-1, 2):
			for i in range(-1, 2):
				var g := mg + Vector3(float(i), float(j), float(k))
				var r: Vector3 = g + _chash3(n + g) - f
				var dr := r - mr
				if dr.length_squared() > 1e-5:
					md = minf(md, (0.5 * (mr + r)).dot(dr.normalized()))
	return {"edge": md, "id": _chash3(n + mg + Vector3.ONE * 17.0), "centre": mr}