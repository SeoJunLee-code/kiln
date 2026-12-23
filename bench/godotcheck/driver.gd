# Added by bench/godotcheck/check.ts to a copy of the project; not part of the game. It holds the game at the start of a frame until the next
# one is asked for, puts keys and clicks in, and draws only when somebody looks: 300 frames take 30 ms instead of 1,200.
extends Node
var peer := StreamPeerTCP.new()
var left := 0
var frames := 0
var last := Vector2.ZERO
var held := false
var held_key := ""
var again := 0
var seeds := int(OS.get_environment("GODOTCHECK_SEED"))

# What a game would take from the machine, it takes from here in the copy (check.ts SAME): the same at every run.
func usec() -> int:
	return 1000000 + frames * 1000000 / 60
func msec() -> int:
	return usec() / 1000
func unix() -> float:
	return 1.8e9 + frames / 60.0
func next_seed() -> int:
	seeds += 7919
	return seeds
func rng() -> RandomNumberGenerator:
	var r := RandomNumberGenerator.new()
	r.seed = next_seed()
	return r

func _init() -> void:
	seed(next_seed())
func _ready() -> void:
	process_mode = Node.PROCESS_MODE_ALWAYS
	process_priority = -1000000
	RenderingServer.render_loop_enabled = false
	peer.connect_to_host("127.0.0.1", int(OS.get_environment("GODOTCHECK_PORT")))
	while peer.get_status() == StreamPeerTCP.STATUS_CONNECTING:
		peer.poll()
		OS.delay_msec(1)
	peer.set_no_delay(true)
func put_key(key: String, down: bool, echo := false) -> void:
	var e := InputEventKey.new()
	e.keycode = OS.find_keycode_from_string(key)
	e.physical_keycode = e.keycode
	e.pressed = down
	e.echo = echo
	Input.parse_input_event(e)
	Input.flush_buffered_events()
func point(x: float, y: float, press: Variant) -> void:
	var p := Vector2(x, y)
	var m := InputEventMouseMotion.new()
	m.position = p
	m.global_position = p
	m.relative = p - last
	m.button_mask = MOUSE_BUTTON_MASK_LEFT if held else 0
	last = p
	Input.parse_input_event(m)
	if press != null:
		held = press
		var b := InputEventMouseButton.new()
		b.button_index = MOUSE_BUTTON_LEFT
		b.position = p
		b.global_position = p
		b.pressed = held
		b.button_mask = MOUSE_BUTTON_MASK_LEFT if held else 0
		Input.parse_input_event(b)
	Input.flush_buffered_events()
func _process(_delta: float) -> void:
	frames += 1
	if left > 0:
		left -= 1
		# A key that is held says so again after half a second, then thirty times a second, as every desktop does.
		if held_key != "":
			again -= 1
			if again <= 0:
				again = 2
				put_key(held_key, true, true)
		if left == 0:
			peer.put_data(PackedByteArray([1]))
	while left == 0:
		var line := PackedByteArray()
		while true:
			var r := peer.get_data(1)
			if r[0] != OK:
				get_tree().quit()
				return
			if r[1][0] == 10:
				break
			line.append(r[1][0])
		var c: Array = JSON.parse_string(line.get_string_from_utf8())
		match c[0]:
			"step":
				left = int(c[1])
			"look":
				RenderingServer.force_draw(false)
				var i := get_viewport().get_texture().get_image()
				if c[1]:
					i.save_png(c[1])
				i.convert(Image.FORMAT_RGBA8)
				peer.put_32(i.get_width())
				peer.put_32(i.get_height())
				peer.put_data(i.get_data())
			"key":
				put_key(c[1], c[2])
				if c[2]:
					held_key = c[1]
					again = 30
				elif held_key == c[1]:
					held_key = ""
			"mouse":
				point(c[1], c[2], c[3])
