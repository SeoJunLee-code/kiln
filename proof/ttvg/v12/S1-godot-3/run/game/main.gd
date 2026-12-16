extends Node2D

enum State { TITLE, PLAY, PAUSED, OVER }

const W := 960.0
const FLOOR_Y := 500.0
const CEIL_Y := 40.0
const PX := 120.0
const PS := 24.0
const UP_ACC := 2200.0
const GRAV := 1400.0
const MAX_V := 450.0
const START_SPEED := 200.0
const MAX_SPEED := 500.0
const PX_PER_M := 10.0
const COLORS: Array[Color] = [
	Color(0.08, 0.1, 0.2), Color(0.2, 0.08, 0.15),
	Color(0.07, 0.2, 0.15), Color(0.2, 0.17, 0.05)]

var state: State = State.TITLE
var best: int = 0
var py: float = 0.0
var vy: float = 0.0
var scroll: float = 0.0
var time: float = 0.0
var coins: int = 0
var cursor: float = 0.0
var space_down: bool = false
var new_best: bool = false
var rng := RandomNumberGenerator.new()
var obstacles: Array[Dictionary] = []
var items: Array[Dictionary] = []
var label: Label
var sub: Label


func _ready() -> void:
	var layer := CanvasLayer.new()
	add_child(layer)
	label = Label.new()
	label.position = Vector2(0, 150)
	label.size = Vector2(W, 260)
	label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	label.add_theme_font_size_override("font_size", 28)
	layer.add_child(label)
	sub = Label.new()
	sub.position = Vector2(10, 4)
	sub.size = Vector2(W - 20, 30)
	sub.add_theme_font_size_override("font_size", 22)
	layer.add_child(sub)
	_show_title()


func _show_title() -> void:
	state = State.TITLE
	label.text = "THRUST RUNNER\nBest: %d m\n\nPress Enter" % best
	sub.text = ""
	queue_redraw()


func _start_run() -> void:
	rng.seed = 12345
	obstacles.clear()
	items.clear()
	py = (FLOOR_Y + CEIL_Y) / 2.0
	vy = 0.0
	scroll = 0.0
	time = 0.0
	coins = 0
	cursor = 700.0
	new_best = false
	state = State.PLAY
	label.text = ""
	_update_hud()
	queue_redraw()


func _input(event: InputEvent) -> void:
	var k := event as InputEventKey
	if k == null:
		return
	var code: int = k.physical_keycode if k.keycode == KEY_NONE else k.keycode
	if code == KEY_SPACE:
		space_down = k.pressed
	elif k.pressed and not k.echo:
		if code == KEY_ENTER or code == KEY_KP_ENTER:
			if state == State.TITLE or state == State.OVER:
				_start_run()
		elif code == KEY_P:
			if state == State.PLAY:
				state = State.PAUSED
				label.text = "Paused"
			elif state == State.PAUSED:
				state = State.PLAY
				label.text = ""


func _speed() -> float:
	return minf(START_SPEED + time * 5.0, MAX_SPEED)


func _spawn() -> void:
	while cursor < scroll + W + 200.0:
		var x := cursor
		var kind := rng.randi() % 4
		var o: Dictionary = {}
		o["x"] = x
		o["w"] = 30.0
		o["kind"] = kind
		o["phase"] = rng.randf() * TAU
		o["freq"] = 1.5 + rng.randf()
		match kind:
			0:
				var h := 80.0 + rng.randf() * 140.0
				o["y"] = FLOOR_Y - h
				o["h"] = h
			1:
				var h := 80.0 + rng.randf() * 140.0
				o["y"] = CEIL_Y
				o["h"] = h
			2:
				o["y"] = CEIL_Y + 120.0 + rng.randf() * (FLOOR_Y - CEIL_Y - 330.0)
				o["h"] = 90.0
			_:
				o["h"] = 80.0
				o["y"] = 0.0
		obstacles.append(o)
		var gap := 480.0 + rng.randf() * 200.0
		var cy := CEIL_Y + 40.0 + rng.randf() * (FLOOR_Y - CEIL_Y - 80.0)
		for i in 3:
			var c: Dictionary = {}
			c["x"] = x + gap * 0.5 + i * 40.0
			c["y"] = cy
			items.append(c)
		cursor += gap


func _sweeper_y(o: Dictionary) -> float:
	var mid := (CEIL_Y + FLOOR_Y) / 2.0
	var amp := (FLOOR_Y - CEIL_Y - float(o["h"])) / 2.0
	return mid + amp * sin(float(o["phase"]) + time * float(o["freq"])) - float(o["h"]) / 2.0


func _physics_process(delta: float) -> void:
	if state != State.PLAY:
		return
	time += delta
	scroll += _speed() * delta
	if space_down:
		vy -= UP_ACC * delta
	else:
		vy += GRAV * delta
	vy = clampf(vy, -MAX_V, MAX_V)
	py += vy * delta
	if py < CEIL_Y:
		py = CEIL_Y
		vy = 0.0
	elif py > FLOOR_Y - PS:
		py = FLOOR_Y - PS
		vy = 0.0
	_spawn()
	var pr := Rect2(PX, py, PS, PS)
	for o in obstacles:
		if int(o["kind"]) == 3:
			o["y"] = _sweeper_y(o)
		var r := Rect2(float(o["x"]) - scroll, float(o["y"]), float(o["w"]), float(o["h"]))
		if pr.intersects(r):
			_end_run()
			return
	for i in range(items.size() - 1, -1, -1):
		var c := items[i]
		if pr.intersects(Rect2(float(c["x"]) - scroll - 9.0, float(c["y"]) - 9.0, 18.0, 18.0)):
			items.remove_at(i)
			coins += 1
	while obstacles.size() > 0 and float(obstacles[0]["x"]) - scroll < -100.0:
		obstacles.remove_at(0)
	while items.size() > 0 and float(items[0]["x"]) - scroll < -100.0:
		items.remove_at(0)
	_update_hud()
	queue_redraw()


func _dist() -> int:
	return int(scroll / PX_PER_M)


func _update_hud() -> void:
	sub.text = "Distance: %d m     Coins: %d" % [_dist(), coins]


func _end_run() -> void:
	state = State.OVER
	var d := _dist()
	if d > best:
		best = d
		new_best = true
	var t := "Run over\nDistance: %d m\nCoins: %d\nBest: %d m" % [d, coins, best]
	if new_best:
		t += "\nNew best"
	t += "\n\nPress Enter"
	label.text = t
	queue_redraw()


func _draw() -> void:
	var bg: Color = COLORS[(_dist() / 500) % COLORS.size()]
	draw_rect(Rect2(0, 0, W, 540), bg)
	draw_rect(Rect2(0, FLOOR_Y, W, 40), Color(0.3, 0.3, 0.35))
	draw_rect(Rect2(0, 0, W, CEIL_Y), Color(0.3, 0.3, 0.35))
	if state == State.TITLE:
		return
	for o in obstacles:
		var col := Color(0.9, 0.3, 0.3) if int(o["kind"]) == 3 else Color(0.8, 0.8, 0.9)
		draw_rect(Rect2(float(o["x"]) - scroll, float(o["y"]), float(o["w"]), float(o["h"])), col)
	for c in items:
		draw_circle(Vector2(float(c["x"]) - scroll, float(c["y"])), 9.0, Color(1, 0.85, 0.1))
	draw_rect(Rect2(PX, py, PS, PS), Color(0.3, 0.9, 0.5))
