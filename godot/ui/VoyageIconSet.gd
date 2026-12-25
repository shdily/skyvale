class_name VoyageIconSet
extends RefCounted
## Ported from src/world/ui/VoyageIcon.tsx (142 lines) — 31 two-colour cut-out
## voyage marks (timing/ruins/workshop/hoof/camera/cottage/letter/clear/moon/
## sunset/rain/snow/storm/sail/map/panels/bag/close/retry/exit/sprint/touch/
## jump/evade/call/flight/land/guard/assist/guide/swap).
## Icons that exist in the shared UiStyleBuilder SDF glyph atlas are mapped 1:1;
## the remaining silhouettes are drawn procedurally on the same 40-unit grid
## with a warm amber ink edge so they stay legible over bright water and stone.

const ICON_NAMES: Array[String] = [
	"timing", "ruins", "workshop", "hoof", "camera", "cottage", "letter", "clear",
	"moon", "sunset", "rain", "snow", "storm", "sail", "map", "panels", "bag",
	"close", "retry", "exit", "sprint", "touch", "jump", "evade", "call",
	"flight", "land", "guard", "assist", "guide", "swap",
]

## VoyageIcon name -> UiStyleBuilder GLYPH_ATLAS_LIST kind.
const GLYPH_MAP: Dictionary = {
	"camera": "camera",
	"map": "map",
	"bag": "bag",
	"close": "close",
	"jump": "jump",
	"sprint": "dash",
	"flight": "wing",
	"land": "chevron_down",
	"guard": "shelter",
	"assist": "resonance",
	"touch": "pulse",
	"call": "pet_skill",
}

static func make_icon(icon_name: String, sz: float = 22.0, col: Color = UiStyleBuilder.COL_AMBER_BRIGHT) -> Control:
	if GLYPH_MAP.has(icon_name):
		return UiStyleBuilder.make_glyph(str(GLYPH_MAP[icon_name]), sz, col)
	var g := _VoyageGlyphControl.new()
	g.icon_name = icon_name if ICON_NAMES.has(icon_name) else "clear"
	g.icon_color = col
	g.custom_minimum_size = Vector2(sz, sz)
	g.mouse_filter = Control.MOUSE_FILTER_IGNORE
	return g

static func has_icon(icon_name: String) -> bool:
	return ICON_NAMES.has(icon_name) or GLYPH_MAP.has(icon_name)


## UI-PORT: headless-suite accessors (constants are not reachable through
## class_name from the --script test harness).
static func icon_count() -> int:
	return ICON_NAMES.size()


static func all_names() -> Array:
	var out: Array = []
	for name in ICON_NAMES:
		out.append(str(name))
	return out


static func glyph_kind_for(icon_name: String) -> String:
	return str(GLYPH_MAP.get(icon_name, ""))


static func all_glyph_kinds() -> Array:
	var out: Array = []
	for key in GLYPH_MAP.keys():
		out.append(str(GLYPH_MAP[key]))
	return out


## Procedural 40x40-grid silhouettes for marks without an atlas glyph twin.
class _VoyageGlyphControl:
	extends Control

	var icon_name: String = "clear"
	var icon_color: Color = Color(1.0, 0.87, 0.62, 1.0)

	func set_icon_color(c: Color) -> void:
		icon_color = c
		queue_redraw()

	func _pts(raw: Array) -> PackedVector2Array:
		var u := size.x / 40.0
		var out := PackedVector2Array()
		for p in raw:
			var pp: Array = p as Array
			out.append(Vector2(float(pp[0]) * u, float(pp[1]) * u))
		return out

	func _fill(raw: Array, col: Color) -> void:
		var pts := _pts(raw)
		if pts.size() < 3:
			return
		var cols := PackedColorArray()
		cols.resize(pts.size())
		for i in range(pts.size()):
			cols[i] = col
		draw_polygon(pts, cols)

	func _line(a: Array, b: Array, w: float, col: Color) -> void:
		var u := size.x / 40.0
		draw_line(Vector2(a[0], a[1]) * u, Vector2(b[0], b[1]) * u, col, w * u, true)

	func _disc(c: Array, r: float, col: Color) -> void:
		var u := size.x / 40.0
		draw_circle(Vector2(c[0], c[1]) * u, r * u, col)

	func _ring(c: Array, r: float, w: float, col: Color) -> void:
		var u := size.x / 40.0
		draw_arc(Vector2(c[0], c[1]) * u, r * u, 0.0, TAU, 40, col, w * u, true)

	func _arc(c: Array, r: float, a0: float, a1: float, w: float, col: Color) -> void:
		var u := size.x / 40.0
		draw_arc(Vector2(c[0], c[1]) * u, r * u, a0, a1, 28, col, w * u, true)

	func _draw() -> void:
		if size.x <= 2.0 or size.y <= 2.0:
			return
		var col := icon_color
		var ink := Color(0.13, 0.06, 0.02, 0.9)
		match icon_name:
			"retry":
				_arc([20, 20], 13.0, -PI * 0.42, PI * 1.28, 4.2, col)
				_fill([[31, 6], [37, 13], [28, 14]], col)
				_disc([20, 20], 3.2, ink)
			"exit":
				_fill([[7, 6], [21, 3], [21, 37], [7, 34]], col)
				_fill([[24, 16], [31, 16], [31, 11], [38, 20], [31, 29], [31, 24], [24, 24]], ink.lightened(0.25))
				_disc([17, 20], 1.8, ink)
			"letter":
				_fill([[4, 9], [36, 9], [36, 31], [4, 31]], col)
				_line([6, 12], [20, 22], 2.2, ink)
				_line([34, 12], [20, 22], 2.2, ink)
				_disc([20, 21], 3.5, UiStyleBuilder.COL_AMBER_BRIGHT)
			"clear":
				for i in range(8):
					var ang := TAU * float(i) / 8.0
					var d := Vector2(cos(ang), sin(ang))
					_line([20 + d.x * 11.0, 20 + d.y * 11.0], [20 + d.x * 16.5, 20 + d.y * 16.5], 2.4, col)
				_disc([20, 20], 7.8, UiStyleBuilder.COL_AMBER_BRIGHT)
			"moon":
				_arc([20, 20], 11.5, PI * 0.18, PI * 1.52, 6.5, col)
				_disc([28, 12], 3.2, UiStyleBuilder.COL_AMBER_BRIGHT)
				_disc([33, 19], 1.8, UiStyleBuilder.COL_TEAL)
			"sunset":
				_arc([20, 26], 12.0, PI, TAU, 8.0, Color(1.0, 0.6, 0.45, 1.0))
				_line([4, 27], [36, 27], 2.2, col)
				_line([9, 32], [22, 32], 2.2, col)
				_line([26, 32], [32, 32], 2.2, col)
			"rain":
				_disc([15, 16], 7.0, col)
				_disc([24, 15], 8.0, col)
				_fill([[8, 20], [33, 20], [33, 24], [8, 24]], col)
				_line([13, 28], [10, 35], 2.2, UiStyleBuilder.COL_TEAL)
				_line([21, 28], [18, 36], 2.2, UiStyleBuilder.COL_TEAL)
				_line([29, 28], [26, 35], 2.2, UiStyleBuilder.COL_TEAL)
			"snow":
				_line([20, 3], [20, 37], 2.6, col)
				_line([5, 11], [35, 29], 2.6, col)
				_line([5, 29], [35, 11], 2.6, col)
				_fill([[20, 14], [26, 20], [20, 26], [14, 20]], UiStyleBuilder.COL_TEAL)
			"storm":
				_disc([15, 15], 7.0, col)
				_disc([24, 14], 8.0, col)
				_fill([[8, 19], [33, 19], [33, 23], [8, 23]], col)
				_fill([[21, 24], [29, 24], [24, 31], [28, 31], [17, 40], [21, 32], [16, 32]], UiStyleBuilder.COL_AMBER_BRIGHT)
			"sail":
				_fill([[19, 5], [19, 27], [7, 27]], col)
				_fill([[22, 8], [22, 27], [33, 27]], UiStyleBuilder.COL_AMBER_BRIGHT)
				_fill([[4, 30], [36, 30], [30, 36], [10, 36]], ink.lightened(0.3))
				_line([19, 4], [19, 30], 1.6, col)
			"timing":
				_ring([20, 18], 12.0, 3.0, col)
				_line([20, 18], [26, 10], 2.6, UiStyleBuilder.COL_AMBER_BRIGHT)
				_line([20, 18], [14, 22], 2.2, col)
				_fill([[8, 31], [32, 31], [32, 35], [8, 35]], col)
			"ruins":
				_fill([[3, 12], [20, 3], [37, 12], [37, 16], [3, 16]], col)
				_fill([[7, 19], [12, 19], [12, 31], [7, 31]], col)
				_fill([[17, 19], [22, 19], [22, 31], [17, 31]], col)
				_fill([[27, 19], [32, 19], [32, 31], [27, 31]], col)
				_fill([[4, 33], [36, 33], [36, 37], [4, 37]], col)
				_fill([[17, 8], [20, 5], [23, 8], [20, 11]], UiStyleBuilder.COL_AMBER_BRIGHT)
			"workshop":
				_fill([[6, 20], [26, 20], [28, 16], [35, 16], [30, 26], [22, 28], [20, 32], [26, 33], [26, 37], [10, 37], [10, 33], [16, 32], [13, 26]], col)
				_fill([[6, 11], [13, 4], [27, 9], [23, 16], [17, 13], [12, 19], [8, 16], [13, 10], [10, 9]], ink.lightened(0.35))
				_fill([[30, 3], [32, 7], [36, 9], [32, 11], [30, 15], [28, 11], [24, 9], [28, 7]], UiStyleBuilder.COL_AMBER_BRIGHT)
			"hoof":
				_arc([20, 20], 12.0, PI * 0.72, PI * 0.28, 6.4, col)
				_disc([10, 26], 2.0, ink)
				_disc([30, 26], 2.0, ink)
				_fill([[17, 4], [24, 3], [26, 9], [19, 10]], UiStyleBuilder.COL_AMBER_BRIGHT)
			"cottage":
				_fill([[8, 19], [20, 7], [32, 19], [32, 35], [8, 35]], col)
				_fill([[4, 19], [20, 4], [28, 11], [28, 16], [24, 12], [20, 9], [8, 21]], ink.lightened(0.3))
				_fill([[16, 35], [16, 26], [20, 23], [24, 26], [24, 35]], UiStyleBuilder.COL_AMBER_DARK)
			"panels":
				_fill([[5, 8], [28, 8], [34, 13], [34, 31], [28, 35], [4, 35], [4, 12]], col)
				_line([13, 10], [13, 33], 1.8, ink)
				_line([6, 16], [10, 16], 1.8, ink)
				_line([6, 21], [10, 21], 1.8, ink)
				_line([6, 26], [10, 26], 1.8, ink)
				_fill([[24, 12], [26, 18], [32, 20], [26, 22], [24, 28], [22, 22], [16, 20], [22, 18]], UiStyleBuilder.COL_AMBER_BRIGHT)
			"evade":
				_fill([[4, 30], [13, 10], [36, 5], [22, 19], [34, 16], [13, 35], [16, 25]], col)
				_fill([[4, 19], [9, 9], [18, 6], [11, 15]], ink.lightened(0.35))
			"guide":
				_fill([[20, 6], [36, 4], [36, 30], [20, 33]], col)
				_fill([[20, 6], [4, 4], [4, 30], [20, 33]], ink.lightened(0.4))
				_line([20, 6], [20, 33], 1.6, col)
				_line([8, 12], [15, 13], 1.6, UiStyleBuilder.COL_AMBER_BRIGHT)
				_line([8, 17], [15, 18], 1.6, UiStyleBuilder.COL_AMBER_BRIGHT)
				_fill([[28, 8], [30, 13], [35, 15], [30, 17], [28, 22], [26, 17], [21, 15], [26, 13]], UiStyleBuilder.COL_AMBER_BRIGHT)
			"swap":
				_fill([[19, 8], [30, 9], [27, 3], [38, 13], [25, 19], [27, 14], [17, 13], [10, 20], [6, 12]], col)
				_fill([[21, 32], [10, 31], [13, 37], [2, 27], [15, 21], [13, 26], [23, 27], [30, 20], [34, 28]], UiStyleBuilder.COL_AMBER_BRIGHT)
			_:
				_disc([20, 20], 12.0, col)