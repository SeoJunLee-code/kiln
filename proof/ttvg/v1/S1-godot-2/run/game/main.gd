extends Node2D

const W := 960.0
const FLOOR_Y := 500.0
const CEIL_Y := 40.0
const PX := 120.0
const PS := 24.0
const PX_PER_M := 20.0
const BG: Array[Color] = [Color(0.08, 0.1, 0.2), Color(0.2, 0.08, 0.15), Color(0.06, 0.2, 0.15), Color(0.2, 0.17, 0.05)]

enum State { TITLE, PLAY, OVER }
var state := State.TITLE
var paused := false
var best := 0
var py := 0.0
var vy := 0.0
var world_x := 0.0
var ticks := 0
var coins := 0
var next_chunk := 0
var obs: Array[Dictionary] = []
var new_best := false
var label: Label
var small: Label

func _ready() -> void:
	label = Label.new()
	label.position = Vector2(0, 150)
	label.size = Vector2(W, 300)
	label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	label.add_theme_font_size_override("font_size", 32)
	add_child(label)
	small = Label.new()
	small.position = Vector2(16, 6)
	small.add_theme_font_size_override("font_size", 22)
	add_child(small)
	show_title()

func show_title() -> void:
	state = State.TITLE
	label.text = "Thrust Runner\n\nBest: %d m\n\nPress Enter" % best
	small.text = ""
	queue_redraw()

func start_run() -> void:
	state = State.PLAY
	paused = false
	py = (FLOOR_Y + CEIL_Y) / 2.0
	vy = 0.0
	world_x = 0.0
	ticks = 0
	coins = 0
	next_chunk = 0
	obs.clear()
	new_best = false
	label.text = ""
	update_hud()

func speed() -> float:
	return minf(240.0 + 3.0 * ticks / 60.0, 480.0)

func dist() -> int:
	return int(world_x / PX_PER_M)

func update_hud() -> void:
	small.text = "Distance: %d m    Coins: %d" % [dist(), coins]

func gen_chunk(i: int) -> void:
	var r := RandomNumberGenerator.new()
	r.seed = 1000 + i * 7919
	var x := 900.0 + i * 720.0
	var t := r.randi() % 5
	match t:
		0:
			var h := r.randf_range(80, 250)
			obs.append({k = "bar", x = x, y = FLOOR_Y - h, w = 40.0, h = h})
		1:
			var h2 := r.randf_range(80, 250)
			obs.append({k = "bar", x = x, y = CEIL_Y, w = 40.0, h = h2})
		2:
			obs.append({k = "bar", x = x, y = r.randf_range(180, 300), w = 40.0, h = 60.0})
		_:
			obs.append({k = "sweep", x = x, y = 0.0, w = 30.0, h = 56.0, ph = r.randf_range(0, TAU), sp = r.randf_range(1.0, 2.0)})
	var cy := r.randf_range(80, 460)
	for j in 3:
		obs.append({k = "coin", x = x + 190.0 + j * 40.0, y = cy, w = 20.0, h = 20.0})

func sweep_y(o: Dictionary) -> float:
	var s: float = 0.5 + 0.5 * sin(o.ph + o.sp * ticks / 60.0)
	return CEIL_Y + s * (FLOOR_Y - CEIL_Y - o.h)

func rect_of(o: Dictionary) -> Rect2:
	var sx: float = o.x - world_x + PX
	if o.k == "sweep":
		return Rect2(sx, sweep_y(o), o.w, o.h)
	if o.k == "coin":
		return Rect2(sx - 10, o.y - 10, 20, 20)
	return Rect2(sx, o.y, o.w, o.h)

func _physics_process(delta: float) -> void:
	if state != State.PLAY or paused:
		return
	ticks += 1
	var up := Input.is_key_pressed(KEY_SPACE)
	vy += (-1500.0 if up else 900.0) * delta
	vy = clampf(vy, -420.0, 420.0)
	py += vy * delta
	if py < CEIL_Y:
		py = CEIL_Y
		vy = maxf(vy, 0.0)
	if py > FLOOR_Y - PS:
		py = FLOOR_Y - PS
		vy = minf(vy, 0.0)
	world_x += speed() * delta
	while 900.0 + next_chunk * 720.0< world_x + W + 200.0:
		gen_chunk(next_chunk)
		next_chunk += 1
	var pr := Rect2(PX + 4.0, py + 4.0, PS - 8.0, PS - 8.0)
	var keep: Array[Dictionary] = []
	var dead := false
	for o in obs:
		var rc := rect_of(o)
		if rc.end.x < -50.0:
			continue
		if rc.intersects(pr):
			if o.k == "coin":
				coins += 1
				continue
			dead = true
		keep.append(o)
	obs = keep
	if dead:
		end_run()
	update_hud()
	queue_redraw()

func end_run() -> void:
	state = State.OVER
	var d := dist()
	if d > best:
		best = d
		new_best = true
	label.text = "Run over\n\nDistance: %d m\nCoins: %d\nBest: %d m\n%s\nPress Enter" % [d, coins, best, "New best" if new_best else ""]

func _unhandled_key_input(e: InputEvent) -> void:
	var k := e as InputEventKey
	if k == null or not k.pressed or k.echo:
		return
	if k.keycode == KEY_ENTER or k.keycode == KEY_KP_ENTER:
		if state != State.PLAY:
			start_run()
	elif k.keycode == KEY_P and state == State.PLAY:
		paused = not paused
		label.text = "Paused" if paused else ""

func _draw() -> void:
	var idx := (dist() / 500) % BG.size() if state != State.TITLE else 0
	draw_rect(Rect2(0, 0, W, 540), BG[idx])
	draw_rect(Rect2(0, 0, W, CEIL_Y), Color(0.3, 0.3, 0.35))
	draw_rect(Rect2(0, FLOOR_Y, W, 40), Color(0.3, 0.3, 0.35))
	if state == State.TITLE:
		return
	for o in obs:
		var rc := rect_of(o)
		if o.k == "coin":
			draw_circle(rc.get_center(), 10, Color(1, 0.85, 0.1))
		elif o.k == "sweep":
			draw_rect(rc, Color(0.95, 0.3, 0.3))
		else:
			draw_rect(rc, Color(0.6, 0.7, 0.9))
	draw_rect(Rect2(PX, py, PS, PS), Color(0.4, 1, 0.5))
