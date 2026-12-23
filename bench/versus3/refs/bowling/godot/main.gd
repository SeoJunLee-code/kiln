extends Node3D
# Metres. The ball rolls towards -z, the lane's top is y 0.
const EDGE := 0.8
const HALF := 0.55
var mode := "title"
var x := 0.0
var roll := 0
var frame := 1
var second := false
var score := 0
var ball: RigidBody3D
var pins: Array[RigidBody3D] = []
var hud: Control

func matte(c: Color) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = c
	m.roughness = 1.0
	m.metallic_specular = 0.0
	return m

func thing(body: PhysicsBody3D, shape: Shape3D, mesh: Mesh, c: Color, at: Vector3) -> PhysicsBody3D:
	var s := CollisionShape3D.new()
	s.shape = shape
	body.add_child(s)
	var m := MeshInstance3D.new()
	m.mesh = mesh
	m.material_override = matte(c)
	body.add_child(m)
	body.position = at
	add_child(body)
	return body

func plank(w: float, h: float, cx: float, top: float, c: Color) -> void:
	var s := BoxShape3D.new()
	s.size = Vector3(w, h, 12)
	var m := BoxMesh.new()
	m.size = s.size
	thing(StaticBody3D.new(), s, m, c, Vector3(cx, top - h / 2, -5.3))

func _ready() -> void:
	var env := WorldEnvironment.new()
	env.environment = Environment.new()
	env.environment.background_mode = Environment.BG_COLOR
	env.environment.background_color = Color("101216")
	env.environment.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.environment.ambient_light_color = Color.WHITE
	env.environment.ambient_light_energy = 0.6
	add_child(env)
	var sun := DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-55, 25, 0)
	add_child(sun)
	var eye := Camera3D.new()
	eye.position = Vector3(0, 1.6, 3.0)
	eye.rotation_degrees = Vector3(-11, 0, 0)
	eye.fov = 42
	add_child(eye)
	plank(2 * HALF, 0.4, 0, 0, Color("8a8478"))
	for s in [-1, 1]:
		plank(0.4, 0.4, s * (HALF + 0.2), -0.06, Color("2c3038"))
		plank(0.1, 0.6, s * (HALF + 0.45), 0.12, Color("4a4f5a"))
	var shape := SphereShape3D.new()
	shape.radius = 0.11
	var mesh := SphereMesh.new()
	mesh.radius = 0.11
	mesh.height = 0.22
	ball = thing(RigidBody3D.new(), shape, mesh, Color("3050FF"), Vector3(0, 0.11, 0))
	ball.mass = 6
	ball.freeze = true
	ball.visible = false
	var layer := CanvasLayer.new()
	add_child(layer)
	hud = Control.new()
	hud.set_anchors_preset(Control.PRESET_FULL_RECT)
	hud.draw.connect(paint)
	layer.add_child(hud)

func rack() -> void:
	for p in pins:
		p.queue_free()
	pins.clear()
	for row in 4:
		for i in row + 1:
			var shape := CylinderShape3D.new()
			shape.radius = 0.06
			shape.height = 0.38
			var mesh := CylinderMesh.new()
			mesh.top_radius = 0.035
			mesh.bottom_radius = 0.06
			mesh.height = 0.38
			var p: RigidBody3D = thing(RigidBody3D.new(), shape, mesh, Color("FFE020"), Vector3((i - row / 2.0) * 0.305, 0.19, -9 - row * 0.264))
			p.mass = 1.5
			pins.append(p)

func home() -> void:
	ball.freeze = true
	ball.global_position = Vector3(x, 0.11, 0)
	roll = 0

func start() -> void:
	mode = "play"
	frame = 1
	second = false
	score = 0
	x = 0
	ball.visible = true
	rack()
	home()

func _unhandled_key_input(e: InputEvent) -> void:
	if not e.pressed or e.echo:
		return
	if e.keycode == KEY_ENTER and mode != "play":
		start()
	elif e.keycode == KEY_SPACE and mode == "play" and roll == 0:
		roll = 1
		ball.freeze = false
		ball.linear_velocity = Vector3(0, 0, -6.5)

func settle() -> void:
	var stand: Array[RigidBody3D] = []
	for p in pins:
		if p.global_position.y < 0.15 or p.global_basis.y.y < 0.9:
			score += 1
			p.queue_free()
		else:
			stand.append(p)
	pins = stand
	if second or pins.is_empty():
		frame += 1
		second = false
		if frame > 3:
			mode = "end"
		else:
			rack()
	else:
		second = true
	x = 0
	home()

func _physics_process(_delta: float) -> void:
	if mode == "play":
		if roll == 0:
			x = clampf(x + Input.get_axis("ui_left", "ui_right") * 0.012, -EDGE, EDGE)
			ball.global_position.x = x
		else:
			roll += 1
			if roll > 240:
				settle()
	hud.queue_redraw()

func say(s: String, y: float, size: int, c := Color("ddd")) -> void:
	hud.draw_string(ThemeDB.fallback_font, Vector2(0, y), s, HORIZONTAL_ALIGNMENT_CENTER, 960, size, c)

func paint() -> void:
	if mode != "title":
		for i in score:
			hud.draw_rect(Rect2(100 + i * 25, 20, 16, 16), Color("20D040"))
	if mode != "play":
		hud.draw_rect(Rect2(280, 150, 400, 50), Color("20D0FF") if mode == "title" else Color("FF30D0"))
		say("Bowling" if mode == "title" else "Game over", 290, 56)
		say("Enter to play", 340, 24, Color("bbb"))
