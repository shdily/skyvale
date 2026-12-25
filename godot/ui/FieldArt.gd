class_name FieldArt
extends RefCounted
## Single texture shared by the party, field actions and travel menus.
const SHEET := preload("res://ui/field_art.svg")
const TILE := 96
const KEYS := [
	"foundation_portrait", "foundation_face", "foundation_lead", "echo_portrait", "echo_face", "echo_lead",
	"moss_portrait", "moss_face", "moss_lead", "kite_portrait", "kite_face", "kite_lead",
	"mirror_portrait", "mirror_face", "mirror_lead", "tide_portrait", "tide_face", "tide_lead",
	"seedbell_portrait", "seedbell_face", "seedbell_lead", "shale_portrait", "shale_face", "shale_lead",
	"swift_portrait", "swift_face", "swift_lead", "cavern-spark_portrait", "cavern-spark_face", "cavern-spark_lead",
	"foam-fin_portrait", "foam-fin_face", "foam-fin_lead", "prism-moth_portrait", "prism-moth_face", "prism-moth_lead",
	"astral-echo_portrait", "astral-echo_face", "astral-echo_lead", "petal-sprite_portrait", "petal-sprite_face", "petal-sprite_lead",
	"comet-owl_portrait", "comet-owl_face", "comet-owl_lead", "sun-fawn_portrait", "sun-fawn_face", "sun-fawn_lead",
	"mist-kitsune_portrait", "mist-kitsune_face", "mist-kitsune_lead", "star-griffin_portrait", "star-griffin_face", "star-griffin_lead",
	"timing", "ruins", "workshop", "hoof", "camera", "cottage",
	"letter", "clear", "moon", "sunset", "rain", "snow",
	"storm", "sail", "map", "panels", "bag", "close",
	"retry", "exit", "sprint", "touch", "jump", "evade",
	"call", "flight", "land", "guard", "assist", "guide",
	"swap", "fold", "unfold", "ring", "shield", "star",
	"stick", "pointer", "action_shadow",
]
static var _cache: Dictionary = {}


static func icon(key: String) -> AtlasTexture:
	if not _cache.has(key):
		var idx := KEYS.find(key)
		if idx < 0:
			idx = KEYS.find("star")
		var tile := AtlasTexture.new()
		tile.atlas = SHEET
		@warning_ignore("integer_division")
		tile.region = Rect2((idx % 8) * TILE, (idx / 8) * TILE, TILE, TILE)
		tile.filter_clip = true
		_cache[key] = tile
	return _cache[key]
