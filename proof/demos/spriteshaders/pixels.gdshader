shader_type canvas_item;
uniform float amount = 1.0;
void fragment() { float n = mix(96.0, 12.0, amount); COLOR = texture(TEXTURE, (floor(UV * n) + 0.5) / n); COLOR.a = step(0.5, COLOR.a); }
