extends Node2D

const W := 1152.0
const H := 648.0
const CEIL_Y := 48.0
const FLOOR_Y := 600.0
const PX := 120.0
const PW := 24.0
const PH := 32.0
const PX_PER_M := 16.0
const START_SPEED := 240.0
const MAX_SPEED := 560.0
const ACCEL_SPEED := 6.0
const THRUST := 1500.0
const GRAVITY := 1100.0
const MAX_V := 520.0
const DT := 1.0 / 60.0
const COLORS: Array[Color] = [
	Color(0.10, 0.12, 0.25), Color(0.08, 0.25, 0.20), Color(0.30, 0.12, 0.18),
	Color(0.25, 0.20, 0.08), Color(0.18, 0.10, 0.30)]

enum State { TITLE, PLAY, PAUSED, OVER }

var state: State = State.TITLE
var best: int = 0
var rng := RandomNumberGenerator.new()
var scroll := 0.0
var ticks := 0
var py := 0.0
var vy := 0.0
var coins := 0
var next_x := 0.0
# each: kind, x, y, w, h, phase
var things: Array[Dictionary] = []
var label_hud: Label
var label_center: Label
var new_best := false

func _ready() -> void:
	var cl := CanvasLayer.new()
	add_child(cl)
	label_hud = Label.new()
	label_hud.position = Vector2(16, 8)
	label_hud.add_theme_font_size_override("font_size", 24)
	cl.add_child(label_hud)
	label_center = Label.new()
	label_center.size = Vector2(W, H)
	label_center.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	label_center.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	label_center.add_theme_font_size_override("font_size", 36)
	cl.add_child(label_center)
	reset_run()
	show_title()

func reset_run() -> void:
	rng.seed = 12345
	scroll = 0.0
	ticks = 0
	py = (CEIL_Y + FLOOR_Y) * 0.5
	vy = 0.0
	coins = 0
	things.clear()
	next_x = 900.0
	new_best = false

func show_title() -> void:
	state = State.TITLE
	label_hud.text = ""
	label_center.text = "THRUST RUNNER\nBest: %d m\n\nPress Enter" % best
	queue_redraw()

func start_run() -> void:
	reset_run()
	state = State.PLAY
	label_center.text = ""
	label_hud.text = "0 m    Coins: 0"
	queue_redraw()

func speed() -> float:
	return minf(START_SPEED + ACCEL_SPEED * float(ticks) * DT, MAX_SPEED)

func metres() -> int:
	return int(scroll / PX_PER_M)

func add_thing(kind: String, x: float, y: float, w: float, h: float, phase: float) -> void:
	var d: Dictionary = {}
	d["kind"] = kind
	d["x"] = x
	d["y"] = y
	d["w"] = w
	d["h"] = h
	d["phase"] = phase
	things.append(d)

func spawn() -> void:
	var x := next_x
	var r := rng.randi_range(0, 9)
	var mid := (CEIL_Y + FLOOR_Y) * 0.5
	if r < 3:
		var h := rng.randf_range(100.0, 230.0)
		if rng.randi_range(0, 1) == 0:
			add_thing("bar", x, FLOOR_Y - h, 40.0, h, 0.0)
		else:
			add_thing("bar", x, CEIL_Y, 40.0, h, 0.0)
	elif r < 5:
		var top := rng.randf_range(CEIL_Y + 110.0, FLOOR_Y - 110.0 - 80.0)
		add_thing("bar", x, top, 40.0, 80.0, 0.0)
	elif r < 7:
		add_thing("sweeper", x, mid, 30.0, 70.0, rng.randf_range(0.0, TAU))
	else:
		var n := rng.randi_range(3, 5)
		var cy := rng.randf_range(CEIL_Y + 40.0, FLOOR_Y - 40.0)
		for i in n:
			add_thing("coin", x + float(i) * 36.0, cy, 18.0, 18.0, 0.0)
		x += float(n) * 36.0
	next_x = x + rng.randf_range(560.0, 760.0)

func thing_rect(t: Dictionary) -> Rect2:
	var y: float = t["y"]
	var h: float = t["h"]
	if t["kind"] == "sweeper":
		var amp := (FLOOR_Y - CEIL_Y - h) * 0.5
		var mid := (CEIL_Y + FLOOR_Y) * 0.5
		y = mid + amp * sin(float(t["phase"]) + float(ticks) * DT * 1.5) - h * 0.5
	var sx: float = float(t["x"]) - scroll + PX
	return Rect2(sx, y, t["w"], h)

func _physics_process(_d: float) -> void:
	if state != State.PLAY:
		return
	ticks += 1
	scroll += speed() * DT
	if Input.is_key_pressed(KEY_SPACE):
		vy -= THRUST * DT
	else:
		vy += GRAVITY * DT
	vy = clampf(vy, -MAX_V, MAX_V)
	py += vy * DT
	if py < CEIL_Y:
		py = CEIL_Y
		vy = 0.0
	if py > FLOOR_Y - PH:
		py = FLOOR_Y - PH
		vy = 0.0
	while next_x < scroll + W + 100.0:
		spawn()
	var prect := Rect2(PX, py, PW, PH)
	var keep: Array[Dictionary] = []
	var dead := false
	for t in things:
		var rc := thing_rect(t)
		if rc.end.x < -50.0:
			continue
		if t["kind"] == "coin":
			if prect.intersects(rc):
				coins += 1
				continue
		elif prect.intersects(rc):
			dead = true
		keep.append(t)
	things = keep
	label_hud.text = "%d m    Coins: %d" % [metres(), coins]
	if dead:
		end_run()
	queue_redraw()

func end_run() -> void:
	state = State.OVER
	var m := metres()
	if m > best:
		best = m
		new_best = true
	var nb := "New best\n" if new_best else ""
	label_center.text = "Run over\nDistance: %d m\nCoins: %d\nBest: %d m\n%sPress Enter" % [m, coins, best, nb]

func _unhandled_key_input(event: InputEvent) -> void:
	var k := event as InputEventKey
	if k == null or not k.pressed or k.echo:
		return
	if k.keycode == KEY_ENTER or k.keycode == KEY_KP_ENTER:
		if state == State.TITLE or state == State.OVER:
			start_run()
	elif k.keycode == KEY_P:
		if state == State.PLAY:
			state = State.PAUSED
			label_center.text = "Paused"
		elif state == State.PAUSED:
			state = State.PLAY
			label_center.text = ""

func _draw() -> void:
	var ci := (metres() / 500) % COLORS.size()
	draw_rect(Rect2(0, 0, W, H), COLORS[ci])
	draw_rect(Rect2(0, 0, W, CEIL_Y), Color(0.4, 0.4, 0.45))
	draw_rect(Rect2(0, FLOOR_Y, W, H - FLOOR_Y), Color(0.4, 0.4, 0.45))
	for t in things:
		var rc := thing_rect(t)
		if rc.end.x < 0.0 or rc.position.x > W:
			continue
		match t["kind"]:
			"coin":
				draw_circle(rc.get_center(), 9.0, Color(1, 0.85, 0.1))
			"sweeper":
				draw_rect(rc, Color(0.95, 0.3, 0.3))
			_:
				draw_rect(rc, Color(0.7, 0.7, 0.75))
	draw_rect(Rect2(PX, py, PW, PH), Color(0.3, 0.9, 1.0))
