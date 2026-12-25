class_name RoadsideStops
extends RefCounted

## One solid MultiMesh and one wind-animated pennant MultiMesh per active
## chunk. Trees and flower drifts are appended to the ordinary biome pools.
const ROADS := preload("res://world/WayfarerRoads.gd")
const WOOD := Color("794330")
const VERMILION := Color("b54a2f")
const INK := Color("33415e")
const GOLD := Color("ebb45e")
const STONE := Color("a69b87")
const LAMP := Color("ffbc58")
const TEAL := Color("28858d")
const STOPS := [
	# Road, control point, side of road, architecture, title, field note
	[0,2,1,"post","铃木岔路","向东沿朱红路旗进银叶林海，沿原路向西回铃风镇。"],
	[0,4,-1,"well","苔铃古井","井檐下系着一串铃果。沿花丛向东，下一站是听雨亭。"],
	[0,6,1,"shelter","银叶听雨亭","东北是银叶石堡，向西北的山路可到云帆北麓。"],
	[1,2,1,"seat","暮潮驿凳","沿蓝旗向西北越岭，经过残月星门就到了潮汐海岸。"],
	[1,4,-1,"ring","残月星门","缺口朝向暮潮。石环内的星光，来自东方的天城。"],
	[1,6,1,"shelter","暮潮望海亭","西北通往暮潮石堡，沿北岭东行可到云帆北麓。"],
	[2,2,1,"post","乘风路标","顺青旗向北登山。上方的风环可为飞行中的伙伴加速。"],
	[2,4,-1,"ring","云帆观星台","云帆天城就在头顶。乘风升空，或沿山脊东西穿行。"],
	[3,2,-1,"tea","山樱茶歇","暮色把花瓣染成金粉。向东南可到山泉驿。"],
	[3,4,1,"well","山泉驿","井栏外飘着银叶。沿路向南，听雨亭就在山下。"],
	[4,2,1,"post","风铃山脊","沿蓝旗向西行至暮潮，东行到云帆观星台。"],
	[4,4,-1,"camp","落樱营火","石凳边留着旅人的余烬。向西越过风口即可抵达望海亭。"],
]

class Guide extends Node3D:
	var title: String
	var note: String
	var stop_id: String

	func _ready() -> void:
		add_to_group("interactable")

	func get_interact_radius() -> float:
		return 6.8

	func get_interact_position() -> Vector3:
		return global_position + Vector3.UP * 0.8

	func get_interact_prompt() -> Dictionary:
		return {"id": stop_id, "title": title, "subtitle": "沿途见闻", "action": "读路记",
			"key": "F", "type": "road_sign", "accent": "edb95b"}

	func interact(_actor: Node3D) -> void:
		var state := get_node_or_null("/root/WorldState")
		if state != null:
			state.toast_requested.emit(title + " · " + note)


static func anchors(coord: Vector2i) -> Array[Dictionary]:
	var points: Array[Dictionary] = []
	for info in STOPS:
		var line: Array = ROADS.LINES[info[0]]
		var idx: int = info[1]
		var node: Vector3 = line[idx]
		var delta: Vector3 = line[mini(idx + 1, line.size() - 1)] - line[idx-1]
		var tangent := Vector3(delta.x, 0.0, delta.z).normalized()
		var across := tangent.cross(Vector3.UP) * float(info[2])
		var spot := node + across * (7.3 if info[3] != "post" else 5.7)
		if Vector2i(floori(spot.x/128.0),floori(spot.z/128.0)) != coord:
			continue
		points.append({"p":spot, "axis":Basis.looking_at(across, Vector3.UP),
			"style":info[3], "title":info[4], "note":info[5],
			"id":"road-%s-%s" % [info[0], idx], "line":info[0]})
	return points


var blocks: Array[Transform3D] = []
var colors: Array[Color] = []
var banners: Array[Transform3D] = []
var dyes: Array[Color] = []
var _origin: Vector3
var _axis: Basis
var _floor_y: Callable
var _collider := MeshBatcher.StaticColliderBatch.new("RoadsideHulls")

func _piece(at: Vector3, extent: Vector3, tint: Color, roll := 0.0, yaw := 0.0, glow := 0.0) -> void:
	var frame := _axis * Basis(Vector3.UP, yaw) * Basis(Vector3.BACK, roll)
	blocks.append(Transform3D(frame.scaled_local(extent), _origin + _axis * at))
	colors.append(Color(tint.srgb_to_linear(), glow))


func _box(at: Vector3, size: Vector3) -> void:
	_collider.add_box(_origin + _axis * at, size, _axis.get_euler() * (180.0 / PI))


func _ground(x: float, z: float) -> float:
	var p := _origin + _axis * Vector3(x,0,z)
	return float(_floor_y.call(p.x, p.z)) - _origin.y


# Soft contact patches use the pennants' existing quad batch. Fit the local
# terrain plane with a symmetric sample, including the cross slope.
func _contact(x: float, z: float, width: float, depth: float, strength: float) -> void:
	var dx := (_ground(x+width*0.25,z)-_ground(x-width*0.25,z))*2.0/width
	var dz := (_ground(x,z+depth*0.25)-_ground(x,z-depth*0.25))*2.0/depth
	var u := Vector3(1.0,dx,0.0)
	var v := Vector3(0.0,-dz,-1.0)
	var basis := Basis(u*width, v*depth, u.cross(v).normalized())
	var p := _origin + _axis * Vector3(x,_ground(x,z)+0.048,z)
	banners.append(Transform3D(_axis * basis,p))
	dyes.append(Color(0.018,0.014,0.041,strength))


func _leg(x: float, z: float, top: float, width: float, color: Color) -> void:
	_contact(x,z,width+1.38,width+1.38,0.6)
	var bottom := _ground(x,z) - 0.09
	var foot := Vector3(x, bottom + 0.22, z)
	_piece(foot, Vector3(width+0.28, 0.44, width+0.28), STONE)
	_piece(foot + Vector3.UP*0.22, Vector3(width+0.32, 0.09, width+0.32), INK)
	var post := Vector3(x,(bottom+top)*0.5,z)
	_piece(post,Vector3(width,top-bottom,width), color)
	_box(post, Vector3(width+0.14,top-bottom,width+0.14))
	for h in [bottom+0.54,top-0.14]:
		_piece(Vector3(x,h,z),Vector3(width+0.06,0.10,width+0.06),GOLD)


func _lantern(pos: Vector3, s: float) -> void:
	_piece(pos,Vector3(0.38,0.51,0.38)*s,LAMP,0.0,0.0,0.84)
	for side in [-1.0,1.0]:
		_piece(pos+Vector3.UP*0.29*s*side,Vector3(0.48,0.10,0.48)*s,WOOD)
		_piece(pos+Vector3(0.175*side,0,0.187)*s,Vector3(0.035,0.5,0.04)*s,WOOD)
	_piece(pos-Vector3.UP*0.47*s,Vector3(0.065,0.32,0.065)*s,VERMILION)


func _sign(x: float, dye: Color) -> void:
	var y := _ground(x,0)
	_leg(x,0,y+3.35,0.25,WOOD)
	_piece(Vector3(x,y+3.22,0),Vector3(2.23,0.16,0.23),INK)
	_piece(Vector3(x,y+3.42,0),Vector3(0.27,0.27,0.27),GOLD,PI*0.25)
	_piece(Vector3(x+0.72,y+3.04,0),Vector3(0.045,0.32,0.045),GOLD)
	_lantern(Vector3(x+0.72,y+2.62,0),1.06)
	_piece(Vector3(x,y+1.26,0.19),Vector3(1.68,0.42,0.15),VERMILION)
	_piece(Vector3(x,y+1.26,0.28),Vector3(1.08,0.085,0.035),GOLD)
	for side in [-1.0,1.0]:
		_piece(Vector3(x+0.46,y+1.26+0.075*side,0.28),Vector3(0.27,0.075,0.04),GOLD,-side*0.59)
	banners.append(Transform3D(_axis.scaled_local(Vector3(0.74,1.66,1.0)),_origin+_axis*Vector3(x-0.64,y+2.3,0.08)))
	dyes.append(dye.srgb_to_linear())

func _roof(y: float, span: float, depth: float) -> void:
	# Tile courses rise towards the ridge. Both eaves turn up at the ends.
	for side in [-1.0,1.0]:
		for j in range(6):
			var v := (j + 0.5)/6.0
			var h := y + span * (0.52 * (1.0-v)*(1.0-v) + 0.07 * v)
			var center := Vector3(side*v*span,h,0)
			var slope: float = side*(v-0.93)*0.96
			_piece(center,Vector3(span*0.24,0.16,depth),INK,slope)
			_piece(center+Vector3.BACK*depth*0.5,Vector3(span*0.24,0.125,0.09),GOLD,slope)
			_piece(center+Vector3.UP*0.082,Vector3(0.07,0.065,depth),TEAL,slope)
		_piece(Vector3(side*(span-0.15),y+span*0.035,0),Vector3(0.30,0.18,depth+0.15),VERMILION)
	_piece(Vector3(0,y+0.54*span,0),Vector3(0.22,0.26,depth+0.44),VERMILION)
	for end in [-1.0,1.0]:
		_piece(Vector3(0,y+0.61*span,end*(depth*0.5+0.10)),Vector3(0.24,0.24,0.24),GOLD,0.785)


func _rest() -> void:
	for side in [-1.0,1.0]:
		var foot := _ground(side*0.86,0)-0.10
		_piece(Vector3(side*0.86,(foot+0.55)*0.5,0), Vector3(0.34,0.55-foot,0.65),STONE)
	_piece(Vector3(0,0.61,0),Vector3(2.58,0.22,0.75),STONE)
	_box(Vector3(0,0.32,0),Vector3(2.58,0.79,0.75))


func _feature(style: String) -> void:
	match style:
		"well":
			for i in range(14):
				var a := i*TAU/14.0
				var x := sin(a)*1.11
				var z := cos(a)*1.11
				var bottom := _ground(x,z)-0.08
				_piece(Vector3(x,(0.89+bottom)*0.5,z),Vector3(0.51,0.89-bottom,0.37),
					STONE.darkened(0.06*(i%3)),0.0,a)
				_piece(Vector3(x,0.97,z),Vector3(0.55,0.16,0.50),Color("73947b") if i%4 == 0 else STONE,0.0,a)
			_collider.add_cylinder(_origin + Vector3.UP*0.47,1.35,1.16)
			_piece(Vector3(0,0.78,0),Vector3(1.81,0.1,1.81),TEAL,0.0,0.0,0.46)
			for side in [-1.0,1.0]:
				_leg(side*1.36,0,2.88,0.19,VERMILION)
			_piece(Vector3(0,2.15,0),Vector3(2.86,0.15,0.15),WOOD)
			_piece(Vector3(0,1.91,0),Vector3(0.046,0.57,0.046),GOLD)
			_lantern(Vector3(0,1.47,0),0.72)
			_roof(2.71,2.05,2.53)
		"shelter":
			for side in [-1.0,1.0]:
				for end in [-1.0,1.0]:
					_leg(side*1.86,end*1.29,3.20,0.29,VERMILION)
				for k in [-1.0,1.0]:
					_piece(Vector3(side*1.57,2.81,k*1.29),Vector3(0.85,0.14,0.20),WOOD,-side*0.66)
				_piece(Vector3(0,3.06,side*1.29),Vector3(4.54,0.23,0.29),WOOD)
				_lantern(Vector3(side*1.41,2.6,1.32),1.0)
			_roof(3.15,2.68,3.91)
			_rest()
		"ring":
			for side in [-1.0,1.0]:
				_leg(side*1.83,0,2.51,0.66,STONE)
			for i in range(19):
				if i == 1 or i == 2:
					continue
				var a := i*TAU/19
				var spoke := Vector3(sin(a),cos(a),0)
				_piece(Vector3.UP*2.04 + spoke*1.76, Vector3(0.56,0.39,0.62),STONE,-a)
				_piece(Vector3(0,2.04,0.32)+spoke*1.76,Vector3(0.38,0.09,0.035),GOLD,-a)
			_box(Vector3(0,0.25,0),Vector3(3.5,0.53,0.65))
			for i in range(4):
				_piece(Vector3(0,2.13,0),Vector3(0.13,1.35 if i%2==0 else 0.81,0.12),GOLD,0.785*i,0.0,0.43)
			for i in range(3):
				_piece(Vector3(0,1.19+i*0.18,0.0),Vector3(0.095,0.095,0.095),TEAL,0.785,0.0,0.68)
			_piece(Vector3(0,2.13,0.08),Vector3(0.52,0.52,0.26),TEAL,PI/4,0.0,0.72)
		"seat","camp","tea":
			_rest()
			if style == "tea":
				for side in [-1.0,1.0]:
					_leg(side*1.76,0,2.38,0.16,WOOD)
					_lantern(Vector3(side*1.76,2.67,0),0.90)
			if style == "camp":
				_contact(0,1.62,2.52,2.52,0.52)
				for i in range(9):
					var a := i*TAU/9
					var x := sin(a)*0.64
					var z := 1.62+cos(a)*0.64
					_piece(Vector3(x,_ground(x,z)+0.09,z),Vector3(0.43,0.33,0.39),STONE,0.0,a)
				_piece(Vector3(0,_ground(0,1.62)+0.13,1.62),Vector3(0.76,0.21,0.76),Color("ce542e"),0.0,0.4,0.78)
				for j in range(5):
					var angle := j * TAU / 5.0
					var log_pos := Vector3(sin(angle)*0.18, _ground(0,1.62)+0.32, 1.62+cos(angle)*0.18)
					_piece(log_pos,Vector3(0.13,0.66,0.14),WOOD,0.55,angle-PI*0.5)
					_piece(log_pos+Vector3.UP*0.1,Vector3(0.075,0.51,0.075),LAMP,-0.15,angle,0.74)
				_box(Vector3(0,0.23,1.62),Vector3(1.46,0.56,1.46))


func _batch(root: Node3D, label: String, mesh: Mesh, shader: Shader, transforms: Array[Transform3D], paints: Array[Color]) -> void:
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_custom_data = true
	mm.mesh = mesh
	mm.instance_count = transforms.size()
	for i in range(transforms.size()):
		mm.set_instance_transform(i,transforms[i])
		mm.set_instance_custom_data(i,paints[i])
	var mat := ShaderMaterial.new()
	mat.shader = shader
	var node := MultiMeshInstance3D.new()
	node.name = label
	node.multimesh = mm
	node.material_override = mat
	node.visibility_range_end = 142.0
	node.visibility_range_end_margin = 9.0
	node.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	node.layers = 4
	root.add_child(node)


func build(root: Node3D, marks: Array[Dictionary], origin: Vector3, floor_y: Callable) -> void:
	_floor_y = floor_y
	for mark in marks:
		_origin = mark.p - origin
		_origin.y = floor_y.call(_origin.x,_origin.z)
		_axis = mark.axis
		match mark.style:
			"shelter": _contact(0.3,0.0,7.5,5.8,0.52)
			"well": _contact(0.0,0.0,5.1,4.5,0.58)
			"ring": _contact(0.0,0.0,6.0,1.9,0.53)
			"camp","tea","seat": _contact(0.0,0.0,4.0,1.8,0.58)
		_feature(mark.style)
		_sign(0.0 if mark.style == "post" else 3.0, [VERMILION,TEAL,TEAL,VERMILION,TEAL][mark.line])
		var guide := Guide.new()
		guide.title = mark.title
		guide.note = mark.note
		guide.stop_id = mark.id
		guide.name = mark.id
		guide.position = _origin + _axis.z * (2.85 if mark.style == "camp" else 1.6)
		guide.position.y = floor_y.call(guide.position.x,guide.position.z)
		root.add_child(guide)
	_collider.attach_to(root)
	_batch(root,"TrailMasonry",BoxMesh.new(),preload("res://shaders/roadside_kit.gdshader"),blocks,colors)
	var cloth := PlaneMesh.new()
	cloth.orientation = PlaneMesh.FACE_Z
	cloth.size = Vector2.ONE
	cloth.subdivide_depth = 7
	cloth.subdivide_width = 2
	_batch(root,"WindPennants",cloth,preload("res://shaders/wayflag.gdshader"),banners,dyes)
