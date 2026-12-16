class_name Car
extends CharacterBody3D

const TOP := 40.0
const GRAV := 20.0
var is_ai := false
var active := false
var speed := 0.0
var heading := -PI / 2.0
var in_throttle := 0.0
var in_steer := 0.0
var last_floor_vy := 0.0
var fall_t := -1.0
var wall_cd := 0.0
var cp := 0
var laps := 0
var s := 0.0
var offroad := false
var finished := false
var lap_times: Array[float] = []
var lap_start := 0.0
var finish_time := 0.0
var stuck_t := 0.0
var knock := Vector3.ZERO
var body_color := Color(0.2, 0.4, 1.0)

func _ready() -> void:
	collision_layer = 4
	collision_mask = 5
	floor_snap_length = 0.3
	add_to_group("car")
	var cs := CollisionShape3D.new()
	var bs := BoxShape3D.new()
	bs.size = Vector3(1.8, 1.0, 3.6)
	cs.shape = bs
	cs.position.y = 0.5
	add_child(cs)
	_mesh(Vector3(1.8, 0.6, 3.6), Vector3(0, 0.5, 0), body_color)
	_mesh(Vector3(1.4, 0.5, 1.6), Vector3(0, 1.05, 0.3), body_color.lightened(0.4))
	_mesh(Vector3(1.9, 0.5, 0.5), Vector3(0, 0.45, 1.6), Color(0.1, 0.1, 0.1))
	var ar := Area3D.new()
	ar.collision_layer = 0
	ar.collision_mask = 2
	var acs := CollisionShape3D.new()
	var abs_ := BoxShape3D.new()
	abs_.size = Vector3(2.4, 1.4, 4.0)
	acs.shape = abs_
	acs.position.y = 0.7
	ar.add_child(acs)
	add_child(ar)
	ar.body_entered.connect(_on_body)
	rotation.y = heading

func _mesh(size: Vector3, pos: Vector3, col: Color) -> void:
	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = size
	var m := StandardMaterial3D.new()
	m.albedo_color = col
	bm.material = m
	mi.mesh = bm
	mi.position = pos
	add_child(mi)

func _on_body(body: Node) -> void:
	if body is RigidBody3D:
		var v := -basis.z * speed
		var r := Vector3(randf() - 0.5, 0, randf() - 0.5)
		body.apply_central_impulse((v * 0.9 + Vector3(0, 4, 0) + r * 4.0) * body.mass)
		body.apply_torque_impulse(Vector3(randf() - 0.5, randf() - 0.5, randf() - 0.5) * 2.0)
		speed *= 0.96

func respawn() -> void:
	position = Vector3(15, 0.1, 0)
	heading = -PI / 2.0
	rotation.y = heading
	speed = 0.0
	velocity = Vector3.ZERO
	fall_t = -1.0
	last_floor_vy = 0.0

func _physics_process(dt: float) -> void:
	wall_cd = maxf(0.0, wall_cd - dt)
	if not active:
		return
	if fall_t >= 0.0:
		fall_t += dt
		velocity.x = 0.0
		velocity.z = 0.0
		velocity.y -= GRAV * dt
		move_and_slide()
		if fall_t >= 1.0:
			respawn()
		return
	if not is_ai:
		if finished:
			in_throttle = 0.0
			in_steer = 0.0
		else:
			in_throttle = Input.get_axis("ui_down", "ui_up")
			in_steer = Input.get_axis("ui_right", "ui_left")
	var was_floor := is_on_floor()
	var info := Track.nearest(Vector2(position.x, position.z))
	s = info.y
	offroad = info.x > Track.HALF and was_floor
	var top := 18.0 if offroad else TOP
	if in_throttle > 0.0:
		if speed < 0.0:
			speed += 40.0 * dt
		else:
			speed += 18.0 * dt * in_throttle
	elif in_throttle < 0.0:
		if speed > 0.0:
			speed -= 40.0 * dt
		else:
			speed -= 14.0 * dt
	else:
		speed = move_toward(speed, 0.0, 10.0 * dt)
	if speed > top and was_floor:
		speed = maxf(top, speed - 40.0 * dt)
	speed = maxf(speed, -top * 0.3)
	speed = minf(speed, TOP)
	heading += in_steer * (2.1 - 0.9 * absf(speed) / TOP) * clampf(speed / 6.0, -1.0, 1.0) * dt
	rotation.y = heading
	var fwd := -basis.z
	velocity.x = fwd.x * speed
	velocity.z = fwd.z * speed
	velocity.x += knock.x
	velocity.z += knock.z
	knock *= maxf(0.0, 1.0 - 7.0 * dt)
	if was_floor:
		velocity.y = -1.0
	else:
		velocity.y -= GRAV * dt
	move_and_slide()
	if is_on_floor():
		last_floor_vy = velocity.y
	elif was_floor:
		if last_floor_vy > 0.0:
			velocity.y = last_floor_vy
		last_floor_vy = 0.0
	if position.y < -2.0:
		fall_t = 0.0
		speed = 0.0
		return
	for i in get_slide_collision_count():
		var c := get_slide_collision(i)
		var n := c.get_normal()
		if absf(n.y) > 0.5:
			continue
		var col := c.get_collider()
		if col is Car:
			var real := get_real_velocity().dot(fwd)
			if absf(real) < absf(speed):
				speed = real
		elif col.is_in_group("wall") and wall_cd <= 0.0:
			var into := (fwd * speed).dot(n)
			if into < -1.5:
				speed *= 0.6
				wall_cd = 0.25
				var tang := Vector3(-n.z, 0, n.x)
				var dirn := fwd * (1.0 if speed >= 0.0 else -1.0)
				var want := Track.point_at(s + 15.0) - Vector2(position.x, position.z)
				var sg := tang.dot(dirn)
				if absf(sg) < 0.3 and speed >= 0.0:
					sg = tang.dot(Vector3(want.x, 0, want.y))
				if sg < 0.0:
					tang = -tang
				knock = n * 5.0
				var th := atan2(-tang.x, -tang.z)
				if speed < 0.0:
					th += PI
				heading = lerp_angle(heading, th, 0.5)
