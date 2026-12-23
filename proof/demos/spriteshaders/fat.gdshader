shader_type canvas_item;
uniform float amount = 1.0;
void fragment() {
  vec4 sum = vec4(0.0);
  for (int k = 1; k <= 3; k++) for (int i = 0; i < 16; i++) {
    float a = float(i) * TAU / 16.0;
    vec4 c = texture(TEXTURE, UV + vec2(cos(a), sin(a)) * TEXTURE_PIXEL_SIZE * float(k) * 2.5 * amount);
    sum += vec4(c.rgb * c.a, c.a);
  }
  vec4 round_it = vec4(sum.rgb / max(sum.a, 0.001), clamp(sum.a, 0.0, 1.0));
  COLOR = mix(round_it, COLOR, COLOR.a);
}
