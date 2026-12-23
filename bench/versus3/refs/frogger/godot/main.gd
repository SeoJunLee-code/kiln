extends Node2D
const DIRS := {KEY_LEFT: Vector2i.LEFT, KEY_RIGHT: Vector2i.RIGHT, KEY_UP: Vector2i.UP, KEY_DOWN: Vector2i.DOWN}
var mode := "title"
var board := Board.new()

func _unhandled_key_input(e: InputEvent) -> void:
	if not e.pressed or e.echo:
		return
	if e.keycode == KEY_ENTER and mode != "play":
		board = Board.new()
		mode = "play"
	elif DIRS.has(e.keycode) and mode == "play":
		board.hop(DIRS[e.keycode])

func _physics_process(delta: float) -> void:
	if mode == "play":
		board.step(delta)
		if board.over:
			mode = "end"
	queue_redraw()

func say(s: String, y: float, size: int, c := Color("ddd")) -> void:
	draw_string(ThemeDB.fallback_font, Vector2(0, y), s, HORIZONTAL_ALIGNMENT_CENTER, 960, size, c)

func _draw() -> void:
	draw_rect(Rect2(0, 0, 960, 540), Color("101215"))
	if mode != "play":
		draw_rect(Rect2(280, 150, 400, 50), Color("20D0FF") if mode == "title" else Color("FF30D0"))
		say("FROGGER" if mode == "title" else "All home!" if board.lives else "Game over", 290, 56)
		say("Enter to play", 340, 24, Color("999"))
		return
	for band in [[60, 40, "3a3f3a"], [100, 160, "20262e"], [260, 40, "3a3f3a"], [300, 160, "1b1b1e"], [460, 40, "3a3f3a"]]:
		draw_rect(Rect2(80, band[0], 800, band[1]), Color(band[2]))
	for i in 5:
		draw_rect(Rect2(Board.HOMES[i] - 25, 64, 50, 32), Color("FFE020") if board.full[i] else Color("FF30D0"))
	for l in board.lanes:
		for r in l.rects():
			draw_rect(r.intersection(Rect2(80, 60, 800, 440)), Color("FF9020") if l.is_log else Color("FF2020"))
	draw_rect(Rect2(board.frog - Vector2(15, 15), Vector2(30, 30)), Color("20D040"))
	for i in board.lives:
		draw_rect(Rect2(80 + i * 28, 20, 18, 18), Color("3050FF"))
