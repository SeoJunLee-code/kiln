class_name Track
extends RefCounted

const PTS: Array[Vector2] = [Vector2(0, 0), Vector2(140, 0), Vector2(140, -100), Vector2(50, -100), Vector2(50, -50), Vector2(-40, -50), Vector2(-40, 0)]
const HALF := 7.0
const WALL := 12.5
static var lens: Array[float] = []
static var cum: Array[float] = []
static var total := 0.0

static func setup() -> void:
	lens.clear()
	cum.clear()
	total = 0.0
	for i in PTS.size():
		var l := PTS[i].distance_to(PTS[(i + 1) % PTS.size()])
		cum.append(total)
		lens.append(l)
		total += l

static func a_of(i: int) -> Vector2:
	return PTS[i % PTS.size()]

static func dir_of(i: int) -> Vector2:
	return (a_of(i + 1) - a_of(i)).normalized()

# returns Vector2(distance to centre line, arc length position)
static func nearest(p: Vector2) -> Vector2:
	var bd := 1e9
	var bs := 0.0
	for i in PTS.size():
		var a := a_of(i)
		var ab := a_of(i + 1) - a
		var t := clampf((p - a).dot(ab) / ab.length_squared(), 0.0, 1.0)
		var d := p.distance_to(a + ab * t)
		if d < bd:
			bd = d
			bs = cum[i] + t * lens[i]
	return Vector2(bd, bs)

static func seg_at(s: float) -> int:
	s = fposmod(s, total)
	for i in PTS.size():
		if s <= cum[i] + lens[i]:
			return i
	return 0

static func point_at(s: float) -> Vector2:
	var i := seg_at(s)
	return a_of(i) + dir_of(i) * (fposmod(s, total) - cum[i])
