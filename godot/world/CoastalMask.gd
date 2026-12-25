class_name CoastalMask
extends RefCounted
## Continuous coastal rock-exposure mask for the grass map and the rendered ground.
##
## Ported 1:1 from Three.js:
##   web/src/world/render/coastalMask.ts        (19 lines, `harborRockExposure`)
##   web/src/world/render/macroTerrain.ts:160-164 (`harborHeadland`)
##
## Semantics preserved from the source:
##   * A hard outer bounding box (`x > -133 || z > 138 || z < -236`) short-circuits
##     the whole mask to 0 — exactly as the TS guard does, so no rock is ever
##     scattered inland or out to sea.
##   * The north field (z < -48) is the max of three independent features:
##       - `north`   : the broad northern headland shelf,
##       - `stack`   : the elliptical sea stack around (-186, -82),
##       - `skerries`: the low offshore skerry band.
##   * The south field is the single western-shore rectangle.
##   * Every edge is a forward smoothstep (low -> high). There is NO inverted
##     smoothstep anywhere, so the mask never produces the previously-audited
##     "bright rim / dark core" reversal artifact.

## Outer bounding box copied verbatim from coastalMask.ts:3.
const MASK_MIN_X := -133.0
const MASK_MAX_Z := 138.0
const MASK_MIN_Z := -236.0
## Northern/southern field split (coastalMask.ts:10).
const FIELD_SPLIT_Z := -48.0

## Sea-stack ellipse centre and radii (coastalMask.ts:12).
const STACK_CENTER := Vector2(-186.0, -82.0)
const STACK_RADII := Vector2(24.0, 19.0)

## Smoothstep identical to the local helper in coastalMask.ts:4-9 (forward only).
## Prefixed with `_` on purpose: an unprefixed `smoothstep` member collides with
## the engine's global `smoothstep()` during static resolution, which silently
## rewrote every edge of this mask to 0.
static func smoothstep(v: float, low: float, high: float) -> float:
	return _ss(v, low, high)


static func _ss(v: float, low: float, high: float) -> float:
	if v <= low:
		return 0.0
	if v >= high:
		return 1.0
	var t: float = (v - low) / (high - low)
	return t * t * (3.0 - 2.0 * t)


## Rock exposure in [0, 1]. 1 = bare salt-worn rock, 0 = grassed ground.
static func rock_exposure(x: float, z: float) -> float:
	if x > MASK_MIN_X or z > MASK_MAX_Z or z < MASK_MIN_Z:
		return 0.0
	if z < FIELD_SPLIT_Z:
		var north: float = _ss(-x, 148.0, 182.0) * _ss(-z, 98.0, 119.0) * (1.0 - _ss(-z, 192.0, 236.0))
		var stack_r: float = sqrt(
			pow((x - STACK_CENTER.x) / STACK_RADII.x, 2.0)
			+ pow((z - STACK_CENTER.y) / STACK_RADII.y, 2.0)
		)
		var stack: float = 1.0 - _ss(stack_r, 0.84, 1.32)
		var skerries: float = _ss(-x, 191.0, 212.0) * (1.0 - _ss(-x, 280.0, 318.0)) \
			* _ss(-z, 52.0, 65.0) * (1.0 - _ss(-z, 115.0, 130.0))
		return maxf(north, maxf(stack, skerries))
	return _ss(-x, 133.0, 148.0) * (1.0 - _ss(-x, 232.0, 272.0)) \
		* _ss(z, 42.0, 54.0) * (1.0 - _ss(z, 108.0, 138.0))


## Salt-and-wind exposure on the headland beyond the western travel limit.
## 1:1 with macroTerrain.ts:160-164 (`harborHeadland`).
static func headland_exposure(x: float, z: float) -> float:
	if x >= -148.0 or x <= -272.0 or z <= 42.0 or z >= 138.0:
		return 0.0
	return _ss(-x, 148.0, 164.0) * (1.0 - _ss(-x, 232.0, 272.0)) \
		* _ss(z, 42.0, 62.0) * (1.0 - _ss(z, 108.0, 138.0))


## Combined shoreline dressing weight used by ground-material splatting:
## rock exposure dominates, headland exposure adds the wind-scoured crest.
static func shore_dressing(x: float, z: float) -> float:
	return clampf(maxf(rock_exposure(x, z), headland_exposure(x, z)), 0.0, 1.0)


## True when the point sits inside the mask's outer bounding box at all.
## Used to skip the (relatively cheap) smoothstep chain in tight scatter loops.
static func in_bounds(x: float, z: float) -> bool:
	return x <= MASK_MIN_X and z <= MASK_MAX_Z and z >= MASK_MIN_Z


## Coarse grid used by the terrain splat atlas: returns the mean exposure over a
## cell so the painterly ground shader can never show a hard mask seam.
static func cell_average(cx: float, cz: float, cell: float) -> float:
	if not in_bounds(cx + cell * 0.5, cz + cell * 0.5):
		return rock_exposure(cx, cz)
	var quarter: float = cell * 0.25
	var total: float = 0.0
	for ox in [-quarter, quarter]:
		for oz in [-quarter, quarter]:
			total += rock_exposure(cx + ox, cz + oz)
	return total * 0.25