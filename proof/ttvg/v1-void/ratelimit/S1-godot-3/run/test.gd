extends SceneTree

func _initialize() -> void:
	var m: Node = load("res://main.tscn").instantiate()
	root.add_child(m)
	print("title: ", m.label_center.text.replace("\n", "|"))
	m.start_run()
	for i in 600:
		m._physics_process(1.0 / 60.0)
		if m.state != m.State.PLAY:
			break
	print("state ", m.state, " m=", m.metres(), " things=", m.things.size())
	print(m.label_center.text.replace("\n", "|"), " hud=", m.label_hud.text)
	# determinism + coin/colour check
	m.start_run()
	m.ticks = 3000
	m.scroll = 8100.0
	print("colour idx ", (m.metres() / 500) % 5, " speed ", m.speed())
	m.state = m.State.PAUSED
	var s: float = m.scroll
	m._physics_process(1.0 / 60.0)
	print("paused unchanged ", s == m.scroll)
	quit()
