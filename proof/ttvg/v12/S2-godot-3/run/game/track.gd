class_name Track
extends Node3D

const HALF_ROAD := 7.0
const HALF_FLOOR := 11.5
const GAP_X0 := 12.0
const GAP_X1 := 32.0
const LANE_Z := 100.0
const GATE_COUNT := 8

var pts := PackedVector2Array()
var tang := PackedVector2Array()
var gate_idx: Array[int] = []
var _mats := {}


func count() -> int:
	return pts.size()


func build() -> void:
	_make_points()
	_make_segments()
	_make_ramp()
	_make_gates()
	_make_cones()


func _mat(c: Color) -> StandardMaterial3D:
	if not _mats.has(c):
		var m := StandardMaterial3D.new()
		m.albedo_color = c
		_mats[c] = m
	return _mats[c]


func _box(size: Vector3, pos: Vector3, yaw: float, color: Color, solid: bool) -> void:
	var holder: Node3D
	if solid:
		var body := StaticBody3D.new()
		var cs := CollisionShape3D.new()
		var bs := BoxShape3D.new()
		bs.size = size
		cs.shape = bs
		body.add_child(cs)
		holder = body
	else:
		holder = Node3D.new()
	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = size
	bm.material = _mat(color)
	mi.mesh = bm
	holder.add_child(mi)
	add_child(holder)
	holder.position = pos
	holder.rotation.y = yaw


func _make_points() -> void:
	var verts: Array[Vector2] = [
		Vector2(-120, 100), Vector2(120, 100), Vector2(120, 0),
		Vector2(40, 0), Vector2(40, -80), Vector2(-120, -80)]
	var r := 26.0
	var n := verts.size()
	for i in n:
		var v: Vector2 = verts[i]
		var prev: Vector2 = verts[(i + n - 1) % n]
		var nxt: Vector2 = verts[(i + 1) % n]
		var d1 := (v - prev).normalized()
		var d2 := (nxt - v).normalized()
		var a := v - d1 * r
		var b := v + d2 * r
		for k in range(0, 13):
			var t := float(k) / 12.0
			pts.append(a.lerp(v, t).lerp(v.lerp(b, t), t))
		var end := nxt - d2 * r
		var length := b.distance_to(end)
		var steps := int(round(length / 2.0))
		for k in range(1, steps):
			pts.append(b + d2 * (length * float(k) / float(steps)))
	var m := pts.size()
	for i in m:
		tang.append((pts[(i + 1) % m] - pts[(i + m - 1) % m]).normalized())


func _make_segments() -> void:
	var n := pts.size()
	for i in n:
		var a := pts[i]
		var b := pts[(i + 1) % n]
		var d := b - a
		var seg_len := d.length()
		var dn := d / seg_len
		var mid := (a + b) * 0.5
		var yaw := atan2(-dn.x, -dn.y)
		var left := Vector2(dn.y, -dn.x)
		var in_gap := mid.y > 99.0 and mid.x > GAP_X0 and mid.x < GAP_X1
		if not in_gap:
			_box(Vector3(HALF_FLOOR * 2.0, 4.0, seg_len + 0.6), Vector3(mid.x, -2.0, mid.y), yaw, Color(0.36, 0.3, 0.17), true)
			_box(Vector3(HALF_ROAD * 2.0, 0.05, seg_len + 0.2), Vector3(mid.x, 0.025, mid.y), yaw, Color(0.2, 0.2, 0.22), false)
			var curb := Color(0.85, 0.1, 0.1) if i % 4 < 2 else Color(0.95, 0.95, 0.95)
			for side in [-1.0, 1.0]:
				var cp: Vector2 = mid + left * float(side) * (HALF_ROAD + 0.4)
				_box(Vector3(0.8, 0.07, seg_len + 0.2), Vector3(cp.x, 0.035, cp.y), yaw, curb, false)
		for side in [-1.0, 1.0]:
			var wp: Vector2 = mid + left * float(side) * (HALF_FLOOR + 0.5)
			_box(Vector3(1.0, 3.0, seg_len + 1.0), Vector3(wp.x, 1.5, wp.y), yaw, Color(0.75, 0.75, 0.8), true)


func _make_ramp() -> void:
	var ang := deg_to_rad(12.0)
	var run := GAP_X0
	var ramp_len := run / cos(ang)
	var basis := Basis(Vector3.UP, -PI / 2.0) * Basis(Vector3.RIGHT, ang)
	var top_center := Vector3(run * 0.5, run * tan(ang) * 0.5, LANE_Z)
	var body := StaticBody3D.new()
	var cs := CollisionShape3D.new()
	var bs := BoxShape3D.new()
	bs.size = Vector3(HALF_ROAD * 2.0, 1.0, ramp_len)
	cs.shape = bs
	body.add_child(cs)
	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = bs.size
	bm.material = _mat(Color(0.95, 0.5, 0.1))
	mi.mesh = bm
	body.add_child(mi)
	add_child(body)
	body.transform = Transform3D(basis, top_center - basis.y * 0.5)


func nearest(p3: Vector3) -> Vector2:
	var p := Vector2(p3.x, p3.z)
	var best := 1e9
	var bi := 0
	var n := pts.size()
	for i in n:
		var a := pts[i]
		var ab := pts[(i + 1) % n] - a
		var t := clampf((p - a).dot(ab) / ab.length_squared(), 0.0, 1.0)
		var dd := p.distance_to(a + ab * t)
		if dd < best:
			best = dd
			bi = i
	return Vector2(float(bi), best)


func _make_gates() -> void:
	var start := int(nearest(Vector3(-70, 0, LANE_Z)).x)
	var n := pts.size()
	for k in GATE_COUNT:
		gate_idx.append((start + int(float(k * n) / float(GATE_COUNT))) % n)
	var p := pts[start]
	var d := tang[start]
	_box(Vector3(HALF_ROAD * 2.0, 0.07, 1.6), Vector3(p.x, 0.05, p.y), atan2(-d.x, -d.y), Color(1, 1, 1), false)


func gate_pos(g: int) -> Vector2:
	return pts[gate_idx[g]]


func gate_crossed(g: int, prev: Vector3, cur: Vector3) -> bool:
	var p := pts[gate_idx[g]]
	var d := tang[gate_idx[g]]
	var sp := (Vector2(prev.x, prev.z) - p).dot(d)
	var rel := Vector2(cur.x, cur.z) - p
	if sp < 0.0 and rel.dot(d) >= 0.0:
		return absf(rel.dot(Vector2(d.y, -d.x))) < 14.0 and cur.y > -2.0
	return false


func _make_cones() -> void:
	var spots: Array[Vector2] = [
		Vector2(-40, 103), Vector2(-20, 96), Vector2(-62, 105), Vector2(-56, 95), Vector2(-50, 105), Vector2(-46, 95), Vector2(-34, 105), Vector2(-28, 95), Vector2(60, 97), Vector2(90, 103),
		Vector2(123, 50), Vector2(117, 30), Vector2(80, 3), Vector2(60, -3),
		Vector2(0, -77), Vector2(-60, -83), Vector2(-123, 0), Vector2(-117, 40)]
	for s in spots:
		var rb := RigidBody3D.new()
		rb.collision_layer = 4
		rb.collision_mask = 7
		rb.mass = 0.6
		rb.linear_damp = 1.2
		rb.angular_damp = 1.5
		var cs := CollisionShape3D.new()
		var sh := CylinderShape3D.new()
		sh.radius = 0.38
		sh.height = 0.9
		cs.shape = sh
		rb.add_child(cs)
		var mi := MeshInstance3D.new()
		var cm := CylinderMesh.new()
		cm.top_radius = 0.03
		cm.bottom_radius = 0.38
		cm.height = 0.9
		cm.material = _mat(Color(1.0, 0.45, 0.0))
		mi.mesh = cm
		rb.add_child(mi)
		add_child(rb)
		rb.position = Vector3(s.x, 0.47, s.y)
