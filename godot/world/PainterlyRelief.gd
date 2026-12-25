class_name PainterlyRelief
extends RefCounted
## 1:1 port of `src/world/render/painterly/relief.ts` (65 lines).
##
## Survey-relief plot: the plot and its apron share vertices, masonry is measured
## along the arc, and every diagnostic line (contours, graticule, sill, seam) is
## kept in the plot's original Cartesian coordinates.
##
## The Three.js version is a `shadowed(painterlyAir())` material patched with a
## per-radius key. Godot reuses `painterly_cut_stone.gdshader` in "astrolabe"
## mode and carries the relief contract through CUSTOM0, so the same contour and
## graticule survive without a bespoke shader permutation per radius.
##
## Source lines: varyings (ts:7), the reliefLine kernel (ts:17-19), the masonry
## block (ts:21-46), the contour + grid overlay (ts:51-59).

## Course height in metres (ts:24 `row = floor(h/.54)`).
const COURSE_HEIGHT := 0.54
## Blocks per full turn of the arc (ts:25 `unit = theta*60.`).
const BLOCKS_PER_TURN := 60
## Mortar joint half-width and the lit bevel offset beneath it (ts:35-36).
const JOINT_WIDTH := 0.019
const BEVEL_OFFSET := 0.043
const BEVEL_WIDTH := 0.021
## Plot edge treatments (ts:38-41): ledge, brass cap, sill, seam.
const LEDGE_THRESHOLD := 0.11
const CAP_OFFSET := 0.081
const CAP_WIDTH := 0.018
const SILL_HEIGHT := 0.36
const SILL_WIDTH := 0.055
const SEAM_OFFSET := 0.135
const SEAM_WIDTH := 0.022
## Contour band spacing on the elevation axis (ts:53-55).
const CONTOUR_SCALE := 0.95
const CONTOUR_WIDTH := 0.025
## Graticule cells per world metre (ts:56-58).
const GRID_SCALE := 0.36
const GRID_WIDTH := 1.3
## Emissive weights: contours dominate, the graticule is a faint underlay.
const CONTOUR_GAIN := 0.65
const GRID_GAIN := 0.16

## Stone pigment pair and the metal inlay, all inside the existing painterly
## 青金 / 琥珀 vocabulary.
const STONE_DARK := Color(0.185, 0.236, 0.295)
const STONE_WARM := Color(0.46, 0.44, 0.35)
const LEDGE_TONE := Color(0.121, 0.175, 0.208)
const METAL_DARK := Color(0.33, 0.154, 0.047)
const METAL_LIGHT := Color(0.88, 0.599, 0.22)

## Plot radii the survey relief is built for (metres).
const KNOWN_RADII: Array[float] = [6.0, 9.0, 12.0, 15.0, 18.0]


## Builds the survey-relief material. `radius` fixes the plot mask, `accent` the
## emissive diagnostic tint. Reuses the astrolabe cut-stone permutation so no
## extra shader compile is paid per plot.
static func create_relief_material(radius: float, accent: Color) -> ShaderMaterial:
	# Must request the dedicated relief permutation (surface_mode 7). Passing
	# "astrolabe" instead left relief_radius / relief_accent unread by the shader,
	# making the whole relief contract a silent no-op.
	var mat := PainterlyMaterialFactory.create_cut_stone_material(
		STONE_DARK.lerp(STONE_WARM, 0.34), "relief"
	)
	mat.set_shader_parameter("waterline", -9999.0)
	mat.set_shader_parameter("relief_radius", maxf(0.001, radius))
	mat.set_shader_parameter("relief_accent", accent)
	mat.set_shader_parameter("use_vertex_color", true)
	PainterlyAtmosphere.register_shared_material(mat)
	return mat


## Distance to the nearest mortar joint line in a brick-cell local frame
## (ts:27-29). `cells` is `fract(vec2(unit, h/COURSE_HEIGHT))` in [0,1).
static func joint_distance(cells: Vector2) -> float:
	var local := Vector2(
		minf(cells.x, 1.0 - cells.x) * 1.62,
		minf(cells.y, 1.0 - cells.y) * COURSE_HEIGHT
	)
	return minf(local.x, local.y)


## Anti-aliased diagnostic line (ts:17-19). `px` is the local footprint per pixel.
static func relief_line(d: float, w: float, px: float) -> float:
	var lo := maxf(0.0, w - 0.5 * px)
	var hi := w + 0.5 * px
	return (1.0 - _smoothstep(lo, hi, absf(d))) * minf(1.0, 2.0 * w / maxf(px, 1e-6))


## Plot mask (ts:51): 1 inside the survey plot, feathered across 12% of the radius.
static func plot_mask(plot_radius: float, xz_length: float) -> float:
	return 1.0 - _smoothstep(plot_radius * 0.92, plot_radius * 1.04, xz_length)


## Contour + graticule emissive term (ts:52-59) for an elevation and a world XZ.
static func diagnostic_gain(elevation: float, xz: Vector2) -> float:
	var band := absf(fmod(elevation * CONTOUR_SCALE + 0.5, 1.0) - 0.5)
	var contour := relief_line(band, CONTOUR_WIDTH, 0.001)
	var coord := xz * GRID_SCALE
	var grid_d := Vector2(
		absf(fmod(coord.x + 0.5, 1.0) - 0.5),
		absf(fmod(coord.y + 0.5, 1.0) - 0.5)
	) / Vector2(0.001, 0.001)
	var grid := 1.0 - _smoothstep(0.0, GRID_WIDTH, minf(grid_d.x, grid_d.y))
	return plot_mask(1.0, xz.length()) * (CONTOUR_GAIN * contour + GRID_GAIN * grid)


## Brick id for a point on the plot arc (ts:22-26). Used by CPU bakers to seed
## per-block pigment variation without a second noise pass.
static func brick_id(plot: Vector3) -> Vector2i:
	var theta := atan2(plot.z, plot.x + 0.00001) / TAU + 0.5
	var h := plot.y - 1.65
	var row := int(floor(h / COURSE_HEIGHT))
	var unit := theta * float(BLOCKS_PER_TURN) + 0.5 * float(row % 2)
	return Vector2i(int(fmod(floor(unit), float(BLOCKS_PER_TURN))), row)


static func _smoothstep(e0: float, e1: float, x: float) -> float:
	if e0 == e1:
		return 0.0 if x < e0 else 1.0
	return clampf((x - e0) / (e1 - e0), 0.0, 1.0)