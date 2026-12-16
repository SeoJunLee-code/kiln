extends SceneTree
func _init():
	var m = load("res://main.tscn").instantiate()
	root.add_child(m)
	await process_frame
	var b = m.board
	m._on_press(Vector2i(1,1)); m._on_drag(Vector2i(2,1)); m.painting=false
	print("alive ", b.cells.count(1))
	m.do_clear(); m.selected="Glider"; m._on_press(Vector2i(38,28))
	print("glider ", b.cells.count(1))
	for i in 8: m.advance()
	print("gen ", m.generation, " alive ", b.cells.count(1))
	m.do_clear(); m.selected="Block"; m._on_press(Vector2i(5,5)); m.advance()
	print("stable ", m.stable)
	m.do_random(); print("rand ", b.cells.count(1))
	m.do_undo(); m.do_undo(); print("undo ", b.cells.count(1), " ", m.undo_stack.size())
	await process_frame
	print(m.lbl_gen.text, "|", m.lbl_stable.text)
	quit()
