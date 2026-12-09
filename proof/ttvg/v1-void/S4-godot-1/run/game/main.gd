extends Control

const W := 40
const H := 30
const CELL := 18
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
var undo_stack: Array[PackedByteArray] = []
var selected := ""
var paint_value := 1
var painting := false
var hover := Vector2i(-1, -1)
var rng := RandomNumberGenerator.new()

var board: Control
var play_btn: Button
var step_btn: Button
var gen_label: Label
var alive_label: Label
var cell_label: Label
var speed_label: Label
var stable_label: Label
var pattern_btns := {}

func _ready() -> void:
	rng.seed = 12345
	cells.resize(W * H)
	cells.fill(0)
	board = Control.new()
	board.name = "Board"
	board.position = Vector2(20, 20)
	board.size = Vector2(W * CELL, H * CELL)
	board.mouse_filter = Control.MOUSE_FILTER_STOP
	board.draw.connect(_draw_board)
	board.gui_input.connect(_board_input)
	board.mouse_exited.connect(_on_board_exit)
	add_child(board)

	var panel := VBoxContainer.new()
	panel.position = Vector2(W * CELL + 40, 20)
	panel.custom_minimum_size = Vector2(300, 0)
	panel.add_theme_constant_override("separation", 6)
	add_child(panel)
	gen_label = _label(panel)
	alive_label = _label(panel)
	cell_label = _label(panel)
	speed_label = _label(panel)
	stable_label = _label(panel)
	play_btn = _button(panel, "Play", _toggle_play)
	step_btn = _button(panel, "Step", _step_pressed)
	_button(panel, "Clear", _clear)
	_button(panel, "Random", _random)
	_button(panel, "Slower", func(): _change_speed(-1))
	_button(panel, "Faster", func(): _change_speed(1))
	_button(panel, "Undo", _undo)
	for n in PATTERNS:
		var b := _button(panel, n, func(): _select_pattern(n))
		b.toggle_mode = true
		pattern_btns[n] = b
	_refresh()

func _label(parent: Node) -> Label:
	var l := Label.new()
	parent.add_child(l)
	return l

func _button(parent: Node, text: String, cb: Callable) -> Button:
	var b := Button.new()
	b.text = text
	b.name = text
	b.focus_mode = Control.FOCUS_NONE
	b.custom_minimum_size = Vector2(0, 28)
	b.pressed.connect(cb)
	parent.add_child(b)
	return b

func _alive_count() -> int:
	var n := 0
	for v in cells:
		n += v
	return n

func _refresh() -> void:
	gen_label.text = "Generation %d" % generation
	alive_label.text = "Alive %d" % _alive_count()
	if hover.x >= 0:
		cell_label.text = "Cell %d,%d" % [hover.x, hover.y]
	else:
		cell_label.text = ""
	speed_label.text = "Speed %d/s" % SPEEDS[speed_idx]
	stable_label.text = "Stable" if stable else ""
	play_btn.text = "Pause" if running else "Play"
	step_btn.disabled = running
	for n in pattern_btns:
		pattern_btns[n].set_pressed_no_signal(selected == n)
	board.queue_redraw()

func _draw_board() -> void:
	board.draw_rect(Rect2(Vector2.ZERO, board.size), Color(0.4, 0.4, 0.45))
	for y in H:
		for x in W:
			var c := Color(0.3, 0.9, 0.4) if cells[y * W + x] == 1 else Color(0.12, 0.12, 0.16)
			board.draw_rect(Rect2(x * CELL + 1, y * CELL + 1, CELL - 1, CELL - 1), c)

func _push_undo() -> void:
	undo_stack.append(cells.duplicate())
	if undo_stack.size() > 20:
		undo_stack.pop_front()

func _cell_at(p: Vector2) -> Vector2i:
	var c := Vector2i(int(floor(p.x / CELL)), int(floor(p.y / CELL)))
	if c.x < 0 or c.y < 0 or c.x >= W or c.y >= H:
		return Vector2i(-1, -1)
	return c

func _board_input(e: InputEvent) -> void:
	if e is InputEventMouseMotion:
		hover = _cell_at(e.position)
		if painting and hover.x >= 0 and cells[hover.y * W + hover.x] != paint_value:
			cells[hover.y * W + hover.x] = paint_value
			stable = false
		_refresh()
	elif e is InputEventMouseButton and e.button_index == MOUSE_BUTTON_LEFT:
		if e.pressed:
			var c := _cell_at(e.position)
			if c.x < 0:
				return
			hover = c
			_push_undo()
			stable = false
			if selected != "":
				for o in PATTERNS[selected]:
					var p: Vector2i = c + o
					cells[(p.y % H) * W + (p.x % W)] = 1
				selected = ""
			else:
				paint_value = 1 - cells[c.y * W + c.x]
				cells[c.y * W + c.x] = paint_value
				painting = true
			_refresh()
		else:
			painting = false

func _on_board_exit() -> void:
	hover = Vector2i(-1, -1)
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

func _advance() -> void:
	var nxt := PackedByteArray()
	nxt.resize(W * H)
	for y in H:
		for x in W:
			var n := 0
			for dy in [-1, 0, 1]:
				for dx in [-1, 0, 1]:
					if dx != 0 or dy != 0:
						n += cells[((y + dy + H) % H) * W + (x + dx + W) % W]
			var alive := cells[y * W + x] == 1
			nxt[y * W + x] = 1 if (n == 3 or (alive and n == 2)) else 0
	generation += 1
	stable = false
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
	for i in W * H:
		cells[i] = 1 if rng.randf() < 0.33 else 0
	stable = false
	_refresh()

func _change_speed(d: int) -> void:
	speed_idx = clampi(speed_idx + d, 0, SPEEDS.size() - 1)
	_refresh()

func _undo() -> void:
	if undo_stack.is_empty():
		return
	cells = undo_stack.pop_back()
	stable = false
	_refresh()

func _select_pattern(n: String) -> void:
	selected = "" if selected == n else n
	_refresh()

func _process(delta: float) -> void:
	if running:
		accum += delta
		var iv: float = 1.0 / float(SPEEDS[speed_idx])
		while accum >= iv and running:
			accum -= iv
			_advance()

func _input(e: InputEvent) -> void:
	if e is InputEventMouseButton and e.button_index == MOUSE_BUTTON_LEFT and not e.pressed:
		painting = false
	if e is InputEventKey and e.pressed and not e.echo:
		match e.keycode:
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
