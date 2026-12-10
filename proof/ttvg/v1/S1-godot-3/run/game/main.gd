extends Node2D

const W := 960.0
const CEIL := 40.0
const FLOOR_Y := 500.0
const PX := 120.0
const PS := 24.0
const COLORS := [Color(0.08, 0.1, 0.2), Color(0.2, 0.08, 0.15), Color(0.06, 0.2, 0.12), Color(0.2, 0.17, 0.05)]

var state := "title" # title, play, over
var paused := false
var best := 0
var new_best := false
var scroll := 0.0
var py := 270.0
var vy := 0.0
var coins := 0
var objs: Array = []
var next_x := 0.0
var rng := RandomNumberGenerator.new()

func _ready() -> void:
	reset_run()

func reset_run() -> void:
	scroll = 0.0
	py = 270.0
	vy = 0.0
	coins = 0
	objs.clear()
	rng.seed = 12345
	next_x = 700.0
	new_best = false
	paused = false

func speed() -> float:
	return minf(200.0 + scroll * 0.02, 480.0)

func metres() -> int:
	return int(scroll / 20.0)

func spawn() -> void:
	var k := rng.randi_range(0, 4)
	var x := next_x
	match k:
		0:
			objs.append({"t": "bar", "x": x, "y": FLOOR_Y - rng.randf_range(80, 180), "w": 40.0, "h": 0.0, "fl": 1})
		1:
			objs.append({"t": "bar", "x": x, "y": CEIL, "w": 40.0, "h": rng.randf_range(80, 180), "fl": 0})
		2:
			objs.append({"t": "bar", "x": x, "y": rng.randf_range(130, 320), "w": 40.0, "h": 100.0, "fl": 2})
		3:
			objs.append({"t": "sweep", "x": x, "y": 0.0, "w": 30.0, "h": 70.0, "ph": rng.randf_range(0, TAU), "fl": 0})
		4:
			var cy := rng.randf_range(100, 440)
			for i in 3:
				objs.append({"t": "coin", "x": x + i * 40.0, "y": cy})
	next_x += rng.randf_range(640, 820)

func rect_of(o: Dictionary) -> Rect2:
	var sx: float = o["x"] - scroll + PX
	if o["t"] == "bar":
		if o["fl"] == 1:
			return Rect2(sx, o["y"], o["w"], FLOOR_Y - o["y"])
		return Rect2(sx, o["y"], o["w"], o["h"])
	if o["t"] == "sweep":
		var mid := (CEIL + FLOOR_Y) / 2.0
		var amp: float = (FLOOR_Y - CEIL - o["h"]) / 2.0
		var y: float = mid + amp * sin(scroll * 0.0018 + o["ph"]) - o["h"] / 2.0
		return Rect2(sx, y, o["w"], o["h"])
	return Rect2(sx - 8, o["y"] - 8, 16, 16)

func _physics_process(dt: float) -> void:
	if state == "play" and not paused:
		if Input.is_key_pressed(KEY_SPACE):
			vy -= 1500.0 * dt
		else:
			vy += 1000.0 * dt
		vy = clampf(vy, -420.0, 420.0)
		py += vy * dt
		if py < CEIL:
			py = CEIL
			vy = 0.0
		if py > FLOOR_Y - PS:
			py = FLOOR_Y - PS
			vy = 0.0
		scroll += speed() * dt
		while next_x < scroll + W + 200.0:
			spawn()
		var pr := Rect2(PX, py, PS, PS)
		var keep: Array = []
		for o in objs:
			var r := rect_of(o)
			if r.end.x < -50.0:
				continue
			if o["t"] == "coin":
				if pr.intersects(r):
					coins += 1
					continue
			elif pr.intersects(r):
				end_run()
			keep.append(o)
		objs = keep
	queue_redraw()

func end_run() -> void:
	state = "over"
	var m := metres()
	if m > best:
		best = m
		new_best = true

func _unhandled_input(e: InputEvent) -> void:
	if e is InputEventKey and e.pressed and not e.echo:
		if e.keycode == KEY_ENTER or e.keycode == KEY_KP_ENTER:
			if state != "play":
				reset_run()
				state = "play"
		elif e.keycode == KEY_P and state == "play":
			paused = not paused

func txt(s: String, pos: Vector2, size: int, col := Color.WHITE) -> void:
	var f := ThemeDB.fallback_font
	if pos.x == 0.0:
		draw_string(f, pos, s, HORIZONTAL_ALIGNMENT_CENTER, W, size, col)
	else:
		draw_string(f, pos, s, HORIZONTAL_ALIGNMENT_LEFT, -1.0, size, col)

func _draw() -> void:
	draw_rect(Rect2(0, 0, W, 540), COLORS[int(metres() / 500.0) % COLORS.size()])
	draw_rect(Rect2(0, 0, W, CEIL), Color(0.3, 0.3, 0.35))
	draw_rect(Rect2(0, FLOOR_Y, W, 540 - FLOOR_Y), Color(0.3, 0.3, 0.35))
	if state == "title":
		txt("THRUST RUNNER", Vector2(0, 200), 56)
		txt("Best: %d m" % best, Vector2(0, 270), 28)
		txt("Press Enter", Vector2(0, 330), 28)
		return
	for o in objs:
		var r := rect_of(o)
		if o["t"] == "coin":
			draw_circle(r.get_center(), 8, Color(1, 0.85, 0.1))
		elif o["t"] == "sweep":
			draw_rect(r, Color(0.9, 0.2, 0.2))
		else:
			draw_rect(r, Color(0.6, 0.6, 0.7))
	draw_rect(Rect2(PX, py, PS, PS), Color(0.3, 0.9, 1.0))
	txt("%d m" % metres(), Vector2(20, 30), 22)
	txt("Coins: %d" % coins, Vector2(780, 30), 22)
	if paused:
		txt("Paused", Vector2(0, 270), 48)
	if state == "over":
		draw_rect(Rect2(280, 130, 400, 280), Color(0, 0, 0, 0.85))
		txt("Run over", Vector2(0, 190), 44)
		txt("Distance: %d m" % metres(), Vector2(0, 245), 26)
		txt("Coins: %d" % coins, Vector2(0, 280), 26)
		txt("Best: %d m" % best, Vector2(0, 315), 26)
		if new_best:
			txt("New best", Vector2(0, 355), 30, Color(1, 0.85, 0.1))
		txt("Press Enter", Vector2(0, 395), 22)
