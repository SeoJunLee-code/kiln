extends Control

const COLS := 40
const ROWS := 30
const CELL := 16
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
var history: Array = []
var selected := ""
var painting := false
var paint_value := 1
var rng := RandomNumberGenerator.new()

var board: Control
var play_btn: Button
var gen_label: Label
var alive_label: Label
var cell_label: Label
var speed_label: Label
var stable_label: Label
var pattern_btns := {}

func _ready() -> void:
	cells.resize(COLS * ROWS)
	cells.fill(0)
	rng.seed = 12345
	var bg := ColorRect.new()
	bg.color = Color(0.1, 0.1, 0.12)
	bg.set_anchors_preset(Control.PRESET_FULL_RECT)
	bg.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(bg)
	board = Control.new()
	board.name = "Board"
	board.position = Vector2(10, 10)
	board.size = Vector2(COLS * CELL, ROWS * CELL)
	board.mouse_filter = Control.MOUSE_FILTER_STOP
	board.draw.connect(_draw_board)
	board.gui_input.connect(_board_input)
	board.mouse_exited.connect(func(): cell_label.text = "Cell -")
	add_child(board)
	var panel := VBoxContainer.new()
	panel.position = Vector2(670, 6)
	panel.size = Vector2(270, 520)
	panel.add_theme_constant_override("separation", 3)
	add_child(panel)
	gen_label = _label(panel)
	alive_label = _label(panel)
	cell_label = _label(panel)
	speed_label = _label(panel)
	stable_label = _label(panel)
	cell_label.text = "Cell -"
	play_btn = _button(panel, "Play", _toggle_play)
	_button(panel, "Step", _step_pressed)
	_button(panel, "Clear", _clear)
	_button(panel, "Random", _random)
	_button(panel, "Slower", func(): _change_speed(-1))
	_button(panel, "Faster", func(): _change_speed(1))
	_button(panel, "Undo", _undo)
	for n in PATTERNS:
		var b := _button(panel, n, func(): _select(n))
		b.toggle_mode = true
		pattern_btns[n] = b
	_refresh()

func _label(p: Control) -> Label:
	var l := Label.new()
	p.add_child(l)
	return l

func _button(p: Control, t: String, cb: Callable) -> Button:
	var b := Button.new()
	b.text = t
	b.focus_mode = Control.FOCUS_NONE
	b.pressed.connect(cb)
	p.add_child(b)
	return b

func _idx(c: int, r: int) -> int:
	return posmod(r, ROWS) * COLS + posmod(c, COLS)

func _draw_board() -> void:
	board.draw_rect(Rect2(Vector2.ZERO, board.size), Color(0.15, 0.15, 0.18))
	for r in ROWS:
		for c in COLS:
			if cells[r * COLS + c] == 1:
				board.draw_rect(Rect2(c * CELL, r * CELL, CELL, CELL), Color(0.3, 0.9, 0.4))
	var lc := Color(0.4, 0.4, 0.45)
	for c in COLS + 1:
		board.draw_line(Vector2(c * CELL, 0), Vector2(c * CELL, ROWS * CELL), lc, 1.0)
	for r in ROWS + 1:
		board.draw_line(Vector2(0, r * CELL), Vector2(COLS * CELL, r * CELL), lc, 1.0)

func _cell_at(pos: Vector2) -> Vector2i:
	return Vector2i(int(floor(pos.x / CELL)), int(floor(pos.y / CELL)))

func _in_board(v: Vector2i) -> bool:
	return v.x >= 0 and v.y >= 0 and v.x < COLS and v.y < ROWS

func _board_input(e: InputEvent) -> void:
	if e is InputEventMouseButton and e.button_index == MOUSE_BUTTON_LEFT:
		if e.pressed:
			var v := _cell_at(e.position)
			if not _in_board(v):
				return
			_push_history()
			if selected != "":
				for o in PATTERNS[selected]:
					cells[_idx(v.x + o.x, v.y + o.y)] = 1
				_deselect()
				_changed()
			else:
				paint_value = 1 - cells[v.y * COLS + v.x]
				cells[v.y * COLS + v.x] = paint_value
				painting = true
				_changed()
		else:
			painting = false
	elif e is InputEventMouseMotion:
		var v := _cell_at(e.position)
		cell_label.text = "Cell %d,%d" % [v.x, v.y] if _in_board(v) else "Cell -"
		if not painting:
			return
		if _in_board(v) and cells[v.y * COLS + v.x] != paint_value:
			cells[v.y * COLS + v.x] = paint_value
			_changed()

func _input(e: InputEvent) -> void:
	if e is InputEventMouseButton and e.button_index == MOUSE_BUTTON_LEFT and not e.pressed:
		painting = false
	if e is InputEventKey and e.pressed and not e.echo:
		var k: int = e.keycode if e.keycode != 0 else e.physical_keycode
		if e.unicode == 45:
			k = KEY_MINUS
		elif e.unicode == 43 or e.unicode == 61:
			k = KEY_EQUAL
		match k:
			KEY_SPACE: _toggle_play()
			KEY_N: _step_pressed()
			KEY_C: _clear()
			KEY_R: _random()
			KEY_MINUS, KEY_KP_SUBTRACT: _change_speed(-1)
			KEY_EQUAL, KEY_PLUS, KEY_KP_ADD: _change_speed(1)
			KEY_Z: _undo()
			KEY_ESCAPE: _deselect()

func _push_history() -> void:
	history.append(cells.duplicate())
	if history.size() > 20:
		history.pop_front()

func _undo() -> void:
	if history.is_empty():
		return
	cells = history.pop_back()
	_changed()

func _select(n: String) -> void:
	selected = n
	for k in pattern_btns:
		pattern_btns[k].set_pressed_no_signal(k == n)

func _deselect() -> void:
	selected = ""
	for k in pattern_btns:
		pattern_btns[k].set_pressed_no_signal(false)

func _changed() -> void:
	stable = false
	_refresh()

func _toggle_play() -> void:
	running = not running
	accum = 0.0
	if running:
		stable = false
	_refresh()

func _step_pressed() -> void:
	if not running:
		_advance()

func _clear() -> void:
	_push_history()
	cells.fill(0)
	generation = 0
	running = false
	_changed()

func _random() -> void:
	_push_history()
	for i in cells.size():
		cells[i] = 1 if rng.randf() < 0.333 else 0
	_changed()

func _change_speed(d: int) -> void:
	speed_idx = clampi(speed_idx + d, 0, SPEEDS.size() - 1)
	_refresh()

func _advance() -> void:
	var nxt := PackedByteArray()
	nxt.resize(COLS * ROWS)
	for r in ROWS:
		for c in COLS:
			var n := 0
			for dr in [-1, 0, 1]:
				for dc in [-1, 0, 1]:
					if dr != 0 or dc != 0:
						n += cells[_idx(c + dc, r + dr)]
			var alive := cells[r * COLS + c] == 1
			nxt[r * COLS + c] = 1 if (n == 3 or (alive and n == 2)) else 0
	generation += 1
	if nxt == cells:
		stable = true
		running = false
	else:
		stable = false
	cells = nxt
	_refresh()

func _process(delta: float) -> void:
	if running:
		accum += delta
		var period: float = 1.0 / float(SPEEDS[speed_idx])
		while running and accum >= period:
			accum -= period
			_advance()

func _refresh() -> void:
	var alive := 0
	for i in cells.size():
		alive += cells[i]
	gen_label.text = "Generation %d" % generation
	alive_label.text = "Alive %d" % alive
	speed_label.text = "Speed %d/s" % SPEEDS[speed_idx]
	stable_label.text = "Stable" if stable else ""
	play_btn.text = "Pause" if running else "Play"
	board.queue_redraw()
