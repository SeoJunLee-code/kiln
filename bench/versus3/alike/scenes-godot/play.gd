extends Page
const COLOURS := [Color("FF2020"), Color("FF9020"), Color("FFE020"), Color("20D040"), Color("3050FF"), Color("FF30D0")]
var cards: Array[ColorRect] = []
var colours: Array[Color] = []
var open: Array[int] = []
var busy := false
var over := false

func build() -> void:
	var large: bool = load("res://menu.gd").is_large()
	var some := COLOURS.duplicate()
	some.shuffle()
	colours.assign(some.slice(0, 6 if large else 3))
	colours.append_array(colours.duplicate())
	colours.shuffle()
	var cols := 4 if large else 3
	for i in colours.size():
		var r := ColorRect.new()
		r.color = Color("20D0FF")
		r.size = Vector2(100, 120)
		r.pivot_offset = r.size / 2
		r.position = Vector2(480 - cols * 60 + 10 + (i % cols) * 120, 270 - colours.size() / cols * 70 + 10 + (i / cols) * 140)
		r.gui_input.connect(clicked.bind(i))
		add_child(r)
		cards.append(r)

func flip(i: int, c: Color) -> void:
	var t := create_tween()
	t.tween_property(cards[i], "scale:x", 0.0, 0.1)
	t.tween_callback(func() -> void: cards[i].color = c)
	t.tween_property(cards[i], "scale:x", 1.0, 0.1)

var up: Dictionary = {}
func clicked(e: InputEvent, i: int) -> void:
	if not (e is InputEventMouseButton and e.pressed and e.button_index == MOUSE_BUTTON_LEFT) or busy or up.has(i):
		return
	up[i] = true
	flip(i, colours[i])
	open.append(i)
	if open.size() < 2:
		return
	var two := open.duplicate()
	open.clear()
	if colours[two[0]] == colours[two[1]] and up.size() < cards.size():
		return
	busy = true
	await get_tree().create_timer(1.0).timeout
	busy = false
	if colours[two[0]] == colours[two[1]]:
		over = true
		for c in cards:
			c.queue_free()
		bar(Color("FF30D0"))
		words("All found", 230, 50)
		words("Enter for a new game, Escape for the menu", 310, 22, Color("999"))
		return
	for n in two:
		up.erase(n)
		flip(n, Color("20D0FF"))

func _unhandled_key_input(e: InputEvent) -> void:
	if e.is_action_pressed("ui_cancel"):
		get_tree().change_scene_to_file("res://menu.tscn")
	elif over and e.is_action_pressed("ui_accept"):
		get_tree().reload_current_scene()
