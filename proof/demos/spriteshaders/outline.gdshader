shader_type canvas_item;
uniform vec3 color : source_color = vec3(1.0, 1.0, 1.0);
uniform float amount = 1.0;
const vec2 D[8] = { vec2(1.0, 0.0), vec2(-1.0, 0.0), vec2(0.0, 1.0), vec2(0.0, -1.0), vec2(0.7, 0.7), vec2(-0.7, 0.7), vec2(0.7, -0.7), vec2(-0.7, -0.7) };
void fragment() {
  float a = 0.0;
  for (int i = 0; i < D.length(); i++) a = max(a, texture(TEXTURE, UV + D[i] * TEXTURE_PIXEL_SIZE * 4.0 * amount).a);
  COLOR = mix(vec4(color, a), COLOR, COLOR.a);
}
