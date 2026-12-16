extends Node2D

enum State { TITLE, RUN, PAUSED, OVER }

const W := 960.0
const H := 540.0
const FLOOR_Y := 492.0
const CEIL_Y := 48.0
const PX := 120.0
const PSIZE := 24.0
const GRAVITY := 900.0
const THRUST := 1600.0
const MAXV := 520.0
const START_SPEED := 240.0
const MAX_SPEED := 600.0
const COLORS := [Color(0.08, 0.1, 0.2), Color(0.2, 0.08, 0.18), Color(0.06, 0.2, 0.15), Color(0.2, 0.15, 0.05)]

var state := State.TITLE
var best := 0
var py := 300.0
var vy := 0.0
var scroll := 0.0
var ticks := 0
var coins := 0
var new_best := false
var obstacles: Array = []
var next_x := 900.0
var rng := RandomNumberGenerator.new()

func _ready() -> void:
	reset_run()

func reset_run() -> void:
	py = (FLOOR_Y + CEIL_Y) / 2.0
	vy = 0.0
	scroll = 0.0
	ticks = 0
	coins = 0
	new_best = false
	obstacles.clear()
	next_x = 900.0
	rng.seed = 12345

func speed() -> float:
	return minf(START_SPEED + ticks * 0.25, MAX_SPEED)

func metres() -> int:
	return int(scroll / 10.0)

func spawn_next() -> void:
	var kind := rng.randi_range(0, 4)
	var x := next_x
	var span := FLOOR_Y - CEIL_Y
	match kind:
		0: # floor bar
			var h := rng.randf_range(80.0, span - 170.0)
			obstacles.append({"t": "bar", "x": x, "y": FLOOR_Y - h, "w": 40.0, "h": h})
			_coin_at(x + 20.0, FLOOR_Y - h - 60.0)
		1: # ceiling bar
			var h2 := rng.randf_range(80.0, span - 170.0)
			obstacles.append({"t": "bar", "x": x, "y": CEIL_Y, "w": 40.0, "h": h2})
			_coin_at(x + 20.0, CEIL_Y + h2 + 60.0)
		2: # floating bar
			var h3 := rng.randf_range(60.0, 120.0)
			var y3 := rng.randf_range(CEIL_Y + 90.0, FLOOR_Y - 90.0 - h3)
			obstacles.append({"t": "bar", "x": x, "y": y3, "w": 40.0, "h": h3})
		_: # sweeper
			obstacles.append({"t": "sweep", "x": x, "y": 0.0, "w": 36.0, "h": 90.0, "ph": rng.randf_range(0.0, TAU)})
			_coin_at(x + 18.0, rng.randf_range(CEIL_Y + 40.0, FLOOR_Y - 40.0))
	next_x += rng.randf_range(380.0, 520.0)

func _coin_at(x: float, y: float) -> void:
	obstacles.append({"t": "coin", "x": x - 8.0, "y": y - 8.0, "w": 16.0, "h": 16.0})

func rect_of(o: Dictionary) -> Rect2:
	var y: float = o["y"]
	if o["t"] == "sweep":
		var mid := (CEIL_Y + FLOOR_Y) / 2.0
		var amp: float = (FLOOR_Y - CEIL_Y - o["h"]) / 2.0
		y = mid - o["h"] / 2.0 + amp * sin(ticks * 0.03 + o["ph"])
	return Rect2(o["x"] - scroll + PX, y, o["w"], o["h"])

func _physics_process(_dt: float) -> void:
	if state == State.RUN:
		step(1.0 / 60.0)
	queue_redraw()

func step(dt: float) -> void:
	ticks += 1
	scroll += speed() * dt
	if Input.is_key_pressed(KEY_SPACE):
		vy -= THRUST * dt
	else:
		vy += GRAVITY * dt
	vy = clampf(vy, -MAXV, MAXV)
	py += vy * dt
	if py < CEIL_Y:
		py = CEIL_Y
		vy = 0.0
	if py > FLOOR_Y - PSIZE:
		py = FLOOR_Y - PSIZE
		vy = 0.0
	while next_x < scroll + W + 100.0:
		spawn_next()
	var pr := Rect2(PX, py, PSIZE, PSIZE)
	var keep: Array = []
	for o in obstacles:
		var r := rect_of(o)
		if r.end.x < -50.0:
			continue
		if r.intersects(pr):
			if o["t"] == "coin":
				coins += 1
				continue
			end_run()
		keep.append(o)
	obstacles = keep

func end_run() -> void:
	state = State.OVER
	if metres() > best:
		best = metres()
		new_best = true

func _unhandled_key_input(e: InputEvent) -> void:
	if not (e is InputEventKey) or not e.pressed or e.echo:
		return
	match e.keycode:
		KEY_ENTER, KEY_KP_ENTER:
			if state == State.TITLE or state == State.OVER:
				reset_run()
				state = State.RUN
		KEY_P:
			if state == State.RUN:
				state = State.PAUSED
			elif state == State.PAUSED:
				state = State.RUN

func _txt(s: String, pos: Vector2, size: int, col := Color.WHITE) -> void:
	var f := ThemeDB.fallback_font
	var w := f.get_string_size(s, HORIZONTAL_ALIGNMENT_LEFT, -1, size).x
	draw_string(f, Vector2(pos.x - w / 2.0, pos.y), s, HORIZONTAL_ALIGNMENT_LEFT, -1, size, col)

func _draw() -> void:
	draw_rect(Rect2(0, 0, W, H), COLORS[(metres() / 500) % COLORS.size()])
	draw_rect(Rect2(0, 0, W, CEIL_Y), Color(0.3, 0.3, 0.35))
	draw_rect(Rect2(0, FLOOR_Y, W, H - FLOOR_Y), Color(0.3, 0.3, 0.35))
	for o in obstacles:
		var r := rect_of(o)
		if o["t"] == "coin":
			draw_circle(r.get_center(), 8.0, Color(1, 0.85, 0.1))
		elif o["t"] == "sweep":
			draw_rect(r, Color(0.9, 0.3, 0.3))
		else:
			draw_rect(r, Color(0.7, 0.7, 0.8))
	draw_rect(Rect2(PX, py, PSIZE, PSIZE), Color(0.3, 0.9, 1.0))
	if state == State.TITLE:
		_txt("Thrust Runner", Vector2(W / 2, 190), 56)
		_txt("Best: %d m" % best, Vector2(W / 2, 250), 28)
		_txt("Press Enter", Vector2(W / 2, 310), 32)
		return
	_txt("Distance: %d m" % metres(), Vector2(160, 34), 24)
	_txt("Coins: %d" % coins, Vector2(W - 100, 34), 24)
	if state == State.PAUSED:
		_txt("Paused", Vector2(W / 2, 270), 56)
	elif state == State.OVER:
		draw_rect(Rect2(W / 2 - 220, 110, 440, 300), Color(0, 0, 0, 0.8))
		_txt("Run over", Vector2(W / 2, 170), 48)
		_txt("Distance: %d m" % metres(), Vector2(W / 2, 230), 28)
		_txt("Coins: %d" % coins, Vector2(W / 2, 270), 28)
		_txt("Best: %d m" % best, Vector2(W / 2, 310), 28)
		if new_best:
			_txt("New best", Vector2(W / 2, 350), 32, Color(1, 0.85, 0.1))
		_txt("Press Enter", Vector2(W / 2, 390), 24)
