class_name Car
extends Node3D

const GRAVITY := 25.0
const RADIUS := 1.6

var track: Track
var pos := Vector2.ZERO
var theta := 0.0
var speed := 0.0
var y := 0.0
var vy := 0.0
var grounded := true
var max_speed := 44.0
var fall_timer := -1.0
var frozen := true
var is_ai := false
var ai_top := 38.0

var clock := 0.0
var lap := 0
var need := 1
var lap_times: Array[float] = []
var lap_start := 0.0
var finished := false
var finish_time := 0.0
var prog := 0.0
var cur_s := 0.0


func build(color: Color) -> void:
	var mat := StandardMaterial3D.new()
	mat.albedo_color = color
	var body := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = Vector3(3.6, 0.8, 1.9)
	body.mesh = bm
	body.material_override = mat
	body.position = Vector3(0, 0.6, 0)
	add_child(body)
	var cab := MeshInstance3D.new()
	var cm := BoxMesh.new()
	cm.size = Vector3(1.6, 0.6, 1.6)
	cab.mesh = cm
	var mat2 := StandardMaterial3D.new()
	mat2.albedo_color = Color(0.15, 0.15, 0.2)
	cab.material_override = mat2
	cab.position = Vector3(-0.2, 1.2, 0)
	add_child(cab)


func place(p: Vector2, th: float) -> void:
	pos = p
	theta = th
	speed = 0.0
	y = 0.0
	vy = 0.0
	grounded = true
	fall_timer = -1.0
	_apply()


func _apply() -> void:
	position = Vector3(pos.x, y, pos.y)
	rotation = Vector3(0.0, -theta, 0.0)


func respawn() -> void:
	var s := Track.R0 - 12.0
	place(track.point_at(s), track.tangent_at(s).angle())


func ai_control() -> Vector2:
	var target := track.point_at(cur_s + 9.0)
	var desired := (target - pos).angle()
	var diff := angle_difference(theta, desired)
	var st := clampf(diff * 2.5, -1.0, 1.0)
	var h1 := track.tangent_at(cur_s + 4.0).angle()
	var h2 := track.tangent_at(cur_s + 30.0).angle()
	var k := absf(angle_difference(h1, h2))
	var tgt := ai_top * clampf(1.0 - k * 1.1, 0.5, 1.0)
	if cur_s > 15.0 and cur_s < Track.G1 + 3.0:
		tgt = ai_top
	var thr := 0.0
	if speed < tgt:
		thr = 1.0
	elif speed > tgt + 3.0:
		thr = -0.5
	return Vector2(thr, st)


func step(dt: float, thr_in: float, steer_in: float) -> void:
	var thr := thr_in
	var st := steer_in
	if frozen:
		_apply()
		return
	var q := track.query(pos)
	cur_s = q["s"]
	var on_road := absf(q["d"]) <= Track.ROAD_HW
	if grounded:
		if thr > 0.0:
			if speed < 0.0:
				speed += 45.0 * dt
			else:
				speed += 22.0 * dt
		elif thr < 0.0:
			if speed > 0.0:
				speed -= 40.0 * dt
			else:
				speed -= 14.0 * dt
		else:
			speed = move_toward(speed, 0.0, 12.0 * dt)
		var cap := max_speed
		if not on_road:
			cap = max_speed * 0.45
		if speed > cap:
			speed = maxf(cap, speed - 50.0 * dt)
		var rev := 12.0
		if not on_road:
			rev = 6.0
		speed = maxf(speed, -rev)
		var turn := st * 1.9 / (1.0 + absf(speed) / 25.0) * clampf(speed / 6.0, -1.0, 1.0)
		theta += turn * dt
	var fwd := Vector2(cos(theta), sin(theta))
	var np := pos + fwd * speed * dt
	var q2 := track.query(np)
	var d: float = q2["d"]
	var lim := Track.WALL_D - 1.0
	if absf(d) > lim:
		var nrm: Vector2 = q2["n"]
		var sd := signf(d)
		np -= nrm * sd * (absf(d) - lim)
		var into := fwd.dot(nrm) * sd * signf(speed)
		var tdir: Vector2 = q2["t"]
		if speed < 0.0:
			tdir = -tdir
		if into > 0.05:
			speed *= 0.6
			theta = lerp_angle(theta, tdir.angle(), 0.3)
		else:
			speed *= 0.995
	pos = np
	var s2: float = q2["s"]
	var h := track.ground_h(s2, d)
	var prev_y := y
	if grounded:
		if h > Track.NO_GROUND + 1.0:
			var ny := h
			vy = (ny - y) / dt
			y = ny
		else:
			grounded = false
			y += vy * dt
	else:
		vy -= GRAVITY * dt
		y += vy * dt
		if h > Track.NO_GROUND + 1.0 and y <= h and prev_y >= h - 0.15:
			y = h
			vy = 0.0
			grounded = true
	if y < -1.0:
		if fall_timer < 0.0:
			fall_timer = 0.0
		fall_timer += dt
		if fall_timer >= 1.0:
			respawn()
			return
	_apply()
	_laps(q2["idx"])


func _laps(idx: int) -> void:
	if finished:
		return
	var sector := track.sector_of(idx)
	if need < 8:
		if sector == need:
			need += 1
	elif sector == 0:
		lap += 1
		lap_times.append(clock - lap_start)
		lap_start = clock
		need = 1
		if lap >= 3:
			finished = true
			finish_time = clock
	var frac := float(idx) * 8.0 / float(track.n) - float(sector)
	prog = float(lap * 8 + need - 1) + frac
