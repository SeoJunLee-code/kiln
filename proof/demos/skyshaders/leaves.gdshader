shader_type spatial;
// A box's corners drawn in to a ball, with lumps, swaying more the higher they are.
void vertex() {
  vec3 p = VERTEX / SIZE * 2.0;
  VERTEX = normalize(p) * SIZE * (0.42 + 0.2 * noise(p * 1.8 + MODEL_MATRIX[3].xyz * 3.0));
  VERTEX.x += sin(TIME * 1.4 + MODEL_MATRIX[3].x) * 0.05 * (p.y + 1.0);
}
void fragment() { ALBEDO *= 0.7 + 0.6 * noise(UV * 9.0); }
