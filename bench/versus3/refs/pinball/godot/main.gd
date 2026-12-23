extends Node2D
# The table in pixels of the view. A step is 1/60 s, in eight parts.
const R := 9.0
const LONG := 46.0
const THICK := 7.0
const REST := 0.45
const H := 1.0 / 480.0
const BUMPERS := [Vector3(400, 200, 26), Vector3(540, 190, 26), Vector3(470, 270, 26), Vector3(470, 130, 22)]
const WALLS := [[320, 540, 320, 120], [320, 120, 380, 60], [380, 60, 600, 60], [600, 60, 652, 112], [652, 112, 652, 500], [620, 500, 652, 500], [620, 540, 620, 160], [320, 400, 410, 452], [620, 400, 530, 452]]
const GATE := [620, 160, 652, 112]
const HINGE := [Vector2(410, 456), Vector2(530, 456)]
var mode := "title"
var at := Vector2.ZERO
var v := Vector2.ZERO
var waiting := true
var gate := false
var angle := [REST, REST]
var turning := [0.0, 0.0]
var keys := [false, false]
var balls := 3
var score := 0

func new_ball() -> void:
	at = Vector2(636, 480)
	v = Vector2.ZERO
	waiting = true
	gate = false

func start() -> void:
	mode = "play"
	balls = 3
	score = 0
	new_ball()

func shoot() -> void:
	waiting = false
	v.y = -900 - randf() * 60

func tip(i: int) -> Vector2:
	return HINGE[i] + Vector2(cos(angle[i]) * (1 if i == 0 else -1), sin(angle[i])) * LONG

func against(p: Vector2, r: float, bounce: float, pv := Vector2.ZERO, kick := 0.0) -> bool:
	var d := at.distance_to(p)
	if d >= r or d == 0:
		return false
	var n := (at - p) / d
	var vn := (v - pv).dot(n)
	at = p + n * r
	if vn < 0:
		v -= (1 + bounce) * vn * n
	v += n * kick
	return true

func table_step() -> void:
	for part in 8:
		for i in 2:
			var to := -REST if keys[i] else REST
			var a: float = angle[i]
			angle[i] = move_toward(a, to, 14 * H)
			turning[i] = (angle[i] - a) / H
		if waiting:
			continue
		v.y += 700 * H
		at += v * H
		gate = gate or at.x < 600
		for w in (WALLS + [GATE] if gate else WALLS):
			against(Geometry2D.get_closest_point_to_segment(at, Vector2(w[0], w[1]), Vector2(w[2], w[3])), R + 2, 0.7)
		for b in BUMPERS:
			if against(Vector2(b.x, b.y), R + b.z, 0.6, Vector2.ZERO, 160):
				score += 1
		for i in 2:
			var p := Geometry2D.get_closest_point_to_segment(at, HINGE[i], tip(i))
			var w: float = turning[i] * (1 if i == 0 else -1)
			against(p, R + THICK, 0.2, Vector2(-(p.y - HINGE[i].y), p.x - HINGE[i].x) * w)
	if at.y > 560:
		balls -= 1
		if balls > 0:
			new_ball()
		else:
			mode = "end"

func _unhandled_key_input(e: InputEvent) -> void:
	if not e.pressed or e.echo:
		return
	if e.keycode == KEY_ENTER and mode != "play":
		start()
	elif e.keycode == KEY_SPACE and mode == "play" and waiting:
		shoot()

func _physics_process(_delta: float) -> void:
	keys = [Input.is_key_pressed(KEY_LEFT), Input.is_key_pressed(KEY_RIGHT)]
	if mode == "play":
		table_step()
	queue_redraw()

func say(s: String, y: float, size: int, c := Color("ddd")) -> void:
	draw_string(ThemeDB.fallback_font, Vector2(0, y), s, HORIZONTAL_ALIGNMENT_CENTER, 960, size, c)

func _draw() -> void:
	draw_rect(Rect2(0, 0, 960, 540), Color("14161b"))
	if mode != "play":
		draw_rect(Rect2(280, 150, 400, 50), Color("20D0FF") if mode == "title" else Color("FF30D0"))
		say("Pinball" if mode == "title" else "Score %d" % score, 290, 56)
		say("Enter to play", 340, 24, Color("999"))
		return
	for w in WALLS:
		draw_line(Vector2(w[0], w[1]), Vector2(w[2], w[3]), Color("7b8190"), 4)
	for b in BUMPERS:
		draw_circle(Vector2(b.x, b.y), b.z, Color("FF9020"))
	for i in 2:
		draw_line(HINGE[i], tip(i), Color("20D0FF"), 2 * THICK)
	draw_circle(at, R, Color("FFE020"))
	for i in balls:
		draw_rect(Rect2(900 - i * 26, 10, 18, 18), Color("20D040"))
	if score > 0:
		draw_rect(Rect2(20, 12, minf(800, score * 8), 16), Color("3050FF"))
