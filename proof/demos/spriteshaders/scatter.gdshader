shader_type canvas_item;
uniform float amount = 1.0;
void fragment() {
  float gone = 1.0 - amount;
  vec2 cell = floor(UV * 48.0);
  vec2 from = UV - (vec2(random(cell), random(cell + 91.0)) - vec2(0.5, 0.8)) * gone * gone;
  COLOR = texture(TEXTURE, from);
  COLOR.a *= step(gone * 1.1, random(cell + 7.0) + 0.1);
}
