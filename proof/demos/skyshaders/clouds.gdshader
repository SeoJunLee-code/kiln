shader_type sky;
// The hour (0..24) turns the sun; cover: how much of the sky is cloud.
uniform float hour = 10.0;
uniform float cover : hint_range(0, 1) = 0.5;

float heap(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + vec2(17.0, 9.0); a *= 0.5; }
  return v;
}
// How thick the clouds are over a place.
float thick(vec2 p) { return smoothstep(0.62 - cover * 0.45, 0.95 - cover * 0.3, heap(p + vec2(TIME * 0.06, 0.0)) + 0.12 * heap(p * 5.0 - vec2(TIME * 0.05, 0.0))); }

void sky() {
  float turn = (hour - 6.0) / 12.0 * PI;
  vec3 sun = normalize(vec3(cos(turn), sin(turn) * 0.8, -0.75));
  float day = smoothstep(-0.12, 0.25, sun.y), dusk = smoothstep(0.35, 0.0, abs(sun.y)), up = max(EYEDIR.y, 0.0), near = max(dot(EYEDIR, sun), 0.0);
  vec3 low = mix(vec3(0.05, 0.07, 0.14), vec3(0.72, 0.85, 0.97), day), high = mix(vec3(0.01, 0.015, 0.05), vec3(0.16, 0.38, 0.78), day);
  vec3 warm = vec3(1.0, 0.45, 0.18);
  vec3 c = mix(low, high, pow(up, 0.55));
  c = mix(c, warm, dusk * pow(1.0 - up, 4.0) * (0.25 + 0.6 * pow(near, 3.0)));
  // Stars, where it is dark enough: one in some cells of a net over the sky.
  vec2 net = EYEDIR.xz / (up + 0.25) * 60.0;
  vec2 in_cell = fract(net) - 0.5;
  c += step(0.93, random(floor(net))) * smoothstep(0.16, 0.0, length(in_cell)) * (1.0 - day) * up * 2.0 * (0.7 + 0.3 * sin(TIME * 3.0 + random(floor(net)) * 40.0));
  vec3 light = mix(vec3(1.0, 0.6, 0.35), vec3(1.0, 0.97, 0.9), smoothstep(0.0, 0.4, sun.y)) * day;
  float disc = smoothstep(0.9988, 0.9994, dot(EYEDIR, sun));
  c += light * (pow(near, 60.0) * 0.35 + pow(near, 6.0) * 0.12);
  // Clouds lie on a plane above: where this way meets it, and a little on towards the sun, for their lit side.
  if (EYEDIR.y > 0.015) {
    vec2 at = EYEDIR.xz / EYEDIR.y * 1.1;
    float t = thick(at), beyond = thick(at + sun.xz * 0.16), far = smoothstep(0.015, 0.16, EYEDIR.y);
    vec3 lit = mix(vec3(0.05, 0.06, 0.1), light * 1.02 + vec3(0.03), clamp(1.15 - beyond * 0.75, 0.0, 1.0));
    vec3 dark = mix(vec3(0.03, 0.035, 0.06), vec3(0.45, 0.5, 0.6), day);
    vec3 cloud = mix(lit, mix(dark, lit, 0.35), t * t) + light * pow(near, 12.0) * (1.0 - t) * 0.6;
    disc *= 1.0 - t;
    c = mix(c, cloud, t * far);
  }
  COLOR = c + light * disc;
}
