extends Control

const COLS := 40
const ROWS := 30
const CELL := 20
const ORIGIN := Vector2(10, 20)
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
var accum := 0.0
var stable := false
var undo_stack: Array = []
var selected := ""
var painting := false
var paint_value := 1
var hover := Vector2i(-1, -1)
var rng := RandomNumberGenerator.new()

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
	_build_ui()
	_update_labels()

func _build_ui() -> void:
	var box := VBoxContainer.new()
	box.position = Vector2(830, 10)
	box.custom_minimum_size = Vector2(260, 0)
	box.add_theme_constant_override("separation", 5)
	add_child(box)
	gen_label = _label(box)
	alive_label = _label(box)
	cell_label = _label(box)
	speed_label = _label(box)
	stable_label = _label(box)
	play_btn = _button(box, "Play", _toggle_play)
	_button(box, "Step", _step_pressed)
	_button(box, "Clear", _clear)
	_button(box, "Random", _random)
	var sp := HBoxContainer.new()
	box.add_child(sp)
	_button(sp, "Slower", _change_speed.bind(-1))
	_button(sp, "Faster", _change_speed.bind(1))
	_button(box, "Undo", _undo)
	var pr := HBoxContainer.new()
	box.add_child(pr)
	for n in PATTERNS:
		var b := _button(pr, n, _select_pattern.bind(n))
		b.toggle_mode = true
		pattern_btns[n] = b

func _label(p: Control) -> Label:
	var l := Label.new()
	l.add_theme_font_size_override("font_size", 16)
	p.add_child(l)
	return l

func _button(p: Control, t: String, cb: Callable) -> Button:
	var b := Button.new()
	b.text = t
	b.focus_mode = Control.FOCUS_NONE
	b.custom_minimum_size = Vector2(80, 30)
	b.pressed.connect(cb)
	p.add_child(b)
	return b

func _update_labels() -> void:
	var alive := 0
	for v in cells:
		alive += v
	gen_label.text = "Generation %d" % generation
	alive_label.text = "Alive %d" % alive
	if hover.x >= 0:
		cell_label.text = "Cell %d,%d" % [hover.x, hover.y]
	else:
		cell_label.text = "Cell -,-"
	speed_label.text = "Speed %d/s" % SPEEDS[speed_idx]
	stable_label.text = "Stable" if stable else ""
	play_btn.text = "Pause" if running else "Play"
	for n in pattern_btns:
		pattern_btns[n].set_pressed_no_signal(n == selected)
	queue_redraw()

func _draw() -> void:
	var alive_c := Color(0.35, 0.9, 0.4)
	var dead_c := Color(0.1, 0.1, 0.14)
	for y in ROWS:
		for x in COLS:
			var r := Rect2(ORIGIN + Vector2(x, y) * CELL, Vector2(CELL, CELL))
			draw_rect(r, alive_c if cells[y * COLS + x] == 1 else dead_c)
	var line := Color(0.35, 0.35, 0.42)
	for x in COLS + 1:
		var px := ORIGIN.x + x * CELL
		draw_line(Vector2(px, ORIGIN.y), Vector2(px, ORIGIN.y + ROWS * CELL), line, 1.0)
	for y in ROWS + 1:
		var py := ORIGIN.y + y * CELL
		draw_line(Vector2(ORIGIN.x, py), Vector2(ORIGIN.x + COLS * CELL, py), line, 1.0)

func _process(delta: float) -> void:
	if not running:
		return
	accum += delta
	var interval: float = 1.0 / SPEEDS[speed_idx]
	while accum >= interval and running:
		accum -= interval
		_advance()
	_update_labels()

func _advance() -> void:
	var nxt := PackedByteArray()
	nxt.resize(COLS * ROWS)
	for y in ROWS:
		for x in COLS:
			var n := 0
			for dy in [-1, 0, 1]:
				for dx in [-1, 0, 1]:
					if dx == 0 and dy == 0:
						continue
					n += cells[((y + dy + ROWS) % ROWS) * COLS + (x + dx + COLS) % COLS]
			var alive := cells[y * COLS + x] == 1
			nxt[y * COLS + x] = 1 if (n == 3 or (alive and n == 2)) else 0
	generation += 1
	if nxt == cells:
		stable = true
		running = false
	cells = nxt

func _push_undo() -> void:
	undo_stack.append(cells.duplicate())
	if undo_stack.size() > 20:
		undo_stack.pop_front()

func _changed() -> void:
	stable = false
	_update_labels()

func _toggle_play() -> void:
	running = not running
	accum = 0.0
	_update_labels()

func _step_pressed() -> void:
	if running:
		return
	_advance()
	_update_labels()

func _clear() -> void:
	_push_undo()
	cells.fill(0)
	generation = 0
	running = false
	stable = false
	_update_labels()

func _random() -> void:
	_push_undo()
	for i in cells.size():
		cells[i] = 1 if rng.randf() < 0.33 else 0
	_changed()

func _change_speed(d: int) -> void:
	speed_idx = clampi(speed_idx + d, 0, SPEEDS.size() - 1)
	_update_labels()

func _undo() -> void:
	if undo_stack.is_empty():
		return
	cells = undo_stack.pop_back()
	_changed()

func _select_pattern(n: String) -> void:
	selected = "" if selected == n else n
	_update_labels()

func _cell_at(p: Vector2) -> Vector2i:
	var l := p - ORIGIN
	if l.x < 0 or l.y < 0 or l.x >= COLS * CELL or l.y >= ROWS * CELL:
		return Vector2i(-1, -1)
	return Vector2i(int(l.x) / CELL, int(l.y) / CELL)

func _stamp(c: Vector2i) -> void:
	_push_undo()
	for o in PATTERNS[selected]:
		var x: int = (c.x + o.x) % COLS
		var y: int = (c.y + o.y) % ROWS
		cells[y * COLS + x] = 1
	selected = ""
	_changed()

func _input(e: InputEvent) -> void:
	if e is InputEventMouseMotion:
		hover = _cell_at(e.position)
		if painting and hover.x >= 0:
			var i := hover.y * COLS + hover.x
			if cells[i] != paint_value:
				cells[i] = paint_value
				stable = false
		_update_labels()
	elif e is InputEventMouseButton and e.button_index == MOUSE_BUTTON_LEFT:
		if e.pressed:
			var c := _cell_at(e.position)
			if c.x < 0:
				return
			if selected != "":
				_stamp(c)
			else:
				_push_undo()
				var i := c.y * COLS + c.x
				paint_value = 1 - cells[i]
				cells[i] = paint_value
				painting = true
				_changed()
		else:
			painting = false
	elif e is InputEventKey and e.pressed and not e.echo:
		var kc: int = e.keycode
		if kc == KEY_NONE:
			kc = e.physical_keycode
		if e.unicode == 45:
			kc = KEY_MINUS
		elif e.unicode == 43 or e.unicode == 61:
			kc = KEY_EQUAL
		match kc:
			KEY_SPACE: _toggle_play()
			KEY_N: _step_pressed()
			KEY_C: _clear()
			KEY_R: _random()
			KEY_MINUS, KEY_KP_SUBTRACT: _change_speed(-1)
			KEY_EQUAL, KEY_PLUS, KEY_KP_ADD: _change_speed(1)
			KEY_Z: _undo()
			KEY_ESCAPE:
				selected = ""
				_update_labels()
