shader_type canvas_item;
uniform float amount = 1.0;
void fragment() {
  float frame = floor(TIME * 12.0);
  vec2 at = UV + vec2(0.0, (random(frame) - 0.5) * 0.008);
  float grey = dot(texture(SCREEN_TEXTURE, at).rgb, vec3(0.3, 0.59, 0.11));
  grey *= 0.85 + 0.15 * random(frame + 3.0);
  grey += (random(floor(UV / SCREEN_PIXEL_SIZE * 0.5) + frame) - 0.5) * 0.16;
  float x = random(frame + 11.0);
  grey += 0.35 * smoothstep(0.002, 0.0, abs(UV.x - x - (noise(vec2(UV.y * 5.0, frame)) - 0.5) * 0.01)) * step(0.5, random(frame + 5.0));
  vec2 speck = vec2(random(frame + 21.0), random(frame + 22.0));
  grey -= smoothstep(0.014, 0.008, distance(UV * SIZE, speck * SIZE) / SIZE.x + noise(UV * 90.0) * 0.006);
  vec2 d = UV - 0.5;
  COLOR.rgb = mix(COLOR.rgb, grey * vec3(1.0, 0.93, 0.78) * (1.0 - 1.1 * dot(d, d)), amount);
}
