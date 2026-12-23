extends SceneTree
func _init() -> void:
	var B = load("res://board.gd")
	var b = B.new()
	b.hop(Vector2i.LEFT)
	b.hop(Vector2i.DOWN)
	var ok: bool = b.frog.x == 420 and b.row == 11
	b = B.new()
	b.hop(Vector2i.UP)
	for i in 900:
		if b.lives == 3:
			b.step(1 / 60.0)
	ok = ok and b.lives == 2 and b.row == 11
	b = B.new()
	b.row = 2
	b.frog.x = 160
	b.hop(Vector2i.UP)
	ok = ok and b.full[0] and b.row == 11
	quit(0 if ok else 1)
