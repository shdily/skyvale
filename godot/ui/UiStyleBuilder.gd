class_name UiStyleBuilder
extends RefCounted
## Sky enamel, pale gold and sea glass. Preserve existing API names for callers.
const WINDOW_ART := preload("res://ui/sky_frame.svg")
const COL_AMBER_GLASS_LIGHT := Color("162942b8")
const COL_AMBER_GLASS := Color("142741d9")
const COL_AMBER_MODAL := Color("182d49ef")
const COL_AMBER_INLAY := Color("3255756e")
const COL_AMBER_SUNKEN := Color("0c1d37b5")
const COL_AMBER_HEADER := Color("39658b66")
const COL_AMBER_BACKDROP := Color("07142c85")

# --- Interactive Button 5-State Surfaces ---
const COL_AMBER_KEY := Color("345774db")
const COL_AMBER_KEY_HOVER := Color("376f8df5")
const COL_AMBER_KEY_PRESSED := Color("153456f9")
const COL_AMBER_KEY_ACTIVE := Color("ffde95")
const COL_AMBER_KEY_DISABLED := Color("213854a2")

# --- Rim, Highlight, Text & Functional Accents ---
const COL_AMBER := Color("fcd582")
const COL_AMBER_BRIGHT := Color("ffe8ad")
const COL_AMBER_TOP_GLOW := Color("fff3cc")
const COL_AMBER_DARK := Color("815637")
const COL_AMBER_BORDER := Color("9dd9f250")
const COL_AMBER_BORDER_STRONG := Color("9de0edac")
const COL_AMBER_DIVIDER := Color("a8e2ed4a")
const COL_AMBER_SHADOW := Color("07162850")

const COL_CREAM := Color("fffbf2")
const COL_SUBTEXT := Color("c4deeb")
const COL_INK_DARK := Color("172845")
const COL_MUTED := Color("a1bdcf")

const COL_TEAL := Color(0.58, 0.94, 0.86, 1.0)                  # #94f0db cyber-aqua accent
const COL_EMERALD := Color(0.50, 0.92, 0.66, 1.0)               # Positive / pass / heal
const COL_CORAL := Color(1.0, 0.54, 0.46, 1.0)                  # Warning / rival / coral
const COL_VIOLET := Color(0.84, 0.68, 0.98, 1.0)                # Boss phase / mystic accent

# --- Legacy constant aliases remapped to warm amber translucent surfaces (zero cold indigo leakage) ---
const COL_INDIGO_DEEP := COL_AMBER_MODAL
const COL_INDIGO_BG := COL_AMBER_GLASS
const COL_INDIGO_CARD := COL_AMBER_INLAY
const COL_INDIGO_GLASS := COL_AMBER_GLASS_LIGHT

static var _cached_font_regular: Font = null
static var _cached_font_bold: Font = null
static var _cached_theme: Theme = null
static var _glyph_atlas_tex: ImageTexture = null
static var _glyph_regions: Dictionary = {}
static var _pet_emblem_cache: Dictionary = {}
static var _joystick_atlas_tex: ImageTexture = null

const GLYPH_TILE_SZ := 64
const GLYPH_ATLAS_COLS := 5
const GLYPH_ATLAS_LIST := [
	"paw", "map", "bag", "roster", "star",
	"astrolabe", "knowledge", "camera", "save", "pulse",
	"signature", "shelter", "resonance", "chevron_down", "chevron_up",
	"close", "wing", "dash", "jump", "pet_skill",
]


static func make_cjk_font(weight: int = 500) -> Font:
	if weight >= 650:
		if _cached_font_bold != null:
			return _cached_font_bold
		var sf_bold := SystemFont.new()
		sf_bold.font_names = PackedStringArray([
			"Microsoft YaHei",
			"PingFang SC",
			"Noto Sans CJK SC",
			"SimHei",
		])
		sf_bold.font_weight = 700
		sf_bold.antialiasing = TextServer.FONT_ANTIALIASING_GRAY
		sf_bold.hinting = TextServer.HINTING_LIGHT
		sf_bold.subpixel_positioning = TextServer.SUBPIXEL_POSITIONING_AUTO
		_cached_font_bold = sf_bold
		return _cached_font_bold

	if _cached_font_regular != null:
		return _cached_font_regular
	var sf := SystemFont.new()
	sf.font_names = PackedStringArray([
		"Microsoft YaHei",
		"PingFang SC",
		"Noto Sans CJK SC",
		"SimHei",
	])
	sf.font_weight = 500
	sf.antialiasing = TextServer.FONT_ANTIALIASING_GRAY
	sf.hinting = TextServer.HINTING_LIGHT
	sf.subpixel_positioning = TextServer.SUBPIXEL_POSITIONING_AUTO
	_cached_font_regular = sf
	return _cached_font_regular


static func attach_button_feedback(btn: BaseButton, hover_scale: float = 1.035, press_scale: float = 0.95) -> void:
	## Attaches smooth GPU-composited scale feedback (hover lift + pressed scale(0.95)) to any Button.
	## Calling again safely updates hover/press scale factors without duplicate signal connections.
	if btn == null:
		return
	btn.set_meta("_sky_hover_scale", hover_scale)
	btn.set_meta("_sky_press_scale", press_scale)
	if btn.has_meta("_sky_btn_fx"):
		return
	btn.set_meta("_sky_btn_fx", true)
	btn.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	var sync_pivot := func() -> void:
		btn.pivot_offset = btn.size * 0.5
	btn.resized.connect(sync_pivot)
	btn.call_deferred("set_pivot_offset", btn.custom_minimum_size * 0.5)

	var animate_scale := func(target: Vector2, dur: float) -> void:
		if not is_instance_valid(btn) or not btn.is_inside_tree():
			return
		btn.pivot_offset = btn.size * 0.5
		if btn.has_meta("_sky_tw"):
			var old_tw: Variant = btn.get_meta("_sky_tw")
			if old_tw is Tween and (old_tw as Tween).is_valid():
				(old_tw as Tween).kill()
		var tw := btn.create_tween()
		tw.set_trans(Tween.TRANS_CUBIC)
		tw.set_ease(Tween.EASE_OUT)
		tw.tween_property(btn, "scale", target, dur)
		btn.set_meta("_sky_tw", tw)

	btn.mouse_entered.connect(func() -> void:
		if not btn.disabled:
			var hs: float = float(btn.get_meta("_sky_hover_scale", 1.035))
			animate_scale.call(Vector2(hs, hs), 0.11)
	)
	btn.mouse_exited.connect(func() -> void:
		animate_scale.call(Vector2.ONE, 0.13)
	)
	btn.button_down.connect(func() -> void:
		if not btn.disabled:
			var ps: float = float(btn.get_meta("_sky_press_scale", 0.95))
			animate_scale.call(Vector2(ps, ps), 0.08)
	)
	btn.button_up.connect(func() -> void:
		if btn.disabled:
			animate_scale.call(Vector2.ONE, 0.10)
		elif btn.is_hovered():
			var hs: float = float(btn.get_meta("_sky_hover_scale", 1.035))
			animate_scale.call(Vector2(hs, hs), 0.11)
		else:
			animate_scale.call(Vector2.ONE, 0.12)
	)


static func make_panel_style(
	bg_color: Color = COL_AMBER_GLASS,
	border_color: Color = COL_AMBER_BORDER,
	radius: int = 16,
	border_width: int = 1,
	pad_h: int = 14,
	pad_v: int = 10
) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = bg_color
	sb.border_color = border_color
	var bw := maxi(0, border_width)
	sb.border_width_left = bw
	sb.border_width_right = bw
	sb.border_width_bottom = bw
	# Slightly crisper top rim simulates warm skylight reflection on floating amber glass
	sb.border_width_top = bw
	sb.border_blend = false
	sb.set_corner_radius_all(radius if radius>=17 else mini(8,radius))
	sb.corner_detail = 12
	sb.content_margin_left = float(pad_h)
	sb.content_margin_right = float(pad_h)
	sb.content_margin_top = float(pad_v)
	sb.content_margin_bottom = float(pad_v)
	sb.shadow_color = COL_AMBER_SHADOW
	sb.shadow_size = 4
	sb.shadow_offset = Vector2(0.0, 4.0)
	sb.anti_aliasing = true
	sb.anti_aliasing_size = 1.15
	return sb


static func make_amber_modal_style(
	_radius: int = 20, pad_h: int = 18, pad_v: int = 14, _accent_border: Color = COL_AMBER_BORDER_STRONG
) -> StyleBoxTexture:
	var sb := StyleBoxTexture.new()
	sb.texture = WINDOW_ART
	for side in [SIDE_LEFT,SIDE_RIGHT,SIDE_TOP,SIDE_BOTTOM]:
		sb.set_texture_margin(side,76.0)
		sb.set_expand_margin(side,5.0)
		sb.set_content_margin(side,float(pad_h if side == SIDE_LEFT or side == SIDE_RIGHT else pad_v))
	return sb


static func make_amber_inlay_style(
	radius: int = 14,
	pad_h: int = 12,
	pad_v: int = 10,
	border_color: Color = COL_AMBER_DIVIDER
) -> StyleBoxFlat:
	var sb := make_panel_style(COL_AMBER_INLAY, border_color, radius, 1, pad_h, pad_v)
	sb.shadow_color = Color("0d1d3636")
	sb.shadow_size = 0
	sb.shadow_offset = Vector2(0.0, 2.0)
	return sb


static func make_amber_sunken_style(
	radius: int = 14,
	pad_h: int = 10,
	pad_v: int = 10,
	border_color: Color = COL_AMBER_DIVIDER
) -> StyleBoxFlat:
	var sb := make_panel_style(COL_AMBER_SUNKEN, border_color, radius, 1, pad_h, pad_v)
	sb.shadow_size = 0
	sb.shadow_offset = Vector2.ZERO
	return sb


static func menu_padding() -> StyleBoxEmpty:
	var padding := StyleBoxEmpty.new()
	padding.content_margin_left = 15
	padding.content_margin_right = 15
	padding.content_margin_top = 12
	padding.content_margin_bottom = 12
	return padding


static func menu_icon(key: String, diameter := 46.0) -> TextureRect:
	var icon := TextureRect.new()
	icon.texture = FieldArt.icon(key)
	icon.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	icon.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	icon.custom_minimum_size = Vector2(diameter,diameter)
	icon.mouse_filter = Control.MOUSE_FILTER_IGNORE
	return icon


static func make_amber_header_style(_radius: int = 14, pad_h: int = 14, pad_v: int = 9) -> StyleBoxFlat:
	var sb := make_panel_style(COL_AMBER_HEADER, COL_AMBER_DIVIDER, 0, 1, pad_h, pad_v)
	sb.set_border_width_all(0)
	sb.border_width_left = 4
	sb.border_color = COL_TEAL
	sb.corner_radius_top_right = 18
	sb.corner_radius_bottom_left = 8
	sb.shadow_size = 0
	return sb


static func make_amber_backdrop() -> ColorRect:
	var dim := ColorRect.new()
	dim.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	dim.color = COL_AMBER_BACKDROP
	return dim


static func make_amber_divider(margin_v: int = 2) -> MarginContainer:
	var wrap := MarginContainer.new()
	wrap.add_theme_constant_override("margin_top", margin_v)
	wrap.add_theme_constant_override("margin_bottom", margin_v)
	var line := ColorRect.new()
	line.custom_minimum_size = Vector2(0.0, 1.0)
	line.color = COL_AMBER_DIVIDER
	line.mouse_filter = Control.MOUSE_FILTER_IGNORE
	wrap.add_child(line)
	return wrap


static func make_button_style(
	bg_color: Color = COL_AMBER_KEY,
	border_color: Color = COL_AMBER_BORDER,
	radius: int = 14,
	border_width: int = 1,
	pad_h: int = 14,
	pad_v: int = 8
) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = bg_color
	sb.border_color = border_color
	var bw := maxi(0, border_width)
	sb.border_width_left = bw
	sb.border_width_right = bw
	sb.border_width_bottom = bw
	sb.border_width_top = bw
	sb.border_blend = false
	sb.set_corner_radius_all(radius if radius>=17 else mini(8,radius))
	sb.corner_detail = 12
	sb.content_margin_left = float(pad_h)
	sb.content_margin_right = float(pad_h)
	sb.content_margin_top = float(pad_v)
	sb.content_margin_bottom = float(pad_v)
	sb.shadow_color = Color("07132a4a")
	sb.shadow_size = 3
	sb.shadow_offset = Vector2(0.0, 2.0)
	sb.anti_aliasing = true
	sb.anti_aliasing_size = 1.15
	return sb


static func build_theme() -> Theme:
	if _cached_theme != null:
		return _cached_theme
	var theme := Theme.new()
	var font_reg := make_cjk_font(500)
	var font_bold := make_cjk_font(700)
	theme.default_font = font_reg
	theme.default_font_size = 14

	# Labels (crisp cream text + subtle warm espresso drop shadow)
	theme.set_font("font", "Label", font_reg)
	theme.set_color("font_color", "Label", COL_CREAM)
	theme.set_color("font_shadow_color", "Label", Color("0a1c3199"))
	theme.set_constant("shadow_offset_x", "Label", 0)
	theme.set_constant("shadow_offset_y", "Label", 1)

	# RichTextLabel
	theme.set_font("normal_font", "RichTextLabel", font_reg)
	theme.set_font("bold_font", "RichTextLabel", font_bold)
	theme.set_color("default_color", "RichTextLabel", COL_CREAM)

	# Panel & PanelContainer
	var panel_sb := make_panel_style(COL_AMBER_GLASS, COL_AMBER_BORDER, 16, 1, 14, 10)
	theme.set_stylebox("panel", "PanelContainer", panel_sb)
	theme.set_stylebox("panel", "Panel", panel_sb)

	# Default 5-state Buttons (Translucent warm amber glass)
	var btn_normal := make_button_style(COL_AMBER_KEY, COL_AMBER_BORDER, 12, 1, 12, 8)
	var btn_hover := make_button_style(COL_AMBER_KEY_HOVER, COL_AMBER_TOP_GLOW, 12, 2, 12, 8)
	btn_hover.shadow_color = Color(0.95, 0.68, 0.25, 0.30)
	btn_hover.shadow_size = 9
	var btn_pressed := make_button_style(COL_AMBER_KEY_PRESSED, COL_AMBER_BRIGHT, 12, 2, 12, 8)
	btn_pressed.shadow_size = 2
	btn_pressed.shadow_offset = Vector2(0.0, 1.0)
	var btn_disabled := make_button_style(COL_AMBER_KEY_DISABLED, Color(0.82, 0.68, 0.50, 0.24), 12, 1, 12, 8)
	btn_disabled.shadow_size = 0
	var btn_focus := StyleBoxEmpty.new()

	theme.set_font("font", "Button", font_bold)
	theme.set_font_size("font_size", "Button", 14)
	theme.set_color("font_color", "Button", COL_CREAM)
	theme.set_color("font_hover_color", "Button", COL_AMBER_BRIGHT)
	theme.set_color("font_pressed_color", "Button", COL_CREAM)
	theme.set_color("font_disabled_color", "Button", Color(0.82, 0.72, 0.60, 0.52))
	theme.set_stylebox("normal", "Button", btn_normal)
	theme.set_stylebox("hover", "Button", btn_hover)
	theme.set_stylebox("pressed", "Button", btn_pressed)
	theme.set_stylebox("disabled", "Button", btn_disabled)
	theme.set_stylebox("focus", "Button", btn_focus)

	# CheckButton / CheckBox
	theme.set_font("font", "CheckBox", font_reg)
	theme.set_color("font_color", "CheckBox", COL_CREAM)
	theme.set_color("font_hover_color", "CheckBox", COL_AMBER_BRIGHT)
	theme.set_color("font_pressed_color", "CheckBox", COL_AMBER_BRIGHT)

	# HSlider (warm chestnut track + glowing honey-gold fill)
	var slider_bg := StyleBoxFlat.new()
	slider_bg.bg_color = Color("142641")
	slider_bg.border_color = Color(1.0, 0.80, 0.50, 0.38)
	slider_bg.set_border_width_all(1)
	slider_bg.set_corner_radius_all(6)
	slider_bg.content_margin_top = 4.0
	slider_bg.content_margin_bottom = 4.0

	var slider_grab_area := StyleBoxFlat.new()
	slider_grab_area.bg_color = COL_AMBER
	slider_grab_area.set_corner_radius_all(6)
	slider_grab_area.content_margin_top = 4.0
	slider_grab_area.content_margin_bottom = 4.0

	var slider_grab_hi := StyleBoxFlat.new()
	slider_grab_hi.bg_color = COL_AMBER_BRIGHT
	slider_grab_hi.set_corner_radius_all(6)
	slider_grab_hi.content_margin_top = 4.0
	slider_grab_hi.content_margin_bottom = 4.0

	theme.set_stylebox("slider", "HSlider", slider_bg)
	theme.set_stylebox("grabber_area", "HSlider", slider_grab_area)
	theme.set_stylebox("grabber_area_highlight", "HSlider", slider_grab_hi)

	# ProgressBar
	var pb_bg := StyleBoxFlat.new()
	pb_bg.bg_color = COL_AMBER_SUNKEN
	pb_bg.border_color = Color(1.0, 0.80, 0.50, 0.42)
	pb_bg.set_border_width_all(1)
	pb_bg.set_corner_radius_all(999)

	var pb_fill := StyleBoxFlat.new()
	pb_fill.bg_color = COL_EMERALD
	pb_fill.set_corner_radius_all(999)

	theme.set_stylebox("background", "ProgressBar", pb_bg)
	theme.set_stylebox("fill", "ProgressBar", pb_fill)

	# ScrollBars (visible 7px sleek warm-gold thumb & subtle chestnut track — separate V/H margins)
	var v_track := StyleBoxFlat.new()
	v_track.bg_color = Color("0c203b80")
	v_track.set_corner_radius_all(4)
	v_track.content_margin_left = 3.5
	v_track.content_margin_right = 3.5

	var v_grab := StyleBoxFlat.new()
	v_grab.bg_color = Color(0.96, 0.76, 0.42, 0.68)
	v_grab.set_corner_radius_all(4)
	v_grab.content_margin_left = 3.5
	v_grab.content_margin_right = 3.5

	var v_grab_hi := StyleBoxFlat.new()
	v_grab_hi.bg_color = Color(1.0, 0.86, 0.56, 0.92)
	v_grab_hi.set_corner_radius_all(4)
	v_grab_hi.content_margin_left = 3.5
	v_grab_hi.content_margin_right = 3.5

	theme.set_stylebox("scroll", "VScrollBar", v_track)
	theme.set_stylebox("grabber", "VScrollBar", v_grab)
	theme.set_stylebox("grabber_highlight", "VScrollBar", v_grab_hi)
	theme.set_stylebox("grabber_pressed", "VScrollBar", v_grab_hi)

	var h_track := StyleBoxFlat.new()
	h_track.bg_color = Color("0c203b80")
	h_track.set_corner_radius_all(4)
	h_track.content_margin_top = 3.5
	h_track.content_margin_bottom = 3.5

	var h_grab := StyleBoxFlat.new()
	h_grab.bg_color = Color(0.96, 0.76, 0.42, 0.68)
	h_grab.set_corner_radius_all(4)
	h_grab.content_margin_top = 3.5
	h_grab.content_margin_bottom = 3.5

	var h_grab_hi := StyleBoxFlat.new()
	h_grab_hi.bg_color = Color(1.0, 0.86, 0.56, 0.92)
	h_grab_hi.set_corner_radius_all(4)
	h_grab_hi.content_margin_top = 3.5
	h_grab_hi.content_margin_bottom = 3.5

	theme.set_stylebox("scroll", "HScrollBar", h_track)
	theme.set_stylebox("grabber", "HScrollBar", h_grab)
	theme.set_stylebox("grabber_highlight", "HScrollBar", h_grab_hi)
	theme.set_stylebox("grabber_pressed", "HScrollBar", h_grab_hi)

	# Separators
	var sep_sb := StyleBoxFlat.new()
	sep_sb.bg_color = COL_AMBER_DIVIDER
	sep_sb.content_margin_top = 1.0
	sep_sb.content_margin_bottom = 1.0
	theme.set_stylebox("separator", "HSeparator", sep_sb)

	_cached_theme = theme
	return _cached_theme


static func apply_button_states(
	btn: Button,
	active: bool = false,
	accent: Color = COL_AMBER_BORDER,
	radius: int = 12,
	pad_h: int = 12,
	pad_v: int = 7
) -> void:
	var norm_bg := Color("ffe09a") if active else COL_AMBER_KEY
	var norm_bdr := Color(1.0, 0.94, 0.74, 0.98) if active else Color(accent.r, accent.g, accent.b, clampf(accent.a, 0.20, 0.52))
	var hov_bg := Color("fff2ca") if active else COL_AMBER_KEY_HOVER
	var prs_bg := Color("e4be72") if active else COL_AMBER_KEY_PRESSED
	var dis_bg := COL_AMBER_KEY_DISABLED

	var sb_norm := make_button_style(norm_bg, norm_bdr, radius, 2 if active else 1, pad_h, pad_v)
	if radius <= 16:
		sb_norm.corner_radius_bottom_left = radius
		sb_norm.corner_radius_top_right = radius
		sb_norm.corner_radius_bottom_right = 4
		sb_norm.corner_radius_top_left = 4
	var sb_hov := make_button_style(hov_bg, COL_AMBER_TOP_GLOW, radius, 2, pad_h, pad_v)
	sb_hov.shadow_color = Color(0.96, 0.70, 0.26, 0.32)
	sb_hov.shadow_size = 9
	var sb_prs := make_button_style(prs_bg, COL_AMBER_BRIGHT, radius, 2, pad_h, pad_v)
	sb_prs.shadow_size = 2
	sb_prs.shadow_offset = Vector2(0.0, 1.0)
	var sb_dis := make_button_style(dis_bg, Color(0.80, 0.66, 0.48, 0.24), radius, 1, pad_h, pad_v)
	sb_dis.shadow_size = 0

	btn.add_theme_stylebox_override("normal", sb_norm)
	btn.add_theme_stylebox_override("hover", sb_hov)
	btn.add_theme_stylebox_override("pressed", sb_prs)
	btn.add_theme_stylebox_override("disabled", sb_dis)
	btn.add_theme_stylebox_override("focus", StyleBoxEmpty.new())

	btn.add_theme_color_override("font_color", COL_INK_DARK if active else COL_CREAM)
	btn.add_theme_color_override("font_hover_color", COL_INK_DARK if active else COL_AMBER_BRIGHT)
	btn.add_theme_color_override("font_pressed_color", COL_INK_DARK if active else COL_CREAM)
	btn.add_theme_color_override("font_disabled_color", Color(0.82, 0.72, 0.60, 0.50))
	attach_button_feedback(btn, 1.03, 0.95)


static func make_amber_action_button(text: String, min_size: Vector2 = Vector2(120, 44)) -> Button:
	var btn := Button.new()
	btn.text = text
	btn.custom_minimum_size = min_size
	btn.focus_mode = Control.FOCUS_NONE
	btn.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND

	var normal := make_button_style(Color("ffdb8e"), Color(1.0, 0.93, 0.70, 0.98), 14, 2, 16, 8)
	var hover := make_button_style(Color("fff0b9"), Color(1.0, 0.96, 0.80, 1.0), 14, 2, 16, 8)
	hover.shadow_color = Color(0.98, 0.72, 0.26, 0.42)
	hover.shadow_size = 11
	var pressed := make_button_style(Color("e9bd70"), COL_AMBER_BRIGHT, 14, 2, 16, 8)
	pressed.shadow_size = 2
	pressed.shadow_offset = Vector2(0.0, 1.0)
	var disabled := make_button_style(Color("193456a0"), Color(0.72, 0.58, 0.42, 0.28), 14, 1, 16, 8)
	disabled.shadow_size = 0

	btn.add_theme_stylebox_override("normal", normal)
	btn.add_theme_stylebox_override("hover", hover)
	btn.add_theme_stylebox_override("pressed", pressed)
	btn.add_theme_stylebox_override("disabled", disabled)
	btn.add_theme_stylebox_override("focus", StyleBoxEmpty.new())
	btn.add_theme_font_override("font", make_cjk_font(700))
	btn.add_theme_font_size_override("font_size", 15)
	btn.add_theme_color_override("font_color", COL_INK_DARK)
	btn.add_theme_color_override("font_hover_color", COL_INK_DARK)
	btn.add_theme_color_override("font_pressed_color", COL_INK_DARK)
	btn.add_theme_color_override("font_disabled_color", Color(0.82, 0.74, 0.64, 0.52))
	attach_button_feedback(btn, 1.035, 0.95)
	return btn


static func make_amber_pill_button(
	text: String,
	min_size: Vector2 = Vector2(96, 38),
	accent: Color = COL_AMBER_BORDER,
	active: bool = false
) -> Button:
	var btn := Button.new()
	btn.text = text
	btn.custom_minimum_size = min_size
	btn.focus_mode = Control.FOCUS_NONE
	btn.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	btn.add_theme_font_override("font", make_cjk_font(700))
	btn.add_theme_font_size_override("font_size", 13)
	apply_button_states(btn, active, accent, 12, 12, 7)
	return btn


static func make_close_button(text: String = "✕ 关闭 (Esc)", min_size: Vector2 = Vector2(118, 36)) -> Button:
	var btn := make_amber_pill_button(text, min_size, Color(1.0, 0.80, 0.52, 0.72), false)
	btn.add_theme_font_size_override("font_size", 13)
	return btn


static func make_circle_close_button(diameter: float = 40.0) -> Button:
	## Skyvale gold-rimmed circular close button with smooth hover highlight & press scale.
	var btn := Button.new()
	btn.text = ""
	btn.custom_minimum_size = Vector2(diameter, diameter)
	btn.focus_mode = Control.FOCUS_NONE
	btn.tooltip_text = "关闭 (Esc)"
	var r := int(diameter * 0.5)
	var sb_norm := make_button_style(Color("264965"), Color(1.0, 0.82, 0.54, 0.78), r, 2, 0, 0)
	var sb_hov := make_button_style(Color("4583a0"), COL_AMBER_TOP_GLOW, r, 2, 0, 0)
	sb_hov.shadow_color = Color(0.98, 0.72, 0.28, 0.38)
	sb_hov.shadow_size = 10
	var sb_prs := make_button_style(Color("0f2441"), COL_AMBER_BRIGHT, r, 2, 0, 0)
	sb_prs.shadow_size = 2
	btn.add_theme_stylebox_override("normal", sb_norm)
	btn.add_theme_stylebox_override("hover", sb_hov)
	btn.add_theme_stylebox_override("pressed", sb_prs)
	btn.add_theme_stylebox_override("focus", StyleBoxEmpty.new())

	var glyph_sz: float = diameter * 0.44
	var glyph := make_glyph("close", glyph_sz, COL_AMBER_BRIGHT)
	glyph.set_anchors_and_offsets_preset(Control.PRESET_CENTER)
	glyph.offset_left = -glyph_sz * 0.5
	glyph.offset_top = -glyph_sz * 0.5
	glyph.offset_right = glyph_sz * 0.5
	glyph.offset_bottom = glyph_sz * 0.5
	glyph.pivot_offset = Vector2(glyph_sz * 0.5, glyph_sz * 0.5)
	btn.add_child(glyph)
	btn.mouse_entered.connect(func() -> void:
		if is_instance_valid(glyph) and glyph.is_inside_tree():
			glyph.pivot_offset = glyph.size * 0.5
			var rtw := glyph.create_tween().set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
			rtw.tween_property(glyph, "rotation", PI * 0.5, 0.18)
	)
	btn.mouse_exited.connect(func() -> void:
		if is_instance_valid(glyph) and glyph.is_inside_tree():
			glyph.pivot_offset = glyph.size * 0.5
			var rtw := glyph.create_tween().set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
			rtw.tween_property(glyph, "rotation", 0.0, 0.18)
	)
	attach_button_feedback(btn, 1.08, 0.92)
	return btn


static func make_indigo_button(text: String, min_size: Vector2 = Vector2(96, 40), accent: Color = COL_AMBER_BORDER) -> Button:
	return make_amber_pill_button(text, min_size, accent, false)


static func make_touch_circle_button(
	text: String,
	diameter: float = 72.0,
	accent: Color = COL_AMBER,
	filled_amber: bool = false
) -> Button:
	var btn := Button.new()
	btn.text = text
	btn.custom_minimum_size = Vector2(diameter, diameter)
	btn.focus_mode = Control.FOCUS_NONE
	btn.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND

	var r := int(diameter * 0.5)
	var bg_norm := Color(0.84, 0.55, 0.18, 0.92) if filled_amber else COL_AMBER_GLASS
	var bg_hov := Color(0.94, 0.66, 0.24, 0.96) if filled_amber else COL_AMBER_KEY_HOVER
	var bg_prs := Color(0.68, 0.40, 0.11, 0.96) if filled_amber else Color(0.56, 0.33, 0.14, 0.94)
	var bdr_norm := Color(1.0, 0.93, 0.72, 0.96) if filled_amber else Color(accent.r, accent.g, accent.b, 0.80)

	var normal := make_button_style(bg_norm, bdr_norm, r, 2, 4, 4)
	var hover := make_button_style(bg_hov, COL_AMBER_TOP_GLOW, r, 2, 4, 4)
	hover.shadow_color = Color(0.96, 0.70, 0.26, 0.36)
	hover.shadow_size = 10
	var pressed := make_button_style(bg_prs, COL_AMBER_BRIGHT, r, 2, 4, 4)
	pressed.shadow_size = 2

	btn.add_theme_stylebox_override("normal", normal)
	btn.add_theme_stylebox_override("hover", hover)
	btn.add_theme_stylebox_override("pressed", pressed)
	btn.add_theme_stylebox_override("focus", StyleBoxEmpty.new())
	btn.add_theme_font_override("font", make_cjk_font(700))
	btn.add_theme_font_size_override("font_size", 13)
	var fg := COL_INK_DARK if filled_amber else Color(1.0, 0.975, 0.90, 1.0)
	btn.add_theme_color_override("font_color", fg)
	btn.add_theme_color_override("font_hover_color", COL_INK_DARK if filled_amber else COL_AMBER_BRIGHT)
	btn.add_theme_color_override("font_pressed_color", fg)
	attach_button_feedback(btn, 1.05, 0.93)
	return btn


static func make_circle_icon_button(
	glyph_kind: String,
	caption: String = "",
	diameter: float = 48.0,
	accent: Color = COL_AMBER_BRIGHT,
	active: bool = false
) -> Button:
	## Skyvale circular floating amber glass button with crisp procedural vector glyph.
	var btn := Button.new()
	btn.text = ""
	btn.custom_minimum_size = Vector2(diameter, diameter)
	btn.focus_mode = Control.FOCUS_NONE
	btn.tooltip_text = caption
	var r := int(diameter * 0.5)
	apply_button_states(btn, active, accent, r, 0, 0)

	var vbox := VBoxContainer.new()
	vbox.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	vbox.alignment = BoxContainer.ALIGNMENT_CENTER
	vbox.add_theme_constant_override("separation", 1)
	vbox.mouse_filter = Control.MOUSE_FILTER_IGNORE
	btn.add_child(vbox)

	var g_sz := diameter * (0.44 if caption != "" else 0.52)
	var g_col := COL_INK_DARK if active else accent
	var g_wrap := CenterContainer.new()
	g_wrap.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var glyph := make_glyph(glyph_kind, g_sz, g_col)
	glyph.name = "IconGlyph"
	g_wrap.add_child(glyph)
	vbox.add_child(g_wrap)

	if caption != "":
		var lbl := make_title_label(caption, 9, COL_INK_DARK if active else COL_CREAM)
		lbl.name = "IconCaption"
		lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
		vbox.add_child(lbl)

	attach_button_feedback(btn, 1.07, 0.93)
	return btn


static func set_circle_icon_button_active(btn: Button, active: bool, accent: Color = COL_AMBER_BRIGHT) -> void:
	if btn == null:
		return
	var r := int(maxf(btn.custom_minimum_size.x, 40.0) * 0.5)
	apply_button_states(btn, active, accent, r, 0, 0)
	var glyph := btn.find_child("IconGlyph", true, false)
	if glyph != null and glyph.has_method("set_glyph_color"):
		glyph.call("set_glyph_color", COL_INK_DARK if active else accent)
	var cap := btn.find_child("IconCaption", true, false) as Label
	if cap != null:
		cap.add_theme_color_override("font_color", COL_INK_DARK if active else COL_CREAM)


static func make_glyph(kind: String, sz: float = 20.0, col: Color = COL_AMBER_BRIGHT) -> Control:
	var g := _SkyGlyphControl.new()
	g.glyph_kind = kind
	g.glyph_color = col
	g.custom_minimum_size = Vector2(sz, sz)
	g.mouse_filter = Control.MOUSE_FILTER_IGNORE
	return g


static func strip_inner_shadow(sb: StyleBoxFlat, detail: int = 6) -> StyleBoxFlat:
	## Removes redundant inner drop-shadow and border-blend on widgets already nested inside a shadowed HUD capsule
	## so Godot's 2D renderer batches CanvasItems with minimal Draw Calls and zero visual downgrade.
	if sb != null:
		sb.shadow_size = 0
		sb.shadow_offset = Vector2.ZERO
		sb.border_blend = false
		sb.corner_detail = detail
	return sb


static func make_pet_emblem(
	comp_id: String,
	elem_id: String = "wind",
	diameter: float = 40.0,
	is_lead: bool = false,
	slot_badge_text: String = "",
	show_elem_dot: bool = false
) -> Control:
	var e := _SkyPetEmblemControl.new()
	e.comp_id = comp_id
	e.elem_id = elem_id
	e.species_color = get_species_color(comp_id)
	e.elem_color = get_element_color(elem_id)
	e.is_lead = is_lead
	e.slot_badge_text = slot_badge_text
	e.show_elem_dot = show_elem_dot
	e.custom_minimum_size = Vector2(diameter, diameter)
	e.mouse_filter = Control.MOUSE_FILTER_IGNORE
	return e


static func make_badge(
	text: String,
	bg_color: Color = COL_AMBER_INLAY,
	text_color: Color = COL_CREAM,
	font_size: int = 12
) -> PanelContainer:
	var pc := PanelContainer.new()
	pc.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	var sb := StyleBoxFlat.new()
	sb.bg_color = bg_color
	sb.border_color = Color(text_color.r, text_color.g, text_color.b, 0.65)
	sb.set_border_width_all(1)
	sb.set_corner_radius_all(999)
	sb.corner_detail = 10
	sb.content_margin_left = 10.0
	sb.content_margin_right = 10.0
	sb.content_margin_top = 3.0
	sb.content_margin_bottom = 3.0
	sb.anti_aliasing = true
	pc.add_theme_stylebox_override("panel", sb)

	var lbl := Label.new()
	lbl.name = "BadgeLabel"
	lbl.text = text
	lbl.add_theme_font_override("font", make_cjk_font(700))
	lbl.add_theme_font_size_override("font_size", font_size)
	lbl.add_theme_color_override("font_color", text_color)
	pc.add_child(lbl)
	return pc


static func make_progress_bar(
	fill_color: Color = COL_EMERALD,
	bg_color: Color = COL_AMBER_SUNKEN,
	height: float = 14.0
) -> ProgressBar:
	var bar := ProgressBar.new()
	bar.show_percentage = false
	bar.custom_minimum_size = Vector2(0.0, height)
	var r := int(ceilf(height * 0.5))
	var bg := StyleBoxFlat.new()
	bg.bg_color = bg_color
	bg.border_color = Color(1.0, 0.82, 0.54, 0.44)
	bg.set_border_width_all(1)
	bg.set_corner_radius_all(r)
	bg.corner_detail = 8
	bg.anti_aliasing = true

	var fill := StyleBoxFlat.new()
	fill.bg_color = fill_color
	fill.border_color = Color(1.0, 0.96, 0.85, 0.45)
	fill.border_width_top = 1
	fill.set_corner_radius_all(r)
	fill.corner_detail = 8
	fill.anti_aliasing = true

	bar.add_theme_stylebox_override("background", bg)
	bar.add_theme_stylebox_override("fill", fill)
	return bar


static func make_title_label(text: String, font_size: int = 20, color: Color = COL_AMBER_BRIGHT) -> Label:
	var lbl := Label.new()
	lbl.text = text
	lbl.add_theme_font_override("font", make_cjk_font(700))
	lbl.add_theme_font_size_override("font_size", font_size)
	lbl.add_theme_color_override("font_color", color)
	return lbl


static func make_body_label(text: String, font_size: int = 14, color: Color = COL_CREAM) -> Label:
	var lbl := Label.new()
	lbl.text = text
	lbl.add_theme_font_override("font", make_cjk_font(500))
	lbl.add_theme_font_size_override("font_size", font_size)
	lbl.add_theme_color_override("font_color", color)
	return lbl


static func get_element_color(element_id: String) -> Color:
	match element_id:
		"wind":
			return Color.html("#78e6c6")
		"tide":
			return Color.html("#76ccff")
		"rock":
			return Color.html("#f4c46e")
		_:
			return COL_AMBER


static func get_element_name(element_id: String) -> String:
	match element_id:
		"wind":
			return "风系"
		"tide":
			return "潮系"
		"rock":
			return "岩系"
		_:
			return "均衡"


static func get_species_color(comp_id: String) -> Color:
	# Godot 4.8 实证：static func 内按名引用 autoload 单例会编译失败
	# （Identifier not found: GameData）——改经场景树根节点获取，缺节点时回退默认色。
	var sp: Dictionary = {}
	var main_loop := Engine.get_main_loop() as SceneTree
	if main_loop != null:
		var game_data := main_loop.root.get_node_or_null("GameData")
		if game_data != null:
			sp = game_data.call("get_companion", comp_id)
	var accent_hex: String = str(sp.get("accent", "#e6b86a"))
	return Color.html(accent_hex)


static func get_rank_stars(rank: int) -> String:
	var clamped := clampi(rank, 1, 3)
	var s := ""
	for i in range(clamped):
		s += "★"
	for i in range(3 - clamped):
		s += "☆"
	return s


# =========================================================================
# Analytical 1px Anti-Aliased SDF Rasterizer -> Single-DC ImageTexture Cache
# Cuts ~100 Vulkan 2D primitive-switch Draw Calls down to ~10 textured quads!
# =========================================================================
static func _blend_px(img: Image, x: int, y: int, col: Color, cov: float) -> void:
	if cov <= 0.002:
		return
	var a: float = clampf(col.a * cov, 0.0, 1.0)
	if a <= 0.002:
		return
	var dst: Color = img.get_pixel(x, y)
	var out_a: float = a + dst.a * (1.0 - a)
	if out_a <= 0.0001:
		return
	var inv: float = 1.0 / out_a
	var da: float = dst.a * (1.0 - a)
	img.set_pixel(x, y, Color(
		(col.r * a + dst.r * da) * inv,
		(col.g * a + dst.g * da) * inv,
		(col.b * a + dst.b * da) * inv,
		out_a
	))


static func _sdf_circle(img: Image, ox: int, oy: int, tw: int, th: int, cx: float, cy: float, rad: float, col: Color) -> void:
	var x0 := maxi(0, int(floor(cx - rad - 1.5)))
	var x1 := mini(tw - 1, int(ceil(cx + rad + 1.5)))
	var y0 := maxi(0, int(floor(cy - rad - 1.5)))
	var y1 := mini(th - 1, int(ceil(cy + rad + 1.5)))
	for y in range(y0, y1 + 1):
		var dy: float = float(y) + 0.5 - cy
		for x in range(x0, x1 + 1):
			var dx: float = float(x) + 0.5 - cx
			var d: float = sqrt(dx * dx + dy * dy) - rad
			if d < 0.75:
				_blend_px(img, ox + x, oy + y, col, clampf(0.75 - d, 0.0, 1.0))


static func _sdf_ring(img: Image, ox: int, oy: int, tw: int, th: int, cx: float, cy: float, rad: float, lw: float, col: Color) -> void:
	var hw: float = lw * 0.5
	var outer: float = rad + hw + 1.5
	var x0 := maxi(0, int(floor(cx - outer)))
	var x1 := mini(tw - 1, int(ceil(cx + outer)))
	var y0 := maxi(0, int(floor(cy - outer)))
	var y1 := mini(th - 1, int(ceil(cy + outer)))
	for y in range(y0, y1 + 1):
		var dy: float = float(y) + 0.5 - cy
		for x in range(x0, x1 + 1):
			var dx: float = float(x) + 0.5 - cx
			var d: float = absf(sqrt(dx * dx + dy * dy) - rad) - hw
			if d < 0.75:
				_blend_px(img, ox + x, oy + y, col, clampf(0.75 - d, 0.0, 1.0))


static func _sdf_arc(img: Image, ox: int, oy: int, tw: int, th: int, cx: float, cy: float, rad: float, a0: float, a1: float, lw: float, col: Color) -> void:
	var segs := maxi(10, int(ceil(absf(a1 - a0) * rad * 0.35)))
	var prev := Vector2(cx + cos(a0) * rad, cy + sin(a0) * rad)
	for i in range(1, segs + 1):
		var t: float = float(i) / float(segs)
		var ang: float = lerpf(a0, a1, t)
		var cur := Vector2(cx + cos(ang) * rad, cy + sin(ang) * rad)
		_sdf_segment(img, ox, oy, tw, th, prev, cur, lw, col)
		prev = cur


static func _sdf_segment(img: Image, ox: int, oy: int, tw: int, th: int, p0: Vector2, p1: Vector2, lw: float, col: Color) -> void:
	var hw: float = lw * 0.5
	var pad: float = hw + 1.5
	var x0 := maxi(0, int(floor(minf(p0.x, p1.x) - pad)))
	var x1 := mini(tw - 1, int(ceil(maxf(p0.x, p1.x) + pad)))
	var y0 := maxi(0, int(floor(minf(p0.y, p1.y) - pad)))
	var y1 := mini(th - 1, int(ceil(maxf(p0.y, p1.y) + pad)))
	var ba := p1 - p0
	var ba_len2: float = maxf(0.0001, ba.length_squared())
	for y in range(y0, y1 + 1):
		var py: float = float(y) + 0.5
		for x in range(x0, x1 + 1):
			var px: float = float(x) + 0.5
			var pa := Vector2(px - p0.x, py - p0.y)
			var h: float = clampf(pa.dot(ba) / ba_len2, 0.0, 1.0)
			var d: float = (pa - ba * h).length() - hw
			if d < 0.75:
				_blend_px(img, ox + x, oy + y, col, clampf(0.75 - d, 0.0, 1.0))


static func _sdf_polyline(img: Image, ox: int, oy: int, tw: int, th: int, pts: PackedVector2Array, lw: float, col: Color, closed: bool = false) -> void:
	if pts.size() < 2:
		return
	for i in range(pts.size() - 1):
		_sdf_segment(img, ox, oy, tw, th, pts[i], pts[i + 1], lw, col)
	if closed and pts.size() >= 3:
		_sdf_segment(img, ox, oy, tw, th, pts[pts.size() - 1], pts[0], lw, col)


static func _sdf_poly(img: Image, ox: int, oy: int, tw: int, th: int, pts: PackedVector2Array, col: Color) -> void:
	var n := pts.size()
	if n < 3:
		return
	var min_x: float = pts[0].x
	var max_x: float = pts[0].x
	var min_y: float = pts[0].y
	var max_y: float = pts[0].y
	for i in range(1, n):
		min_x = minf(min_x, pts[i].x)
		max_x = maxf(max_x, pts[i].x)
		min_y = minf(min_y, pts[i].y)
		max_y = maxf(max_y, pts[i].y)
	var x0 := maxi(0, int(floor(min_x - 1.5)))
	var x1 := mini(tw - 1, int(ceil(max_x + 1.5)))
	var y0 := maxi(0, int(floor(min_y - 1.5)))
	var y1 := mini(th - 1, int(ceil(max_y + 1.5)))
	for y in range(y0, y1 + 1):
		var py: float = float(y) + 0.5
		for x in range(x0, x1 + 1):
			var px: float = float(x) + 0.5
			var inside := false
			var min_d2: float = 1e9
			var j := n - 1
			for i in range(n):
				var pi := pts[i]
				var pj := pts[j]
				if ((pi.y > py) != (pj.y > py)) and (px < (pj.x - pi.x) * (py - pi.y) / (pj.y - pi.y + 1e-7) + pi.x):
					inside = not inside
				var e := pj - pi
				var w := Vector2(px - pi.x, py - pi.y)
				var el2: float = maxf(0.0001, e.length_squared())
				var h: float = clampf(w.dot(e) / el2, 0.0, 1.0)
				var d2: float = (w - e * h).length_squared()
				if d2 < min_d2:
					min_d2 = d2
				j = i
			var sd: float = (-sqrt(min_d2)) if inside else sqrt(min_d2)
			if sd < 0.75:
				_blend_px(img, ox + x, oy + y, col, clampf(0.75 - sd, 0.0, 1.0))


static func _sdf_rect_fill(img: Image, ox: int, oy: int, tw: int, th: int, r: Rect2, col: Color) -> void:
	var pts := PackedVector2Array([
		r.position,
		r.position + Vector2(r.size.x, 0.0),
		r.position + r.size,
		r.position + Vector2(0.0, r.size.y),
	])
	_sdf_poly(img, ox, oy, tw, th, pts, col)


static func _sdf_rect_stroke(img: Image, ox: int, oy: int, tw: int, th: int, r: Rect2, lw: float, col: Color) -> void:
	var pts := PackedVector2Array([
		r.position,
		r.position + Vector2(r.size.x, 0.0),
		r.position + r.size,
		r.position + Vector2(0.0, r.size.y),
	])
	_sdf_polyline(img, ox, oy, tw, th, pts, lw, col, true)


static func _sdf_slot_symbol(img: Image, ox: int, oy: int, tw: int, th: int, c: Vector2, sz: float, sym: String, col: Color) -> void:
	var lw := maxf(1.8, sz * 0.17)
	match sym:
		"★":
			var star := PackedVector2Array()
			for i in range(10):
				var ang: float = -PI * 0.5 + float(i) * PI * 0.2
				var rad: float = sz * (0.58 if i % 2 == 0 else 0.24)
				star.append(c + Vector2(cos(ang), sin(ang)) * rad)
			_sdf_poly(img, ox, oy, tw, th, star, col)
		"1":
			_sdf_segment(img, ox, oy, tw, th, c + Vector2(0.0, -sz * 0.42), c + Vector2(0.0, sz * 0.42), lw, col)
			_sdf_segment(img, ox, oy, tw, th, c + Vector2(-sz * 0.22, -sz * 0.22), c + Vector2(0.0, -sz * 0.42), lw, col)
		"2":
			_sdf_polyline(img, ox, oy, tw, th, PackedVector2Array([
				c + Vector2(-sz * 0.26, -sz * 0.30),
				c + Vector2(sz * 0.24, -sz * 0.38),
				c + Vector2(sz * 0.26, -sz * 0.04),
				c + Vector2(-sz * 0.28, sz * 0.40),
				c + Vector2(sz * 0.30, sz * 0.40),
			]), lw, col)
		"3":
			_sdf_polyline(img, ox, oy, tw, th, PackedVector2Array([
				c + Vector2(-sz * 0.26, -sz * 0.38),
				c + Vector2(sz * 0.26, -sz * 0.38),
				c + Vector2(0.0, -sz * 0.02),
				c + Vector2(sz * 0.28, sz * 0.14),
				c + Vector2(sz * 0.22, sz * 0.40),
				c + Vector2(-sz * 0.26, sz * 0.38),
			]), lw, col)
		"4":
			_sdf_polyline(img, ox, oy, tw, th, PackedVector2Array([
				c + Vector2(sz * 0.16, sz * 0.42),
				c + Vector2(sz * 0.16, -sz * 0.42),
				c + Vector2(-sz * 0.32, sz * 0.14),
				c + Vector2(sz * 0.34, sz * 0.14),
			]), lw, col)
		"5":
			_sdf_polyline(img, ox, oy, tw, th, PackedVector2Array([
				c + Vector2(sz * 0.26, -sz * 0.38),
				c + Vector2(-sz * 0.24, -sz * 0.38),
				c + Vector2(-sz * 0.24, -sz * 0.04),
				c + Vector2(sz * 0.24, 0.0),
				c + Vector2(sz * 0.26, sz * 0.38),
				c + Vector2(-sz * 0.26, sz * 0.38),
			]), lw, col)
		"6":
			_sdf_polyline(img, ox, oy, tw, th, PackedVector2Array([
				c + Vector2(sz * 0.24, -sz * 0.38),
				c + Vector2(-sz * 0.22, -sz * 0.32),
				c + Vector2(-sz * 0.28, sz * 0.36),
				c + Vector2(sz * 0.24, sz * 0.38),
				c + Vector2(sz * 0.26, sz * 0.04),
				c + Vector2(-sz * 0.24, sz * 0.04),
			]), lw, col)
		_:
			_sdf_circle(img, ox, oy, tw, th, c.x, c.y, sz * 0.28, col)


static func get_glyph_atlas() -> ImageTexture:
	if _glyph_atlas_tex != null:
		return _glyph_atlas_tex
	var cols: int = GLYPH_ATLAS_COLS
	var rows: int = int(ceil(float(GLYPH_ATLAS_LIST.size()) / float(cols)))
	var img := Image.create(cols * GLYPH_TILE_SZ, rows * GLYPH_TILE_SZ, false, Image.FORMAT_RGBA8)
	img.fill(Color(0.0, 0.0, 0.0, 0.0))

	var s: float = float(GLYPH_TILE_SZ)
	var c := Vector2(s * 0.5, s * 0.5)
	var r: float = s * 0.40
	var lw: float = s * 0.088
	var col := Color(1.0, 1.0, 1.0, 1.0)
	var fill_soft := Color(1.0, 1.0, 1.0, 0.28)
	var fill_mid := Color(1.0, 1.0, 1.0, 0.72)

	for idx in range(GLYPH_ATLAS_LIST.size()):
		var kind: String = str(GLYPH_ATLAS_LIST[idx])
		var ox: int = (idx % cols) * GLYPH_TILE_SZ
		var oy: int = (idx / cols) * GLYPH_TILE_SZ
		_glyph_regions[kind] = Rect2(float(ox), float(oy), s, s)
		match kind:
			"paw":
				_sdf_circle(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, c.x, c.y + r * 0.24, r * 0.42, col)
				_sdf_circle(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, c.x - r * 0.54, c.y - r * 0.14, r * 0.21, col)
				_sdf_circle(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, c.x - r * 0.20, c.y - r * 0.48, r * 0.22, col)
				_sdf_circle(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, c.x + r * 0.20, c.y - r * 0.48, r * 0.22, col)
				_sdf_circle(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, c.x + r * 0.54, c.y - r * 0.14, r * 0.21, col)
			"map":
				var pts := PackedVector2Array([
					c + Vector2(-r * 0.82, -r * 0.52), c + Vector2(-r * 0.26, -r * 0.72),
					c + Vector2(r * 0.28, -r * 0.46), c + Vector2(r * 0.82, -r * 0.68),
					c + Vector2(r * 0.82, r * 0.54), c + Vector2(r * 0.28, r * 0.72),
					c + Vector2(-r * 0.26, r * 0.48), c + Vector2(-r * 0.82, r * 0.68),
				])
				_sdf_poly(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, pts, fill_soft)
				_sdf_polyline(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, pts, lw, col, true)
				_sdf_segment(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, c + Vector2(-r * 0.26, -r * 0.72), c + Vector2(-r * 0.26, r * 0.48), lw * 0.85, col)
				_sdf_segment(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, c + Vector2(r * 0.28, -r * 0.46), c + Vector2(r * 0.28, r * 0.72), lw * 0.85, col)
				_sdf_circle(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, c.x + r * 0.02, c.y - r * 0.05, r * 0.18, col)
			"bag":
				var box := Rect2(c - Vector2(r * 0.76, r * 0.36), Vector2(r * 1.52, r * 1.12))
				_sdf_rect_fill(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, box, fill_soft)
				_sdf_rect_stroke(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, box, lw, col)
				_sdf_arc(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, c.x, c.y - r * 0.36, r * 0.42, PI, TAU, lw, col)
				_sdf_segment(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, c + Vector2(-r * 0.74, r * 0.04), c + Vector2(r * 0.74, r * 0.04), lw * 0.9, col)
				_sdf_circle(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, c.x, c.y + r * 0.08, r * 0.17, col)
			"roster", "star":
				var star := PackedVector2Array()
				for i in range(8):
					var ang: float = -PI * 0.5 + float(i) * PI * 0.25
					var rad: float = r * (0.95 if i % 2 == 0 else 0.36)
					star.append(c + Vector2(cos(ang), sin(ang)) * rad)
				_sdf_poly(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, star, col)
			"astrolabe":
				_sdf_ring(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, c.x, c.y, r * 0.82, lw, col)
				_sdf_ring(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, c.x, c.y, r * 0.42, lw * 0.8, fill_mid)
				_sdf_segment(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, c + Vector2(-r * 0.95, 0.0), c + Vector2(r * 0.95, 0.0), lw * 0.8, col)
				_sdf_segment(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, c + Vector2(0.0, -r * 0.95), c + Vector2(0.0, r * 0.95), lw * 0.8, col)
				_sdf_circle(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, c.x, c.y, r * 0.18, col)
			"knowledge":
				var left_p := PackedVector2Array([
					c + Vector2(0.0, -r * 0.56), c + Vector2(-r * 0.82, -r * 0.74),
					c + Vector2(-r * 0.82, r * 0.54), c + Vector2(0.0, r * 0.72),
				])
				var right_p := PackedVector2Array([
					c + Vector2(0.0, -r * 0.56), c + Vector2(r * 0.82, -r * 0.74),
					c + Vector2(r * 0.82, r * 0.54), c + Vector2(0.0, r * 0.72),
				])
				_sdf_poly(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, left_p, fill_soft)
				_sdf_poly(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, right_p, Color(1.0, 1.0, 1.0, 0.18))
				_sdf_polyline(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, left_p, lw, col, true)
				_sdf_polyline(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, right_p, lw, col, true)
			"camera":
				var body := Rect2(c - Vector2(r * 0.82, r * 0.46), Vector2(r * 1.64, r * 1.08))
				_sdf_rect_fill(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, body, fill_soft)
				_sdf_rect_stroke(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, body, lw, col)
				_sdf_rect_fill(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, Rect2(c + Vector2(-r * 0.34, -r * 0.72), Vector2(r * 0.68, r * 0.26)), col)
				_sdf_ring(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, c.x, c.y + r * 0.08, r * 0.34, lw, col)
				_sdf_circle(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, c.x, c.y + r * 0.08, r * 0.12, col)
			"save":
				var ribbon := PackedVector2Array([
					c + Vector2(-r * 0.58, -r * 0.76), c + Vector2(r * 0.58, -r * 0.76),
					c + Vector2(r * 0.58, r * 0.78), c + Vector2(0.0, r * 0.32),
					c + Vector2(-r * 0.58, r * 0.78),
				])
				_sdf_poly(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, ribbon, fill_soft)
				_sdf_polyline(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, ribbon, lw, col, true)
			"pulse":
				_sdf_ring(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, c.x, c.y, r * 0.78, lw * 0.85, fill_mid)
				_sdf_circle(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, c.x, c.y, r * 0.40, col)
			"signature":
				var blade := PackedVector2Array([
					c + Vector2(0.0, -r * 0.96), c + Vector2(r * 0.44, -r * 0.14),
					c + Vector2(r * 0.92, r * 0.18), c + Vector2(r * 0.20, r * 0.32),
					c + Vector2(0.0, r * 0.96), c + Vector2(-r * 0.24, r * 0.28),
					c + Vector2(-r * 0.92, r * 0.14), c + Vector2(-r * 0.42, -r * 0.16),
				])
				_sdf_poly(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, blade, col)
			"shelter":
				var shield := PackedVector2Array([
					c + Vector2(0.0, -r * 0.88), c + Vector2(r * 0.78, -r * 0.52),
					c + Vector2(r * 0.68, r * 0.24), c + Vector2(0.0, r * 0.90),
					c + Vector2(-r * 0.68, r * 0.24), c + Vector2(-r * 0.78, -r * 0.52),
				])
				_sdf_poly(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, shield, fill_soft)
				_sdf_polyline(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, shield, lw, col, true)
				_sdf_segment(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, c + Vector2(0.0, -r * 0.42), c + Vector2(0.0, r * 0.40), lw * 0.9, col)
				_sdf_segment(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, c + Vector2(-r * 0.36, -r * 0.04), c + Vector2(r * 0.36, -r * 0.04), lw * 0.9, col)
			"resonance":
				_sdf_ring(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, c.x, c.y, r * 0.84, lw * 0.9, fill_mid)
				var burst := PackedVector2Array()
				for i in range(12):
					var ang: float = -PI * 0.5 + float(i) * TAU / 12.0
					var rad: float = r * (0.76 if i % 2 == 0 else 0.32)
					burst.append(c + Vector2(cos(ang), sin(ang)) * rad)
				_sdf_poly(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, burst, col)
			"chevron_down":
				_sdf_polyline(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, PackedVector2Array([
					c + Vector2(-r * 0.68, -r * 0.26), c + Vector2(0.0, r * 0.44), c + Vector2(r * 0.68, -r * 0.26),
				]), lw * 1.15, col)
			"chevron_up":
				_sdf_polyline(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, PackedVector2Array([
					c + Vector2(-r * 0.68, r * 0.26), c + Vector2(0.0, -r * 0.44), c + Vector2(r * 0.68, r * 0.26),
				]), lw * 1.15, col)
			"close":
				var d := r * 0.64
				_sdf_segment(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, c + Vector2(-d, -d), c + Vector2(d, d), lw * 1.18, col)
				_sdf_segment(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, c + Vector2(d, -d), c + Vector2(-d, d), lw * 1.18, col)
			"wing":
				var wing_poly := PackedVector2Array([
					c + Vector2(-r * 0.82, r * 0.52), c + Vector2(-r * 0.42, -r * 0.42),
					c + Vector2(r * 0.86, -r * 0.76), c + Vector2(r * 0.58, -r * 0.08),
					c + Vector2(r * 0.76, r * 0.14), c + Vector2(r * 0.22, r * 0.34),
					c + Vector2(r * 0.34, r * 0.62), c + Vector2(-r * 0.32, r * 0.68),
				])
				_sdf_poly(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, wing_poly, fill_soft)
				_sdf_polyline(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, wing_poly, lw * 1.05, col, true)
				_sdf_segment(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, c + Vector2(-r * 0.54, r * 0.36), c + Vector2(r * 0.48, -r * 0.38), lw * 0.85, col)
			"dash":
				_sdf_polyline(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, PackedVector2Array([
					c + Vector2(-r * 0.86, -r * 0.36), c + Vector2(r * 0.26, -r * 0.36), c + Vector2(r * 0.02, -r * 0.64),
				]), lw * 1.1, col)
				_sdf_polyline(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, PackedVector2Array([
					c + Vector2(-r * 0.54, r * 0.04), c + Vector2(r * 0.82, r * 0.04), c + Vector2(r * 0.46, -r * 0.24),
				]), lw * 1.2, col)
				_sdf_segment(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, c + Vector2(-r * 0.76, r * 0.44), c + Vector2(r * 0.34, r * 0.44), lw, fill_mid)
			"jump":
				_sdf_arc(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, c.x, c.y + r * 0.42, r * 0.68, PI * 1.14, PI * 1.86, lw * 0.9, Color(1.0, 1.0, 1.0, 0.55))
				_sdf_segment(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, c + Vector2(0.0, r * 0.64), c + Vector2(0.0, -r * 0.68), lw * 1.2, col)
				_sdf_polyline(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, PackedVector2Array([
					c + Vector2(-r * 0.48, -r * 0.20), c + Vector2(0.0, -r * 0.74), c + Vector2(r * 0.48, -r * 0.20),
				]), lw * 1.2, col)
				_sdf_segment(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, c + Vector2(-r * 0.56, r * 0.74), c + Vector2(r * 0.56, r * 0.74), lw * 0.95, fill_mid)
			"pet_skill":
				var burst2 := PackedVector2Array()
				for i in range(8):
					var ang2: float = -PI * 0.5 + float(i) * PI * 0.25
					var rad2: float = r * (0.90 if i % 2 == 0 else 0.34)
					burst2.append(c + Vector2(cos(ang2), sin(ang2)) * rad2)
				_sdf_poly(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, burst2, fill_soft)
				_sdf_polyline(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, burst2, lw * 1.05, col, true)
				_sdf_circle(img, ox, oy, GLYPH_TILE_SZ, GLYPH_TILE_SZ, c.x, c.y, r * 0.22, col)

	_glyph_atlas_tex = ImageTexture.create_from_image(img)
	return _glyph_atlas_tex


static func get_glyph_region(kind: String) -> Rect2:
	get_glyph_atlas()
	if _glyph_regions.has(kind):
		return _glyph_regions[kind] as Rect2
	return _glyph_regions.get("star", Rect2(0, 0, GLYPH_TILE_SZ, GLYPH_TILE_SZ)) as Rect2


## UI-PORT: atlas membership probe so headless suites can validate icon maps
## without referencing the GLYPH_ATLAS_LIST constant through class_name.
static func has_glyph_kind(kind: String) -> bool:
	return GLYPH_ATLAS_LIST.has(kind)


static func get_pet_emblem_texture(
	comp_id: String,
	elem_id: String,
	species_color: Color,
	elem_color: Color,
	is_lead: bool,
	slot_badge_text: String,
	show_elem_dot: bool
) -> ImageTexture:
	var key := "%s|%s|%d|%s|%d" % [comp_id, elem_id, 1 if is_lead else 0, slot_badge_text, 1 if show_elem_dot else 0]
	if _pet_emblem_cache.has(key):
		return _pet_emblem_cache[key] as ImageTexture

	var sz := 96
	var img := Image.create(sz, sz, false, Image.FORMAT_RGBA8)
	img.fill(Color(0.0, 0.0, 0.0, 0.0))
	var s: float = float(sz)
	var c := Vector2(s * 0.5, s * 0.5)
	var rad: float = s * (0.43 if (show_elem_dot or slot_badge_text != "") else 0.46)

	var bg_col := Color(
		lerpf(0.24, species_color.r, 0.36),
		lerpf(0.15, species_color.g, 0.34),
		lerpf(0.09, species_color.b, 0.36),
		0.94
	)
	_sdf_circle(img, 0, 0, sz, sz, c.x, c.y, rad, bg_col)
	_sdf_circle(img, 0, 0, sz, sz, c.x, c.y - rad * 0.16, rad * 0.68, Color(species_color.r, species_color.g, species_color.b, 0.28))

	var coat := species_color.lightened(0.14)
	var deep := species_color.darkened(0.38)
	_sdf_poly(img, 0, 0, sz, sz, PackedVector2Array([
		c + Vector2(-rad * 0.56, -rad * 0.04),
		c + Vector2(-rad * 0.70, -rad * 0.66),
		c + Vector2(-rad * 0.14, -rad * 0.44),
	]), coat)
	_sdf_poly(img, 0, 0, sz, sz, PackedVector2Array([
		c + Vector2(rad * 0.56, -rad * 0.04),
		c + Vector2(rad * 0.70, -rad * 0.66),
		c + Vector2(rad * 0.14, -rad * 0.44),
	]), coat)

	_sdf_circle(img, 0, 0, sz, sz, c.x, c.y + rad * 0.08, rad * 0.54, coat)
	_sdf_circle(img, 0, 0, sz, sz, c.x, c.y + rad * 0.16, rad * 0.40, Color(1.0, 0.96, 0.87, 0.96))

	_sdf_poly(img, 0, 0, sz, sz, PackedVector2Array([
		c + Vector2(0.0, -rad * 0.62),
		c + Vector2(rad * 0.18, -rad * 0.28),
		c + Vector2(0.0, -rad * 0.08),
		c + Vector2(-rad * 0.18, -rad * 0.28),
	]), elem_color.lightened(0.16))

	var eye_y: float = c.y + rad * 0.13
	for sx: float in [-1.0, 1.0]:
		var ex: float = c.x + sx * rad * 0.21
		_sdf_circle(img, 0, 0, sz, sz, ex, eye_y, rad * 0.115, Color(0.11, 0.13, 0.24, 1.0))
		_sdf_circle(img, 0, 0, sz, sz, ex - rad * 0.03, eye_y - rad * 0.04, rad * 0.046, Color(1.0, 1.0, 1.0, 0.96))
		_sdf_circle(img, 0, 0, sz, sz, c.x + sx * rad * 0.31, eye_y + rad * 0.15, rad * 0.075, Color(1.0, 0.58, 0.48, 0.56))

	_sdf_arc(img, 0, 0, sz, sz, c.x, c.y + rad * 0.24, rad * 0.10, 0.18 * PI, 0.82 * PI, maxf(2.0, s * 0.034), deep)

	if is_lead:
		_sdf_ring(img, 0, 0, sz, sz, c.x, c.y, rad, maxf(3.6, s * 0.056), Color(1.0, 0.88, 0.52, 0.98))
		_sdf_ring(img, 0, 0, sz, sz, c.x, c.y, rad - maxf(3.2, s * 0.044), 1.6, Color(1.0, 0.97, 0.84, 0.74))
	else:
		_sdf_ring(img, 0, 0, sz, sz, c.x, c.y, rad, maxf(2.6, s * 0.042), Color(elem_color.r, elem_color.g, elem_color.b, 0.84))

	if show_elem_dot:
		var dot_pos := c + Vector2(rad * 0.72, -rad * 0.72)
		var dot_r: float = s * 0.108
		_sdf_circle(img, 0, 0, sz, sz, dot_pos.x, dot_pos.y, dot_r, elem_color)
		_sdf_ring(img, 0, 0, sz, sz, dot_pos.x, dot_pos.y, dot_r, 2.2, Color(0.16, 0.09, 0.045, 0.96))

	if slot_badge_text != "":
		var b_pos := c + Vector2(-rad * 0.68, rad * 0.68)
		var b_r: float = s * 0.175
		var b_bg := Color(1.0, 0.87, 0.62, 1.0) if is_lead else Color(0.22, 0.13, 0.08, 0.96)
		var b_rim := Color(1.0, 0.94, 0.76, 0.98) if is_lead else Color(1.0, 0.80, 0.50, 0.76)
		var b_fg := Color(0.20, 0.10, 0.035, 1.0) if is_lead else Color(1.0, 0.975, 0.925, 1.0)
		_sdf_circle(img, 0, 0, sz, sz, b_pos.x, b_pos.y, b_r, b_bg)
		_sdf_ring(img, 0, 0, sz, sz, b_pos.x, b_pos.y, b_r, 2.0, b_rim)
		_sdf_slot_symbol(img, 0, 0, sz, sz, b_pos, b_r * 1.15, slot_badge_text, b_fg)

	var tex := ImageTexture.create_from_image(img)
	_pet_emblem_cache[key] = tex
	return tex


static func get_joystick_atlas() -> ImageTexture:
	## Packs the entire warm amber virtual joystick base (0,0,160,160) and knob orb (160,0,64,64)
	## into ONE shared 224x160 ImageTexture so the joystick renders in 1 single Vulkan Draw Call!
	if _joystick_atlas_tex != null:
		return _joystick_atlas_tex
	var w := 224
	var h := 160
	var img := Image.create(w, h, false, Image.FORMAT_RGBA8)
	img.fill(Color(0.0, 0.0, 0.0, 0.0))

	# Base (160x160 centered at 80,80, radius 64)
	var c := Vector2(80.0, 80.0)
	var rad: float = 62.0
	_sdf_circle(img, 0, 0, 160, 160, c.x, c.y, rad + 6.0, Color(0.22, 0.13, 0.075, 0.48))
	_sdf_ring(img, 0, 0, 160, 160, c.x, c.y, rad + 4.5, 2.4, Color(1.0, 0.86, 0.60, 0.80))
	_sdf_ring(img, 0, 0, 160, 160, c.x, c.y, rad - 5.0, 1.5, Color(1.0, 0.80, 0.50, 0.30))
	for ang: float in [0.0, PI * 0.5, PI, PI * 1.5]:
		var dir := Vector2(cos(ang), sin(ang))
		var perp := Vector2(-dir.y, dir.x)
		_sdf_poly(img, 0, 0, 160, 160, PackedVector2Array([
			c + dir * (rad - 2.0),
			c + dir * (rad - 13.0) + perp * 4.8,
			c + dir * (rad - 13.0) - perp * 4.8,
		]), Color(1.0, 0.93, 0.76, 0.74))

	# Knob orb (64x64 at ox=160, oy=0, centered at 32,32, radius 26)
	var kc := Vector2(32.0, 32.0)
	_sdf_circle(img, 160, 0, 64, 64, kc.x, kc.y, 26.0, Color(0.88, 0.58, 0.20, 0.92))
	_sdf_ring(img, 160, 0, 64, 64, kc.x, kc.y, 26.0, 2.6, Color(1.0, 0.95, 0.78, 0.98))
	_sdf_circle(img, 160, 0, 64, 64, kc.x - 4.8, kc.y - 5.8, 9.0, Color(1.0, 0.97, 0.86, 0.58))

	_joystick_atlas_tex = ImageTexture.create_from_image(img)
	return _joystick_atlas_tex


## Single-quad atlas-backed vector glyph canvas (1 DC max, razor-sharp SDF AA, 320KB shared atlas)
class _SkyGlyphControl:
	extends Control

	var glyph_kind: String = "star"
	var glyph_color: Color = Color(1.0, 0.87, 0.62, 1.0)

	func set_glyph_color(c: Color) -> void:
		glyph_color = c
		queue_redraw()

	func set_glyph_kind(k: String) -> void:
		glyph_kind = k
		queue_redraw()

	func _draw() -> void:
		if size.x <= 1.0 or size.y <= 1.0:
			return
		var tex := UiStyleBuilder.get_glyph_atlas()
		var region := UiStyleBuilder.get_glyph_region(glyph_kind)
		draw_texture_rect_region(tex, Rect2(Vector2.ZERO, size), region, glyph_color)


## Single-quad baked Skyvale creature portrait medallion (literal 1.0 DC per pet!)
class _SkyPetEmblemControl:
	extends Control

	var comp_id: String = "foundation"
	var elem_id: String = "wind"
	var species_color: Color = Color(0.40, 0.81, 0.88, 1.0)
	var elem_color: Color = Color(0.47, 0.90, 0.78, 1.0)
	var is_lead: bool = false
	var slot_badge_text: String = ""
	var show_elem_dot: bool = false

	func _draw() -> void:
		if size.x <= 2.0 or size.y <= 2.0:
			return
		var tex := UiStyleBuilder.get_pet_emblem_texture(
			comp_id, elem_id, species_color, elem_color, is_lead, slot_badge_text, show_elem_dot
		)
		draw_texture_rect(tex, Rect2(Vector2.ZERO, size), false)


# =========================================================================
# UI-PORT · Mobile safe-area helpers (appended) — mirrors TouchControlsHud
# notch/punch-hole insets so every new amber panel respects landscape safe area.
# =========================================================================

## Pure inset math (testable headless): returns Vector4(left, top, right, bottom)
## in viewport pixels. Falls back to desktop defaults when not on a mobile OS
## or when the platform reports no safe-area rect.
static func compute_safe_insets(vp_size: Vector2, win_size: Vector2, safe_rect: Rect2, mobile: bool) -> Vector4:
	var inset_l := 16.0
	var inset_t := 12.0
	var inset_r := 16.0
	var inset_b := 12.0
	if mobile and win_size.x > 0.0 and win_size.y > 0.0 and safe_rect.size.x > 0.0 and safe_rect.size.y > 0.0:
		var sx := vp_size.x / win_size.x
		var sy := vp_size.y / win_size.y
		inset_l = clampf(float(safe_rect.position.x) * sx + 8.0, 16.0, 72.0)
		inset_t = clampf(float(safe_rect.position.y) * sy + 8.0, 12.0, 48.0)
		var right_px := win_size.x - float(safe_rect.position.x + safe_rect.size.x)
		var bottom_px := win_size.y - float(safe_rect.position.y + safe_rect.size.y)
		inset_r = clampf(right_px * sx + 8.0, 16.0, 72.0)
		inset_b = clampf(bottom_px * sy + 8.0, 12.0, 48.0)
	return Vector4(inset_l, inset_t, inset_r, inset_b)


static func is_mobile_platform() -> bool:
	return OS.has_feature("android") or OS.has_feature("ios")


## Apply current DisplayServer safe area to a full-rect Control (offsets only).
static func apply_safe_area(control: Control) -> void:
	if control == null:
		return
	var vp_size := control.get_viewport_rect().size
	if vp_size.x <= 1.0 or vp_size.y <= 1.0:
		return
	var win_size := Vector2(DisplayServer.window_get_size())
	var safe := DisplayServer.get_display_safe_area()
	var insets := compute_safe_insets(vp_size, win_size, safe, is_mobile_platform())
	control.offset_left = insets.x
	control.offset_top = insets.y
	control.offset_right = -insets.z
	control.offset_bottom = -insets.w


## Convenience: build a full-rect SafeAreaRoot container already wired for insets.
static func make_safe_area_root(node_name: String = "SafeAreaRoot") -> Control:
	var root := Control.new()
	root.name = node_name
	root.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.ready.connect(apply_safe_area.bind(root), CONNECT_ONE_SHOT)
	return root
