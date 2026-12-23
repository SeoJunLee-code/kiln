extends Node2D
const W := 20
const H := 12
const C := 40
const O := Vector2(80, 50)
const DIRS := {KEY_LEFT: Vector2i.LEFT, KEY_RIGHT: Vector2i.RIGHT, KEY_UP: Vector2i.UP, KEY_DOWN: Vector2i.DOWN}
var mode := "title"
var body: Array[Vector2i] = []
var dir := Vector2i.RIGHT
var next := Vector2i.RIGHT
var food := Vector2i.ZERO
var score := 0
var n := 0
var paused := false

func start() -> void:
	body = [Vector2i(10, 6), Vector2i(9, 6), Vector2i(8, 6)]
	dir = Vector2i.RIGHT
	next = dir
	score = 0
	n = 0
	paused = false
	feed()
	mode = "play"

func feed() -> void:
	var free: Array[Vector2i] = []
	for x in W:
		for y in H:
			if not body.has(Vector2i(x, y)):
				free.append(Vector2i(x, y))
	food = free.pick_random()

func turn(d: Vector2i) -> void:
	if d != -dir:
		next = d

func tick() -> void:
	dir = next
	var head := body[0] + dir
	var ate := head == food
	var rest: Array[Vector2i] = body.duplicate() if ate else body.slice(0, -1)
	if not Rect2i(0, 0, W, H).has_point(head) or rest.has(head):
		mode = "end"
		return
	rest.push_front(head)
	body = rest
	if ate:
		score += 1
		feed()

func _unhandled_key_input(e: InputEvent) -> void:
	if not e.pressed or e.echo:
		return
	if e.keycode == KEY_ENTER and mode != "play":
		start()
	elif e.keycode == KEY_P and mode == "play":
		paused = not paused
	elif DIRS.has(e.keycode) and mode == "play" and not paused:
		turn(DIRS[e.keycode])

func _physics_process(_delta: float) -> void:
	if mode == "play" and not paused:
		n += 1
		if n % 8 == 0:
			tick()
	queue_redraw()

func say(s: String, y: float, size: int, c := Color("ddd")) -> void:
	draw_string(ThemeDB.fallback_font, Vector2(0, y), s, HORIZONTAL_ALIGNMENT_CENTER, 960, size, c)

func cell(p: Vector2i, c: Color, m := 4) -> void:
	draw_rect(Rect2(O + Vector2(p * C) + Vector2(m, m), Vector2(C - 2 * m, C - 2 * m)), c)

func _draw() -> void:
	draw_rect(Rect2(0, 0, 960, 540), Color("15171c"))
	if mode == "title":
		draw_rect(Rect2(280, 150, 400, 50), Color("20D0FF"))
		say("SNAKE", 280, 60)
		say("Enter to start", 340, 24, Color("999"))
		return
	draw_rect(Rect2(O, Vector2(W * C, H * C)), Color("23262d"))
	cell(food, Color("FF2020"), 7)
	for i in range(1, body.size()):
		cell(body[i], Color("20D040"))
	cell(body[0], Color("FFE020"))
	for i in score:
		draw_rect(Rect2(80 + i * 22, 16, 16, 16), Color("3050FF"))
	if paused:
		say("Paused", 290, 48)
	if mode == "end":
		draw_rect(Rect2(280, 200, 400, 50), Color("FF30D0"))
		say("Game over: %d" % score, 310, 40)
		say("Enter for a new game", 350, 22, Color("bbb"))
