extends SceneTree
## Headlessly bakes godot/shaders/limestone_relief.res (512x512 procedural limestone
## relief ImageTexture, MIT original) so zero unverified binary textures are needed.

func _initialize() -> void:
	const SIZE := 512
	var img := Image.create(SIZE, SIZE, false, Image.FORMAT_RGBA8)
	var noise := FastNoiseLite.new()
	noise.seed = 20261225
	noise.noise_type = FastNoiseLite.TYPE_SIMPLEX_SMOOTH
	noise.frequency = 0.025
	noise.fractal_octaves = 4
	var fine := FastNoiseLite.new()
	fine.seed = 20261226
	fine.noise_type = FastNoiseLite.TYPE_CELLULAR
	fine.frequency = 0.06

	for y in SIZE:
		for x in SIZE:
			var n0 := noise.get_noise_2d(float(x), float(y)) * 0.5 + 0.5
			var n1 := fine.get_noise_2d(float(x), float(y)) * 0.5 + 0.5
			var strata := sin(float(y) * 0.14 + n0 * 4.5) * 0.5 + 0.5
			var h := clampf(n0 * 0.45 + n1 * 0.30 + strata * 0.25, 0.0, 1.0)
			var dx := clampf(0.5 + (noise.get_noise_2d(float(x + 1), float(y)) - noise.get_noise_2d(float(x - 1), float(y))) * 1.4, 0.0, 1.0)
			var dy := clampf(0.5 + (noise.get_noise_2d(float(x), float(y + 1)) - noise.get_noise_2d(float(x), float(y - 1))) * 1.4, 0.0, 1.0)
			var grain := clampf(0.45 + n1 * 0.4, 0.0, 1.0)
			img.set_pixel(x, y, Color(h, dx, dy, grain))

	var tex := ImageTexture.create_from_image(img)
	tex.resource_name = "Skyvale Procedural Limestone Relief 512"
	var err := ResourceSaver.save(tex, "res://shaders/limestone_relief.res")
	print("Saved res://shaders/limestone_relief.res err=", err)
	quit(0 if err == OK else 1)
