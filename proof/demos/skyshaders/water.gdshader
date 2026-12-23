shader_type spatial;
uniform vec3 sky : source_color = vec3(0.6, 0.75, 0.9);
void vertex() { VERTEX.y += (sin(VERTEX.x * 1.7 + TIME * 1.3) + sin(VERTEX.z * 2.3 + VERTEX.x + TIME * 1.7)) * 0.035; }
void fragment() {
  float small = noise(vec2(VERTEX.x * 3.0 + TIME, VERTEX.z * 5.0)) - 0.5;
  NORMAL = normalize(NORMAL + vec3(small, 0.0, small) * 0.35);
  float glance = pow(1.0 - max(dot(NORMAL, VIEW), 0.0), 3.0);
  ALBEDO = mix(vec3(0.03, 0.2, 0.26), sky, 0.15 + 0.75 * glance);
  ROUGHNESS = 0.15;
}
