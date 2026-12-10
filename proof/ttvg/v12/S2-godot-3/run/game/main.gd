extends Node3D

enum State { TITLE, COUNTDOWN, RACE, FINISHED }

var state := State.TITLE
var world: Node3D
var track: Track
var player: Car
var rival: Car
var camera: Camera3D
var clock := 0.0
var count_t := 0.0
var cam_yaw := 0.0
var final_place := ""

var ui: CanvasLayer
var title_box: Control
var hud_box: Control
var lap_label: Label
var time_label: Label
var place_label: Label
var speed_label: Label
var count_label: Label
var finish_panel: PanelContainer
var finish_label: Label


func _ready() -> void:
	var env := Environment.new()
	env.background_mode = Environment.BG_COLOR
	env.background_color = Color(0.45, 0.65, 0.9)
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color(1, 1, 1)
	env.ambient_light_energy = 0.5
	var we := WorldEnvironment.new()
	we.environment = env
	add_child(we)
	var sun := DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-55, -30, 0)
	add_child(sun)
	camera = Camera3D.new()
	camera.far = 600.0
	add_child(camera)
	camera.position = Vector3(0, 30, 200)
	camera.rotation_degrees = Vector3(-15, 0, 0)
	_build_ui()
	_show_state()


func _label(parent: Control, text: String, size: int, h: HorizontalAlignment, v: VerticalAlignment) -> Label:
	var l := Label.new()
	l.text = text
	l.add_theme_font_size_override("font_size", size)
	l.add_theme_color_override("font_outline_color", Color.BLACK)
	l.add_theme_constant_override("outline_size", 6)
	l.set_anchors_preset(Control.PRESET_FULL_RECT)
	l.offset_left = 24
	l.offset_right = -24
	l.offset_top = 16
	l.offset_bottom = -16
	l.horizontal_alignment = h
	l.vertical_alignment = v
	l.mouse_filter = Control.MOUSE_FILTER_IGNORE
	parent.add_child(l)
	return l


func _build_ui() -> void:
	ui = CanvasLayer.new()
	add_child(ui)
	title_box = Control.new()
	title_box.set_anchors_preset(Control.PRESET_FULL_RECT)
	ui.add_child(title_box)
	var tl := _label(title_box, "Lap Race", 96, HORIZONTAL_ALIGNMENT_CENTER, VERTICAL_ALIGNMENT_CENTER)
	tl.offset_bottom = -80
	var pe := _label(title_box, "Press Enter", 40, HORIZONTAL_ALIGNMENT_CENTER, VERTICAL_ALIGNMENT_CENTER)
	pe.offset_top = 160
	hud_box = Control.new()
	hud_box.set_anchors_preset(Control.PRESET_FULL_RECT)
	ui.add_child(hud_box)
	lap_label = _label(hud_box, "Lap 1/3", 36, HORIZONTAL_ALIGNMENT_LEFT, VERTICAL_ALIGNMENT_TOP)
	time_label = _label(hud_box, "0.0", 36, HORIZONTAL_ALIGNMENT_CENTER, VERTICAL_ALIGNMENT_TOP)
	place_label = _label(hud_box, "1st", 36, HORIZONTAL_ALIGNMENT_RIGHT, VERTICAL_ALIGNMENT_TOP)
	speed_label = _label(hud_box, "0 km/h", 36, HORIZONTAL_ALIGNMENT_RIGHT, VERTICAL_ALIGNMENT_BOTTOM)
	count_label = _label(hud_box, "3", 140, HORIZONTAL_ALIGNMENT_CENTER, VERTICAL_ALIGNMENT_CENTER)
	finish_panel = PanelContainer.new()
	finish_panel.set_anchors_preset(Control.PRESET_CENTER)
	finish_panel.grow_horizontal = Control.GROW_DIRECTION_BOTH
	finish_panel.grow_vertical = Control.GROW_DIRECTION_BOTH
	ui.add_child(finish_panel)
	var margin := MarginContainer.new()
	margin.add_theme_constant_override("margin_left", 40)
	margin.add_theme_constant_override("margin_right", 40)
	margin.add_theme_constant_override("margin_top", 24)
	margin.add_theme_constant_override("margin_bottom", 24)
	finish_panel.add_child(margin)
	finish_label = Label.new()
	finish_label.add_theme_font_size_override("font_size", 34)
	finish_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	margin.add_child(finish_label)


func _show_state() -> void:
	title_box.visible = state == State.TITLE
	hud_box.visible = state == State.COUNTDOWN or state == State.RACE or state == State.FINISHED
	count_label.visible = state == State.COUNTDOWN or (state == State.RACE and clock < 1.0)
	finish_panel.visible = state == State.FINISHED
	if state == State.TITLE:
		camera.position = Vector3(0, 30, 200)
		camera.rotation_degrees = Vector3(-15, 0, 0)


func _unhandled_input(event: InputEvent) -> void:
	var k := event as InputEventKey
	if k == null or not k.pressed or k.echo:
		return
	if k.keycode != KEY_ENTER and k.keycode != KEY_KP_ENTER:
		return
	if state == State.TITLE:
		_start_race()
	elif state == State.FINISHED:
		_end_race()


func _end_race() -> void:
	if world != null:
		world.queue_free()
		world = null
	player = null
	rival = null
	track = null
	state = State.TITLE
	_show_state()


func _start_race() -> void:
	if world != null:
		world.queue_free()
	world = Node3D.new()
	add_child(world)
	track = Track.new()
	world.add_child(track)
	track.build()
	player = Car.new()
	world.add_child(player)
	player.setup(track, false, Color(0.9, 0.1, 0.1))
	player.place(Vector3(-82.0, 1.0, Track.LANE_Z + 2.0), -PI / 2.0)
	rival = Car.new()
	world.add_child(rival)
	rival.setup(track, true, Color(0.15, 0.3, 0.95))
	rival.place(Vector3(-76.0, 1.0, Track.LANE_Z - 2.0), -PI / 2.0)
	rival.other = player
	player.other = rival
	clock = 0.0
	count_t = 0.0
	cam_yaw = -PI / 2.0
	final_place = ""
	state = State.COUNTDOWN
	_show_state()
	_update_hud()
	_update_camera(1.0)


func _physics_process(delta: float) -> void:
	if state == State.COUNTDOWN:
		count_t += delta
		if count_t >= 3.0:
			state = State.RACE
			clock = 0.0
			player.racing = true
			rival.racing = true
			_show_state()
	elif state == State.RACE or state == State.FINISHED:
		if state == State.RACE:
			clock += delta
		if player != null:
			player.clock = clock
			rival.clock = clock
	if state == State.RACE and player.finished:
		final_place = "2nd" if rival.finished else "1st"
		state = State.FINISHED
		_show_state()
		_fill_finish()


func _fill_finish() -> void:
	var t := "Finished\n\nPlace: %s\nTotal time: %.1f s\n" % [final_place, player.finish_time]
	for i in player.lap_times.size():
		t += "\nLap %d: %.1f s" % [i + 1, player.lap_times[i]]
	t += "\n\nPress Enter"
	finish_label.text = t


func _player_place() -> String:
	if rival.finished and not player.finished:
		return "2nd"
	if player.finished:
		return final_place
	if player.gates_passed != rival.gates_passed:
		return "1st" if player.gates_passed > rival.gates_passed else "2nd"
	return "1st" if player.progress_dist() <= rival.progress_dist() else "2nd"


func _update_hud() -> void:
	if player == null:
		return
	if state == State.COUNTDOWN:
		var steps := ["3", "2", "1", "Go"]
		count_label.text = steps[mini(int(count_t), 3)]
	elif state == State.RACE:
		count_label.visible = clock < 1.0
		count_label.text = "Go"
	lap_label.text = "Lap %d/%d" % [mini(player.laps + 1, Car.LAPS), Car.LAPS]
	time_label.text = "%.1f" % clock
	place_label.text = _player_place()
	speed_label.text = "%d km/h" % int(absf(player.speed) * 3.6)


func _update_camera(weight: float) -> void:
	if player == null:
		return
	cam_yaw = lerp_angle(cam_yaw, player.heading, weight)
	var fwd := Vector3(-sin(cam_yaw), 0.0, -cos(cam_yaw))
	var p := player.global_position
	camera.global_position = p - fwd * 9.0 + Vector3.UP * 4.5
	camera.look_at(p + fwd * 5.0 + Vector3.UP * 0.5, Vector3.UP)


func _process(delta: float) -> void:
	if player == null:
		return
	_update_camera(1.0 - exp(-8.0 * delta))
	_update_hud()
