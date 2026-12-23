shader_type canvas_item;
uniform float amount = 1.0;
void fragment() {
  vec2 p = VERTEX;
  float r = length(p), a = amount * 3.0 * exp(-r * 0.45);
  p = mat2(vec2(cos(a), sin(a)), vec2(-sin(a), cos(a))) * p;
  COLOR = texture(SCREEN_TEXTURE, p / SIZE + 0.5);
}
