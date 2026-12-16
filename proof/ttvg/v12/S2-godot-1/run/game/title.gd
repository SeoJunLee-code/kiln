extends Control


func _ready() -> void:
	var bg := ColorRect.new()
	bg.color = Color(0.08, 0.1, 0.16)
	bg.set_anchors_preset(Control.PRESET_FULL_RECT)
	add_child(bg)
	var name_lbl := Label.new()
	name_lbl.text = "Lap Race"
	name_lbl.add_theme_font_size_override("font_size", 96)
	name_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	name_lbl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	name_lbl.set_anchors_preset(Control.PRESET_CENTER)
	name_lbl.offset_left = -400.0
	name_lbl.offset_right = 400.0
	name_lbl.offset_top = -140.0
	name_lbl.offset_bottom = -20.0
	add_child(name_lbl)
	var press := Label.new()
	press.text = "Press Enter"
	press.add_theme_font_size_override("font_size", 40)
	press.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	press.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	press.set_anchors_preset(Control.PRESET_CENTER)
	press.offset_left = -300.0
	press.offset_right = 300.0
	press.offset_top = 40.0
	press.offset_bottom = 110.0
	add_child(press)


func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventKey:
		var k := event as InputEventKey
		if k.pressed and not k.echo and (k.keycode == KEY_ENTER or k.keycode == KEY_KP_ENTER):
			get_viewport().set_input_as_handled()
			get_tree().change_scene_to_file("res://race.tscn")
