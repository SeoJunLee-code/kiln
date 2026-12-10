class_name Car
extends CharacterBody3D

const TOP := 30.0
const ACC := 14.0
const BRAKE := 28.0
const REV_TOP := 9.0
const YAW := 3.8
const G := 25.0
const VOID := -1.0e9

var race: Race
var heading := 0.0
var speed := 0.0
var vy := 0.0
var grounded := true
var fall_t := -1.0
var locked := true
var s := 0.0
var dist := 0.0
var track_tan := Vector3.FORWARD
var cp_count := 0
var laps := 0
var finished := false
var finish_t := 0.0
var lap_times: Array[float] = []
var last_lap_t := 0.0
var stuck_t := 0.0


func setup(col: Color) -> void:
	collision_layer = 2
	collision_mask = 1 | 2
	motion_mode = CharacterBody3D.MOTION_MODE_FLOATING
	var cs := CollisionShape3D.new()
	var bs := BoxShape3D.new()
	bs.size = Vector3(1.8, 1.0, 3.6)
	cs.shape = bs
	cs.position.y = 0.65
	add_child(cs)
	_box(Vector3(1.8, 0.6, 3.6), Vector3(0, 0.6, 0), col)
	_box(Vector3(1.4, 0.5, 1.8), Vector3(0, 1.15, 0.3), col.lightened(0.3))
	_box(Vector3(1.6, 0.2, 0.3), Vector3(0, 0.7, -1.8), Color(1, 0.95, 0.5))
	for x in [-1.0, 1.0]:
		for z in [-1.2, 1.2]:
			_box(Vector3(0.3, 0.6, 0.7), Vector3(x, 0.3, z), Color(0.05, 0.05, 0.05))


func _box(size: Vector3, pos: Vector3, col: Color) -> void:
	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = size
	var m := StandardMaterial3D.new()
	m.albedo_color = col
	bm.material = m
	mi.mesh = bm
	mi.position = pos
	add_child(mi)


func fwd() -> Vector3:
	return Vector3(-sin(heading), 0.0, -cos(heading))


func step(throttle: float, steer: float, dt: float) -> void:
	rotation.y = heading
	if locked:
		return
	if fall_t >= 0.0:
		fall_t += dt
		vy -= G * dt
		position += fwd() * speed * dt
		position.y += vy * dt
		if fall_t >= 1.0:
			race.respawn(self)
		return
	if grounded:
		var rough := dist > Race.ROAD_HALF
		var cap := TOP * (0.4 if rough else 1.0)
		if throttle > 0.0:
			if speed >= 0.0:
				speed += throttle * ACC * (1.0 - speed / TOP) * dt
			else:
				speed += BRAKE * dt
		elif throttle < 0.0:
			if speed > 0.0:
				speed = maxf(speed + throttle * BRAKE * dt, 0.0)
			else:
				speed = maxf(speed + throttle * 8.0 * dt, -REV_TOP)
		else:
			speed = move_toward(speed, 0.0, (4.0 + 0.35 * absf(speed)) * dt)
		if rough:
			speed = move_toward(speed, clampf(speed, -cap, cap), 35.0 * dt)
		speed = clampf(speed, -REV_TOP, TOP)
		var sp := absf(speed)
		heading += steer * YAW * clampf(sp / 4.0, 0.0, 1.0) / (1.0 + sp / 50.0) * signf(speed) * dt
	velocity = fwd() * speed
	move_and_slide()
	_hits(dt)
	_vertical(dt)
	rotation.y = heading


func _hits(dt: float) -> void:
	for i in get_slide_collision_count():
		var c := get_slide_collision(i)
		var n := c.get_normal()
		n.y = 0.0
		if n.length() < 0.01:
			continue
		n = n.normalized()
		var dirn := signf(speed) if absf(speed) > 0.01 else 1.0
		var m := fwd() * dirn
		var d := m.dot(n)
		if d >= 0.0:
			continue
		if c.get_collider() is Car:
			speed -= speed * 2.0 * dt
			continue
		speed -= speed * (1.5 + 8.0 * (-d)) * dt
		var t := m - n * d
		if t.length() < 0.2:
			t = n.cross(Vector3.UP)
		t = t.normalized() * dirn
		var target := atan2(-t.x, -t.z)
		heading = lerp_angle(heading, target, minf(1.0, 3.0 * dt * (0.3 - d)))


func _vertical(dt: float) -> void:
	var h := race.ground_h(self)
	if grounded:
		if h < VOID * 0.5:
			grounded = false
		else:
			position.y = h
			vy = race.ramp_slope(self) * fwd().dot(track_tan) * speed
	else:
		vy -= G * dt
		position.y += vy * dt
		if h > VOID * 0.5 and vy <= 0.0 and position.y <= h and position.y >= h - 0.6:
			position.y = h
			vy = 0.0
			grounded = true
		elif position.y < -0.6 and fall_t < 0.0:
			fall_t = 0.0
