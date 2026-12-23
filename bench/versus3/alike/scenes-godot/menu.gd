extends Page
const SAVE := "user://settings.cfg"
var said: Label
static func is_large() -> bool:
	var f := ConfigFile.new()
	return f.load(SAVE) == OK and f.get_value("game", "large", false)

func build() -> void:
	words("Memory", 60, 50)
	button("Play", Rect2(350, 150, 260, 60), Color("20D040")).pressed.connect(func() -> void: get_tree().change_scene_to_file("res://play.tscn"))
	button("Size", Rect2(350, 230, 260, 60), Color("3050FF"), Color.WHITE).pressed.connect(resize)
	button("Help", Rect2(350, 310, 260, 60), Color("FF9020")).pressed.connect(help)
	words("Large: 12 cards" if is_large() else "Small: 6 cards", 400, 22, Color("bbb"))

func resize() -> void:
	var f := ConfigFile.new()
	f.set_value("game", "large", not is_large())
	f.save(SAVE)
	get_tree().reload_current_scene()

func help() -> void:
	for c in get_children().slice(1):
		c.queue_free()
	words("Rules", 80, 44)
	words("Turn over two cards at a time. Two of one colour stay up. Find all the pairs.", 200, 22, Color("bbb"))
	button("Back", Rect2(400, 380, 160, 50), Color("FFE020")).pressed.connect(func() -> void: get_tree().reload_current_scene())
