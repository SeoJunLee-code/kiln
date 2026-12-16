extends Control

const COLS := 40
const ROWS := 30
const CELL := 16
const ORIGIN := Vector2(16, 30)
const SPEEDS := [1, 2, 5, 10, 30]
const PATTERNS := {
	"Glider": [Vector2i(1, 0), Vector2i(2, 1), Vector2i(0, 2), Vector2i(1, 2), Vector2i(2, 2)],
	"Blinker": [Vector2i(0, 0), Vector2i(1, 0), Vector2i(2, 0)],
	"Block": [Vector2i(0, 0), Vector2i(1, 0), Vector2i(0, 1), Vector2i(1, 1)],
}

var cells := PackedByteArray()
var generation := 0
var running := false
var stable := false
var speed_idx := 2
var accum := 0.0
var undo_stack: Array = []
var rng := RandomNumberGenerator.new()
var painting := false
var paint_value := 1
var selected := ""
var hover := Vector2i(-1, -1)

var play_btn: Button
var pattern_btns := {}
var gen_label: Label
var alive_label: Label
var cell_label: Label
var speed_label: Label
var stable_label: Label

func _ready() -> void:
	cells.resize(COLS * ROWS)
	rng.seed = 12345
	var x := 680.0
	var y := 12.0
	gen_label = _label(Vector2(x, y)); y += 26
	alive_label = _label(Vector2(x, y)); y += 26
	cell_label = _label(Vector2(x, y)); y += 26
	speed_label = _label(Vector2(x, y)); y += 26
	stable_label = _label(Vector2(x, y)); y += 36
	play_btn = _button("Play", Vector2(x, y), _toggle_play)
	_button("Step", Vector2(x + 130, y), _step_manual); y += 50
	_button("Clear", Vector2(x, y), _clear)
	_button("Random", Vector2(x + 130, y), _random); y += 50
	_button("Slower", Vector2(x, y), _slower)
	_button("Faster", Vector2(x + 130, y), _faster); y += 50
	_button("Undo", Vector2(x, y), _undo); y += 70
	var px := x
	for n in ["Glider", "Blinker", "Block"]:
		var b := _button(n, Vector2(px, y), _select_pattern.bind(n))
		b.size = Vector2(90, 36)
		b.toggle_mode = true
		pattern_btns[n] = b
		px += 100
	_refresh()

func _label(pos: Vector2) -> Label:
	var l := Label.new()
	l.position = pos
	l.add_theme_font_size_override("font_size", 20)
	add_child(l)
	return l

func _button(text: String, pos: Vector2, cb: Callable) -> Button:
	var b := Button.new()
	b.text = text
	b.position = pos
	b.size = Vector2(120, 36)
	b.focus_mode = Control.FOCUS_NONE
	b.pressed.connect(cb)
	add_child(b)
	return b

func _idx(c: int, r: int) -> int:
	return posmod(r, ROWS) * COLS + posmod(c, COLS)

func _alive() -> int:
	var n := 0
	for v in cells:
		n += v
	return n

func _refresh() -> void:
	gen_label.text = "Generation %d" % generation
	alive_label.text = "Alive %d" % _alive()
	cell_label.text = ("Cell %d,%d" % [hover.x, hover.y]) if hover.x >= 0 else "Cell -,-"
	speed_label.text = "Speed %d/s" % SPEEDS[speed_idx]
	stable_label.text = "Stable" if stable else ""
	play_btn.text = "Pause" if running else "Play"
	for n in pattern_btns:
		pattern_btns[n].set_pressed_no_signal(n == selected)
	queue_redraw()

func _push_undo() -> void:
	undo_stack.append(cells.duplicate())
	if undo_stack.size() > 20:
		undo_stack.pop_front()

func _undo() -> void:
	if undo_stack.is_empty():
		return
	cells = undo_stack.pop_back()
	stable = false
	_refresh()

func _toggle_play() -> void:
	running = not running
	accum = 0.0
	_refresh()

func _step_manual() -> void:
	if not running:
		_step()

func _step() -> void:
	var nxt := PackedByteArray()
	nxt.resize(COLS * ROWS)
	for r in ROWS:
		for c in COLS:
			var n := 0
			for dr in [-1, 0, 1]:
				for dc in [-1, 0, 1]:
					if dr != 0 or dc != 0:
						n += cells[_idx(c + dc, r + dr)]
			var alive := cells[_idx(c, r)] == 1
			nxt[_idx(c, r)] = 1 if (n == 3 or (alive and n == 2)) else 0
	generation += 1
	if nxt == cells:
		stable = true
		running = false
	cells = nxt
	_refresh()

func _clear() -> void:
	_push_undo()
	cells.fill(0)
	generation = 0
	running = false
	stable = false
	_refresh()

func _random() -> void:
	_push_undo()
	for i in cells.size():
		cells[i] = 1 if rng.randf() < 0.333 else 0
	stable = false
	_refresh()

func _slower() -> void:
	speed_idx = maxi(speed_idx - 1, 0)
	_refresh()

func _faster() -> void:
	speed_idx = mini(speed_idx + 1, SPEEDS.size() - 1)
	_refresh()

func _select_pattern(n: String) -> void:
	selected = n if selected != n else ""
	_refresh()

func _process(delta: float) -> void:
	if running:
		accum += delta
		var period: float = 1.0 / float(SPEEDS[speed_idx])
		while accum >= period and running:
			accum -= period
			_step()

func _cell_at(p: Vector2) -> Vector2i:
	var q := p - ORIGIN
	if q.x < 0 or q.y < 0 or q.x >= COLS * CELL or q.y >= ROWS * CELL:
		return Vector2i(-1, -1)
	return Vector2i(floori(q.x / CELL), floori(q.y / CELL))

func _paint(c: Vector2i) -> void:
	var i := _idx(c.x, c.y)
	if cells[i] != paint_value:
		cells[i] = paint_value
		stable = false
		_refresh()

func _input(event: InputEvent) -> void:
	if event is InputEventMouseMotion:
		var c := _cell_at(event.position)
		if c != hover:
			hover = c
			_refresh()
		if painting and c.x >= 0:
			_paint(c)
	elif event is InputEventMouseButton and event.button_index == MOUSE_BUTTON_LEFT:
		if event.pressed:
			var c := _cell_at(event.position)
			if c.x < 0:
				return
			_push_undo()
			if selected != "":
				for o in PATTERNS[selected]:
					cells[_idx(c.x + o.x, c.y + o.y)] = 1
				selected = ""
				stable = false
				_refresh()
			else:
				painting = true
				paint_value = 1 - cells[_idx(c.x, c.y)]
				_paint(c)
		else:
			painting = false
	elif event is InputEventKey and event.pressed and not event.echo:
		match event.keycode:
			KEY_SPACE: _toggle_play()
			KEY_N: _step_manual()
			KEY_C: _clear()
			KEY_R: _random()
			KEY_MINUS, KEY_KP_SUBTRACT: _slower()
			KEY_EQUAL, KEY_PLUS, KEY_KP_ADD: _faster()
			KEY_Z: _undo()
			KEY_ESCAPE:
				selected = ""
				_refresh()

func _draw() -> void:
	draw_rect(Rect2(ORIGIN, Vector2(COLS * CELL, ROWS * CELL)), Color(0.08, 0.08, 0.1))
	for r in ROWS:
		for c in COLS:
			if cells[r * COLS + c] == 1:
				draw_rect(Rect2(ORIGIN + Vector2(c, r) * CELL, Vector2(CELL, CELL)), Color(0.4, 0.95, 0.5))
	for i in COLS + 1:
		var px := ORIGIN.x + i * CELL
		draw_line(Vector2(px, ORIGIN.y), Vector2(px, ORIGIN.y + ROWS * CELL), Color(0.3, 0.3, 0.36), 1.0)
	for j in ROWS + 1:
		var py := ORIGIN.y + j * CELL
		draw_line(Vector2(ORIGIN.x, py), Vector2(ORIGIN.x + COLS * CELL, py), Color(0.3, 0.3, 0.36), 1.0)
