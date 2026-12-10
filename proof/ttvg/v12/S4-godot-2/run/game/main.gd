extends Control

const COLS := 40
const ROWS := 30
const CELL := 16
const SPEEDS := [1, 2, 5, 10, 30]
const MAX_UNDO := 20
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
var selected := ""
var paint_value := 1
var painting := false
var hover := Vector2i(-1, -1)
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
	rng.seed = 12345
	var bg := ColorRect.new()
	bg.color = Color(0.1, 0.1, 0.12)
	bg.set_anchors_preset(Control.PRESET_FULL_RECT)
	bg.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(bg)
	board = Control.new()
	board.name = "Board"
	board.position = Vector2(10, 30)
	board.size = Vector2(COLS * CELL, ROWS * CELL)
	board.draw.connect(_draw_board)
	board.gui_input.connect(_board_input)
	board.mouse_exited.connect(_on_board_exit)
	add_child(board)

	var panel := VBoxContainer.new()
	panel.position = Vector2(670, 20)
	panel.size = Vector2(280, 500)
	panel.add_theme_constant_override("separation", 8)
	add_child(panel)
	gen_label = _label(panel)
	alive_label = _label(panel)
	cell_label = _label(panel)
	speed_label = _label(panel)
	stable_label = _label(panel)
	play_btn = _button(panel, "Play", _toggle_play)
	_button(panel, "Step", _step_manual)
	_button(panel, "Clear", _clear)
	_button(panel, "Random", _random)
	var sp := HBoxContainer.new()
	panel.add_child(sp)
	_button(sp, "Slower", _change_speed.bind(-1)).size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_button(sp, "Faster", _change_speed.bind(1)).size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_button(panel, "Undo", _undo)
	var pr := HBoxContainer.new()
	panel.add_child(pr)
	for n in PATTERNS:
		var b := _button(pr, n, _select_pattern.bind(n))
		b.toggle_mode = true
		b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		pattern_btns[n] = b
	_update_labels()

func _on_board_exit() -> void:
	hover = Vector2i(-1, -1)
	painting = false
	_update_labels()

func _label(p: Control) -> Label:
	var l := Label.new()
	l.add_theme_font_size_override("font_size", 18)
	l.custom_minimum_size = Vector2(0, 26)
	p.add_child(l)
	return l

func _button(p: Control, t: String, cb: Callable) -> Button:
	var b := Button.new()
	b.text = t
	b.name = t
	b.focus_mode = Control.FOCUS_NONE
	b.custom_minimum_size = Vector2(0, 32)
	b.pressed.connect(cb)
	p.add_child(b)
	return b

func _idx(c: int, r: int) -> int:
	return ((r % ROWS + ROWS) % ROWS) * COLS + ((c % COLS + COLS) % COLS)

func _alive_count() -> int:
	var n := 0
	for v in cells:
		n += v
	return n

func _update_labels() -> void:
	gen_label.text = "Generation %d" % generation
	alive_label.text = "Alive %d" % _alive_count()
	if hover.x >= 0:
		cell_label.text = "Cell %d,%d" % [hover.x, hover.y]
	else:
		cell_label.text = "Cell -,-"
	speed_label.text = "Speed %d/s" % SPEEDS[speed_idx]
	stable_label.text = "Stable" if stable else ""
	play_btn.text = "Pause" if running else "Play"
	board.queue_redraw()

func _draw_board() -> void:
	var dead := Color(0.16, 0.17, 0.2)
	var live := Color(0.4, 0.95, 0.5)
	for r in ROWS:
		for c in COLS:
			var col := live if cells[r * COLS + c] == 1 else dead
			board.draw_rect(Rect2(c * CELL, r * CELL, CELL, CELL), col)
	var line := Color(0.05, 0.05, 0.07)
	for c in COLS + 1:
		board.draw_line(Vector2(c * CELL, 0), Vector2(c * CELL, ROWS * CELL), line, 1.0)
	for r in ROWS + 1:
		board.draw_line(Vector2(0, r * CELL), Vector2(COLS * CELL, r * CELL), line, 1.0)

func _cell_at(pos: Vector2) -> Vector2i:
	var c := int(floor(pos.x / CELL))
	var r := int(floor(pos.y / CELL))
	if c < 0 or r < 0 or c >= COLS or r >= ROWS:
		return Vector2i(-1, -1)
	return Vector2i(c, r)

func _board_input(e: InputEvent) -> void:
	if e is InputEventMouseMotion:
		var prev := hover
		hover = _cell_at(e.position)
		if painting and hover.x >= 0:
			if prev.x >= 0 and prev != hover:
				var a := Vector2(prev)
				var d := Vector2(hover) - a
				var n := int(maxf(absf(d.x), absf(d.y)))
				for k in range(1, n):
					_paint(Vector2i((a + d * (float(k) / n)).round()))
			_paint(hover)
		_update_labels()
	elif e is InputEventMouseButton and e.button_index == MOUSE_BUTTON_LEFT:
		if e.pressed:
			var c := _cell_at(e.position)
			if c.x < 0:
				return
			if selected != "":
				_push_undo()
				for o in PATTERNS[selected]:
					cells[_idx(c.x + o.x, c.y + o.y)] = 1
				_deselect()
				_changed()
				return
			_push_undo()
			paint_value = 1 - cells[c.y * COLS + c.x]
			painting = true
			_paint(c)
		else:
			painting = false

func _paint(c: Vector2i) -> void:
	var i := c.y * COLS + c.x
	if cells[i] != paint_value:
		cells[i] = paint_value
		_changed()

func _changed() -> void:
	stable = false
	_update_labels()

func _push_undo() -> void:
	undo_stack.append(cells.duplicate())
	if undo_stack.size() > MAX_UNDO:
		undo_stack.pop_front()

func _undo() -> void:
	if undo_stack.is_empty():
		return
	cells = undo_stack.pop_back()
	_changed()

func _toggle_play() -> void:
	running = not running
	accum = 0.0
	_update_labels()

func _step_manual() -> void:
	if not running:
		_advance()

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
	var same := nxt == cells
	cells = nxt
	generation += 1
	stable = same
	if same:
		running = false
	_update_labels()

func _clear() -> void:
	_push_undo()
	cells.fill(0)
	generation = 0
	running = false
	_changed()

func _random() -> void:
	_push_undo()
	for i in cells.size():
		cells[i] = 1 if rng.randf() < 0.333 else 0
	_changed()

func _change_speed(d: int) -> void:
	speed_idx = clampi(speed_idx + d, 0, SPEEDS.size() - 1)
	_update_labels()

func _select_pattern(n: String) -> void:
	if selected == n:
		_deselect()
		return
	selected = n
	for k in pattern_btns:
		pattern_btns[k].set_pressed_no_signal(k == n)

func _deselect() -> void:
	selected = ""
	for k in pattern_btns:
		pattern_btns[k].set_pressed_no_signal(false)

func _process(delta: float) -> void:
	if running:
		accum += delta
		var period: float = 1.0 / float(SPEEDS[speed_idx])
		while accum >= period and running:
			accum -= period
			_advance()

func _unhandled_input(e: InputEvent) -> void:
	if e is InputEventKey and e.pressed and not e.echo:
		match e.keycode:
			KEY_SPACE: _toggle_play()
			KEY_N: _step_manual()
			KEY_C: _clear()
			KEY_R: _random()
			KEY_MINUS, KEY_KP_SUBTRACT: _change_speed(-1)
			KEY_EQUAL, KEY_PLUS, KEY_KP_ADD: _change_speed(1)
			KEY_Z: _undo()
			KEY_ESCAPE: _deselect()
