extends Control


func _ready() -> void:
	var bg := ColorRect.new()
	bg.color = Color(0.08, 0.1, 0.18)
	bg.set_anchors_preset(Control.PRESET_FULL_RECT)
	add_child(bg)
	var t := Label.new()
	t.text = "Lap Race"
	t.add_theme_font_size_override("font_size", 96)
	t.position = Vector2(0, 200)
	t.size = Vector2(1280, 120)
	t.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	add_child(t)
	var p := Label.new()
	p.text = "Press Enter"
	p.add_theme_font_size_override("font_size", 40)
	p.position = Vector2(0, 400)
	p.size = Vector2(1280, 60)
	p.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	add_child(p)


func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventKey:
		var k := event as InputEventKey
		if k.pressed and not k.echo and (k.keycode == KEY_ENTER or k.keycode == KEY_KP_ENTER):
			get_tree().change_scene_to_file("res://race.tscn")
