class_name PartnerMarkRig
extends RefCounted
## Ported from src/world/ui/PartnerMark.tsx (155 lines) — species-cut creature
## portraits (PartnerMark) and baked field medallions (PartyMedallion).
## Each of the 6 silhouette families (foundation/wisp/shell/bird/ray/sprout from
## companions.json "shape") gets its own cut so the party reads without text,
## tinted by the species accent with a warm paper keyline over any backdrop.

const INK := Color(32/255.0, 44/255.0, 73/255.0)
const CREAM_BELLY := Color(255/255.0, 246/255.0, 217/255.0)
const CHEEK := Color(255/255.0, 147/255.0, 115/255.0)
const EYE_DARK := Color(24/255.0, 36/255.0, 69/255.0)

## Silhouette outlines per shape family, normalized to the 64x62 PartnerMark grid.
const SILHOUETTES: Dictionary = {
	"foundation": [[13, 34], [4, 9], [24, 17], [31, 6], [39, 17], [60, 8], [51, 33], [38, 55], [23, 55], [5, 50]],
	"wisp": [[32, 4], [44, 16], [48, 32], [42, 48], [32, 56], [22, 48], [16, 32], [20, 16]],
	"shell": [[8, 40], [12, 24], [24, 14], [40, 14], [52, 24], [56, 40], [48, 52], [16, 52]],
	"bird": [[32, 10], [46, 16], [60, 10], [52, 26], [58, 34], [40, 38], [32, 52], [24, 38], [6, 34], [12, 26], [4, 10], [18, 16]],
	"ray": [[32, 8], [44, 16], [62, 12], [50, 28], [54, 44], [38, 38], [32, 54], [26, 38], [10, 44], [14, 28], [2, 12], [20, 16]],
	"sprout": [[32, 54], [30, 34], [18, 30], [8, 18], [22, 18], [30, 26], [32, 10], [34, 26], [42, 18], [56, 18], [46, 30], [34, 34]],
}

static func shape_family(comp_id: String) -> String:
	var sp: Dictionary = GameData.get_companion(comp_id)
	var shape := str(sp.get("shape", "wisp"))
	return shape if SILHOUETTES.has(shape) else "wisp"


## UI-PORT: headless-suite silhouette probe.
static func has_silhouette(family: String) -> bool:
	return SILHOUETTES.has(family)


static func element_of(comp_id: String) -> String:
	var meta: Dictionary = GameData.pet_battle_meta
	var moves: Dictionary = meta.get("species_moves", {}) as Dictionary
	var mv: Dictionary = moves.get(comp_id, {}) as Dictionary
	var elem := str(mv.get("element", "wind"))
	return elem if elem != "" else "wind"


static func crest_color(comp_id: String) -> Color:
	## Mirrors PartnerMark.tsx crest hue rules (sprout/moss green, cavern-spark aqua, default gold).
	if comp_id in ["seedbell", "moss"]:
		return Color.html("#ace452")
	if comp_id == "cavern-spark":
		return Color.html("#77fbea")
	return Color.html("#ffce68")


static func make_mark(comp_id: String, diameter: float = 48.0) -> Control:
	var m := _PartnerMarkControl.new()
	m.comp_id = comp_id
	m.shape = shape_family(comp_id)
	m.accent = UiStyleBuilder.get_species_color(comp_id)
	m.crest = crest_color(comp_id)
	m.bird = shape_family(comp_id) == "bird"
	m.custom_minimum_size = Vector2(diameter, diameter)
	m.mouse_filter = Control.MOUSE_FILTER_IGNORE
	return m


## PartyMedallion.tsx equivalent — the baked circular field badge with lead ring
## and slot numeral delegates to the shared UiStyleBuilder emblem atlas (1 DC).
static func make_party_medallion(comp_id: String, lead: bool, slot: String, diameter: float = 44.0) -> Control:
	return UiStyleBuilder.make_pet_emblem(
		comp_id, element_of(comp_id), diameter, lead, slot, false
	)


class _PartnerMarkControl:
	extends Control

	var comp_id: String = "foundation"
	var shape: String = "foundation"
	var accent: Color = Color(0.4, 0.81, 0.88, 1.0)
	var crest: Color = Color(1.0, 0.8, 0.41, 1.0)
	var bird: bool = false

	func _u() -> float:
		return minf(size.x, size.y) / 64.0

	func _p(raw: Array) -> PackedVector2Array:
		var u := _u()
		var out := PackedVector2Array()
		for pt in raw:
			var pp: Array = pt as Array
			out.append(Vector2(float(pp[0]), float(pp[1])) * u)
		return out

	func _fill_poly(raw: Array, col: Color) -> void:
		var pts := _p(raw)
		if pts.size() < 3:
			return
		var cols := PackedColorArray()
		cols.resize(pts.size())
		for i in range(pts.size()):
			cols[i] = col
		draw_polygon(pts, cols)

	func _draw() -> void:
		if size.x <= 3.0 or size.y <= 3.0:
			return
		var u := _u()
		var silhouette: Array = SILHOUETTES.get(shape, SILHOUETTES["wisp"]) as Array
		# Soft warm halo disc behind the cut (species-tinted, like the TSX gradient backdrop)
		draw_circle(Vector2(32.0, 33.0) * u, 30.0 * u, Color(accent.r, accent.g, accent.b, 0.16))
		# Body silhouette with a lightened top-coat pass + ink keyline
		var pts := _p(silhouette)
		var body_cols := PackedColorArray()
		body_cols.resize(pts.size())
		var coat := accent.lightened(0.12)
		for i in range(pts.size()):
			body_cols[i] = coat
		draw_polygon(pts, body_cols)
		var ink_pts := pts.duplicate()
		draw_polyline(ink_pts, INK, 2.6 * u, true)
		# Cream belly blob
		draw_circle(Vector2(32.0, 42.0) * u, 12.5 * u, CREAM_BELLY)
		draw_circle(Vector2(26.0, 39.0) * u, 8.0 * u, CREAM_BELLY)
		draw_circle(Vector2(38.0, 39.0) * u, 8.0 * u, CREAM_BELLY)
		# Species crest gem on the forehead
		_fill_poly([[32, 8], [37, 15], [32, 22], [27, 15]], crest)
		# Eyes with white specular dots + warm cheeks
		for ex in [22.0, 42.0]:
			draw_circle(Vector2(ex, 36.5) * u, 4.6 * u, EYE_DARK)
			draw_circle(Vector2(ex, 39.5) * u, 3.0 * u, INK)
			draw_circle(Vector2(ex - 1.3, 34.2) * u, 1.9 * u, Color(1, 1, 1, 0.96))
			draw_circle(Vector2(17.0 if ex < 32.0 else 47.0, 44.0) * u, 3.4 * u, Color(CHEEK.r, CHEEK.g, CHEEK.b, 0.75))
		# Beak for birds, smile for the rest
		if bird:
			_fill_poly([[27, 42], [32, 40], [37, 42], [32, 48]], Color.html("#ffbc37"))
		else:
			draw_arc(Vector2(32.0, 44.0) * u, 3.4 * u, 0.2, PI - 0.2, 14, Color.html("#461f49"), 2.0 * u, true)