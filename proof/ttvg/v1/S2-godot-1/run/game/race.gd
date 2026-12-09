extends Node3D

enum State { COUNTDOWN, RACING, FINISHED }

const CONE_FRACS: Array[float] = [0.045, 0.075, 0.31, 0.39, 0.47, 0.55, 0.63, 0.71, 0.79, 0.88]
const CONE_OFFS: Array[float] = [-4.5, 4.5, -3.5, 4.0, -4.5, 3.5, -4.0, 4.5, -3.5, 4.0]

var track: Track
var player: Car
var rival: Car
var cam: Camera3D
var cam_heading := 0.0
var state := State.COUNTDOWN
var cd_time := 0.0
var race_time := 0.0
var cones: Array[Dictionary] = []
var lbl_lap: Label
var lbl_time: Label
var lbl_place: Label
var lbl_speed: Label
var lbl_count: Label
var panel: Panel
var lbl_panel: Label
var ai_finish := -1.0
var go_shown := 0.0


func _ready() -> void:
	track = Track.new()
	_build_world()
	_build_cars()
	_build_cones()
	_build_hud()


func _mat(c: Color) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = c
	m.cull_mode = BaseMaterial3D.CULL_DISABLED
	return m


func _quad(st: SurfaceTool, a: Vector3, b: Vector3, c: Vector3, d: Vector3) -> void:
	for v in [a, b, c, a, c, d]:
		st.add_vertex(v)


func _v(i: int, d: float, h: float) -> Vector3:
	var k := i % track.n
	var p := track.pts[k]
	var t := track.tans[k]
	var nr := Vector2(-t.y, t.x)
	return Vector3(p.x + nr.x * d, h, p.y + nr.y * d)


func _h(i: int) -> float:
	return track.ground_h(float(i) * track.ds, 0.0)


func _build_world() -> void:
	var env := Environment.new()
	env.background_mode = Environment.BG_COLOR
	env.background_color = Color(0.55, 0.75, 0.95)
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color(0.7, 0.7, 0.75)
	var we := WorldEnvironment.new()
	we.environment = env
	add_child(we)
	var sun := DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-55, 30, 0)
	add_child(sun)
	var road := SurfaceTool.new()
	var rough := SurfaceTool.new()
	var wall := SurfaceTool.new()
	road.begin(Mesh.PRIMITIVE_TRIANGLES)
	rough.begin(Mesh.PRIMITIVE_TRIANGLES)
	wall.begin(Mesh.PRIMITIVE_TRIANGLES)
	var hw := Track.ROAD_HW
	var wd := Track.WALL_D
	for i in track.n:
		var h0 := _h(i)
		var h1 := _h(i + 1)
		if i + 1 == track.n:
			h1 = track.ground_h(0.0, 0.0)
		var solid := h0 > Track.NO_GROUND + 1.0 and h1 > Track.NO_GROUND + 1.0
		if solid:
			_quad(road, _v(i, -hw, h0), _v(i + 1, -hw, h1), _v(i + 1, hw, h1), _v(i, hw, h0))
			_quad(rough, _v(i, -wd, h0), _v(i + 1, -wd, h1), _v(i + 1, -hw, h1), _v(i, -hw, h0))
			_quad(rough, _v(i, hw, h0), _v(i + 1, hw, h1), _v(i + 1, wd, h1), _v(i, wd, h0))
		var b0 := maxf(h0, 0.0)
		var b1 := maxf(h1, 0.0)
		for sg in [-1.0, 1.0]:
			var dd: float = sg * (wd + 0.1)
			_quad(wall, _v(i, dd, b0), _v(i + 1, dd, b1), _v(i + 1, dd, b1 + 2.0), _v(i, dd, b0 + 2.0))
			var d2: float = sg * (wd + 1.1)
			_quad(wall, _v(i, dd, b0 + 2.0), _v(i + 1, dd, b1 + 2.0), _v(i + 1, d2, b1 + 2.0), _v(i, d2, b0 + 2.0))
	road.generate_normals()
	rough.generate_normals()
	wall.generate_normals()
	var mesh := ArrayMesh.new()
	road.commit(mesh)
	rough.commit(mesh)
	wall.commit(mesh)
	mesh.surface_set_material(0, _mat(Color(0.25, 0.25, 0.28)))
	mesh.surface_set_material(1, _mat(Color(0.5, 0.38, 0.2)))
	mesh.surface_set_material(2, _mat(Color(0.85, 0.2, 0.2)))
	var mi := MeshInstance3D.new()
	mi.mesh = mesh
	add_child(mi)
	var ground := MeshInstance3D.new()
	var pm := PlaneMesh.new()
	pm.size = Vector2(1500, 1500)
	ground.mesh = pm
	ground.material_override = _mat(Color(0.2, 0.45, 0.2))
	ground.position = Vector3(60, -30, 60)
	add_child(ground)
	var line := MeshInstance3D.new()
	var lm := BoxMesh.new()
	lm.size = Vector3(1.0, 0.05, hw * 2.0)
	line.mesh = lm
	line.material_override = _mat(Color(1, 1, 1))
	line.position = Vector3(0, 0.03, 0)
	add_child(line)
	var rm := MeshInstance3D.new()
	var rbm := BoxMesh.new()
	rbm.size = Vector3(0.3, 0.05, hw * 2.0)
	rm.mesh = rbm
	rm.material_override = _mat(Color(1, 1, 0))
	rm.position = Vector3(Track.R0, 0.03, 0)
	add_child(rm)


func _build_cars() -> void:
	player = Car.new()
	player.track = track
	player.build(Color(0.9, 0.1, 0.1))
	add_child(player)
	rival = Car.new()
	rival.track = track
	rival.is_ai = true
	rival.build(Color(0.1, 0.3, 0.95))
	add_child(rival)
	var t := track.tangent_at(7.0)
	var nr := Vector2(-t.y, t.x)
	player.place(track.point_at(7.0) + nr * 3.5, t.angle())
	rival.place(track.point_at(7.0) - nr * 3.5, t.angle())
	cam = Camera3D.new()
	cam.far = 800.0
	add_child(cam)
	cam_heading = player.theta
	_update_cam(1.0)


func _build_cones() -> void:
	var cm := CylinderMesh.new()
	cm.top_radius = 0.0
	cm.bottom_radius = 0.5
	cm.height = 1.0
	var mat := _mat(Color(1.0, 0.45, 0.0))
	for i in CONE_FRACS.size():
		var s := CONE_FRACS[i] * track.length
		var t := track.tangent_at(s)
		var nr := Vector2(-t.y, t.x)
		var p := track.point_at(s) + nr * CONE_OFFS[i]
		var node := MeshInstance3D.new()
		node.mesh = cm
		node.material_override = mat
		node.position = Vector3(p.x, 0.5, p.y)
		add_child(node)
		cones.append({"node": node, "vel": Vector3.ZERO, "rest": true, "axis": Vector3.RIGHT, "ang": 0.0, "cool": 0.0})


func _label(size: int, pos: Vector2, w: float) -> Label:
	var l := Label.new()
	l.add_theme_font_size_override("font_size", size)
	l.add_theme_color_override("font_outline_color", Color(0, 0, 0))
	l.add_theme_constant_override("outline_size", 8)
	l.position = pos
	l.size = Vector2(w, size * 1.4)
	return l


func _build_hud() -> void:
	var layer := CanvasLayer.new()
	add_child(layer)
	lbl_lap = _label(40, Vector2(30, 20), 400)
	lbl_time = _label(40, Vector2(30, 70), 400)
	lbl_place = _label(56, Vector2(1000, 20), 250)
	lbl_place.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	lbl_speed = _label(40, Vector2(930, 640), 320)
	lbl_speed.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	lbl_count = _label(140, Vector2(0, 200), 1280)
	lbl_count.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	for l in [lbl_lap, lbl_time, lbl_place, lbl_speed, lbl_count]:
		layer.add_child(l)
	panel = Panel.new()
	panel.position = Vector2(380, 110)
	panel.size = Vector2(520, 500)
	panel.visible = false
	layer.add_child(panel)
	lbl_panel = Label.new()
	lbl_panel.add_theme_font_size_override("font_size", 34)
	lbl_panel.position = Vector2(40, 20)
	lbl_panel.size = Vector2(440, 460)
	panel.add_child(lbl_panel)


func _ord(p: int) -> String:
	return "1st" if p == 1 else "2nd"


func _place_of_player() -> int:
	if player.finished:
		if rival.finished and rival.finish_time < player.finish_time:
			return 2
		return 1
	if rival.finished:
		return 2
	return 1 if player.prog >= rival.prog else 2


func _update_cam(dt: float) -> void:
	cam_heading = lerp_angle(cam_heading, player.theta, 1.0 - exp(-6.0 * dt))
	var f := Vector3(cos(cam_heading), 0.0, sin(cam_heading))
	var base := Vector3(player.pos.x, maxf(player.y, -2.0), player.pos.y)
	cam.position = base - f * 10.0 + Vector3(0, 4.5, 0)
	cam.look_at(base + f * 6.0 + Vector3(0, 1.0, 0), Vector3.UP)


func _physics_process(delta: float) -> void:
	match state:
		State.COUNTDOWN:
			cd_time += delta
			var n := 3 - int(cd_time)
			lbl_count.text = str(n)
			if cd_time >= 3.0:
				state = State.RACING
				player.frozen = false
				rival.frozen = false
				lbl_count.text = "Go"
				go_shown = 0.0
		State.RACING:
			race_time += delta
			go_shown += delta
			if go_shown > 1.0:
				lbl_count.text = ""
		State.FINISHED:
			race_time += delta
	player.clock = race_time
	rival.clock = race_time
	var thr := 0.0
	var st := 0.0
	if state == State.RACING:
		thr = _axis(KEY_DOWN, KEY_UP, "ui_down", "ui_up")
		st = _axis(KEY_LEFT, KEY_RIGHT, "ui_left", "ui_right")
	player.step(delta, thr, st)
	var ai := rival.ai_control()
	if rival.finished:
		ai = Vector2(0.0, 0.0)
	rival.step(delta, ai.x, ai.y)
	_car_vs_car()
	for c in [player, rival]:
		_hit_cones(c, delta)
	_step_cones(delta)
	if state == State.RACING and player.finished:
		state = State.FINISHED
		_show_panel()
	_update_cam(delta)
	_hud()


func _car_vs_car() -> void:
	var dv := player.pos - rival.pos
	var dist := dv.length()
	var mind := Car.RADIUS * 2.0
	if dist < mind and absf(player.y - rival.y) < 1.5:
		var dir := dv / maxf(dist, 0.001)
		if dist < 0.001:
			dir = Vector2.RIGHT
		var push := (mind - dist) * 0.5
		player.pos += dir * push
		rival.pos -= dir * push
		player.speed *= 0.97
		rival.speed *= 0.97


func _hit_cones(c: Car, delta: float) -> void:
	for cone in cones:
		cone["cool"] = maxf(float(cone["cool"]) - delta, 0.0)
		var node: Node3D = cone["node"]
		var cp := Vector2(node.position.x, node.position.z)
		var dv := cp - c.pos
		if dv.length() < Car.RADIUS + 0.5 and float(cone["cool"]) <= 0.0 and c.y < 1.0:
			var dir := Vector2(cos(c.theta), sin(c.theta))
			var away := dv.normalized() * 0.5 + dir * signf(c.speed) * 0.5
			away = away.normalized()
			var sp := absf(c.speed) + 4.0
			cone["vel"] = Vector3(away.x * sp, 3.0 + absf(c.speed) * 0.1, away.y * sp)
			cone["axis"] = Vector3.UP.cross(Vector3(away.x, 0, away.y)).normalized()
			cone["rest"] = false
			cone["cool"] = 0.4
			c.speed *= 0.85


func _step_cones(delta: float) -> void:
	for cone in cones:
		if cone["rest"]:
			continue
		var node: Node3D = cone["node"]
		var v: Vector3 = cone["vel"]
		v.y -= 25.0 * delta
		var p := node.position + v * delta
		if p.y < 0.4:
			p.y = 0.4
			if v.y < 0.0:
				v.y = -v.y * 0.3
			v.x *= 0.96
			v.z *= 0.96
		var q := track.query(Vector2(p.x, p.z))
		var d: float = q["d"]
		if absf(d) > Track.WALL_D - 0.6:
			var nr: Vector2 = q["n"]
			var sd := signf(d)
			p.x -= nr.x * sd * (absf(d) - Track.WALL_D + 0.6)
			p.z -= nr.y * sd * (absf(d) - Track.WALL_D + 0.6)
			v.x *= 0.3
			v.z *= 0.3
		cone["ang"] = float(cone["ang"]) + Vector2(v.x, v.z).length() * delta * 2.0
		cone["vel"] = v
		node.position = p
		var ax: Vector3 = cone["axis"]
		var a := minf(float(cone["ang"]), PI / 2.0 + 0.0)
		node.basis = Basis(ax, float(cone["ang"]))
		if p.y <= 0.41 and Vector2(v.x, v.z).length() < 0.6:
			cone["rest"] = true
			node.basis = Basis(ax, PI / 2.0 + a * 0.0)
			node.position.y = 0.4


func _hud() -> void:
	lbl_lap.text = "Lap %d/3" % mini(player.lap + 1, 3)
	var t := race_time
	if player.finished:
		t = player.finish_time
	lbl_time.text = "Time %.1f" % t
	lbl_place.text = _ord(_place_of_player())
	lbl_speed.text = "%d km/h" % int(absf(player.speed) * 3.0)


func _show_panel() -> void:
	var txt := "Finished\n\nPlace: %s\nTotal time: %.1f s\n" % [_ord(_place_of_player()), player.finish_time]
	for i in player.lap_times.size():
		txt += "Lap %d: %.1f s\n" % [i + 1, player.lap_times[i]]
	txt += "\nPress Enter"
	lbl_panel.text = txt
	panel.visible = true


var keys := {}


func _axis(neg: Key, pos: Key, an: String, ap: String) -> float:
	var n: bool = _down(neg) or Input.is_action_pressed(an)
	var p: bool = _down(pos) or Input.is_action_pressed(ap)
	return (1.0 if p else 0.0) - (1.0 if n else 0.0)


var stamps := {}


func _down(key: Key) -> bool:
	if Input.is_key_pressed(key) or Input.is_physical_key_pressed(key) or bool(keys.get(key, false)):
		return true
	# a short tap still counts for a moment, so polling cannot miss it
	return Time.get_ticks_msec() - int(stamps.get(key, -1000)) < 150


func _input(event: InputEvent) -> void:
	if event is InputEventKey:
		var k := event as InputEventKey
		keys[k.keycode] = k.pressed
		keys[k.physical_keycode] = k.pressed
		if k.pressed:
			stamps[k.keycode] = Time.get_ticks_msec()
			stamps[k.physical_keycode] = Time.get_ticks_msec()


func _unhandled_input(event: InputEvent) -> void:
	if state == State.FINISHED and event is InputEventKey:
		var k := event as InputEventKey
		if k.pressed and not k.echo and (k.keycode == KEY_ENTER or k.keycode == KEY_KP_ENTER):
			get_tree().change_scene_to_file("res://title.tscn")
