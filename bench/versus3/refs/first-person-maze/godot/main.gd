extends Node3D
# Metres; a cell is 2 x 2. North is -z, east +x.
const MAP: Array[String] = ["#########", "#S..#..K#", "###.#.###", "#...#...#", "#.#####.#", "#.......#", "#.###.###", "#...#..D#", "#######E#", "#########"]
const CELL := 2.0
const HIGH := 2.5
const WALK := 3.0
const TURN := PI / 2
var mode := "title"
var has_key := false
var time := 0.0
var player: CharacterBody3D
var key: MeshInstance3D
var door: StaticBody3D
var hud: Control

func middle(cell: Vector2i, y := 0.0) -> Vector3:
	return Vector3((cell.x + 0.5) * CELL, y, (cell.y + 0.5) * CELL)

func find(c: String) -> Vector2i:
	for y in MAP.size():
		var x := MAP[y].find(c)
		if x >= 0:
			return Vector2i(x, y)
	return Vector2i.ZERO

func look(mesh: PrimitiveMesh, c: Color, lit := true) -> MeshInstance3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = c
	m.roughness = 1.0
	m.metallic_specular = 0.0
	if not lit:
		m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mesh.material = m
	var i := MeshInstance3D.new()
	i.mesh = mesh
	return i

func block(size: Vector3, at: Vector3, c: Color) -> StaticBody3D:
	var b := StaticBody3D.new()
	var s := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = size
	s.shape = shape
	b.add_child(s)
	var mesh := BoxMesh.new()
	mesh.size = size
	b.add_child(look(mesh, c))
	b.position = at
	add_child(b)
	return b

func _ready() -> void:
	var env := WorldEnvironment.new()
	env.environment = Environment.new()
	env.environment.background_mode = Environment.BG_COLOR
	env.environment.background_color = Color("14171d")
	env.environment.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.environment.ambient_light_color = Color.WHITE
	env.environment.ambient_light_energy = 0.45
	add_child(env)
	var sun := DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-50, 35, 0)
	sun.light_energy = 0.6
	add_child(sun)
	block(Vector3(18, 0.2, 20), Vector3(9, -0.1, 10), Color("4a453d"))
	for y in MAP.size():
		for x in MAP[y].length():
			if MAP[y][x] == "#":
				block(Vector3(CELL, HIGH, CELL), middle(Vector2i(x, y), HIGH / 2), Color("8c8c92") if (x + y) % 2 else Color("7e7e84"))
	var pillar := CylinderMesh.new()
	pillar.top_radius = 0.3
	pillar.bottom_radius = 0.3
	pillar.height = 2.2
	var out := look(pillar, Color("20D040"))
	out.position = middle(find("E"), 1.1)
	add_child(out)
	var ring := SphereMesh.new()
	ring.radius = 0.25
	ring.height = 0.5
	key = look(ring, Color("FFE020"))
	add_child(key)
	player = CharacterBody3D.new()
	player.motion_mode = CharacterBody3D.MOTION_MODE_FLOATING
	var s := CollisionShape3D.new()
	var shape := CylinderShape3D.new()
	shape.radius = 0.3
	shape.height = 1.6
	s.shape = shape
	s.position.y = 0.9
	player.add_child(s)
	var eye := Camera3D.new()
	eye.position.y = 1.6
	eye.near = 0.05
	eye.fov = 60
	player.add_child(eye)
	add_child(player)
	var layer := CanvasLayer.new()
	add_child(layer)
	hud = Control.new()
	hud.set_anchors_preset(Control.PRESET_FULL_RECT)
	hud.draw.connect(paint)
	layer.add_child(hud)
	begin()

func begin() -> void:
	has_key = false
	key.visible = true
	if door:
		door.queue_free()
	door = block(Vector3(CELL, HIGH, CELL), middle(find("D"), HIGH / 2), Color("FF2020"))
	player.position = middle(find("S"))
	player.rotation.y = -PI / 2

func _unhandled_key_input(e: InputEvent) -> void:
	if e.pressed and not e.echo and e.keycode == KEY_ENTER and mode != "play":
		begin()
		mode = "play"

func _physics_process(delta: float) -> void:
	hud.queue_redraw()
	if mode != "play":
		return
	time += delta
	key.position = middle(find("K"), 1.6 + 0.05 * sin(time * 3))
	player.rotation.y -= Input.get_axis("ui_left", "ui_right") * TURN * delta
	player.velocity = -player.basis.z * Input.get_axis("ui_down", "ui_up") * WALK
	player.move_and_slide()
	var cell := Vector2i(floori(player.position.x / CELL), floori(player.position.z / CELL))
	if cell == find("K"):
		has_key = true
		key.visible = false
	if has_key and door:
		for i in player.get_slide_collision_count():
			if player.get_slide_collision(i).get_collider() == door:
				door.queue_free()
				door = null
				break
	if cell == find("E"):
		mode = "end"

func say(s: String, y: float, size: int, c := Color("ddd")) -> void:
	hud.draw_string(ThemeDB.fallback_font, Vector2(0, y), s, HORIZONTAL_ALIGNMENT_CENTER, 960, size, c)

func paint() -> void:
	if mode == "play":
		if has_key:
			hud.draw_rect(Rect2(900, 20, 30, 30), Color("FFE020"))
		return
	hud.draw_rect(Rect2(0, 0, 960, 540), Color("101215"))
	hud.draw_rect(Rect2(280, 150, 400, 50), Color("20D0FF") if mode == "title" else Color("FF30D0"))
	say("THE MAZE" if mode == "title" else "You are out", 290, 56)
	say("Arrows walk and turn. Enter to play", 340, 24, Color("999"))
