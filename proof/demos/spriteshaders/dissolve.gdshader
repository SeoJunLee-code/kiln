shader_type canvas_item;
uniform float amount = 1.0;
uniform float edge = 0.07;
void fragment() {
  float n = noise(UV * 9.0) * 0.7 + noise(UV * 23.0) * 0.3;
  float left = amount * (1.0 + edge);
  if (n > left) discard;
  if (n > left - edge) COLOR.rgb = mix(vec3(1.0, 0.3, 0.0), vec3(1.0, 0.95, 0.5), (left - n) / edge);
}
