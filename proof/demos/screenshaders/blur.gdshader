shader_type canvas_item;
uniform float amount = 1.0;
void fragment() {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 24; i++) {
    float a = float(i) * 2.4, r = sqrt(float(i) / 24.0) * 9.0 * amount;
    sum += texture(SCREEN_TEXTURE, SCREEN_UV + vec2(cos(a), sin(a)) * r * SCREEN_PIXEL_SIZE).rgb;
  }
  COLOR.rgb = sum / 24.0;
}
