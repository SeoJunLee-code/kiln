class_name Car
extends CharacterBody3D

const GRAVITY := 20.0
const ACCEL := 14.0
const BRAKE := 26.0
const COAST := 7.0
const MAX_ROAD := 34.0
const MAX_ROUGH := 15.0
const MAX_REV := 10.0
const LAPS := 3

var track: Track
var is_ai := false
var ai_max := 26.0
var racing := false
var heading := 0.0
var speed := 0.0
var throttle := 0.0
var steer := 0.0
var clock := 0.0
var grounded := false
var fall_timer := -1.0
var hit_cooldown := 0.0
var next_gate := 1
var gates_passed := 0
var laps := 0
var lap_times: Array[float] = []
var lap_start := 0.0
var finished := false
var finish_time := 0.0
var prev_pos := Vector3.ZERO
var air_time := 0.0
var stall_time := 0.0
var other: Car = null


func setup(t: Track, ai: bool, color: Color) -> void:
	track = t
	is_ai = ai
	collision_layer = 2
	collision_mask = 7
	floor_snap_length = 0.3
	var cs := CollisionShape3D.new()
	var cap := CapsuleShape3D.new()
	cap.radius = 0.9
	cap.height = 3.6
	cs.shape = cap
	cs.rotation.x = PI / 2.0
	add_child(cs)
	var paint := StandardMaterial3D.new()
	paint.albedo_color = color
	var dark := StandardMaterial3D.new()
	dark.albedo_color = Color(0.08, 0.08, 0.08)
	_add_mesh(BoxMesh.new(), Vector3(1.8, 0.6, 3.6), Vector3(0, -0.2, 0), paint)
	_add_mesh(BoxMesh.new(), Vector3(1.4, 0.5, 1.5), Vector3(0, 0.35, 0.3), dark)
	for sx in [-1.0, 1.0]:
		for sz in [-1.2, 1.2]:
			var wheel := MeshInstance3D.new()
			var cm := CylinderMesh.new()
			cm.top_radius = 0.4
			cm.bottom_radius = 0.4
			cm.height = 0.35
			cm.material = dark
			wheel.mesh = cm
			wheel.rotation.z = PI / 2.0
			wheel.position = Vector3(float(sx) * 0.95, -0.5, float(sz))
			add_child(wheel)


func _add_mesh(mesh: BoxMesh, size: Vector3, pos: Vector3, mat: Material) -> void:
	mesh.size = size
	mesh.material = mat
	var mi := MeshInstance3D.new()
	mi.mesh = mesh
	mi.position = pos
	add_child(mi)


func place(pos: Vector3, h: float) -> void:
	global_position = pos
	heading = h
	rotation.y = h
	speed = 0.0
	velocity = Vector3.ZERO
	prev_pos = pos
	grounded = false


func forward() -> Vector3:
	return Vector3(-sin(heading), 0.0, -cos(heading))


func _physics_process(delta: float) -> void:
	if track == null:
		return
	hit_cooldown = maxf(0.0, hit_cooldown - delta)
	var info := track.nearest(global_position)
	var rough := info.y > Track.HALF_ROAD
	throttle = 0.0
	steer = 0.0
	if racing and not finished:
		if is_ai:
			_ai_drive(int(info.x))
		else:
			if Input.is_key_pressed(KEY_UP):
				throttle += 1.0
			if Input.is_key_pressed(KEY_DOWN):
				throttle -= 1.0
			if Input.is_key_pressed(KEY_LEFT):
				steer += 1.0
			if Input.is_key_pressed(KEY_RIGHT):
				steer -= 1.0
	var f := forward()
	if grounded:
		var top := MAX_ROUGH if rough else MAX_ROAD
		if is_ai:
			top = minf(top, ai_max + 4.0)
		if throttle > 0.0:
			speed += (ACCEL if speed >= 0.0 else BRAKE) * throttle * delta
		elif throttle < 0.0:
			speed -= (BRAKE if speed > 0.0 else ACCEL * 0.6) * -throttle * delta
		else:
			speed = move_toward(speed, 0.0, COAST * delta)
		if speed > top:
			speed = move_toward(speed, top, 30.0 * delta)
		speed = maxf(speed, -MAX_REV)
		if absf(speed) > 0.3:
			var rate := 1.9 * clampf(absf(speed) / 6.0, 0.0, 1.0) * (1.0 - 0.3 * absf(speed) / MAX_ROAD)
			heading += steer * rate * delta * signf(speed)
		f = forward()
		var hv := f * speed
		var nrm := get_floor_normal()
		velocity = hv - nrm * hv.dot(nrm) + Vector3.DOWN * 1.0
	else:
		velocity.y = clampf(velocity.y - GRAVITY * delta, -40.0, 14.0)
		var hxz := Vector2(velocity.x, velocity.z)
		if hxz.length() > 38.0:
			hxz = hxz.normalized() * 38.0
			velocity.x = hxz.x
			velocity.z = hxz.y
		speed = clampf(hxz.dot(Vector2(f.x, f.z)), -MAX_REV, 38.0)
	rotation.y = heading
	move_and_slide()
	grounded = is_on_floor()
	if grounded:
		air_time = 0.0
	else:
		air_time += delta
	speed = clampf(speed, -MAX_REV, 38.0)
	_handle_collisions()
	_watchdog(delta, info)
	_check_fall(delta)
	_check_gates()
	prev_pos = global_position


func _handle_collisions() -> void:
	for i in get_slide_collision_count():
		var col := get_slide_collision(i)
		var other := col.get_collider()
		var nrm := col.get_normal()
		if other is RigidBody3D:
			var rb := other as RigidBody3D
			var push := -nrm
			push.y = 0.0
			if push.length() < 0.01:
				push = forward()
			push = push.normalized()
			rb.apply_central_impulse(push * rb.mass * (absf(speed) * 0.9 + 2.0) + Vector3.UP * rb.mass * 2.5)
			rb.apply_torque_impulse(Vector3(randf() - 0.5, randf() - 0.5, randf() - 0.5) * rb.mass * 4.0)
			speed *= 0.97
		elif other is CharacterBody3D:
			speed *= 0.98
		elif absf(nrm.y) < 0.4 and hit_cooldown <= 0.0:
			_wall_hit(nrm)


func _wall_hit(nrm_in: Vector3) -> void:
	hit_cooldown = 0.25
	var nrm := Vector3(nrm_in.x, 0.0, nrm_in.z)
	if nrm.length() < 0.01:
		return
	nrm = nrm.normalized()
	var dir := 1.0 if speed >= 0.0 else -1.0
	var mv := forward() * dir
	var tangent := mv - nrm * mv.dot(nrm)
	if tangent.length() > 0.2:
		var th := atan2(-tangent.x, -tangent.z)
		if dir < 0.0:
			th += PI
		heading = lerp_angle(heading, th, 0.7)
	else:
		heading += 0.7
	speed *= 0.7
	global_position += nrm * 0.1


func _watchdog(delta: float, info: Vector2) -> void:
	if not is_ai or not racing or finished or fall_timer >= 0.0:
		return
	if absf(speed) < 1.0:
		stall_time += delta
	else:
		stall_time = 0.0
	if stall_time > 3.0:
		stall_time = 0.0
		var i := int(info.x)
		var p := track.pts[i]
		var tg := track.tang[i]
		place(Vector3(p.x, 1.0, p.y), atan2(-tg.x, -tg.y))


func _check_fall(delta: float) -> void:
	if fall_timer < 0.0 and (air_time > 3.0 or global_position.y > 25.0):
		fall_timer = 1.0
	if fall_timer < 0.0:
		if global_position.y < -0.8:
			fall_timer = 1.0
	else:
		fall_timer -= delta
		if fall_timer <= 0.0:
			fall_timer = -1.0
			var lane := -3.5 if is_ai else 3.5
			place(Vector3(-40.0, 1.0, Track.LANE_Z + lane), -PI / 2.0)


func _check_gates() -> void:
	if finished:
		return
	if track.gate_crossed(next_gate, prev_pos, global_position):
		gates_passed += 1
		if next_gate == 0:
			laps += 1
			lap_times.append(clock - lap_start)
			lap_start = clock
			if laps >= LAPS:
				finished = true
				finish_time = clock
		next_gate = (next_gate + 1) % Track.GATE_COUNT


func progress_dist() -> float:
	var g := track.gate_pos(next_gate)
	return Vector2(global_position.x, global_position.z).distance_to(g)


func _ai_drive(idx: int) -> void:
	var n := track.count()
	var tgt := track.pts[(idx + 7) % n]
	if other != null:
		var rel := Vector2(other.global_position.x - global_position.x, other.global_position.z - global_position.z)
		var fw := Vector2(forward().x, forward().z)
		var ahead := rel.dot(fw)
		var side := rel.dot(Vector2(fw.y, -fw.x))
		if ahead > 0.0 and ahead < 12.0 and absf(side) < 3.2:
			var nt := track.tang[(idx + 7) % n]
			var lf := Vector2(nt.y, -nt.x)
			tgt += lf * (-3.0 if side > 0.0 else 3.0)
	var to := tgt - Vector2(global_position.x, global_position.z)
	var want := atan2(-to.x, -to.y)
	var diff := wrapf(want - heading, -PI, PI)
	steer = clampf(diff * 2.5, -1.0, 1.0)
	var turn := absf(track.tang[(idx + 3) % n].angle_to(track.tang[(idx + 22) % n]))
	var vt := lerpf(ai_max, 14.0, clampf(turn / 1.0, 0.0, 1.0))
	var p := global_position
	if p.z > 90.0 and p.x > -40.0 and p.x < 14.0:
		vt = ai_max + 4.0
	if speed < vt:
		throttle = 1.0
	elif speed > vt + 3.0:
		throttle = -1.0
