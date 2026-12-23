extends SceneTree
func _init() -> void:
	var g = load("res://main.gd").new()
	var ok := true
	for n in 5:
		g.start()
		for ball in 3:
			g.shoot()
			var i := 0
			while not g.waiting and g.mode == "play" and i < 2700:
				g.table_step()
				ok = ok and g.at.x > 310 and g.at.x < 660 and g.at.y > 50
				i += 1
		ok = ok and g.mode == "end" and g.score > 2
	g.free()
	quit(0 if ok else 1)
