class_name Race
extends Node3D

const ROAD_HALF := 11.0
const WALL_HALF := 16.0
const RAMP_S0 := 140.0
const RAMP_S1 := 152.0
const GAP_S1 := 160.0
const RAMP_H := 2.5
const LAPS := 3
const NCP := 10
const INTERVAL := 4.0
const AI_TOP := 21.0
const AI_LAT := 11.0

var pts := PackedVector3Array()
var tans := PackedVector3Array()
var a2 := PackedVector2Array()
var ab2 := PackedVector2Array()
var l2 := PackedFloat32Array()
var sarr := PackedFloat32Array()
var seglen := PackedFloat32Array()
var kappa := PackedFloat32Array()
var total := 0.0
var n := 0

var player: Car
var ai: Car
var cam: Camera3D
var cam_h := 0.0
var cones: Array[RigidBody3D] = []
var phase := 0
var t_cd := 0.0
var race_t := 0.0
var shown_t := 0.0
var go_t := 0.0

var lbl_lap: Label
var lbl_time: Label
var lbl_place: Label
var lbl_speed: Label
var lbl_cd: Label
var panel: PanelContainer
var lbl_panel: Label


func _ready() -> void:
	_build_track()
	_build_world()
	_build_cars()
	_build_cones()
	_build_hud()
	cam = Camera3D.new()
	cam.far = 1500.0
	cam.current = true
	add_child(cam)
	cam_h = player.heading
	_update_camera(1.0)


# ---------------------------------------------------------------- track data

func _build_track() -> void:
	var ctrl: Array[Vector2] = [
		Vector2(-100, 0), Vector2(0, 0), Vector2(100, 0), Vector2(200, 0),
		Vector2(262, 38), Vector2(262, 120), Vector2(205, 170), Vector2(110, 170),
		Vector2(55, 222), Vector2(55, 285), Vector2(-55, 335), Vector2(-170, 250),
		Vector2(-170, 70), Vector2(-150, 0), Vector2(-125, 0),
	]
	var curve := Curve3D.new()
	curve.bake_interval = INTERVAL
	var m := ctrl.size()
	for i in m + 1:
		var c := ctrl[i % m]
		var prev := ctrl[(i - 1 + m) % m]
		var nxt := ctrl[(i + 1) % m]
		var tg := (nxt - prev) / 6.0
		var h := Vector3(tg.x, 0.0, tg.y)
		curve.add_point(Vector3(c.x, 0.0, c.y), -h, h)
	var bp := curve.get_baked_points()
	pts = bp
	pts.remove_at(pts.size() - 1)
	n = pts.size()
	sarr.resize(n)
	seglen.resize(n)
	l2.resize(n)
	tans.resize(n)
	kappa.resize(n)
	var cum := 0.0
	for i in n:
		var p := pts[i]
		p.y = 0.0
		pts[i] = p
	for i in n:
		var nx := pts[(i + 1) % n]
		sarr[i] = cum
		seglen[i] = pts[i].distance_to(nx)
		l2[i] = seglen[i] * seglen[i]
		cum += seglen[i]
		a2.append(Vector2(pts[i].x, pts[i].z))
		ab2.append(Vector2(nx.x - pts[i].x, nx.z - pts[i].z))
		tans[i] = (nx - pts[(i - 1 + n) % n]).normalized()
	total = cum
	var raw := PackedFloat32Array()
	raw.resize(n)
	for i in n:
		var d1 := (pts[i] - pts[(i - 1 + n) % n]).normalized()
		var d2 := (pts[(i + 1) % n] - pts[i]).normalized()
		raw[i] = d1.angle_to(d2) / INTERVAL
	for i in n:
		var acc := 0.0
		for j in range(-3, 4):
			acc += raw[(i + j + n) % n]
		kappa[i] = acc / 7.0


func _seg_of(sv: float) -> int:
	var i := sarr.bsearch(fposmod(sv, total)) - 1
	return clampi(i, 0, n - 1)


func pos_at(sv: float) -> Vector3:
	var ss := fposmod(sv, total)
	var i := _seg_of(ss)
	var t := clampf((ss - sarr[i]) / seglen[i], 0.0, 1.0)
	return pts[i].lerp(pts[(i + 1) % n], t)


func tan_at(sv: float) -> Vector3:
	var ss := fposmod(sv, total)
	var i := _seg_of(ss)
	var t := clampf((ss - sarr[i]) / seglen[i], 0.0, 1.0)
	return tans[i].lerp(tans[(i + 1) % n], t).normalized()


func left_of(t: Vector3) -> Vector3:
	return Vector3(t.z, 0.0, -t.x)


func heading_of(t: Vector3) -> float:
	return atan2(-t.x, -t.z)


func locate(c: Car) -> void:
	var p := Vector2(c.position.x, c.position.z)
	var best := 1.0e20
	var bi := 0
	var bt := 0.0
	for i in n:
		var a := a2[i]
		var t := clampf((p - a).dot(ab2[i]) / l2[i], 0.0, 1.0)
		var d := (a + ab2[i] * t).distance_squared_to(p)
		if d < best:
			best = d
			bi = i
			bt = t
	c.s = sarr[bi] + bt * seglen[bi]
	c.dist = sqrt(best)
	c.track_tan = tans[bi].lerp(tans[(bi + 1) % n], bt).normalized()


func ground_h(c: Car) -> float:
	if c.s >= RAMP_S0 and c.s < RAMP_S1:
		return (c.s - RAMP_S0) / (RAMP_S1 - RAMP_S0) * RAMP_H
	if c.s >= RAMP_S1 and c.s < GAP_S1:
		return Car.VOID
	return 0.0


func ramp_slope(c: Car) -> float:
	if c.s >= RAMP_S0 and c.s < RAMP_S1:
		return RAMP_H / (RAMP_S1 - RAMP_S0)
	return 0.0


func place_on(c: Car, sv: float, lat: float) -> void:
	var t := tan_at(sv)
	c.position = pos_at(sv) + left_of(t) * lat
	c.heading = heading_of(t)
	c.speed = 0.0
	c.vy = 0.0
	c.grounded = true
	c.fall_t = -1.0
	c.velocity = Vector3.ZERO
	c.rotation.y = c.heading


func respawn(c: Car) -> void:
	place_on(c, RAMP_S0 - 18.0, 0.0)


# ---------------------------------------------------------------- world

func _mat(col: Color) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = col
	m.cull_mode = BaseMaterial3D.CULL_DISABLED
	return m


func _ranges(sa: float, sb: float) -> Array[Vector2]:
	var out: Array[Vector2] = []
	if sb <= RAMP_S1 or sa >= GAP_S1:
		out.append(Vector2(0.0, 1.0))
		return out
	if sa < RAMP_S1:
		out.append(Vector2(0.0, (RAMP_S1 - sa) / (sb - sa)))
	if sb > GAP_S1:
		out.append(Vector2((GAP_S1 - sa) / (sb - sa), 1.0))
	return out


func _strip(half: float, y: float, col: Color) -> void:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	st.set_normal(Vector3.UP)
	for i in n:
		var j := (i + 1) % n
		var ln := left_of(tans[i])
		var lm := left_of(tans[j])
		for r in _ranges(sarr[i], sarr[i] + seglen[i]):
			var pa := pts[i].lerp(pts[j], r.x)
			var pb := pts[i].lerp(pts[j], r.y)
			var na := ln.lerp(lm, r.x).normalized() * half
			var nb := ln.lerp(lm, r.y).normalized() * half
			var v0 := pa + na + Vector3(0, y, 0)
			var v1 := pa - na + Vector3(0, y, 0)
			var v2 := pb - nb + Vector3(0, y, 0)
			var v3 := pb + nb + Vector3(0, y, 0)
			for v in [v0, v1, v2, v0, v2, v3]:
				st.add_vertex(v)
	var mi := MeshInstance3D.new()
	mi.mesh = st.commit()
	mi.material_override = _mat(col)
	add_child(mi)


func _build_world() -> void:
	var env := Environment.new()
	env.background_mode = Environment.BG_COLOR
	env.background_color = Color(0.45, 0.65, 0.9)
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color(0.7, 0.7, 0.75)
	env.ambient_light_energy = 0.7
	var we := WorldEnvironment.new()
	we.environment = env
	add_child(we)
	var sun := DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-55, 30, 0)
	sun.light_energy = 0.9
	add_child(sun)

	# deep void far below (visible through the gap)
	var deep := MeshInstance3D.new()
	var pm := PlaneMesh.new()
	pm.size = Vector2(1500, 1500)
	deep.mesh = pm
	deep.material_override = _mat(Color(0.05, 0.05, 0.08))
	deep.position = Vector3(50, -12, 170)
	add_child(deep)

	# invisible floor, only cones use it
	var floor_body := StaticBody3D.new()
	floor_body.collision_layer = 8
	floor_body.collision_mask = 0
	var fs := CollisionShape3D.new()
	var fb := BoxShape3D.new()
	fb.size = Vector3(800, 1, 800)
	fs.shape = fb
	fs.position = Vector3(50, -0.5, 170)
	floor_body.add_child(fs)
	add_child(floor_body)

	_strip(WALL_HALF, 0.0, Color(0.35, 0.5, 0.25))
	_strip(ROAD_HALF, 0.03, Color(0.25, 0.25, 0.28))

	# start line
	var sl := MeshInstance3D.new()
	var sb := BoxMesh.new()
	sb.size = Vector3(1.2, 0.05, ROAD_HALF * 2.0)
	sl.mesh = sb
	sl.material_override = _mat(Color(0.95, 0.95, 0.95))
	sl.position = Vector3(-100, 0.06, 0)
	add_child(sl)

	# ramp (track is straight along +x there)
	var ang := atan2(RAMP_H, RAMP_S1 - RAMP_S0)
	var rl := sqrt((RAMP_S1 - RAMP_S0) * (RAMP_S1 - RAMP_S0) + RAMP_H * RAMP_H)
	var ramp := MeshInstance3D.new()
	var rm := BoxMesh.new()
	rm.size = Vector3(rl, 0.4, WALL_HALF * 2.0)
	ramp.mesh = rm
	ramp.material_override = _mat(Color(0.9, 0.6, 0.1))
	var mid := pos_at((RAMP_S0 + RAMP_S1) * 0.5)
	ramp.position = Vector3(mid.x, RAMP_H * 0.5 - 0.2 * cos(ang), mid.z)
	ramp.rotation.z = ang
	add_child(ramp)

	# walls
	var walls := StaticBody3D.new()
	walls.collision_layer = 1
	walls.collision_mask = 0
	add_child(walls)
	var wm1 := _mat(Color(0.85, 0.15, 0.15))
	var wm2 := _mat(Color(0.95, 0.95, 0.95))
	for i in n:
		var j := (i + 1) % n
		var mp := (pts[i] + pts[j]) * 0.5
		var t := (pts[j] - pts[i]).normalized()
		var lf := left_of(t)
		var phi := atan2(-t.z, t.x)
		for side: float in [-1.0, 1.0]:
			var c: Vector3 = mp + lf * (side * (WALL_HALF + 0.5)) + Vector3(0, 1.25, 0)
			var xf := Transform3D(Basis(Vector3.UP, phi), c)
			var size := Vector3(seglen[i] + 0.6, 2.5, 1.0)
			var cs := CollisionShape3D.new()
			var bs := BoxShape3D.new()
			bs.size = size
			cs.shape = bs
			cs.transform = xf
			walls.add_child(cs)
			var mi := MeshInstance3D.new()
			var bm := BoxMesh.new()
			bm.size = size
			mi.mesh = bm
			mi.material_override = wm1 if (i / 3) % 2 == 0 else wm2
			mi.transform = xf
			add_child(mi)


func _build_cars() -> void:
	player = Car.new()
	player.race = self
	add_child(player)
	player.setup(Color(0.9, 0.15, 0.15))
	ai = Car.new()
	ai.race = self
	add_child(ai)
	ai.setup(Color(0.15, 0.35, 0.95))
	place_on(player, total - 8.0, 3.5)
	place_on(ai, total - 8.0, -3.5)


func _build_cones() -> void:
	var ss := [210.0, 330.0, 480.0, 620.0, 760.0, 900.0, 1040.0, 1180.0, 1250.0]
	var ll := [1.5, -2.5, 2.0, -2.0, 3.0, 0.0, -3.0, 2.0, -2.5]
	var cm := _mat(Color(1.0, 0.45, 0.05))
	for i in ss.size():
		var rb := RigidBody3D.new()
		rb.collision_layer = 4
		rb.collision_mask = 1 | 4 | 8
		rb.mass = 0.4
		rb.linear_damp = 1.2
		rb.angular_damp = 1.5
		var pmat := PhysicsMaterial.new()
		pmat.friction = 0.8
		pmat.bounce = 0.1
		rb.physics_material_override = pmat
		var cs := CollisionShape3D.new()
		var sh := CylinderShape3D.new()
		sh.radius = 0.3
		sh.height = 0.8
		cs.shape = sh
		rb.add_child(cs)
		var mi := MeshInstance3D.new()
		var cm_mesh := CylinderMesh.new()
		cm_mesh.top_radius = 0.05
		cm_mesh.bottom_radius = 0.32
		cm_mesh.height = 0.8
		mi.mesh = cm_mesh
		mi.material_override = cm
		rb.add_child(mi)
		var sv: float = ss[i]
		var t := tan_at(sv)
		rb.position = pos_at(sv) + left_of(t) * float(ll[i]) + Vector3(0, 0.45, 0)
		rb.set_meta("cd", 0.0)
		add_child(rb)
		cones.append(rb)


func _build_hud() -> void:
	var layer := CanvasLayer.new()
	add_child(layer)
	var box := VBoxContainer.new()
	box.position = Vector2(24, 16)
	layer.add_child(box)
	lbl_lap = _hud_label(box, 36)
	lbl_time = _hud_label(box, 32)
	lbl_place = _hud_label(box, 36)
	lbl_speed = Label.new()
	lbl_speed.add_theme_font_size_override("font_size", 40)
	lbl_speed.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	lbl_speed.anchor_left = 1.0
	lbl_speed.anchor_right = 1.0
	lbl_speed.anchor_top = 1.0
	lbl_speed.anchor_bottom = 1.0
	lbl_speed.offset_left = -320.0
	lbl_speed.offset_right = -24.0
	lbl_speed.offset_top = -80.0
	lbl_speed.offset_bottom = -20.0
	layer.add_child(lbl_speed)
	lbl_cd = Label.new()
	lbl_cd.add_theme_font_size_override("font_size", 140)
	lbl_cd.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	lbl_cd.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	lbl_cd.set_anchors_preset(Control.PRESET_CENTER)
	lbl_cd.offset_left = -300.0
	lbl_cd.offset_right = 300.0
	lbl_cd.offset_top = -200.0
	lbl_cd.offset_bottom = -20.0
	layer.add_child(lbl_cd)
	panel = PanelContainer.new()
	panel.set_anchors_preset(Control.PRESET_CENTER)
	panel.offset_left = -240.0
	panel.offset_right = 240.0
	panel.offset_top = -210.0
	panel.offset_bottom = 210.0
	panel.visible = false
	lbl_panel = Label.new()
	lbl_panel.add_theme_font_size_override("font_size", 30)
	lbl_panel.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	lbl_panel.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	panel.add_child(lbl_panel)
	layer.add_child(panel)


func _hud_label(parent: Control, size: int) -> Label:
	var l := Label.new()
	l.add_theme_font_size_override("font_size", size)
	l.add_theme_color_override("font_outline_color", Color(0, 0, 0))
	l.add_theme_constant_override("outline_size", 6)
	parent.add_child(l)
	return l


# ---------------------------------------------------------------- game loop

func _key(k: Key, action: String) -> bool:
	return Input.is_key_pressed(k) or Input.is_action_pressed(action)


func _ordinal(p: int) -> String:
	return "1st" if p == 1 else "2nd"


func _score(c: Car) -> float:
	var last_s := total * float(c.cp_count % NCP) / float(NCP)
	return float(c.cp_count) * 1000.0 + clampf(fposmod(c.s - last_s, total), 0.0, 500.0)


func _player_place() -> int:
	if player.finished:
		return 1 if (not ai.finished or ai.finish_t > player.finish_t) else 2
	if ai.finished:
		return 2
	return 1 if _score(player) >= _score(ai) else 2


func _physics_process(dt: float) -> void:
	locate(player)
	locate(ai)
	var th := 0.0
	var st := 0.0
	if phase == 0:
		t_cd += dt
		if t_cd < 1.0:
			lbl_cd.text = "3"
		elif t_cd < 2.0:
			lbl_cd.text = "2"
		elif t_cd < 3.0:
			lbl_cd.text = "1"
		else:
			phase = 1
			race_t = 0.0
			player.locked = false
			ai.locked = false
			lbl_cd.text = "Go"
	else:
		race_t += dt
		if race_t > 1.0:
			lbl_cd.text = ""
		if not player.finished:
			shown_t = race_t
			if _key(KEY_UP, "ui_up"):
				th += 1.0
			if _key(KEY_DOWN, "ui_down"):
				th -= 1.0
			if _key(KEY_LEFT, "ui_left"):
				st += 1.0
			if _key(KEY_RIGHT, "ui_right"):
				st -= 1.0
	player.step(th, st, dt)
	var ai_in := _ai_control(dt)
	ai.step(ai_in.x, ai_in.y, dt)
	if phase == 1:
		_progress(player)
		_progress(ai)
		_cones(dt)
		_hud()


func _progress(c: Car) -> void:
	if c.finished or c.fall_t >= 0.0:
		return
	var target := (c.cp_count + 1) % NCP
	var ts := total * float(target) / float(NCP)
	if fposmod(c.s - ts, total) < 40.0 and c.dist < WALL_HALF + 2.0:
		c.cp_count += 1
		if target == 0:
			c.laps = floori(float(c.cp_count) / float(NCP))
			c.lap_times.append(race_t - c.last_lap_t)
			c.last_lap_t = race_t
			if c.laps >= LAPS:
				c.finished = true
				c.finish_t = race_t
				if c == player:
					_show_finish()


func _show_finish() -> void:
	var txt := "Finished\n%s\nTotal %.1f s\n" % [_ordinal(_player_place()), player.finish_t]
	for i in player.lap_times.size():
		txt += "Lap %d  %.1f s\n" % [i + 1, player.lap_times[i]]
	txt += "\nPress Enter"
	lbl_panel.text = txt
	panel.visible = true


func _hud() -> void:
	lbl_lap.text = "Lap %d/%d" % [mini(player.laps + 1, LAPS), LAPS]
	lbl_time.text = "Time %.1f" % shown_t
	lbl_place.text = _ordinal(_player_place())
	lbl_speed.text = "%d km/h" % int(absf(player.speed) * 3.6)


func _ai_control(dt: float) -> Vector2:
	if ai.locked or ai.fall_t >= 0.0:
		return Vector2.ZERO
	if absf(ai.speed) < 1.5 and ai.grounded:
		ai.stuck_t += dt
		if ai.stuck_t > 2.5:
			ai.stuck_t = 0.0
			place_on(ai, ai.s, 0.0)
	else:
		ai.stuck_t = 0.0
	var la := 10.0 + absf(ai.speed) * 0.45
	var target := pos_at(ai.s + la) + left_of(tan_at(ai.s + la)) * -4.0
	var to := target - ai.position
	to.y = 0.0
	var ang := ai.fwd().signed_angle_to(to, Vector3.UP)
	var steer := clampf(ang * 2.5, -1.0, 1.0)
	var vt := _ai_target()
	if ai.finished:
		vt = 0.0
	var th := clampf((vt - ai.speed) * 0.5, -1.0, 1.0)
	if th > -0.05 and th < 0.05 and vt > 0.0:
		th = 0.05
	return Vector2(th, steer)


func _ai_target() -> float:
	if ai.s > RAMP_S0 - 70.0 and ai.s < GAP_S1 + 10.0:
		return AI_TOP
	var cnt := int((25.0 + ai.speed * 1.6) / INTERVAL)
	var i0 := _seg_of(ai.s)
	var km := 0.002
	for j in cnt:
		km = maxf(km, kappa[(i0 + j) % n])
	return clampf(sqrt(AI_LAT / km), 9.0, AI_TOP)


func _cones(dt: float) -> void:
	for cone in cones:
		var cd: float = cone.get_meta("cd") - dt
		cone.set_meta("cd", cd)
		if cd > 0.0:
			continue
		for c in [player, ai]:
			var car: Car = c
			if absf(car.speed) < 0.5 or car.position.y > 0.8:
				continue
			var local := car.global_transform.affine_inverse() * cone.global_position
			if absf(local.x) < 1.7 and absf(local.z) < 2.6:
				var v := car.fwd() * car.speed
				var side := (cone.global_position - car.global_position)
				side.y = 0.0
				cone.apply_central_impulse((v * 0.9 + side.normalized() * 2.0 + Vector3(0, 3.5, 0)) * cone.mass)
				cone.apply_torque_impulse(Vector3(randf_range(-1, 1), randf_range(-1, 1), randf_range(-1, 1)) * 0.6)
				car.speed *= 0.99
				cone.set_meta("cd", 0.3)
				break


func _process(dt: float) -> void:
	_update_camera(1.0 - exp(-6.0 * dt))


func _update_camera(k: float) -> void:
	cam_h = lerp_angle(cam_h, player.heading, k)
	var f := Vector3(-sin(cam_h), 0.0, -cos(cam_h))
	var py := clampf(player.position.y, -1.0, 3.0)
	var base := Vector3(player.position.x, 0.0, player.position.z)
	cam.position = base - f * 9.0 + Vector3(0, 4.5 + py * 0.5, 0)
	cam.look_at(base + f * 6.0 + Vector3(0, 1.0 + py * 0.5, 0))


func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventKey and panel.visible:
		var k := event as InputEventKey
		if k.pressed and not k.echo and (k.keycode == KEY_ENTER or k.keycode == KEY_KP_ENTER):
			get_tree().change_scene_to_file("res://title.tscn")
