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
var speed_idx := 2
var stable := false
var undo_stack: Array[PackedByteArray] = []
var selected := ""
var painting := false
var paint_state := 1
var hover := Vector2i(-1, -1)
var acc := 0.0
var rng := RandomNumberGenerator.new()

var board: Control
var play_btn: Button
var pattern_btns := {}
var lbl_gen: Label
var lbl_alive: Label
var lbl_cell: Label
var lbl_speed: Label
var lbl_stable: Label

func _ready() -> void:
	rng.seed = 12345
	cells.resize(COLS * ROWS)
	cells.fill(0)
	board = Control.new()
	board.position = Vector2(20, 20)
	board.size = Vector2(COLS * CELL, ROWS * CELL)
	board.mouse_filter = Control.MOUSE_FILTER_STOP
	board.draw.connect(_draw_board)
	board.gui_input.connect(_board_input)
	board.mouse_exited.connect(_on_board_exit)
	add_child(board)

	var panel := VBoxContainer.new()
	panel.position = Vector2(690, 20)
	panel.size = Vector2(250, 500)
	panel.add_theme_constant_override("separation", 8)
	add_child(panel)
	play_btn = _btn(panel, "Play", _toggle_play)
	_btn(panel, "Step", _step_pressed)
	_btn(panel, "Clear", _clear)
	_btn(panel, "Random", _random)
	var row := HBoxContainer.new()
	panel.add_child(row)
	_btn(row, "Slower", _change_speed.bind(-1))
	_btn(row, "Faster", _change_speed.bind(1))
	lbl_speed = _label(panel)
	_btn(panel, "Undo", _undo)
	var prow := HBoxContainer.new()
	panel.add_child(prow)
	for n in PATTERNS:
		var b := _btn(prow, n, Callable())
		b.toggle_mode = true
		b.toggled.connect(_pattern_toggled.bind(n))
		pattern_btns[n] = b
	lbl_gen = _label(panel)
	lbl_alive = _label(panel)
	lbl_cell = _label(panel)
	lbl_stable = _label(panel)
	_refresh()

func _btn(parent: Node, text: String, cb: Callable) -> Button:
	var b := Button.new()
	b.text = text
	b.focus_mode = Control.FOCUS_NONE
	b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	if cb.is_valid():
		b.pressed.connect(cb)
	parent.add_child(b)
	return b

func _label(parent: Node) -> Label:
	var l := Label.new()
	l.add_theme_font_size_override("font_size", 20)
	parent.add_child(l)
	return l

func _idx(c: int, r: int) -> int:
	return posmod(r, ROWS) * COLS + posmod(c, COLS)

func _alive_count() -> int:
	var n := 0
	for v in cells:
		n += v
	return n

func _refresh() -> void:
	play_btn.text = "Pause" if running else "Play"
	lbl_speed.text = "Speed %d/s" % SPEEDS[speed_idx]
	lbl_gen.text = "Generation %d" % generation
	lbl_alive.text = "Alive %d" % _alive_count()
	if hover.x >= 0:
		lbl_cell.text = "Cell %d,%d" % [hover.x, hover.y]
	else:
		lbl_cell.text = "Cell -,-"
	lbl_stable.text = "Stable" if stable else ""
	for n in pattern_btns:
		pattern_btns[n].set_pressed_no_signal(selected == n)
	board.queue_redraw()

func _draw_board() -> void:
	var w := COLS * CELL
	var h := ROWS * CELL
	board.draw_rect(Rect2(0, 0, w, h), Color(0.08, 0.08, 0.1))
	for r in ROWS:
		for c in COLS:
			if cells[r * COLS + c] == 1:
				board.draw_rect(Rect2(c * CELL, r * CELL, CELL, CELL), Color(0.3, 0.9, 0.4))
	var lc := Color(0.35, 0.35, 0.42)
	for c in COLS + 1:
		board.draw_line(Vector2(c * CELL, 0), Vector2(c * CELL, h), lc, 1.0)
	for r in ROWS + 1:
		board.draw_line(Vector2(0, r * CELL), Vector2(w, r * CELL), lc, 1.0)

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
	acc = 0.0
	_refresh()

func _step_pressed() -> void:
	if not running:
		_do_step()

func _do_step() -> void:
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
	if nxt == cells:
		running = false
		stable = true
	else:
		cells = nxt
		stable = false
		generation += 1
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

func _change_speed(d: int) -> void:
	speed_idx = clampi(speed_idx + d, 0, SPEEDS.size() - 1)
	_refresh()

func _pattern_toggled(on: bool, n: String) -> void:
	selected = n if on else ""
	_refresh()

func _cell_at(p: Vector2) -> Vector2i:
	return Vector2i(int(floor(p.x / CELL)), int(floor(p.y / CELL)))

func _inside(c: Vector2i) -> bool:
	return c.x >= 0 and c.y >= 0 and c.x < COLS and c.y < ROWS

func _board_input(ev: InputEvent) -> void:
	if ev is InputEventMouseMotion:
		var c := _cell_at(ev.position)
		hover = c if _inside(c) else Vector2i(-1, -1)
		if painting and _inside(c) and cells[c.y * COLS + c.x] != paint_state:
			cells[c.y * COLS + c.x] = paint_state
			stable = false
		_refresh()
	elif ev is InputEventMouseButton and ev.button_index == MOUSE_BUTTON_LEFT:
		if ev.pressed:
			var c := _cell_at(ev.position)
			if not _inside(c):
				return
			_push_undo()
			if selected != "":
				for o in PATTERNS[selected]:
					cells[_idx(c.x + o.x, c.y + o.y)] = 1
				selected = ""
			else:
				painting = true
				paint_state = 1 - cells[c.y * COLS + c.x]
				cells[c.y * COLS + c.x] = paint_state
			stable = false
			_refresh()
		else:
			painting = false

func _on_board_exit() -> void:
	hover = Vector2i(-1, -1)
	_refresh()

func _input(ev: InputEvent) -> void:
	if ev is InputEventMouseButton and ev.button_index == MOUSE_BUTTON_LEFT and not ev.pressed:
		painting = false

func _unhandled_key_input(ev: InputEvent) -> void:
	if not (ev is InputEventKey) or not ev.pressed or ev.echo:
		return
	match ev.keycode:
		KEY_SPACE: _toggle_play()
		KEY_N: _step_pressed()
		KEY_C: _clear()
		KEY_R: _random()
		KEY_MINUS, KEY_KP_SUBTRACT: _change_speed(-1)
		KEY_EQUAL, KEY_PLUS, KEY_KP_ADD: _change_speed(1)
		KEY_Z: _undo()
		KEY_ESCAPE:
			selected = ""
			_refresh()

func _process(delta: float) -> void:
	if running:
		acc += delta
		var interval: float = 1.0 / SPEEDS[speed_idx]
		while acc >= interval and running:
			acc -= interval
			_do_step()
