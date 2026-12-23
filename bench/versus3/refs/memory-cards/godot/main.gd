extends Node2D
const COLOURS := [Color("FF2020"), Color("FF9020"), Color("FFE020"), Color("20D040"), Color("3050FF"), Color("FF30D0")]
const MENU := {"play": [Rect2(350, 150, 260, 60), Color("20D040")], "size": [Rect2(350, 230, 260, 60), Color("3050FF")], "help": [Rect2(350, 310, 260, 60), Color("FF9020")]}
const BACK := Rect2(400, 380, 160, 50)
const SAVE := "user://size.txt"
var screen := "title"
var large := false
var cards: Array[int] = []
var up: Array[bool] = []
var open: Array[int] = []
var left := 0

func _ready() -> void:
	large = FileAccess.file_exists(SAVE) and FileAccess.get_file_as_string(SAVE) == "large"

func deal() -> void:
	var some := range(6)
	some.shuffle()
	some = some.slice(0, 6 if large else 3)
	cards.assign(some + some)
	cards.shuffle()
	up.resize(cards.size())
	up.fill(false)
	open.clear()
	left = 0
	screen = "play"

func place(i: int) -> Rect2:
	var cols := 4 if large else 3
	var rows := cards.size() / cols
	return Rect2(480 - cols * 60 + 10 + (i % cols) * 120, 270 - rows * 70 + 10 + (i / cols) * 140, 100, 120)

func click(i: int) -> void:
	if up[i] or left > 0:
		return
	up[i] = true
	open.append(i)
	if open.size() < 2:
		return
	if cards[open[0]] != cards[open[1]]:
		left = 60
		return
	open.clear()
	if not up.has(false):
		left = 60

func _physics_process(_delta: float) -> void:
	if screen == "play" and left > 0:
		left -= 1
		if left == 0:
			for i in open:
				up[i] = false
			open.clear()
			if not up.has(false):
				screen = "end"
	queue_redraw()

func _unhandled_input(e: InputEvent) -> void:
	if e is InputEventKey and e.pressed and not e.echo:
		if e.keycode == KEY_ENTER and screen == "title":
			screen = "menu"
		elif e.keycode == KEY_ENTER and screen == "end":
			deal()
		elif e.keycode == KEY_ESCAPE and screen in ["play", "end"]:
			screen = "menu"
	elif e is InputEventMouseButton and e.pressed and e.button_index == MOUSE_BUTTON_LEFT:
		if screen == "menu":
			if MENU.play[0].has_point(e.position):
				deal()
			elif MENU.size[0].has_point(e.position):
				large = not large
				FileAccess.open(SAVE, FileAccess.WRITE).store_string("large" if large else "small")
			elif MENU.help[0].has_point(e.position):
				screen = "help"
		elif screen == "help" and BACK.has_point(e.position):
			screen = "menu"
		elif screen == "play":
			for i in cards.size():
				if place(i).has_point(e.position):
					click(i)

func say(s: String, y: float, size: int, c := Color("ddd")) -> void:
	draw_string(ThemeDB.fallback_font, Vector2(0, y), s, HORIZONTAL_ALIGNMENT_CENTER, 960, size, c)

func _draw() -> void:
	draw_rect(Rect2(0, 0, 960, 540), Color("17191e"))
	match screen:
		"title":
			draw_rect(Rect2(280, 150, 400, 50), Color("20D0FF"))
			say("Memory", 280, 50)
			say("Enter to start", 330, 22, Color("999"))
		"menu":
			say("Memory", 110, 50)
			for k in MENU:
				draw_rect(MENU[k][0], MENU[k][1])
				say(k.capitalize(), MENU[k][0].position.y + 39, 26, Color.BLACK if k != "size" else Color.WHITE)
			say("Large: 12 cards" if large else "Small: 6 cards", 420, 22, Color("bbb"))
		"help":
			say("Rules", 120, 44)
			say("Turn over two cards at a time. Two of one colour stay up.", 220, 22, Color("bbb"))
			say("Find all the pairs.", 260, 22, Color("bbb"))
			draw_rect(BACK, Color("FFE020"))
			say("Back", 413, 24, Color.BLACK)
		"play":
			for i in cards.size():
				draw_rect(place(i), COLOURS[cards[i]] if up[i] else Color("20D0FF"))
		"end":
			draw_rect(Rect2(280, 150, 400, 50), Color("FF30D0"))
			say("All found", 280, 50)
			say("Enter for a new game, Escape for the menu", 330, 22, Color("999"))
