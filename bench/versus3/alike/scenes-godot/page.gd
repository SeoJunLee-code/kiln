class_name Page
extends Control
# What the three scenes share: the ground, words, flat buttons.
func _ready() -> void:
	var ground := ColorRect.new()
	ground.color = Color("17191e")
	ground.set_anchors_preset(PRESET_FULL_RECT)
	add_child(ground)
	build()

func build() -> void:
	pass

func words(text: String, y: float, size: int, c := Color("ddd")) -> void:
	var l := Label.new()
	l.text = text
	l.position = Vector2(0, y)
	l.size = Vector2(960, 40)
	l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	l.add_theme_font_size_override("font_size", size)
	l.add_theme_color_override("font_color", c)
	add_child(l)

func bar(c: Color) -> void:
	var r := ColorRect.new()
	r.color = c
	r.position = Vector2(280, 150)
	r.size = Vector2(400, 50)
	add_child(r)

func button(text: String, at: Rect2, c: Color, letters := Color.BLACK) -> Button:
	var b := Button.new()
	b.text = text
	b.position = at.position
	b.size = at.size
	b.focus_mode = Control.FOCUS_NONE
	var flat := StyleBoxFlat.new()
	flat.bg_color = c
	for s in ["normal", "hover", "pressed", "hover_pressed"]:
		b.add_theme_stylebox_override(s, flat)
	for s in ["font_color", "font_hover_color", "font_pressed_color"]:
		b.add_theme_color_override(s, letters)
	add_child(b)
	return b
