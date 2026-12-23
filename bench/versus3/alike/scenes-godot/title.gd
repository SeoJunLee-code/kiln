extends Page
func build() -> void:
	bar(Color("20D0FF"))
	words("Memory", 230, 50)
	words("Enter to start", 310, 22, Color("999"))

func _unhandled_input(e: InputEvent) -> void:
	if e.is_action_pressed("ui_accept"):
		get_tree().change_scene_to_file("res://menu.tscn")
