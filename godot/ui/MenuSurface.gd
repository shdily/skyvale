extends SubViewportContainer
## Static collection screens share one GPU surface. Keep the world and live HUD
## in the main viewport. All controls retain their native GUI input and focus.
const SETTLE_SECONDS := 0.24 # Includes the longest entrance or hover tween.
const MAX_PIXELS := 1920.0 * 1080.0
var _surface := SubViewport.new()
var _remaining := 0.0
var _settling_frames := 0
var _panels: Array[Control] = []


func _ready() -> void:
	name = "MenuSurface"
	hide()
	set_process(false)
	set_process_input(false)
	var composite := CanvasItemMaterial.new()
	composite.blend_mode = CanvasItemMaterial.BLEND_MODE_PREMULT_ALPHA
	material = composite
	stretch = true
	_surface.disable_3d = true
	_surface.transparent_bg = true
	_surface.size = Vector2i(2, 2)
	add_child(_surface)
	_surface.render_target_update_mode = SubViewport.UPDATE_DISABLED
	get_viewport().size_changed.connect(_resize_surface)
	WorldState.state_changed.connect(_wake)


func register_menu(panel: Control) -> void:
	_panels.append(panel)
	_surface.add_child(panel)
	panel.visibility_changed.connect(_sync_visibility)
	# Includes sliders and scroll bars that may coast after the finger lifts.
	for control in panel.find_children("*", "Range", true, false):
		control.value_changed.connect(_wake.unbind(1))


func _sync_visibility() -> void:
	for panel in _panels:
		if panel.visible:
			show()
			_resize_surface()
			set_process_input(true)
			return
	hide()
	set_process_input(false)
	set_process(false)
	_surface.render_target_update_mode = SubViewport.UPDATE_DISABLED
	size = Vector2(2, 2)


func _resize_surface() -> void:
	if not visible:
		return
	var logical := get_viewport_rect().size
	if logical.x <= 1 or logical.y <= 1:
		return
	# Render at physical size on small screens, bound high-DPI texture memory.
	var pixels := Vector2(get_window().size)
	var ratio := minf(1.0, sqrt(MAX_PIXELS / maxf(1.0, pixels.x * pixels.y)))
	size = (pixels * ratio).round().max(Vector2(2, 2))
	scale = logical / size
	_surface.size_2d_override = Vector2i(logical.round())
	_surface.size_2d_override_stretch = true
	for panel in _panels:
		var inset := panel.get_node_or_null("SafeAreaRoot") as Control
		if inset:
			UiStyleBuilder.apply_safe_area(inset)
	_wake()


func _input(event: InputEvent) -> void:
	if not (event is InputEventJoypadMotion and absf(event.axis_value) < 0.2):
		_wake()


func _wake() -> void:
	if visible:
		_remaining = SETTLE_SECONDS
		_settling_frames = 3
		_surface.render_target_update_mode = SubViewport.UPDATE_ALWAYS
		set_process(true)


func _process(delta: float) -> void:
	_remaining -= delta
	_settling_frames -= 1
	if _remaining <= 0.0 and _settling_frames <= 0:
		_surface.render_target_update_mode = SubViewport.UPDATE_ONCE
		set_process(false)
