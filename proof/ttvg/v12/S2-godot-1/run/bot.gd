extends SceneTree
var r
var f := 0
var maxv := 27.0
func _initialize():
	if OS.get_environment("MAXV") != "":
		maxv = float(OS.get_environment("MAXV"))
	r = load("res://race.tscn").instantiate()
	root.add_child(r)
func _physics_process(dt):
	f += 1
	var p = r.player
	var la := 8.0 + absf(p.speed) * 0.4
	var tg = r.pos_at(p.s + la)
	var to = tg - p.position
	to.y = 0
	var ang = p.fwd().signed_angle_to(to, Vector3.UP)
	Input.action_release("ui_left")
	Input.action_release("ui_right")
	Input.action_release("ui_up")
	Input.action_release("ui_down")
	if ang > 0.03:
		Input.action_press("ui_left")
	elif ang < -0.03:
		Input.action_press("ui_right")
	var v = maxv
	if p.s > 60 and p.s < 175:
		v = 30
	if p.speed < v:
		Input.action_press("ui_up")
	elif p.speed > v + 3:
		Input.action_press("ui_down")
	if f % 300 == 0:
		print(f/60, " s=", int(p.s), " sp=", int(p.speed), " d=", int(p.dist), " lap=", p.laps, " cp=", p.cp_count, " ai=", r.ai.laps, " ", r.lbl_place.text, " pan=", r.panel.visible)
	if r.panel.visible:
		print(r.lbl_panel.text)
		for c in r.cones:
			print("cone ", c.position, " v=", c.linear_velocity.length())
		quit()
	if f > 60*200:
		quit()
	return false
