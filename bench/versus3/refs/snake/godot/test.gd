extends SceneTree
func _init() -> void:
	var g = load("res://main.gd").new()
	g.start()
	var ok: bool = g.body.size() == 3 and g.body[0] == Vector2i(10, 6)
	g.food = Vector2i(0, 0)
	g.turn(Vector2i.LEFT)
	g.tick()
	ok = ok and g.body[0] == Vector2i(11, 6)
	g.food = Vector2i(12, 6)
	g.tick()
	ok = ok and g.score == 1 and g.body.size() == 4
	g.food = Vector2i(0, 0)
	g.turn(Vector2i.UP)
	for i in 6:
		g.tick()
	ok = ok and g.mode == "play"
	g.tick()
	ok = ok and g.mode == "end"
	g.free()
	quit(0 if ok else 1)
