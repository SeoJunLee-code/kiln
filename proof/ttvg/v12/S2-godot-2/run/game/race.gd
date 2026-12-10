extends Node3D

enum { COUNT, RACE, FIN }
const AI_MAX := 35.0
const CORNER_V := 15.0
const RAMP_X0 := 60.0
const RAMP_X1 := 72.0
const GAP_X1 := 90.0

var state := COUNT
var t_count := 0.0
var race_t := 0.0
var player: Car
var ai: Car
var cam: Camera3D
var cam_h := -PI / 2.0
var corner_s: Array[float] = []
var player_place := 1
var l_lap: Label
var l_time: Label
var l_place: Label
var l_speed: Label
var l_count: Label
var panel: Control
var l_panel: Label

func _ready() -> void:
	Track.setup()
	for i in range(1, Track.PTS.size()):
		corner_s.append(Track.cum[i])
	_build_world()
	_build_cars()
	_build_hud()

func mat(c: Color) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = c
	return m

func add_box(center: Vector3, size: Vector3, yaw: float, col: Color, solid: bool, group := "") -> void:
	var n: Node3D
	if solid:
		var sb := StaticBody3D.new()
		sb.collision_layer = 1
		sb.collision_mask = 0
		var cs := CollisionShape3D.new()
		var sh := BoxShape3D.new()
		sh.size = size
		cs.shape = sh
		sb.add_child(cs)
		n = sb
	else:
		n = Node3D.new()
	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = size
	bm.material = mat(col)
	mi.mesh = bm
	n.add_child(mi)
	n.position = center
	n.rotation.y = yaw
	if group != "":
		n.add_to_group(group)
	add_child(n)

func piece(i: int, t0: float, t1: float, width: float, y: float, h: float, col: Color, solid: bool) -> void:
	var a := Track.a_of(i)
	var d := Track.dir_of(i)
	var m := a + d * (t0 + t1) * 0.5
	add_box(Vector3(m.x, y, m.y), Vector3(width, h, t1 - t0), atan2(-d.x, -d.y), col, solid)

func wall_end(i: int, side: float, at_end: bool) -> float:
	var n := Track.PTS.size()
	var da := Track.dir_of(i) if at_end else Track.dir_of((i + n - 1) % n)
	var db := Track.dir_of(i + 1) if at_end else Track.dir_of(i)
	var k := 0.0
	if at_end:
		k = db.dot(Vector2(-da.y, da.x))
	else:
		k = (-da).dot(Vector2(-db.y, db.x))
	if absf(k) < 0.01:
		return 0.5 if at_end else -0.5
	var inner := signf(k) == side
	if at_end:
		return -Track.WALL if inner else Track.WALL + 0.5
	return Track.WALL if inner else -Track.WALL - 0.5

func _build_world() -> void:
	var env := Environment.new()
	env.background_mode = Environment.BG_COLOR
	env.background_color = Color(0.5, 0.7, 0.95)
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color(0.7, 0.7, 0.75)
	var we := WorldEnvironment.new()
	we.environment = env
	add_child(we)
	var sun := DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-55, 30, 0)
	add_child(sun)
	# pit floor under the gap
	add_box(Vector3(50, -8.5, -50), Vector3(500, 1, 500), 0.0, Color(0.1, 0.1, 0.1), true)
	var ground := Color(0.36, 0.3, 0.16)
	var road := Color(0.22, 0.22, 0.25)
	var wallc := Color(0.85, 0.85, 0.9)
	for i in Track.PTS.size():
		var l := Track.lens[i]
		if i == 0:
			piece(i, -12.0, RAMP_X1, 24.0, -0.5, 1.0, ground, true)
			piece(i, GAP_X1, l + 12.0, 24.0, -0.5, 1.0, ground, true)
			piece(i, -7.0, RAMP_X0, 14.0, 0.0, 0.02, road, false)
			piece(i, GAP_X1, l + 7.0, 14.0, 0.0, 0.02, road, false)
		else:
			piece(i, -12.0, l + 12.0, 24.0, -0.5, 1.0, ground, true)
			piece(i, -7.0, l + 7.0, 14.0, 0.0, 0.02, road, false)
		for side: float in [-1.0, 1.0]:
			var s0 := wall_end(i, side, false)
			var s1 := l + wall_end(i, side, true)
			var d := Track.dir_of(i)
			var nrm := Vector2(-d.y, d.x)
			var m := Track.a_of(i) + d * (s0 + s1) * 0.5 + nrm * side * Track.WALL
			add_box(Vector3(m.x, 1.25, m.y), Vector3(1.0, 2.5, s1 - s0), atan2(-d.x, -d.y), wallc, true, "wall")
	# start line
	add_box(Vector3(0, 0.02, 0), Vector3(14, 0.02, 1.0), 0.0, Color.WHITE, false)
	# ramp
	var ang := atan2(2.0, RAMP_X1 - RAMP_X0)
	var rl := (RAMP_X1 - RAMP_X0) / cos(ang)
	var ramp := StaticBody3D.new()
	ramp.collision_layer = 1
	ramp.collision_mask = 0
	var cs := CollisionShape3D.new()
	var sh := BoxShape3D.new()
	sh.size = Vector3(rl, 0.5, 14.0)
	cs.shape = sh
	ramp.add_child(cs)
	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = sh.size
	bm.material = mat(Color(0.9, 0.6, 0.1))
	mi.mesh = bm
	ramp.add_child(mi)
	var mid := (RAMP_X0 + RAMP_X1) * 0.5
	ramp.position = Vector3(mid + 0.25 * sin(ang), 1.0 - 0.25 * cos(ang), 0)
	ramp.rotation.z = ang
	add_child(ramp)
	# cones
	for p in [Vector2(25, 3), Vector2(35, -3), Vector2(8, -3), Vector2(45, 3), Vector2(110, 3), Vector2(142, -40), Vector2(137, -75), Vector2(100, -103), Vector2(70, -97), Vector2(50, -75), Vector2(10, -48)]:
		add_cone(p.x, p.y)

func add_cone(x: float, z: float) -> void:
	var rb := RigidBody3D.new()
	rb.collision_layer = 2
	rb.collision_mask = 3
	rb.mass = 0.5
	rb.linear_damp = 0.6
	rb.angular_damp = 1.0
	var pm := PhysicsMaterial.new()
	pm.friction = 0.8
	pm.bounce = 0.1
	rb.physics_material_override = pm
	var cs := CollisionShape3D.new()
	var cy := CylinderShape3D.new()
	cy.radius = 0.4
	cy.height = 0.9
	cs.shape = cy
	rb.add_child(cs)
	var mi := MeshInstance3D.new()
	var cm := CylinderMesh.new()
	cm.top_radius = 0.0
	cm.bottom_radius = 0.45
	cm.height = 0.9
	cm.material = mat(Color(1.0, 0.45, 0.05))
	mi.mesh = cm
	rb.add_child(mi)
	rb.add_to_group("cones")
	rb.position = Vector3(x, 0.47, z)
	add_child(rb)

func _build_cars() -> void:
	player = Car.new()
	player.body_color = Color(0.2, 0.4, 1.0)
	player.position = Vector3(-8, 0.1, -3)
	add_child(player)
	ai = Car.new()
	ai.is_ai = true
	ai.body_color = Color(0.9, 0.15, 0.15)
	ai.position = Vector3(-8, 0.1, 3)
	add_child(ai)
	cam = Camera3D.new()
	cam.far = 800.0
	cam.fov = 70.0
	add_child(cam)
	cam.global_position = player.position + Vector3(-9, 4.5, 0)
	cam.current = true

func _label(size: int, pos_preset: int) -> Label:
	var l := Label.new()
	l.add_theme_font_size_override("font_size", size)
	l.add_theme_color_override("font_outline_color", Color.BLACK)
	l.add_theme_constant_override("outline_size", 8)
	l.set_anchors_preset(pos_preset)
	if pos_preset == Control.PRESET_TOP_RIGHT or pos_preset == Control.PRESET_BOTTOM_RIGHT:
		l.offset_left = -320
		l.offset_right = -20
		l.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	elif pos_preset == Control.PRESET_CENTER_TOP:
		l.offset_left = -150
		l.offset_right = 150
		l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	else:
		l.offset_left = 20
		l.offset_right = 320
	if pos_preset == Control.PRESET_BOTTOM_RIGHT:
		l.offset_top = -80
		l.offset_bottom = -20
	else:
		l.offset_top = 10
		l.offset_bottom = 70
	return l

func _build_hud() -> void:
	var cl := CanvasLayer.new()
	add_child(cl)
	l_lap = _label(36, Control.PRESET_TOP_LEFT)
	l_time = _label(36, Control.PRESET_CENTER_TOP)
	l_place = _label(36, Control.PRESET_TOP_RIGHT)
	l_speed = _label(36, Control.PRESET_BOTTOM_RIGHT)
	for l in [l_lap, l_time, l_place, l_speed]:
		cl.add_child(l)
	l_lap.text = "Lap 1/3"
	l_time.text = "0.0"
	l_place.text = "1st"
	l_speed.text = "0 km/h"
	l_count = Label.new()
	l_count.set_anchors_preset(Control.PRESET_FULL_RECT)
	l_count.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	l_count.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	l_count.add_theme_font_size_override("font_size", 160)
	l_count.add_theme_color_override("font_outline_color", Color.BLACK)
	l_count.add_theme_constant_override("outline_size", 16)
	l_count.text = "3"
	cl.add_child(l_count)
	panel = CenterContainer.new()
	panel.set_anchors_preset(Control.PRESET_FULL_RECT)
	var pc := PanelContainer.new()
	l_panel = Label.new()
	l_panel.add_theme_font_size_override("font_size", 40)
	l_panel.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	pc.add_child(l_panel)
	panel.add_child(pc)
	panel.visible = false
	cl.add_child(panel)

func ordinal(p: int) -> String:
	return "1st" if p == 1 else "2nd"

func progress(c: Car) -> float:
	var v := c.laps * Track.total + c.s
	if c.cp == 0 and c.s > Track.total * 0.5:
		v -= Track.total
	return v

func update_progress(c: Car) -> void:
	if c.finished:
		return
	var L := Track.total
	var nxt := c.cp + 1
	if nxt < 8:
		var g := nxt * L / 8.0
		if c.s >= g and c.s <= g + L / 10.0:
			c.cp = nxt
	elif c.s < L / 10.0:
		c.lap_times.append(race_t - c.lap_start)
		c.lap_start = race_t
		c.laps += 1
		c.cp = 0
		if c.laps >= 3:
			c.finished = true
			c.finish_time = race_t

func ai_drive(c: Car, dt: float) -> void:
	if c.finished:
		c.in_throttle = -1.0 if c.speed > 0.5 else 0.0
		c.in_steer = 0.0
		return
	var p2 := Vector2(c.position.x, c.position.z)
	var tp := Track.point_at(c.s + 14.0 + c.speed * 0.3)
	var d := tp - p2
	var want := atan2(-d.x, -d.y)
	c.in_steer = clampf(wrapf(want - c.heading, -PI, PI) * 2.5, -1.0, 1.0)
	var vt := AI_MAX
	for cs in corner_s:
		var ds := fposmod(cs - c.s + 20.0, Track.total) - 20.0
		if ds > -12.0 and ds < 45.0:
			vt = minf(vt, lerpf(CORNER_V, AI_MAX, clampf((ds - 5.0) / 40.0, 0.0, 1.0)))
	if c.speed < vt:
		c.in_throttle = 1.0
	elif c.speed > vt + 3.0:
		c.in_throttle = -1.0
	else:
		c.in_throttle = 0.0
	if absf(c.speed) < 2.0 and c.fall_t < 0.0:
		c.stuck_t += dt
		if c.stuck_t > 1.5:
			c.stuck_t = 0.0
			var pt := Track.point_at(c.s)
			var dd := Track.dir_of(Track.seg_at(c.s))
			c.position = Vector3(pt.x, 0.1, pt.y)
			c.heading = atan2(-dd.x, -dd.y)
			c.speed = 0.0
	else:
		c.stuck_t = 0.0

func _physics_process(dt: float) -> void:
	match state:
		COUNT:
			t_count += dt
			if t_count >= 3.0:
				state = RACE
				race_t = 0.0
				player.active = true
				ai.active = true
				l_count.text = "Go"
			else:
				l_count.text = str(3 - int(t_count))
		RACE, FIN:
			if state == RACE:
				race_t += dt
			ai_drive(ai, dt)
			update_progress(player)
			update_progress(ai)
			if race_t > 1.0:
				l_count.text = ""
			if state == RACE:
				if ai.finished:
					player_place = 2
				else:
					player_place = 1 if progress(player) >= progress(ai) else 2
				l_lap.text = "Lap %d/3" % mini(player.laps + 1, 3)
				l_time.text = "%.1f" % race_t
				l_place.text = ordinal(player_place)
				if player.finished:
					state = FIN
					player_place = 2 if ai.finished else 1
					l_place.text = ordinal(player_place)
					var t := "Finished\n%s\nTotal %.1f s\n" % [ordinal(player_place), player.finish_time]
					for i in 3:
						t += "Lap %d  %.1f s\n" % [i + 1, player.lap_times[i]]
					t += "\nPress Enter"
					l_panel.text = t
					panel.visible = true
			l_speed.text = "%d km/h" % int(absf(player.speed) * 3.0)

func _process(dt: float) -> void:
	cam_h = lerp_angle(cam_h, player.heading, 1.0 - exp(-6.0 * dt))
	var f := Vector3(-sin(cam_h), 0, -cos(cam_h))
	var target := player.global_position - f * 9.0 + Vector3(0, 4.5, 0)
	cam.global_position = cam.global_position.lerp(target, 1.0 - exp(-12.0 * dt))
	cam.look_at(player.global_position + Vector3(0, 1.0, 0) + f * 8.0)

func _unhandled_input(event: InputEvent) -> void:
	if state == FIN and event is InputEventKey and event.pressed and not event.echo:
		if event.keycode == KEY_ENTER or event.keycode == KEY_KP_ENTER:
			get_tree().change_scene_to_file("res://title.tscn")
