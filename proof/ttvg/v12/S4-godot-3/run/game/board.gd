extends Control

signal hovered(cell: Vector2i)
signal pressed_cell(cell: Vector2i)
signal dragged_cell(cell: Vector2i)
signal released

const COLS := 40
const ROWS := 30
const CELL := 20

var cells := PackedByteArray()
var hover := Vector2i(-1, -1)

func _init() -> void:
	cells.resize(COLS * ROWS)
	custom_minimum_size = Vector2(COLS * CELL, ROWS * CELL)
	size = custom_minimum_size
	mouse_filter = Control.MOUSE_FILTER_STOP

func _to_cell(p: Vector2) -> Vector2i:
	var c := Vector2i(int(floor(p.x / CELL)), int(floor(p.y / CELL)))
	if c.x < 0 or c.y < 0 or c.x >= COLS or c.y >= ROWS:
		return Vector2i(-1, -1)
	return c

func _gui_input(event: InputEvent) -> void:
	if event is InputEventMouseMotion:
		var c := _to_cell(event.position)
		if c != hover:
			hover = c
			hovered.emit(c)
		if (event.button_mask & MOUSE_BUTTON_MASK_LEFT) != 0 and c.x >= 0:
			dragged_cell.emit(c)
	elif event is InputEventMouseButton and event.button_index == MOUSE_BUTTON_LEFT:
		if event.pressed:
			var c := _to_cell(event.position)
			if c.x >= 0:
				pressed_cell.emit(c)
		else:
			released.emit()

func _notification(what: int) -> void:
	if what == NOTIFICATION_MOUSE_EXIT:
		hover = Vector2i(-1, -1)
		hovered.emit(hover)

func _draw() -> void:
	draw_rect(Rect2(Vector2.ZERO, size), Color(0.1, 0.1, 0.12))
	for y in ROWS:
		for x in COLS:
			if cells[y * COLS + x] == 1:
				draw_rect(Rect2(x * CELL, y * CELL, CELL, CELL), Color(0.3, 0.9, 0.4))
	var lc := Color(0.35, 0.35, 0.42)
	for x in COLS + 1:
		draw_line(Vector2(x * CELL, 0), Vector2(x * CELL, ROWS * CELL), lc, 1.0)
	for y in ROWS + 1:
		draw_line(Vector2(0, y * CELL), Vector2(COLS * CELL, y * CELL), lc, 1.0)
