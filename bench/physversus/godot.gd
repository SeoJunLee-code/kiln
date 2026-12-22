# Godot driver of the physics comparison, run by godot.ts: builds a scene from scenes.ts `plain` out of Godot's own nodes and writes the
# 13 numbers of each body that moves after every tick (1/60 s), y up, in metres, a line a tick.
# It is the only node of the project's only scene, as godot.ts makes it. Arguments after `--`: SCENE.txt OUT 2|3 [time [server]]
# server: no nodes, the bodies are made in the PhysicsServer straight away (boxes and plain hinges only): the physics alone.
# 2D: 100 pixels are a metre (Godot's gravity of 980 pixels then is what it is meant to be) and y is down. Everything the scene does not say is
# the project's default, but damping, which the scenes have none of. Friction pairs as the lesser of two, bounce as the sum: only what moves has it.
extends Node

const PX := 100.0
var flat: bool
var out: FileAccess
var bodies: Array[Node] = [] # all, in scene order
var rows: Array = []
var paced: Array[int] = []
var ticks: int
var every: int
var sub: int # physics ticks to one of the scene's
var frame := 0
var timing := false
var bare := false
var rids: Array[RID] = []
var shapes := {}
var jolt: bool = ProjectSettings.get_setting("physics/3d/physics_engine") == "Jolt Physics"
var ms := PackedFloat64Array()
var awake := PackedInt32Array()
var last := 0
var seen := 0
var web := OS.has_feature("web") # browser.ts: the scene is in the pack, and what is written goes to the page

func num(a: PackedStringArray, i: int) -> float: return a[i].to_float()

func _ready() -> void:
	var args := FileAccess.get_file_as_string("res://args.txt").split(" ") if web else OS.get_cmdline_user_args()
	flat = args[2] == "2"
	timing = args.size() > 3 and args[3] == "time"
	bare = args.size() > 4 and args[4] == "server"
	out = FileAccess.open("user://out.txt" if web else args[1], FileAccess.WRITE)
	sub = Engine.physics_ticks_per_second / 60
	var lines := FileAccess.get_file_as_string(args[0]).strip_edges().split("\n")
	var head := lines[0].split(" ")
	ticks = int(head[0]); every = int(head[1])
	var mu := num(head, 2); var nb := int(head[3]); var nh := int(head[4])
	if flat: PhysicsServer2D.area_set_param(get_viewport().world_2d.space, PhysicsServer2D.AREA_PARAM_GRAVITY, 10 * PX)
	else: PhysicsServer3D.area_set_param(get_viewport().world_3d.space, PhysicsServer3D.AREA_PARAM_GRAVITY, 10.0)
	for i in nb:
		var a := lines[1 + i].split(" ")
		var r := {kind = int(a[0]), ball = a[1] == "1", h = Vector3(num(a, 2), num(a, 3), num(a, 4)), p = Vector3(num(a, 5), num(a, 6), num(a, 7)), turn = num(a, 8),
			density = num(a, 9), e = num(a, 10), v = Vector3(num(a, 11), num(a, 12), num(a, 13)), ccd = a[14] == "1", axis = int(a[15]), lo = num(a, 16), hi = num(a, 17), speed = num(a, 18)}
		rows.append(r)
		if r.kind == 2: paced.append(i)
		if bare: rids.append(server2(r, mu) if flat else server3(r, mu)); continue
		bodies.append(body2(r, mu) if flat else body3(r, mu))
		add_child(bodies[i])
		rids.append(bodies[i].get_rid())
	var ground: Node = StaticBody2D.new() if flat else StaticBody3D.new()
	add_child(ground)
	for i in nh:
		var a := lines[1 + nb + i].split(" ")
		if bare: hinge(rids[int(a[0])], ground.get_rid() if a[1] == "-1" else rids[int(a[1])], Vector3(num(a, 2), num(a, 3), num(a, 4))); continue
		var j := {a = bodies[int(a[0])], b = ground if a[1] == "-1" else bodies[int(a[1])], p = Vector3(num(a, 2), num(a, 3), num(a, 4)), limit = num(a, 5), speed = num(a, 6), torque = num(a, 7), kind = int(a[8]), length = num(a, 9), stiff = num(a, 10)}
		if flat: joint2(j)
		else: joint3(j)
	get_tree().physics_frame.connect(tick)

func mass(r: Dictionary) -> float:
	return r.density * (4.0 / 3.0 * PI * r.h.x ** 3 if r.ball else 8 * r.h.x * r.h.y * r.h.z)

func body2(r: Dictionary, mu: float) -> Node:
	var b: PhysicsBody2D
	var m := PhysicsMaterial.new(); m.friction = mu; m.bounce = r.e if r.kind == 1 else 0.0
	if r.kind == 1:
		var d := RigidBody2D.new(); d.mass = mass(r); d.physics_material_override = m
		d.linear_damp_mode = RigidBody2D.DAMP_MODE_REPLACE; d.angular_damp_mode = RigidBody2D.DAMP_MODE_REPLACE; d.linear_damp = 0; d.angular_damp = 0
		d.linear_velocity = Vector2(r.v.x, -r.v.y) * PX
		if r.ccd: d.continuous_cd = RigidBody2D.CCD_MODE_CAST_RAY # the other, called the most precise, let as many balls through as none at all
		b = d
	elif r.kind == 2: var k := AnimatableBody2D.new(); k.sync_to_physics = false; k.physics_material_override = m; b = k
	else: var s := StaticBody2D.new(); s.physics_material_override = m; b = s
	var c := CollisionShape2D.new()
	if r.ball: c.shape = CircleShape2D.new(); c.shape.radius = r.h.x * PX
	else: c.shape = RectangleShape2D.new(); c.shape.size = Vector2(r.h.x, r.h.y) * 2 * PX
	b.add_child(c); b.position = Vector2(r.p.x, -r.p.y) * PX; b.rotation = -r.turn
	return b

func body3(r: Dictionary, mu: float) -> Node:
	var b: PhysicsBody3D
	var m := PhysicsMaterial.new(); m.friction = mu; m.bounce = r.e if r.kind == 1 else 0.0
	if r.kind == 1:
		var d := RigidBody3D.new(); d.mass = mass(r); d.physics_material_override = m
		d.linear_damp_mode = RigidBody3D.DAMP_MODE_REPLACE; d.angular_damp_mode = RigidBody3D.DAMP_MODE_REPLACE; d.linear_damp = 0; d.angular_damp = 0
		d.linear_velocity = r.v; d.continuous_cd = r.ccd
		b = d
	elif r.kind == 2: var k := AnimatableBody3D.new(); k.sync_to_physics = false; k.physics_material_override = m; b = k
	else: var s := StaticBody3D.new(); s.physics_material_override = m; b = s
	var c := CollisionShape3D.new()
	if r.ball: c.shape = SphereShape3D.new(); c.shape.radius = r.h.x
	else: c.shape = BoxShape3D.new(); c.shape.size = r.h * 2
	b.add_child(c); b.position = r.p; b.rotation = Vector3(0, 0, r.turn)
	return b

func server2(r: Dictionary, mu: float) -> RID:
	var S := PhysicsServer2D; var b := S.body_create()
	S.body_set_mode(b, S.BODY_MODE_RIGID if r.kind == 1 else S.BODY_MODE_STATIC)
	if not shapes.has(r.h): shapes[r.h] = S.rectangle_shape_create(); S.shape_set_data(shapes[r.h], Vector2(r.h.x, r.h.y) * PX)
	S.body_add_shape(b, shapes[r.h]); S.body_set_param(b, S.BODY_PARAM_FRICTION, mu); S.body_set_param(b, S.BODY_PARAM_BOUNCE, 0.0)
	if r.kind == 1:
		S.body_set_param(b, S.BODY_PARAM_MASS, mass(r))
		S.body_set_param(b, S.BODY_PARAM_LINEAR_DAMP_MODE, S.BODY_DAMP_MODE_REPLACE); S.body_set_param(b, S.BODY_PARAM_ANGULAR_DAMP_MODE, S.BODY_DAMP_MODE_REPLACE); S.body_set_param(b, S.BODY_PARAM_LINEAR_DAMP, 0.0); S.body_set_param(b, S.BODY_PARAM_ANGULAR_DAMP, 0.0)
	S.body_set_state(b, S.BODY_STATE_TRANSFORM, Transform2D(-r.turn, Vector2(r.p.x, -r.p.y) * PX)); S.body_set_space(b, get_viewport().world_2d.space)
	return b

func server3(r: Dictionary, mu: float) -> RID:
	var S := PhysicsServer3D; var b := S.body_create()
	S.body_set_mode(b, S.BODY_MODE_RIGID if r.kind == 1 else S.BODY_MODE_STATIC)
	if not shapes.has(r.h): shapes[r.h] = S.box_shape_create(); S.shape_set_data(shapes[r.h], r.h)
	S.body_add_shape(b, shapes[r.h]); S.body_set_param(b, S.BODY_PARAM_FRICTION, mu); S.body_set_param(b, S.BODY_PARAM_BOUNCE, 0.0)
	if r.kind == 1:
		S.body_set_param(b, S.BODY_PARAM_MASS, mass(r))
		S.body_set_param(b, S.BODY_PARAM_LINEAR_DAMP_MODE, S.BODY_DAMP_MODE_REPLACE); S.body_set_param(b, S.BODY_PARAM_ANGULAR_DAMP_MODE, S.BODY_DAMP_MODE_REPLACE); S.body_set_param(b, S.BODY_PARAM_LINEAR_DAMP, 0.0); S.body_set_param(b, S.BODY_PARAM_ANGULAR_DAMP, 0.0)
	S.body_set_state(b, S.BODY_STATE_TRANSFORM, Transform3D(Basis(Vector3(0, 0, 1), r.turn), r.p)); S.body_set_space(b, get_viewport().world_3d.space)
	return b

func hinge(a: RID, b: RID, p: Vector3) -> void: # as PinJoint2D and HingeJoint3D make theirs, joined bodies not touching
	if flat:
		var S := PhysicsServer2D; var j := S.joint_create()
		S.joint_make_pin(j, Vector2(p.x, -p.y) * PX, b, a); S.joint_disable_collisions_between_bodies(j, true)
	else:
		var S := PhysicsServer3D; var j := S.joint_create(); var at := Transform3D(Basis(), p)
		var xb: Transform3D = S.body_get_state(b, S.BODY_STATE_TRANSFORM); var xa: Transform3D = S.body_get_state(a, S.BODY_STATE_TRANSFORM)
		S.joint_make_hinge(j, b, xb.affine_inverse() * at, a, xa.affine_inverse() * at); S.joint_disable_collisions_between_bodies(j, true)

func joint2(j: Dictionary) -> void:
	var n: Joint2D
	if j.kind == 2: push_error("no rope in Godot 2D"); get_tree().quit(3); return
	if j.kind == 3:
		var s := DampedSpringJoint2D.new(); var d: Vector2 = j.b.position - j.a.position
		s.length = d.length(); s.rest_length = j.length * PX; s.stiffness = j.stiff; s.damping = 0
		s.position = j.a.position; s.rotation = d.angle() - PI / 2 # it lies along its own y
		n = s
	else:
		var p := PinJoint2D.new(); p.position = Vector2(j.p.x, -j.p.y) * PX
		if j.limit > 0: p.angular_limit_enabled = true; p.angular_limit_lower = -j.limit; p.angular_limit_upper = j.limit
		if j.torque > 0: p.motor_enabled = true; p.motor_target_velocity = -j.speed # there is no most torque to give
		n = p
	add_child(n)
	n.node_a = n.get_path_to(j.a if j.kind == 3 else j.b); n.node_b = n.get_path_to(j.b if j.kind == 3 else j.a) # a spring's first end is where it is placed

func joint3(j: Dictionary) -> void:
	var n: Joint3D
	if j.kind == 2: push_error("no rope in Godot 3D"); get_tree().quit(3); return
	if j.kind == 3:
		var g := Generic6DOFJoint3D.new(); g.position = j.b.position
		g.set_flag_x(Generic6DOFJoint3D.FLAG_ENABLE_LINEAR_LIMIT, false); g.set_flag_x(Generic6DOFJoint3D.FLAG_ENABLE_LINEAR_SPRING, true)
		g.set_param_x(Generic6DOFJoint3D.PARAM_LINEAR_SPRING_STIFFNESS, j.stiff); g.set_param_x(Generic6DOFJoint3D.PARAM_LINEAR_SPRING_DAMPING, 0)
		g.set_param_x(Generic6DOFJoint3D.PARAM_LINEAR_SPRING_EQUILIBRIUM_POINT, j.b.position.distance_to(j.a.position) - j.length) # counted from how it is placed; found by trying
		n = g
	elif j.kind == 1: n = PinJoint3D.new(); n.position = j.p
	else:
		var h := HingeJoint3D.new(); h.position = j.p # it turns about its own z
		if j.limit > 0: h.set_flag(HingeJoint3D.FLAG_USE_LIMIT, true); h.set_param(HingeJoint3D.PARAM_LIMIT_LOWER, -j.limit); h.set_param(HingeJoint3D.PARAM_LIMIT_UPPER, j.limit)
		if j.torque > 0: h.set_flag(HingeJoint3D.FLAG_ENABLE_MOTOR, true); h.set_param(HingeJoint3D.PARAM_MOTOR_TARGET_VELOCITY, -j.speed); h.set_param(HingeJoint3D.PARAM_MOTOR_MAX_IMPULSE, j.torque / Engine.physics_ticks_per_second / (1 if jolt else ProjectSettings.get_setting("physics/3d/solver/solver_iterations"))) # an impulse a step; Godot Physics gives it anew in each iteration (found by trying: so it is right, else 16 times too strong)
		n = h
	add_child(n); n.node_a = n.get_path_to(j.b); n.node_b = n.get_path_to(j.a)

# Called before each physics step, when the state is that after the step before.
func tick() -> void:
	var now := Time.get_ticks_usec()
	if frame > 0 and frame % sub == 0:
		var t := frame / sub
		if timing:
			var drawn := Engine.get_process_frames()
			ms.append((now - last) / 1000.0 * (-1 if web and drawn != seen else 1)); seen = drawn # below 0: a frame was drawn, and the screen waited for, in between
			var n := 0
			for i in rows.size(): if rows[i].kind == 1 and not (PhysicsServer2D.body_get_state(rids[i], PhysicsServer2D.BODY_STATE_SLEEPING) if flat else PhysicsServer3D.body_get_state(rids[i], PhysicsServer3D.BODY_STATE_SLEEPING)): n += 1
			awake.append(n)
			if t == ticks: out.store_line(" ".join(Array(ms))); out.store_line(" ".join(Array(awake))); write()
			last = Time.get_ticks_usec() # counting the awake is not the engine's time
		elif t % every == 0: write()
		if t == ticks: done(); return
	elif frame == 0: last = now
	frame += 1
	for i in paced:
		var r: Dictionary = rows[i]
		if (frame - 1) % sub == 0: # looked at once a tick, as Kiln's `pace` does
			if r.p[r.axis] >= r.hi - 1e-5: r.v[r.axis] = -r.speed
			elif r.p[r.axis] <= r.lo + 1e-5: r.v[r.axis] = r.speed
		r.p[r.axis] += r.v[r.axis] / Engine.physics_ticks_per_second
		bodies[i].position = Vector2(r.p.x, -r.p.y) * PX if flat else r.p

func done() -> void:
	out.close()
	if web: JavaScriptBridge.get_interface("window").physversus = FileAccess.get_file_as_string("user://out.txt"); get_tree().physics_frame.disconnect(tick)
	else: get_tree().quit()

func write() -> void:
	var a := PackedStringArray()
	for i in rows.size():
		if rows[i].kind == 0: continue
		var id := rids[i]
		if flat:
			var x: Transform2D = PhysicsServer2D.body_get_state(id, PhysicsServer2D.BODY_STATE_TRANSFORM); var v: Vector2 = PhysicsServer2D.body_get_state(id, PhysicsServer2D.BODY_STATE_LINEAR_VELOCITY); var w: float = PhysicsServer2D.body_get_state(id, PhysicsServer2D.BODY_STATE_ANGULAR_VELOCITY)
			var h := -x.get_rotation() / 2
			a.append("%.9g %.9g 0 0 0 %.9g %.9g %.9g %.9g 0 0 0 %.9g" .replace("%.9g", "%s") % [x.origin.x / PX, -x.origin.y / PX, sin(h), cos(h), v.x / PX, -v.y / PX, -w])
		else:
			var x: Transform3D = PhysicsServer3D.body_get_state(id, PhysicsServer3D.BODY_STATE_TRANSFORM); var v: Vector3 = PhysicsServer3D.body_get_state(id, PhysicsServer3D.BODY_STATE_LINEAR_VELOCITY); var w: Vector3 = PhysicsServer3D.body_get_state(id, PhysicsServer3D.BODY_STATE_ANGULAR_VELOCITY)
			var q := x.basis.get_rotation_quaternion()
			a.append(" ".join([x.origin.x, x.origin.y, x.origin.z, q.x, q.y, q.z, q.w, v.x, v.y, v.z, w.x, w.y, w.z]))
	out.store_line(" ".join(a))
