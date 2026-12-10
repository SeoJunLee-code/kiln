extends Control

const BoardScript := preload("res://board.gd")
const SPEEDS := [1, 2, 5, 10, 30]
const PATTERNS := {
	"Glider": [Vector2i(1, 0), Vector2i(2, 1), Vector2i(0, 2), Vector2i(1, 2), Vector2i(2, 2)],
	"Blinker": [Vector2i(0, 0), Vector2i(1, 0), Vector2i(2, 0)],
	"Block": [Vector2i(0, 0), Vector2i(1, 0), Vector2i(0, 1), Vector2i(1, 1)],
}

var board: Control
var generation := 0
var running := false
var stable := false
var speed_idx := 2
var accum := 0.0
var undo_stack: Array[PackedByteArray] = []
var selected := ""
var paint_state := 0
var painting := false
var rng := RandomNumberGenerator.new()
var buttons := {}
var lbl_gen: Label
var lbl_alive: Label
var lbl_cell: Label
var lbl_speed: Label
var lbl_stable: Label

func _ready() -> void:
	rng.seed = 12345
	board = BoardScript.new()
	board.position = Vector2(20, 20)
	add_child(board)
	board.hovered.connect(_on_hover)
	board.pressed_cell.connect(_on_press)
	board.dragged_cell.connect(_on_drag)
	board.released.connect(func(): painting = false)
	var panel := VBoxContainer.new()
	panel.position = Vector2(840, 20)
	panel.custom_minimum_size = Vector2(240, 0)
	panel.add_theme_constant_override("separation", 6)
	add_child(panel)
	lbl_gen = _label(panel)
	lbl_alive = _label(panel)
	lbl_cell = _label(panel)
	lbl_cell.text = "Cell -"
	lbl_speed = _label(panel)
	lbl_stable = _label(panel)
	for n in ["Play", "Step", "Clear", "Random", "Slower", "Faster", "Undo"]:
		buttons[n] = _button(panel, n, false)
	for n in PATTERNS:
		buttons[n] = _button(panel, n, true)
	_refresh()

func _label(p: Control) -> Label:
	var l := Label.new()
	p.add_child(l)
	return l

func _button(p: Control, n: String, toggle: bool) -> Button:
	var b := Button.new()
	b.text = n
	b.toggle_mode = toggle
	b.focus_mode = Control.FOCUS_NONE
	p.add_child(b)
	if toggle:
		b.pressed.connect(_on_pattern.bind(n))
	else:
		b.pressed.connect(_on_button.bind(n))
	return b

func _on_button(n: String) -> void:
	match n:
		"Play": toggle_play()
		"Step": step_once()
		"Clear": do_clear()
		"Random": do_random()
		"Slower": change_speed(-1)
		"Faster": change_speed(1)
		"Undo": do_undo()

func _on_pattern(n: String) -> void:
	selected = n if buttons[n].button_pressed else ""
	_refresh()

func _unhandled_key_input(event: InputEvent) -> void:
	if not (event is InputEventKey) or not event.pressed or event.echo:
		return
	match event.keycode:
		KEY_SPACE: toggle_play()
		KEY_N: step_once()
		KEY_C: do_clear()
		KEY_R: do_random()
		KEY_MINUS, KEY_KP_SUBTRACT: change_speed(-1)
		KEY_EQUAL, KEY_PLUS, KEY_KP_ADD: change_speed(1)
		KEY_Z: do_undo()
		KEY_ESCAPE:
			selected = ""
		_: return
	get_viewport().set_input_as_handled()
	_refresh()

func toggle_play() -> void:
	running = not running
	accum = 0.0

func push_undo() -> void:
	undo_stack.append(board.cells.duplicate())
	if undo_stack.size() > 20:
		undo_stack.pop_front()

func do_undo() -> void:
	if undo_stack.is_empty():
		return
	board.cells = undo_stack.pop_back()
	stable = false
	board.queue_redraw()

func do_clear() -> void:
	push_undo()
	board.cells.fill(0)
	generation = 0
	running = false
	stable = false
	board.queue_redraw()

func do_random() -> void:
	push_undo()
	for i in board.cells.size():
		board.cells[i] = 1 if rng.randf() < 0.3333 else 0
	stable = false
	board.queue_redraw()

func change_speed(d: int) -> void:
	speed_idx = clampi(speed_idx + d, 0, SPEEDS.size() - 1)

func step_once() -> void:
	if running:
		return
	advance()

func advance() -> void:
	var W: int = BoardScript.COLS
	var H: int = BoardScript.ROWS
	var old: PackedByteArray = board.cells
	var nw := PackedByteArray()
	nw.resize(W * H)
	for y in H:
		for x in W:
			var n := 0
			for dy in [-1, 0, 1]:
				for dx in [-1, 0, 1]:
					if dx != 0 or dy != 0:
						n += old[((y + dy + H) % H) * W + (x + dx + W) % W]
			var alive: bool = old[y * W + x] == 1
			nw[y * W + x] = 1 if (n == 3 or (alive and n == 2)) else 0
	generation += 1
	if nw == old:
		stable = true
		running = false
	else:
		stable = false
	board.cells = nw
	board.queue_redraw()

func _process(delta: float) -> void:
	if running:
		accum += delta
		var iv: float = 1.0 / SPEEDS[speed_idx]
		while accum >= iv and running:
			accum -= iv
			advance()
	_refresh()

func _on_hover(c: Vector2i) -> void:
	lbl_cell.text = ("Cell %d,%d" % [c.x, c.y]) if c.x >= 0 else "Cell -"

func _set_cell(c: Vector2i, v: int) -> void:
	if board.cells[c.y * BoardScript.COLS + c.x] != v:
		board.cells[c.y * BoardScript.COLS + c.x] = v
		stable = false
		board.queue_redraw()

func _on_press(c: Vector2i) -> void:
	push_undo()
	stable = false
	if selected != "":
		for o in PATTERNS[selected]:
			var p: Vector2i = c + o
			_set_cell(Vector2i(p.x % BoardScript.COLS, p.y % BoardScript.ROWS), 1)
		selected = ""
		return
	paint_state = 1 - board.cells[c.y * BoardScript.COLS + c.x]
	painting = true
	_set_cell(c, paint_state)

func _on_drag(c: Vector2i) -> void:
	if painting:
		_set_cell(c, paint_state)

func _refresh() -> void:
	var alive := 0
	for v in board.cells:
		alive += v
	lbl_gen.text = "Generation %d" % generation
	lbl_alive.text = "Alive %d" % alive
	lbl_speed.text = "Speed %d/s" % SPEEDS[speed_idx]
	lbl_stable.text = "Stable" if stable else " "
	buttons["Play"].text = "Pause" if running else "Play"
	for n in PATTERNS:
		buttons[n].set_pressed_no_signal(selected == n)
