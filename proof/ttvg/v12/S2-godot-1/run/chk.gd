extends SceneTree
var r
var done := false
func _initialize():
	r = load("res://race.tscn").instantiate()
	root.add_child(r)
func _process(dt):
	if r.n == 0: return false
	for i in range(0, r.n, 4):
		if r.kappa[i] > 0.03: print(int(r.sarr[i]), " R=", int(1.0/r.kappa[i]))
	print("total ", r.total)
	quit()
	return false
