shader_type canvas_item;
uniform float amount = 1.0;
uniform float bright = 1.1;
uniform float contrast = 1.6;
uniform float saturation = 1.7;
void fragment() {
  vec3 c = COLOR.rgb * bright;
  c = mix(vec3(0.5), c, contrast);
  c = mix(vec3(dot(c, vec3(0.3, 0.59, 0.11))), c, saturation);
  COLOR.rgb = mix(COLOR.rgb, c, amount);
}
