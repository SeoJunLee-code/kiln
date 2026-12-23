extends SceneTree
func _init() -> void:
	var g = load("res://main.gd").new()
	var ok := true
	for large in [false, true]:
		g.large = large
		g.deal()
		ok = ok and g.cards.size() == (12 if large else 6)
		for c in g.cards:
			ok = ok and g.cards.count(c) == 2
	g.large = false
	g.deal()
	g.cards.assign([0, 1, 0, 1, 2, 2])
	g.click(0)
	g.click(1)
	g.click(2)
	ok = ok and not g.up[2]
	for i in 60:
		g._physics_process(0.0)
	ok = ok and not g.up[0] and not g.up[1]
	for i in [0, 2, 1, 3, 4, 5]:
		g.click(i)
	ok = ok and not g.up.has(false) and g.screen == "play"
	for i in 60:
		g._physics_process(0.0)
	ok = ok and g.screen == "end"
	g.free()
	quit(0 if ok else 1)
