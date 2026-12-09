class_name Track
extends RefCounted

const ROAD_HW := 8.0
const WALL_D := 13.0
const R0 := 60.0
const R1 := 76.0
const G1 := 91.0
const RAMP_H := 2.0
const NO_GROUND := -1000.0
const CTRL: Array[Vector2] = [
	Vector2(0, 0), Vector2(40, 0), Vector2(80, 0), Vector2(120, 0), Vector2(165, 15),
	Vector2(190, 60), Vector2(175, 110), Vector2(130, 130), Vector2(95, 105),
	Vector2(55, 125), Vector2(5, 135), Vector2(-40, 115), Vector2(-60, 70),
	Vector2(-55, 25), Vector2(-30, 0)]

var pts := PackedVector2Array()
var tans := PackedVector2Array()
var n := 0
var ds := 1.0
var length := 0.0


func _init() -> void:
	var dense := PackedVector2Array()
	var c := CTRL.size()
	for i in c:
		var p0 := CTRL[(i - 1 + c) % c]
		var p1 := CTRL[i]
		var p2 := CTRL[(i + 1) % c]
		var p3 := CTRL[(i + 2) % c]
		for k in 24:
			var t := float(k) / 24.0
			var t2 := t * t
			var t3 := t2 * t
			dense.append(0.5 * ((2.0 * p1) + (p2 - p0) * t + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2 + (3.0 * p1 - p0 - 3.0 * p2 + p3) * t3))
	var m := dense.size()
	var cum := PackedFloat32Array()
	cum.append(0.0)
	for i in m:
		cum.append(cum[i] + dense[i].distance_to(dense[(i + 1) % m]))
	var total := cum[m]
	n = int(total / 1.25)
	ds = total / float(n)
	length = total
	var j := 0
	for i in n:
		var target := float(i) * ds
		while cum[j + 1] < target:
			j += 1
		var f := (target - cum[j]) / (cum[j + 1] - cum[j])
		pts.append(dense[j].lerp(dense[(j + 1) % m], f))
	for i in n:
		tans.append((pts[(i + 1) % n] - pts[(i - 1 + n) % n]).normalized())


func point_at(s: float) -> Vector2:
	var sf := fposmod(s, length) / ds
	var i := int(sf) % n
	return pts[i].lerp(pts[(i + 1) % n], sf - floorf(sf))


func tangent_at(s: float) -> Vector2:
	var sf := fposmod(s, length) / ds
	var i := int(sf) % n
	return tans[i].lerp(tans[(i + 1) % n], sf - floorf(sf)).normalized()


func ground_h(s: float, d: float) -> float:
	if absf(d) > WALL_D:
		return 0.0
	if s >= R1 and s < G1:
		return NO_GROUND
	if s >= R0 and s < R1:
		return RAMP_H * (s - R0) / (R1 - R0)
	return 0.0


func sector_of(idx: int) -> int:
	return int(float(idx) * 8.0 / float(n))


func query(p: Vector2) -> Dictionary:
	var bi := 0
	var bd := INF
	for i in n:
		var dd := pts[i].distance_squared_to(p)
		if dd < bd:
			bd = dd
			bi = i
	var best_s := 0.0
	var best_d2 := INF
	var best_t := Vector2.RIGHT
	var best_q := Vector2.ZERO
	for k in 2:
		var a_i := bi
		if k == 0:
			a_i = (bi - 1 + n) % n
		var b_i := (a_i + 1) % n
		var a := pts[a_i]
		var ab := pts[b_i] - a
		var f := clampf((p - a).dot(ab) / ab.length_squared(), 0.0, 1.0)
		var q := a + ab * f
		var d2 := q.distance_squared_to(p)
		if d2 < best_d2:
			best_d2 = d2
			best_s = (float(a_i) + f) * ds
			best_t = ab.normalized()
			best_q = q
	var nrm := Vector2(-best_t.y, best_t.x)
	return {"s": best_s, "d": (p - best_q).dot(nrm), "t": best_t, "n": nrm, "idx": bi}
