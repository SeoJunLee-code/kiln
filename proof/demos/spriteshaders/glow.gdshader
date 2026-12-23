shader_type canvas_item;
uniform float amount = 1.0;
void fragment() {
  vec3 light = vec3(0.0);
  for (int i = 1; i <= 40; i++) {
    float r = sqrt(float(i) / 40.0) * 13.0, a = float(i) * 2.4;
    vec4 c = texture(TEXTURE, UV + vec2(cos(a), sin(a)) * r * TEXTURE_PIXEL_SIZE);
    light += max(c.rgb - 0.55, 0.0) * c.a / 9.0;
  }
  light *= amount * (0.85 + 0.15 * sin(TIME * 5.0));
  float a = max(COLOR.a, clamp(max(light.r, max(light.g, light.b)), 0.0, 1.0));
  COLOR = vec4((COLOR.rgb * COLOR.a + light) / max(a, 0.001), a);
}
