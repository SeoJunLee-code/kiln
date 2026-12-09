extends CharacterBody2D

@export var speed := 120.0
@export var jump_speed := 300.0
var coins := 0

func _physics_process(delta: float) -> void:
	if not is_on_floor():
		velocity.y += get_gravity().y * delta
	if Input.is_action_just_pressed("jump") and is_on_floor():
		velocity.y = -jump_speed
	velocity.x = Input.get_axis("move_left", "move_right") * speed
	move_and_slide()

func _on_coin_collected() -> void:
	coins += 1 # a comment with */ in it
