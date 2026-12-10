extends SceneTree
func _init():
	var m = load("res://main.tscn").instantiate()
	root.add_child(m)
	await process_frame
	m.selected = "Blinker"
	var ev = InputEventMouseButton.new()
	ev.button_index = MOUSE_BUTTON_LEFT
	ev.pressed = true
	ev.position = Vector2(5 * 20 + 3, 5 * 20 + 3)
	m._board_input(ev)
	print(m.lbl_alive.text, " sel=", m.selected)
	m._do_step()
	print(m.lbl_gen.text, " ", m.lbl_alive.text, " ", m.cells[6*40+5])
	m._clear(); m._random(); print(m.lbl_alive.text)
	m._undo(); print(m.lbl_alive.text)
	m._clear(); m._do_step(); print(m.lbl_stable.text)
	quit()
