extends Control
## Single canvas item per action. The Button under it owns all input.
const Crest := preload("res://ui/BattleCrest.gd")
var tile := -1
var field_icon := ""
var caption := ""
var count := ""
var hp := -1.0
var active := false
var muted := false
var ready_glow := false

func _init() -> void:
	mouse_filter = MOUSE_FILTER_IGNORE
	set_anchors_and_offsets_preset(PRESET_FULL_RECT)

# Two text passes keep all names on the same font texture, even while
# each parent button scales independently under the player's finger.
func _ready() -> void:
	for depth in [1,2]:
		var layer := Control.new()
		layer.mouse_filter = MOUSE_FILTER_IGNORE
		layer.z_index = depth
		layer.draw.connect(_caption_pass.bind(layer,depth==1))
		add_child(layer)
		resized.connect(layer.queue_redraw)


func refresh() -> void:
	queue_redraw()
	for layer in get_children():
		layer.queue_redraw()


func _caption_pass(layer: Control, outline: bool) -> void:
	if caption.is_empty():
		return
	var font := UiStyleBuilder.make_cjk_font(700)
	var px := 18
	var w := font.get_string_size(caption,HORIZONTAL_ALIGNMENT_LEFT,-1,px).x
	if w>size.x-2:
		px = maxi(12,floori(px*(size.x-2)/w))
		w = font.get_string_size(caption,HORIZONTAL_ALIGNMENT_LEFT,-1,px).x
	var p := Vector2(roundf((size.x-w)*0.5),size.y-5)
	if outline:
		layer.draw_string_outline(font,p,caption,HORIZONTAL_ALIGNMENT_LEFT,-1,px,4,Crest.INK)
	else:
		var col := Crest.GOLD if active or ready_glow else (Color("dae1fb") if muted else Crest.PAPER)
		layer.draw_string(font,p,caption,HORIZONTAL_ALIGNMENT_LEFT,-1,px,col)


func _draw() -> void:
	var portrait := hp >= 0.0
	var mid := size.x*0.5
	var r := minf(mid-6.0,(size.y-29)*0.5)
	var origin := Vector2(mid,size.y-27-r)
	if active or ready_glow:
		var radius := r+4
		draw_texture_rect_region(Crest.TRIM,Rect2(origin-Vector2.ONE*radius,Vector2.ONE*radius*2),Rect2(419,156,68,68))
		if active:
			draw_texture_rect_region(Crest.TRIM,Rect2(origin.x-10,origin.y-r-17,20,11),Rect2(399,150,21,11))
	var rect := Rect2(origin-Vector2.ONE*r,Vector2.ONE*r*2)
	var tint := Color("9494aded") if muted else Color.WHITE
	if tile >= 0:
		Crest.stamp(self,tile,rect,tint)
	else:
		if not portrait:
			draw_texture_rect_region(Crest.TRIM,rect,Rect2(340,156,64,64))
			rect = rect.grow(-6)
		draw_texture_rect(FieldArt.icon(field_icon),rect.grow(r*0.31) if portrait else rect,false,tint)
	if portrait:
		if hp>0:
			var idx := clampi(ceili(hp*32)-1,0,31)
			@warning_ignore("integer_division")
			draw_texture_rect_region(Crest.TRIM,rect.grow(4),Rect2(idx%8*64,256+idx/8*64,64,64))
	if count != "":
		var pt := origin+Vector2(r*0.72,r*0.62)
		draw_texture_rect_region(Crest.TRIM,Rect2(pt-Vector2.ONE*16,Vector2.ONE*32),Rect2(298,168,32,32))
		Crest.lettering(self,count,pt+Vector2(0,5),15,Crest.PAPER,1,23)
