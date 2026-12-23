shader_type canvas_item;
uniform float amount = 1.0;
void fragment() {
  vec4 sum = vec4(0.0);
  for (int y = -3; y <= 3; y++) for (int x = -3; x <= 3; x++) {
    vec4 c = texture(TEXTURE, UV + vec2(float(x), float(y)) * TEXTURE_PIXEL_SIZE * 1.6 * amount);
    sum += vec4(c.rgb * c.a, c.a);
  }
  COLOR = vec4(sum.rgb / max(sum.a, 0.001), sum.a / 49.0);
}
