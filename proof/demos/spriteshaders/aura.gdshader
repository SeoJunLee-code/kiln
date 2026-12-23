shader_type canvas_item;
uniform float amount = 1.0;
const vec2 D[8] = { vec2(1.0, 0.0), vec2(-1.0, 0.0), vec2(0.0, 1.0), vec2(0.0, -1.0), vec2(0.7, 0.7), vec2(-0.7, 0.7), vec2(0.7, -0.7), vec2(-0.7, -0.7) };
void fragment() {
  float a = 0.0;
  for (int k = 1; k <= 5; k++) {
    float wave = noise(UV * 7.0 + vec2(0.0, TIME * 3.0)) * 0.7 + 0.6;
    for (int i = 0; i < D.length(); i++) a += texture(TEXTURE, UV + D[i] * TEXTURE_PIXEL_SIZE * float(k) * 2.6 * wave).a;
  }
  vec4 fire = vec4(mix(vec3(1.0, 0.25, 0.05), vec3(1.0, 0.9, 0.3), a / 40.0), clamp(a / 22.0, 0.0, 1.0) * amount);
  COLOR = mix(fire, COLOR, COLOR.a);
}
