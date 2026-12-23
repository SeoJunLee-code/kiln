shader_type canvas_item;
uniform float amount = 1.0;
void fragment() {
  vec2 d = (UV - 0.5) * 2.0;
  vec2 at = (d * (1.0 + dot(d, d) * 0.06 * amount)) * 0.5 + 0.5;
  vec2 off = d * 0.004 * amount;
  vec3 c = vec3(texture(SCREEN_TEXTURE, at + off).r, texture(SCREEN_TEXTURE, at).g, texture(SCREEN_TEXTURE, at - off).b);
  c *= 1.0 - 0.3 * amount * (0.5 + 0.5 * sin(at.y / SCREEN_PIXEL_SIZE.y * PI * 0.5));
  if (max(abs(at.x - 0.5), abs(at.y - 0.5)) > 0.5) c = vec3(0.0);
  COLOR.rgb = c;
}
