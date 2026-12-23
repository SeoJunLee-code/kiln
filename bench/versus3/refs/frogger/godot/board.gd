class_name Board
extends RefCounted
# The rules alone, in pixels of the view. Rows 1 to 11 from the top.
const X0 := 80.0
const X1 := 880.0
const LOOP := 1000.0
const SIZE := 30.0
const HOMES: Array[float] = [160.0, 320.0, 480.0, 640.0, 800.0]

class Lane:
	var row: int
	var is_log: bool
	var speed: float
	var length: float
	var at: Array[float]
	func _init(r: int, l: bool, v: float, n: float, spots: Array[float]) -> void:
		row = r
		is_log = l
		speed = v
		length = n
		at = spots
	func rects() -> Array[Rect2]:
		var out: Array[Rect2] = []
		var high := 32.0 if is_log else 28.0
		for x in at:
			out.append(Rect2(x, Board.row_y(row) - high / 2, length, high))
		return out

var lanes: Array[Lane] = []
var frog := Vector2(460, row_y(11))
var row := 11
var lives := 3
var full: Array[bool] = [false, false, false, false, false]
var over := false

static func row_y(r: int) -> float:
	return 60 + 40 * (r - 1) + 20

func _init() -> void:
	for i in 4:
		lanes.append(Lane.new(2 + i, true, -60.0 if i % 2 else 60.0, [160.0, 140.0, 170.0, 160.0][i], spots(4, 250, i * 60)))
		lanes.append(Lane.new(7 + i, false, -75.0 if i % 2 else 75.0, 70, spots(3, 330, i * 90)))

func spots(n: int, apart: float, from: float) -> Array[float]:
	var out: Array[float] = []
	for i in n:
		out.append(fposmod(from + apart * i, LOOP) + X0 - 200)
	return out

func lane_of(r: int) -> Lane:
	for l in lanes:
		if l.row == r:
			return l
	return null

func new_frog() -> void:
	row = 11
	frog = Vector2(460, row_y(row))

func lose() -> void:
	lives -= 1
	if lives == 0:
		over = true
	else:
		new_frog()

func hop(d: Vector2i) -> void:
	var x := frog.x + d.x * 40
	var to := row + d.y
	if over or to > 11 or (d.x != 0 and (x < X0 + 15 or x > X1 - 15)):
		return
	if to > 1:
		row = to
		frog = Vector2(x, row_y(row))
		return
	for i in HOMES.size():
		if absf(HOMES[i] - frog.x) < 25 and not full[i]:
			full[i] = true
			new_frog()
			over = not full.has(false)
			return

func step(delta: float) -> void:
	if over:
		return
	for l in lanes:
		for i in l.at.size():
			l.at[i] = fposmod(l.at[i] + l.speed * delta - X0 + 200, LOOP) + X0 - 200
	var here := lane_of(row)
	if here == null:
		return
	if here.is_log:
		frog.x += here.speed * delta
		if frog.x < X0 or frog.x > X1 or not here.rects().any(func(r: Rect2) -> bool: return frog.x > r.position.x + 4 and frog.x < r.end.x - 4):
			lose()
	elif here.rects().any(func(r: Rect2) -> bool: return r.intersects(Rect2(frog - Vector2(SIZE, SIZE) / 2, Vector2(SIZE, SIZE)))):
		lose()
