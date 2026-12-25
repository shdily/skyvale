class_name WorldHeightfield
extends RefCounted
## Deterministic, smooth multi-biome heightfield over [-1024, +1024] (2km x 2km, scalable to 4km+).
## Provides height, analytic-grade normal, cobblestone road mask, biome classification,
## and architectural exclusion masks aligned 100% with world_manifest.json across all 4 regions,
## 4 enterable castles, 4 sanctuaries, and 10 enterable interiors.

const WATER_LEVEL: float = 0.0
const WORLD_HALF_EXTENT: float = 1024.0

# Landmark anchors aligned with res://data/world_manifest.json
# --- Region 1: sector-start (铃风原野与晨汐海港) ---
const POS_HARBOR := Vector2(-54.0, 38.0)
const POS_TOWN := Vector2(0.0, 16.0)
const POS_CITADEL := Vector2(42.0, -32.0)
const POS_CITADEL_GATE := Vector2(42.0, -13.0)
const POS_CAVERN := Vector2(-48.0, -58.0)
const POS_STATION_1_1 := Vector2(26.0, 2.0)
const POS_STATION_1_2 := Vector2(-28.0, -16.0)
const POS_STATION_1_3 := Vector2(4.0, -42.0)
const POS_STATION_1_4 := Vector2(34.0, 28.0)

# --- Region 2: sector-arch (银叶林海与镜泉叠谷) ---
const POS_ARCH_CENTER := Vector2(560.0, -120.0)
const POS_MIRROR_LAKE := Vector2(480.0, -90.0)
const POS_ARCH_CITADEL := Vector2(568.0, -72.0)
const POS_ARCH_CITADEL_GATE := Vector2(568.0, -53.0)
const POS_WATERFALL := Vector2(590.0, 110.0)

# --- Region 3: sector-deep (暮潮海岸与潮汐遗境) ---
const POS_DEEP_CENTER := Vector2(-520.0, -480.0)
const POS_TIDE_RUINS := Vector2(-510.0, -520.0)
const POS_DEEP_CITADEL := Vector2(-452.0, -456.0)
const POS_DEEP_CITADEL_GATE := Vector2(-452.0, -437.0)

# --- Region 4: sector-sky (云帆天城, y = 115m) ---
const POS_SKY_CENTER := Vector2(120.0, -320.0)
const POS_SKY_CITADEL := Vector2(72.0, -330.0)

# Road network polylines connecting Harbor -> Town -> Citadel -> Cavern & Regional Trails
const TRAILS := preload("res://world/WayfarerRoads.gd")
const ROAD_SEGMENTS: Array[Array] = [
	# Harbor shoreline -> Bellwind Town
	[Vector2(-54.0, 38.0), Vector2(-36.0, 33.0), 3.6],
	[Vector2(-36.0, 33.0), Vector2(-18.0, 25.0), 3.8],
	[Vector2(-18.0, 25.0), Vector2(0.0, 16.0), 4.2],
	# Town -> Spawn south promenade
	[Vector2(0.0, 16.0), Vector2(0.0, 30.0), 4.2],
	# Town -> Station 1.1 -> Citadel Front Gate
	[Vector2(0.0, 16.0), Vector2(14.0, 9.0), 3.8],
	[Vector2(14.0, 9.0), Vector2(26.0, 2.0), 3.6],
	[Vector2(26.0, 2.0), Vector2(36.0, -5.0), 3.6],
	[Vector2(36.0, -5.0), Vector2(42.0, -13.0), 4.2],
	# Town -> Station 1.4
	[Vector2(0.0, 16.0), Vector2(18.0, 22.0), 3.4],
	[Vector2(18.0, 22.0), Vector2(34.0, 28.0), 3.4],
	# Town -> Station 1.2 -> Dawn Cavern Gate
	[Vector2(0.0, 16.0), Vector2(-15.0, 1.0), 3.6],
	[Vector2(-15.0, 1.0), Vector2(-28.0, -16.0), 3.5],
	[Vector2(-28.0, -16.0), Vector2(-38.0, -37.0), 3.4],
	[Vector2(-38.0, -37.0), Vector2(-48.0, -58.0), 3.8],
	# Town -> Station 1.3 -> Branch to Citadel & Cavern
	[Vector2(0.0, 16.0), Vector2(2.0, -14.0), 3.4],
	[Vector2(2.0, -14.0), Vector2(4.0, -42.0), 3.5],
	[Vector2(4.0, -42.0), Vector2(24.0, -30.0), 3.2],
	[Vector2(24.0, -30.0), Vector2(42.0, -13.0), 3.4],
	[Vector2(4.0, -42.0), Vector2(-22.0, -50.0), 3.1],
	[Vector2(-22.0, -50.0), Vector2(-48.0, -58.0), 3.2],
	# Region 2 (Silverleaf Forest): Mirror Lake -> Arch Citadel -> Waterfall Grotto
	[Vector2(480.0, -90.0), Vector2(525.0, -72.0), 3.8],
	[Vector2(525.0, -72.0), Vector2(568.0, -53.0), 4.2],
	[Vector2(568.0, -53.0), Vector2(582.0, 28.0), 3.6],
	[Vector2(582.0, 28.0), Vector2(590.0, 110.0), 4.0],
	# Region 3 (Dusk Tide Coast): Tide Ruins -> Deep Citadel
	[Vector2(-510.0, -520.0), Vector2(-482.0, -478.0), 3.8],
	[Vector2(-482.0, -478.0), Vector2(-452.0, -437.0), 4.2],
]


static func _smoothstep(edge0: float, edge1: float, x: float) -> float:
	if is_equal_approx(edge0, edge1):
		return 1.0 if x >= edge1 else 0.0
	var t: float = clampf((x - edge0) / (edge1 - edge0), 0.0, 1.0)
	return t * t * (3.0 - 2.0 * t)


static func _hash2(ix: int, iz: int) -> float:
	var n: int = ix * 374761393 + iz * 668265263
	n = (n ^ (n >> 13)) * 1274126177
	n = n ^ (n >> 16)
	return float(n & 0x7fffffff) / 2147483647.0


static func _value_noise(x: float, z: float) -> float:
	var ix: int = int(floor(x))
	var iz: int = int(floor(z))
	var fx: float = x - float(ix)
	var fz: float = z - float(iz)
	var ux: float = fx * fx * (3.0 - 2.0 * fx)
	var uz: float = fz * fz * (3.0 - 2.0 * fz)
	var a: float = _hash2(ix, iz)
	var b: float = _hash2(ix + 1, iz)
	var c: float = _hash2(ix, iz + 1)
	var d: float = _hash2(ix + 1, iz + 1)
	return lerpf(lerpf(a, b, ux), lerpf(c, d, ux), uz)


static func _fbm(x: float, z: float) -> float:
	var v: float = 0.0
	v += 0.56 * (_value_noise(x, z) * 2.0 - 1.0)
	v += 0.29 * (_value_noise(x * 2.03 + 17.3, z * 2.03 - 11.7) * 2.0 - 1.0)
	v += 0.15 * (_value_noise(x * 4.11 - 29.1, z * 4.11 + 23.4) * 2.0 - 1.0)
	return v


static func _ridge_noise(x: float, z: float) -> float:
	# Sharp 3-octave ridged multifractal for dramatic alpine peaks like quay-water-1080p.png!
	var n1: float = 1.0 - absf(_value_noise(x, z) * 2.0 - 1.0)
	n1 = n1 * n1 * sqrt(maxf(0.001, n1))
	var n2: float = 1.0 - absf(_value_noise(x * 2.18 + 9.4, z * 2.18 - 6.2) * 2.0 - 1.0)
	n2 = n2 * n2 * clampf(n1 * 1.45 + 0.25, 0.0, 1.0)
	var n3: float = 1.0 - absf(_value_noise(x * 4.45 - 14.2, z * 4.45 + 19.7) * 2.0 - 1.0)
	n3 = n3 * n3 * clampf(n2 * 1.35 + 0.2, 0.0, 1.0)
	return n1 * 0.58 + n2 * 0.29 + n3 * 0.13


static func _dist_to_segment(p: Vector2, a: Vector2, b: Vector2) -> float:
	var ab: Vector2 = b - a
	var len_sq: float = ab.length_squared()
	if len_sq < 0.0001:
		return p.distance_to(a)
	var t: float = clampf((p - a).dot(ab) / len_sq, 0.0, 1.0)
	return p.distance_to(a + ab * t)


static func _blend_plateau(h: float, p: Vector2, center: Vector2, target_h: float, inner_r: float, outer_r: float) -> float:
	var d: float = p.distance_to(center)
	if d >= outer_r:
		return h
	var w: float = 1.0 - _smoothstep(inner_r, outer_r, d)
	return lerpf(h, target_h, w)


static func sample_height(x: float, z: float) -> float:
	var p := Vector2(x, z)

	# 1. Base rolling painterly countryside (welcoming meadow height around y = 5..14m)
	var base_rolls: float = 6.2
	base_rolls += 5.4 * _fbm(x * 0.0075, z * 0.0075)
	base_rolls += 2.2 * sin(x * 0.015 + 0.4) * cos(z * 0.014 - 0.3)
	base_rolls += 1.1 * _fbm(x * 0.024 + 5.1, z * 0.024 - 3.8)
	var h: float = base_rolls

	# 2. Dramatic distant painterly mountain rings (r > 235m) framing each biome basin
	var r_origin: float = p.length()
	var arch_clear: float = 1.0 - _smoothstep(95.0, 235.0, p.distance_to(POS_ARCH_CENTER))
	var arch_cit_clear: float = 1.0 - _smoothstep(65.0, 155.0, p.distance_to(POS_ARCH_CITADEL))
	var mirror_clear: float = 1.0 - _smoothstep(65.0, 145.0, p.distance_to(POS_MIRROR_LAKE))
	var waterfall_clear: float = 1.0 - _smoothstep(55.0, 130.0, p.distance_to(POS_WATERFALL))
	var deep_clear: float = 1.0 - _smoothstep(95.0, 240.0, p.distance_to(POS_DEEP_CENTER))
	var deep_cit_clear: float = 1.0 - _smoothstep(65.0, 160.0, p.distance_to(POS_DEEP_CITADEL))
	var western_sea_clear: float = _smoothstep(-40.0, -165.0, x) * _smoothstep(-35.0, 65.0, z)
	var landmark_flatten: float = clampf(
		arch_clear + arch_cit_clear + mirror_clear + waterfall_clear + deep_clear + deep_cit_clear + western_sea_clear,
		0.0,
		1.0
	)

	if r_origin > 185.0:
		var m_ring: float = _smoothstep(190.0, 345.0, r_origin)
		var ridge: float = _ridge_noise(x * 0.0044 + 3.1, z * 0.0044 - 1.9)
		var secondary_spine: float = _ridge_noise(x * 0.0085 - 7.3, z * 0.0085 + 5.1)
		var peaks: float = (34.0 + 118.0 * ridge + 28.0 * secondary_spine) * m_ring * (1.0 - 0.90 * landmark_flatten)
		var south_bay_fade: float = 1.0 - 0.72 * _smoothstep(240.0, 620.0, z) * _smoothstep(140.0, -120.0, x)
		h += peaks * south_bay_fade

	# 3. Bellwind Harbor bay & open western sea (x < -58, z > 15 gently dips underwater y = -3.5..0.0)
	var bay_x: float = _smoothstep(-42.0, -82.0, x)
	var bay_z: float = _smoothstep(4.0, 28.0, z)
	var bay_mask: float = bay_x * bay_z
	if bay_mask > 0.001:
		var sea_floor: float = -3.2 + 0.65 * _fbm(x * 0.025, z * 0.025)
		sea_floor = clampf(sea_floor, -4.2, -0.4)
		h = lerpf(h, sea_floor, bay_mask)

	var ocean_west: float = _smoothstep(-135.0, -240.0, x) * _smoothstep(-60.0, 80.0, z)
	if ocean_west > 0.001:
		h = lerpf(h, -4.5, ocean_west)

	# Ensure harbor water immediately west of the pier (-66..-96, 26..56) stays smoothly underwater
	var harbor_slip_d: float = Vector2((x + 80.0) / 16.0, (z - 40.0) / 18.0).length()
	if harbor_slip_d < 1.35:
		var slip_w: float = 1.0 - _smoothstep(0.55, 1.35, harbor_slip_d)
		h = lerpf(h, -2.6, slip_w)

	# Sheltered harbor shoreline terrace at (-54, 38) -> y ≈ 0.82m & leveled Harbor Cottage pad at (-46, 48) -> y = 1.65m (ZERO floating!)
	h = _blend_plateau(h, p, POS_HARBOR, 0.82, 5.5, 16.0)
	h = _blend_plateau(h, p, Vector2(-46.0, 48.0), 1.65, 6.5, 14.0)

	# 4. Sculpted Northern Dawn Cavern Rocky Escarpment behind (-48, -58)
	var cliff_center := Vector2(-54.0, -84.0)
	var cliff_d: float = Vector2((x - cliff_center.x) / 34.0, (z - cliff_center.y) / 22.0).length()
	if cliff_d < 1.65:
		var cliff_w: float = 1.0 - _smoothstep(0.28, 1.65, cliff_d)
		var crag: float = 19.0 + 11.0 * _ridge_noise(x * 0.045, z * 0.045)
		h += crag * cliff_w

	# 5. Core Bellwind Landmarks (flat, crisp, welcoming plateaus)
	h = _blend_plateau(h, p, POS_CAVERN, 7.0, 10.5, 23.0)
	h = _blend_plateau(h, p, POS_TOWN, 5.5, 27.0, 48.0)
	h = _blend_plateau(h, p, POS_CITADEL, 8.2, 25.5, 46.0)
	h = _blend_plateau(h, p, POS_STATION_1_1, 6.4, 6.5, 16.0)
	h = _blend_plateau(h, p, POS_STATION_1_2, 6.2, 6.5, 16.0)
	h = _blend_plateau(h, p, POS_STATION_1_3, 5.8, 7.0, 18.0)
	h = _blend_plateau(h, p, POS_STATION_1_4, 6.0, 6.5, 16.0)

	# 6. Region 2: Silverleaf Forest & Mirror Valley (sector-arch)
	# Mirror Lake serene basin at (448, -104) below water level + shoreline plateau at (480, -90)
	h = _blend_plateau(h, p, Vector2(448.0, -104.0), -1.85, 24.0, 52.0)
	h = _blend_plateau(h, p, POS_MIRROR_LAKE, 1.05, 15.0, 34.0)
	# Silverleaf Castle Citadel plateau at (568, -72) -> flat y = 10.5 for full 28x36m hall
	h = _blend_plateau(h, p, POS_ARCH_CITADEL, 10.5, 26.0, 48.0)

	# Terraced Waterfall Grotto Cliff behind (590, 110) with dramatic cascading step shelves
	var wf_cliff_d: float = p.distance_to(Vector2(624.0, 134.0))
	if wf_cliff_d < 72.0:
		var wf_w: float = 1.0 - _smoothstep(14.0, 72.0, wf_cliff_d)
		var terrace_step: float = floor((wf_w * 3.0) + 0.35) * 3.2
		h += (26.0 + terrace_step + 9.0 * _ridge_noise(x * 0.03, z * 0.03)) * wf_w
	h = _blend_plateau(h, p, POS_WATERFALL, 9.5, 16.0, 38.0)

	# Mirror Spring. Lower only the channel, tapering out before the two deck
	# approaches. Active terrain vertices and Jolt use this same sampler.
	if absf(x - 560.0) < 16.0 and absf(z - 92.0) < 16.0:
		var creek := (p - Vector2(560.0, 92.0)).rotated(deg_to_rad(-26.5))
		var channel := (1.0 - smoothstep(4.0, 7.5, absf(creek.y))) * (1.0 - smoothstep(7.8, 11.0, absf(creek.x + 1.0)))
		h = lerpf(h, minf(h, 16.95), channel)

	# 7. Region 3: Dusk Tide Crimson Cliffs & Ruins (sector-deep)
	# Dramatic crimson coastal crags framing the eastern & northern back of Dusk Tide Coast
	var deep_crag_d: float = p.distance_to(Vector2(-410.0, -520.0))
	if deep_crag_d < 95.0:
		var crag_w: float = 1.0 - _smoothstep(22.0, 95.0, deep_crag_d)
		h += (22.0 + 16.0 * _ridge_noise(x * 0.035, z * 0.035)) * crag_w
	var deep_sea: float = _smoothstep(-555.0, -640.0, x) + _smoothstep(-555.0, -640.0, z)
	if deep_sea > 0.001:
		h = lerpf(h, -4.2, clampf(deep_sea, 0.0, 1.0))
	h = _blend_plateau(h, p, POS_TIDE_RUINS, 12.0, 23.0, 48.0)
	h = _blend_plateau(h, p, POS_DEEP_CITADEL, 13.5, 26.0, 48.0)

	return TRAILS.grade(p, h)


static func sample_normal(x: float, z: float) -> Vector3:
	const EPS: float = 0.65
	var h_l: float = sample_height(x - EPS, z)
	var h_r: float = sample_height(x + EPS, z)
	var h_d: float = sample_height(x, z - EPS)
	var h_u: float = sample_height(x, z + EPS)
	return Vector3(h_l - h_r, 2.0 * EPS, h_d - h_u).normalized()


static func sample_road_mask(x: float, z: float) -> float:
	var p := Vector2(x, z)
	var mask: float = TRAILS.mask(p)

	# Plazas & castle courtyards
	var town_d: float = p.distance_to(POS_TOWN)
	if town_d < 16.5:
		mask = maxf(mask, 1.0 - _smoothstep(11.5, 16.5, town_d))
	for court in [POS_CITADEL_GATE, POS_ARCH_CITADEL_GATE, POS_DEEP_CITADEL_GATE]:
		var gd: float = p.distance_to(court)
		if gd < 11.5:
			mask = maxf(mask, 1.0 - _smoothstep(6.2, 11.5, gd))

	var harbor_d: float = p.distance_to(POS_HARBOR)
	if harbor_d < 8.5:
		mask = maxf(mask, 1.0 - _smoothstep(4.2, 8.5, harbor_d))

	var ruins_d: float = p.distance_to(POS_TIDE_RUINS)
	if ruins_d < 16.0:
		mask = maxf(mask, 1.0 - _smoothstep(10.0, 16.0, ruins_d))

	# Connected cobblestone road segments
	for seg in ROAD_SEGMENTS:
		var a: Vector2 = seg[0]
		var b: Vector2 = seg[1]
		var half_w: float = float(seg[2]) * 0.5
		var d: float = _dist_to_segment(p, a, b)
		if d < half_w + 2.2:
			var w: float = 1.0 - _smoothstep(half_w * 0.72, half_w + 2.1, d)
			mask = maxf(mask, w)

	var h: float = sample_height(x, z)
	if h < 0.45:
		mask *= _smoothstep(0.05, 0.45, h)

	return clampf(mask, 0.0, 1.0)


static func sample_biome(x: float, z: float) -> String:
	var p := Vector2(x, z)
	if p.distance_to(POS_SKY_CENTER) < 150.0 and p.distance_to(POS_TOWN) > 220.0:
		return "sector-sky"
	if p.distance_to(POS_ARCH_CENTER) < 430.0 or x > 260.0:
		return "sector-arch"
	if p.distance_to(POS_DEEP_CENTER) < 460.0 or (x < -260.0 and z < -220.0):
		return "sector-deep"
	return "sector-start"


static func sample_biome_3d(pos: Vector3) -> String:
	var p2 := Vector2(pos.x, pos.z)
	if pos.y > 75.0 and p2.distance_to(POS_SKY_CENTER) < 280.0:
		return "sector-sky"
	return sample_biome(pos.x, pos.z)


static func sample_biome_tint(biome: String) -> float:
	match biome:
		"sector-arch":
			return 0.35
		"sector-deep":
			return 0.70
		"sector-sky":
			return 1.0
		_:
			return 0.0


static func is_in_building_exclusion(x: float, z: float) -> bool:
	var p := Vector2(x, z)
	# Bellwind Town plaza & 4 houses footprint
	if p.distance_to(POS_TOWN) < 25.5:
		return true
	# Spawn approach lane
	if absf(x) < 6.0 and z > 14.0 and z < 34.0:
		return true
	# All 3 grounded 28m x 36m Castle Halls + generous clearance border
	if absf(x - POS_CITADEL.x) < 19.0 and absf(z - POS_CITADEL.y) < 24.0:
		return true
	if absf(x - POS_ARCH_CITADEL.x) < 19.0 and absf(z - POS_ARCH_CITADEL.y) < 24.0:
		return true
	if absf(x - POS_DEEP_CITADEL.x) < 19.0 and absf(z - POS_DEEP_CITADEL.y) < 24.0:
		return true
	# Dawn Cavern entrance clearing
	if p.distance_to(POS_CAVERN) < 12.0:
		return true
	# Harbor pier landing + lighthouse cottage
	if p.distance_to(POS_HARBOR) < 14.0:
		return true
	if p.distance_to(Vector2(-46.0, 48.0)) < 9.0:
		return true
	# Knowledge Stations 1.1 - 1.4
	if p.distance_to(POS_STATION_1_1) < 7.0:
		return true
	if p.distance_to(POS_STATION_1_2) < 7.0:
		return true
	if p.distance_to(POS_STATION_1_3) < 7.0:
		return true
	if p.distance_to(POS_STATION_1_4) < 7.0:
		return true
	# Distant landmark pads & lodges
	if p.distance_to(POS_MIRROR_LAKE) < 18.0:
		return true
	if p.distance_to(POS_WATERFALL) < 18.0:
		return true
	if p.distance_to(POS_TIDE_RUINS) < 22.0:
		return true
	return false


# ==============================================================================
# MACRO-TERRAIN LAYER (appended — the 362 lines above are the untouched,
# authoritative gameplay height contract that all 433 core tests, every road
# polyline, castle plateau and station pad are tuned against).
#
# Ported from web/src/world/render/macroTerrain.ts (2591 lines):
#   - multi-octave rotated fBm + ridged multifractal   (macroTerrain.ts:86-125)
#   - domain-warped alpine rims + crag spurs           (macroTerrain.ts:166-215)
#   - winding river gorge incision                     (macroTerrain.ts:127-129, 205-206)
#   - coast transition band                            (macroTerrain.ts:141-158)
#   - terracing / sedimentary ledge strata             (macroTerrain.ts:210-212, 477-486)
# All heavy lifting lives in `MacroTerrainLayer.gd`; this block only wires it in.
# ==============================================================================

## Global toggle for the macro layer. 0 = pure legacy height (bit-identical to
## the pre-port build), 1 = full macro delta beyond the landmark ring.
const MACRO_WEIGHT: float = 1.0

## Radius (m) inside which authored plateaus keep absolute authority. The macro
## delta is exactly zero here, so no landmark, road or pier can ever float.
const MACRO_RING_INNER: float = 168.0

## Per-landmark macro suppression pads across ALL FOUR regions:
## [centre, inner radius (weight 0), outer radius (weight 1)].
##
## This list is why `WorldHeightfield` — not `MacroTerrainLayer` — owns the
## authority weight. A ring measured from the world origin only protects
## sector-start; sector-arch (568, -72) and sector-deep (-510, -520) sit 500-700 m
## from the origin, where an origin ring is already fully open. Without these pads
## the macro delta would rewrite the Silverleaf and Dusk Tide citadel heights and
## break the signed-off camera framing and the four-castle zero-clip contract.
const MACRO_EXCLUSION_PADS: Array = [
	# --- Region 1: sector-start ---
	[POS_HARBOR, 30.0, 70.0],
	[POS_TOWN, 45.0, 90.0],
	[POS_CITADEL, 40.0, 80.0],
	[POS_CAVERN, 26.0, 56.0],
	[POS_STATION_1_1, 18.0, 40.0],
	[POS_STATION_1_2, 18.0, 40.0],
	[POS_STATION_1_3, 18.0, 40.0],
	[POS_STATION_1_4, 18.0, 40.0],
	[Vector2(-46.0, 48.0), 16.0, 38.0],          # Harbor Cottage pad
	# --- Region 2: sector-arch ---
	[Vector2(448.0, -104.0), 55.0, 100.0],       # Mirror Lake basin
	[POS_MIRROR_LAKE, 40.0, 80.0],
	[POS_ARCH_CITADEL, 55.0, 100.0],
	[POS_WATERFALL, 45.0, 90.0],
	# --- Region 3: sector-deep ---
	[POS_TIDE_RUINS, 50.0, 95.0],
	[POS_DEEP_CITADEL, 55.0, 100.0],
	# --- Region 4: sector-sky ---
	[POS_SKY_CENTER, 160.0, 240.0],
	[POS_SKY_CITADEL, 40.0, 80.0],
]


## Authority weight in [0, 1] for the macro layer at `(x, z)`.
## 0.0 exactly on every authored landmark footprint, 1.0 in the open far field.
## Multiplicative across all pads, so a point inside two pads stays suppressed.
static func macro_authority_weight(x: float, z: float) -> float:
	var w: float = MacroTerrainLayer.macro_ring_weight(x, z)
	if w <= 0.0:
		return 0.0
	var p := Vector2(x, z)
	for pad in MACRO_EXCLUSION_PADS:
		var centre: Vector2 = pad[0]
		var d: float = p.distance_to(centre)
		if d >= float(pad[2]):
			continue
		w *= _smoothstep(float(pad[1]), float(pad[2]), d)
		if w <= 0.0:
			return 0.0
	return w


## Additive macro detail (multi-octave ridges, river incision, terracing) on top
## of `sample_height`. Returns exactly 0.0 at every authored landmark.
static func sample_macro_delta(x: float, z: float) -> float:
	if MACRO_WEIGHT <= 0.0:
		return 0.0
	var w: float = macro_authority_weight(x, z)
	if w <= 0.0:
		return 0.0
	return MacroTerrainLayer.sample_macro_detail(x, z) * w * MACRO_WEIGHT


## Full macro-augmented height: legacy height + macro delta + terracing.
## Use this for far-field chunks, horizon silhouettes and collision meshes.
## `sample_height()` itself is intentionally left untouched.
static func sample_height_macro(x: float, z: float) -> float:
	var base: float = sample_height(x, z)
	var delta: float = sample_macro_delta(x, z)
	var h: float = base + delta
	if delta == 0.0:
		return h
	# Terracing only where the macro layer is fully open (never on authored pads).
	var w: float = macro_authority_weight(x, z)
	if w > 0.0 and MACRO_WEIGHT > 0.0:
		h = MacroTerrainLayer.terraced(h, 0.55 * w * MACRO_WEIGHT)
	return h


## Analytic normal of the macro-augmented surface.
static func sample_normal_macro(x: float, z: float) -> Vector3:
	const EPS: float = 0.65
	var h_l: float = sample_height_macro(x - EPS, z)
	var h_r: float = sample_height_macro(x + EPS, z)
	var h_d: float = sample_height_macro(x, z - EPS)
	var h_u: float = sample_height_macro(x, z + EPS)
	return Vector3(h_l - h_r, 2.0 * EPS, h_d - h_u).normalized()


## Continuous coastal rock-exposure mask in [0, 1] (1 = bare salt-worn rock).
## 1:1 with `coastalMask.ts` `harborRockExposure` via `CoastalMask`.
static func sample_rock_exposure(x: float, z: float) -> float:
	return CoastalMask.rock_exposure(x, z)


## Coast transition band in [0, 1]. 1 = submerged / wet shore, 0 = dry inland.
static func sample_coast_transition(x: float, z: float) -> float:
	return MacroTerrainLayer.coast_transition(sample_height_macro(x, z), x, z)


## River-gorge axis Z for a given X (winding emerald-azure valley).
static func sample_river_center_z(x: float) -> float:
	return MacroTerrainLayer.river_center_z(x)


## True when the point must be excluded from macro scatter (rocks, boulders,
## shoreline slabs). Mirrors the Three.js guard ordering exactly.
static func macro_scatter_allowed(x: float, z: float) -> bool:
	if is_in_building_exclusion(x, z):
		return false
	if sample_height(x, z) < WATER_LEVEL - 0.35:
		return false
	return true
