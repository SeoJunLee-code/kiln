extends SceneTree
# Walks the way with the keys held as a player would: to the door without the key, then for the key, back and out.
const HEADING := {"R": 0, "D": 1, "L": 2, "U": 3}
var g
var todo: Array = []
var heading := 0
func way(path: String) -> void:
	for step in path.split(" "):
		var turn: int = posmod(HEADING[step[0]] - heading, 4)
		if turn:
			todo.append(["ui_left", 60] if turn == 3 else ["ui_right", 60 * turn])
		heading = HEADING[step[0]]
		todo.append(["ui_up", 40 * int(step.substr(1))])
func _initialize() -> void:
	g = load("res://main.tscn").instantiate()
	root.add_child(g)
	way("R2 D2 L2 D2 R4 D2 R3")
	todo.append(["shut", 1])
	way("L1 U2 R2 U2 L2 U2 R2")
	todo.append(["key", 1])
	way("L2 D2 R2 D2 L2 D2 R3")
	way("D1")
func _physics_process(_d: float) -> bool:
	if g.mode == "title":
		g.begin()
		g.mode = "play"
		return false
	if g.mode == "end" or todo.is_empty():
		quit(0 if g.mode == "end" and g.door == null else 1)
		return false
	var now: Array = todo[0]
	if (now[0] == "shut" and g.door == null) or (now[0] == "key" and not g.has_key):
		quit(1)
	for a in ["ui_left", "ui_right", "ui_up"]:
		if a == now[0]:
			Input.action_press(a)
		else:
			Input.action_release(a)
	now[1] -= 1
	if now[1] <= 0:
		todo.pop_front()
	return false
