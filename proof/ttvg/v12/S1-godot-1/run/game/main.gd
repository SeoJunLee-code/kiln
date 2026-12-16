extends Node2D

const W := 960.0
const FLOOR_Y := 500.0
const CEIL_Y := 40.0
const PX := 120.0
const PS := 24.0
const DT := 1.0 / 60.0
const COLORS := [Color(0.08, 0.1, 0.2), Color(0.2, 0.08, 0.15), Color(0.06, 0.2, 0.15), Color(0.2, 0.17, 0.05)]

var state := "title"  # title, play, over
var paused := false
var rng := RandomNumberGenerator.new()
var py := 270.0
var vy := 0.0
var dist_px := 0.0
var t := 0.0
var coins := 0
var best := 0
var new_best := false
var next_x := 0.0
var obs: Array = []
var hud: Label
var center: Label

func _ready() -> void:
	var layer := CanvasLayer.new()
	add_child(layer)
	hud = Label.new()
	hud.position = Vector2(16, 6)
	hud.add_theme_font_size_override("font_size", 22)
	layer.add_child(hud)
	center = Label.new()
	center.position = Vector2(0, 150)
	center.size = Vector2(W, 240)
	center.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	center.add_theme_font_size_override("font_size", 32)
	layer.add_child(center)
	_show_title()

func _show_title() -> void:
	state = "title"
	center.text = "Thrust Runner\nBest: %d m\nPress Enter" % best
	hud.text = ""
	queue_redraw()

func _start() -> void:
	state = "play"
	paused = false
	rng.seed = 12345
	py = 270.0
	vy = 0.0
	dist_px = 0.0
	t = 0.0
	coins = 0
	new_best = false
	obs.clear()
	next_x = W + 200.0
	center.text = ""
	_update_hud()
	queue_redraw()

func _meters() -> int:
	return int(dist_px / 20.0)

func _speed() -> float:
	return minf(240.0 + t * 6.0, 600.0)

func _update_hud() -> void:
	hud.text = "Distance: %d m   Coins: %d" % [_meters(), coins]

func _input(e: InputEvent) -> void:
	if e is InputEventKey and e.pressed and not e.echo:
		if e.keycode == KEY_ENTER or e.keycode == KEY_KP_ENTER:
			if state != "play":
				_start()
		elif e.keycode == KEY_P and state == "play":
			paused = not paused
			center.text = "Paused" if paused else ""

func _spawn() -> void:
	var x := next_x
	var r := rng.randf()
	var o := {"x": x, "w": 36.0, "kind": "bar", "y": 0.0, "h": 0.0}
	if r < 0.22:
		o.h = rng.randf_range(80.0, 260.0)
		o.y = FLOOR_Y - o.h
	elif r < 0.44:
		o.h = rng.randf_range(80.0, 260.0)
		o.y = CEIL_Y
	elif r < 0.62:
		o.h = rng.randf_range(60.0, 90.0)
		o.y = rng.randf_range(150.0, 350.0)
	elif r < 0.82:
		o.kind = "sweeper"
		o.w = 30.0
		o.h = 60.0
		o.phase = rng.randf_range(0.0, TAU)
		o.rate = rng.randf_range(1.5, 3.0)
		o.y = CEIL_Y
	else:
		o.kind = "coin"
		o.w = 18.0
		o.h = 18.0
		o.y = rng.randf_range(CEIL_Y + 30.0, FLOOR_Y - 50.0)
	obs.append(o)
	if o.kind != "coin" and rng.randf() < 0.5:
		var cy := rng.randf_range(CEIL_Y + 30.0, FLOOR_Y - 50.0)
		obs.append({"x": x + 150.0, "w": 18.0, "h": 18.0, "kind": "coin", "y": cy})
	next_x += rng.randf_range(320.0, 460.0)

func _physics_process(_d: float) -> void:
	if state != "play" or paused:
		return
	t += DT
	var sp := _speed()
	dist_px += sp * DT
	if Input.is_physical_key_pressed(KEY_SPACE):
		vy -= 1500.0 * DT
	else:
		vy += 1100.0 * DT
	vy = clampf(vy, -420.0, 520.0)
	py += vy * DT
	if py < CEIL_Y:
		py = CEIL_Y
		vy = 0.0
	if py > FLOOR_Y - PS:
		py = FLOOR_Y - PS
		vy = 0.0
	next_x -= sp * DT
	while next_x < W + 100.0:
		_spawn()
	var pr := Rect2(PX, py, PS, PS)
	var keep: Array = []
	for o in obs:
		o.x -= sp * DT
		if o.kind == "sweeper":
			var s := 0.5 + 0.5 * sin(o.phase + t * o.rate)
			o.y = CEIL_Y + s * (FLOOR_Y - CEIL_Y - o.h)
		if o.x + o.w < 0.0:
			continue
		var r := Rect2(o.x, o.y, o.w, o.h)
		if r.intersects(pr):
			if o.kind == "coin":
				coins += 1
				continue
			_end()
		keep.append(o)
	obs = keep
	_update_hud()
	queue_redraw()

func _end() -> void:
	state = "over"
	var m := _meters()
	if m > best:
		best = m
		new_best = true
	var extra := "\nNew best" if new_best else ""
	center.text = "Run over\nDistance: %d m\nCoins: %d\nBest: %d m%s\nPress Enter" % [m, coins, best, extra]

func _draw() -> void:
	var ci := (_meters() / 500) % COLORS.size()
	draw_rect(Rect2(0, 0, W, 540), COLORS[ci])
	draw_rect(Rect2(0, FLOOR_Y, W, 40), Color(0.3, 0.3, 0.35))
	draw_rect(Rect2(0, 0, W, CEIL_Y), Color(0.3, 0.3, 0.35))
	for o in obs:
		var col := Color(0.8, 0.3, 0.3)
		if o.kind == "sweeper":
			col = Color(0.9, 0.5, 0.1)
		if o.kind == "coin":
			draw_circle(Vector2(o.x + 9, o.y + 9), 9, Color(1, 0.85, 0.1))
		else:
			draw_rect(Rect2(o.x, o.y, o.w, o.h), col)
	if state != "title":
		draw_rect(Rect2(PX, py, PS, PS), Color(0.4, 0.9, 1.0))
