shader_type canvas_item;
uniform vec2 away = vec2(0.12, 0.12);
uniform float soft = 0.0;
uniform float amount = 1.0;
void fragment() {
  float a = 0.0;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) a += texture(TEXTURE, UV - away * amount + vec2(float(x), float(y)) * TEXTURE_PIXEL_SIZE * soft).a / 25.0;
  vec4 dark = vec4(0.0, 0.0, 0.05, a * 0.55);
  COLOR = vec4(mix(dark.rgb, COLOR.rgb, COLOR.a), COLOR.a + dark.a * (1.0 - COLOR.a));
}
