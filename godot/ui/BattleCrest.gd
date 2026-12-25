extends Control
## Battle presentation is redrawn only on a beat or a layout change.
const TRIM := preload("res://ui/battle_trim.svg")
const MARKS := preload("res://ui/battle_marks.svg")
const INK := Color("111e36")
const PAPER := Color("fff9e9")
const GOLD := Color("ffe19b")
const SEA := Color("7effd4")
const CORAL := Color("ff937b")
const STATUS := preload("res://ui/BattleActionVfx.gd").STATUS_LABELS
var pet: Dictionary
var foe: Dictionary
var intent: Dictionary
var turn := 1
var advantage := ""
var factor := 1.0
var foe_id := ""

func _init() -> void:
	mouse_filter = MOUSE_FILTER_IGNORE
	set_anchors_and_offsets_preset(PRESET_FULL_RECT)

static func stamp(canvas: Control, tile: int, rect: Rect2, tint := Color.WHITE) -> void:
	@warning_ignore("integer_division")
	var source := Rect2((tile % 4) * 128, (tile / 4) * 128, 128, 128)
	canvas.draw_texture_rect_region(MARKS, rect, source, tint)

static func lettering(canvas: Control, txt: String, pos: Vector2, px: int, col: Color, align := 0, limit := 0.0) -> void:
	var font := UiStyleBuilder.make_cjk_font(700)
	var w := font.get_string_size(txt,HORIZONTAL_ALIGNMENT_LEFT,-1,px).x
	if limit > 0 and w > limit:
		px = maxi(12, floori(px*limit/w))
		w = font.get_string_size(txt,HORIZONTAL_ALIGNMENT_LEFT,-1,px).x
	pos.x -= roundf(w * align * 0.5)
	canvas.draw_string_outline(font,pos,txt,HORIZONTAL_ALIGNMENT_LEFT,-1,px,4,Color("101c34ed"))
	canvas.draw_string(font,pos,txt,HORIZONTAL_ALIGNMENT_LEFT,-1,px,col)

func _bar(width: float, actor: Dictionary, enemy: bool) -> void:
	var hp := maxi(0,int(actor.get("hp",0)))
	var cap := maxi(1,int(actor.get("max",1)))
	var ratio := clampf(float(hp)/cap,0,1)
	var row := 2 if ratio <= 0.25 else (1 if enemy else 0)
	var x := 99 if enemy else 84
	draw_set_transform(Vector2(size.x if enemy else 0.0,0.0),0.0,Vector2(-1 if enemy else 1,1))
	draw_texture_rect_region(TRIM,Rect2(x-30,12,width+55,56),Rect2(0,0,456,56))
	if hp > 0:
		draw_texture_rect_region(TRIM,Rect2(x,48,width*ratio,14),Rect2(30,66+19*row,401*ratio,14))
	draw_texture_rect_region(TRIM,Rect2(x,48,width,14),Rect2(30,124,401,14))
	draw_set_transform(Vector2.ZERO)


func _status(actor: Dictionary) -> String:
	var tags := PackedStringArray()
	var effects: Variant = actor.get("statuses",{})
	if effects is Dictionary or effects is Array:
		for key in effects:
			var id := str(key.get("id","")) if key is Dictionary else str(key)
			var count := int(effects[key]) if effects is Dictionary else (int(key.get("turns",1)) if key is Dictionary else 1)
			if count > 0:
				tags.append("%s·%d" % [STATUS.get(id,id),count])
	return "   ".join(tags)

func _shade(edge: float, depth: float) -> void:
	var dark := Color("0a1c32cb")
	var clear := Color("0a1c3200")
	draw_polygon(PackedVector2Array([Vector2(0,edge),Vector2(size.x,edge),Vector2(size.x,edge+depth),Vector2(0,edge+depth)]),PackedColorArray([dark,dark,clear,clear]))


func _draw() -> void:
	if pet.is_empty():
		return
	var mid := size.x * 0.5
	var width := minf(mid-173.0,392.0)
	var right := size.x-108.0
	var s := size.x
	_shade(0,113)
	_shade(size.y,-153)
	_bar(width,pet,false)
	_bar(width,foe,true)
	draw_texture_rect_region(TRIM,Rect2(mid-100,-9,200,110),Rect2(0,145,200,110))
	var charged := int(pet.get("charge",0))
	for i in 2:
		draw_texture_rect_region(TRIM,Rect2(97+i*22,72,22,22),Rect2(219+30*int(i<charged),169,22,22))
	var avatar := str(pet.get("id","foundation")) + "_portrait"
	draw_texture_rect(FieldArt.icon(avatar),Rect2(3,-5,111,111),false)
	stamp(self,9 if foe_id=="mob-noise-slime" else (11 if foe.get("boss",false) else 10),Rect2(s-99,10,82,82))
	lettering(self,"%d / %d" % [pet.hp,pet.max],Vector2(84+width*0.5,60),16,PAPER,1)
	lettering(self,"%d / %d" % [foe.hp,foe.max],Vector2(s-99-width*0.5,60),16,PAPER,1)
	var pname := str(pet.get("name","伙伴"))
	var rank := clampi(int(pet.get("rank",1)),1,3)
	var name_w := UiStyleBuilder.make_cjk_font(700).get_string_size(pname,HORIZONTAL_ALIGNMENT_LEFT,-1,23).x
	lettering(self,pname,Vector2(105,38),23,PAPER)
	lettering(self,"★".repeat(rank),Vector2(114+name_w,36),16,GOLD)
	var p_key := str(pet.get("element_key","wind"))
	var e_key := str(foe.get("element_key","tide"))
	lettering(self,UiStyleBuilder.get_element_name(p_key),Vector2(88+width,38),17,UiStyleBuilder.get_element_color(p_key),2)
	lettering(self,UiStyleBuilder.get_element_name(e_key),Vector2(right-width+5,38),17,UiStyleBuilder.get_element_color(e_key))
	var enemy := str(foe.get("name","异象"))+"   Lv."+str(foe.get("level",1))
	lettering(self,enemy,Vector2(right,38),22,PAPER,2,width-58)
	lettering(self,"%s  %.2f×" % [advantage,factor],Vector2(152,89),16,SEA if factor>1 else (CORAL if factor<1 else GOLD))
	var danger := bool(intent.get("heavy",false))
	lettering(self,"%s   %s  ·  %d 威" % ["高危" if danger else "预判",intent.get("name",""),intent.get("power",0)],Vector2(right,89),16,CORAL if danger else GOLD,2,width)
	var phase := ""
	if foe.get("boss",false) or foe.get("shield_active",false) or foe.get("sun_crest_active",false):
		phase = "曜冠二阶" if foe.get("sun_crest_active",false) else "首领  " + str(maxi(1,int(foe.get("phase_index",foe.get("phase",1))))) + " 阶"
	if foe.get("shield_active",false) or foe.get("shielded",false) or int(foe.get("shield",0)) > 0:
		phase += "  知识护盾"
	lettering(self,_status(pet),Vector2(103,115),16,SEA,0,width)
	lettering(self,(phase+"   "+_status(foe)).strip_edges(),Vector2(right,115),16,Color("f5cdff"),2,width)
	lettering(self,"回合",Vector2(mid,40),13,GOLD,1)
	lettering(self,str(turn),Vector2(mid,68),28,PAPER,1)
