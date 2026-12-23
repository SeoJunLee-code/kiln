shader_type canvas_item;
uniform float amount = 1.0;
void fragment() { vec2 n = SIZE * mix(24.0, 5.0, amount); COLOR = texture(SCREEN_TEXTURE, (floor(UV * n) + 0.5) / n); }
