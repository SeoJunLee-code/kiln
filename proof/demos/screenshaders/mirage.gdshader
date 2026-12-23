shader_type canvas_item;
uniform float amount = 1.0;
void fragment() {
  vec2 off = vec2(noise(vec2(UV.y * 30.0, TIME * 1.5)) - 0.5, noise(vec2(UV.y * 22.0 + 9.0, TIME * 1.2)) - 0.5);
  COLOR = texture(SCREEN_TEXTURE, SCREEN_UV + off * vec2(0.035, 0.012) * amount);
}
