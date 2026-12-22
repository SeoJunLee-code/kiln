extends SceneTree
var g
var n := 0
func _initialize() -> void:
	g = load("res://main.tscn").instantiate()
	root.add_child(g)
func _physics_process(_d: float) -> bool:
	n += 1
	if n == 2:
		g.start()
		g.roll = 1
		g.ball.freeze = false
		g.ball.linear_velocity = Vector3(0, 0, -6.5)
	if n > 2 and g.roll == 0:
		quit(0 if g.score >= 4 and g.score <= 10 else 1)
	if n > 600:
		quit(1)
	return false
