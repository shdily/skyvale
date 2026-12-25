class_name HarborOpticalColumns
extends RefCounted
## Port of `harborTwilightSky.ts:51-64` createHarborOpticalColumns — the harbour's
## spherical atmospheric optical columns (sun dogs, light pillars). The source ships
## the texture as a 256x64 half-float DataTexture packed into a 175 KB base64 string
## and decodes it with the browser-only `atob()`; that cannot run in Godot.
##
## Instead the half-float payload is decoded offline (tools bake it from
## `assets/generated/harbor-atmosphere-columns.json`) into a plain RGBA8 buffer that
## Godot loads directly. Same trade the marine phase made: renormalise HDR into 8-bit
## so no float import pipeline is needed.

const WIDTH := 256
const HEIGHT := 64
const BUFFER_PATH := "res://assets/textures/baked/harbor_optical_columns.rgba"

static func build_texture() -> ImageTexture:
	if not FileAccess.file_exists(BUFFER_PATH):
		return null
	var fa := FileAccess.open(BUFFER_PATH, FileAccess.READ)
	if fa == null:
		return null
	var buf := fa.get_buffer(fa.get_length())
	fa.close()
	var img := Image.create_from_data(WIDTH, HEIGHT, false, Image.FORMAT_RGBA8, buf)
	if img == null:
		return null
	# Godot 4's Image.wrap is a plain bool; the repeat/sampler state belongs to the
	# shader's `repeat_enable` hint on the sampler2D, not to the Image. Setting a
	# non-existent Image constant here aborted the whole script compile.
	var tex := ImageTexture.create_from_image(img)
	if tex != null:
		tex.resource_name = "Harbor spherical atmospheric optical columns"
	return tex