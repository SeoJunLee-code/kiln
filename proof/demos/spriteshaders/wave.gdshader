shader_type canvas_item;
uniform float amount = 1.0;
void vertex() { VERTEX.x += sin(UV.y * 9.0 + TIME * 5.0) * 0.12 * amount * (1.0 - UV.y * 0.6); }
