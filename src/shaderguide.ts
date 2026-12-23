// `guide shader` and `guide effects`. Registered in src/guide.ts; tests/shader.test.ts compiles every shader in them.
export const SHADER_GUIDE = `FILE.gdshader beside the scene, in Godot 4's shading language: written once, drawn alike in 2D, on
WebGPU and on WebGL2. check reads it, by line. It never changes state. Ready ones: guide effects

ON                                 FIRST LINE
a thing in 2D, or pinned over 3D   shader_type canvas_item;  fragment() vertex()
a thing in 3D                      shader_type spatial;      fragment() vertex()
an entity with no box: the view    shader_type canvas_item;  words and pinned things stay on top
an entity with no box: 3D sky      shader_type sky;          sky()
  shader melt.gdshader set=edge:0.1;hot:#ff9020;tex:rock.png;way:1,0 amount=1
  tween shader.amount 0 0.8 on=die
A script: w.get(id, 'shader').set = 'edge:0.2'

canvas_item  UV 0..1, y down. COLOR starts as the thing (or view) as drawn: write it.
  TEXTURE is that picture; SCREEN_TEXTURE at SCREEN_UV the view so far (2D things, whole view).
  TEXTURE_PIXEL_SIZE SCREEN_PIXEL_SIZE FRAGCOORD
spatial  write ALBEDO (starts as the sprite's colour) EMISSION ALPHA ROUGHNESS METALLIC NORMAL;
  read UV (0..1 a side) VIEW VERTEX CAMERA_POSITION_WORLD (world, y up). The engine lights it.
vertex()  VERTEX: units from the box's middle (3D: y up). In 2D grow= gives it room
sky()  EYEDIR (y up) SKY_COORDS LIGHT0_DIRECTION; write COLOR
all  TIME (game seconds) SIZE (units) PI TAU; noise(vec2|vec3) random(float|vec2|vec3): 0..1, the
  same on every GPU, unlike fract(sin())
render_mode unshaded, blend_add

UNLIKE GODOT  Colours are as shown, not linear. A for counts to a constant (or a uniform int with
hint_range). No while, recursion, struct, uint, out, light(), #define; arrays only const.
40000 steps a pixel at most: a texture() is 10, a noise() 60.
One that fails is drawn plain, and look says why.`;

export const EFFECTS_GUIDE = `Bodies of void fragment() { } unless said; amount: uniform float amount = 1.0;

CANVAS_ITEM ON A THING
outline (grow=0.2)
  float a = 0.0;
  for (int i = 0; i < 8; i++) { float t = float(i) * TAU / 8.0; a = max(a, texture(TEXTURE, UV + vec2(cos(t), sin(t)) * TEXTURE_PIXEL_SIZE * 3.0).a); }
  COLOR = mix(vec4(1.0, 1.0, 1.0, a), COLOR, COLOR.a);
dissolve (tween amount 1 to 0)
  float n = noise(UV * 8.0);
  if (n > amount) discard;
  if (n > amount - 0.08) COLOR.rgb = vec3(1.0, 0.6, 0.1);
hit flash (tween amount 1 to 0)
  COLOR.rgb = mix(COLOR.rgb, vec3(1.0), amount);
flag, grass (vertex, grow=0.3)
  VERTEX.x += sin(UV.y * 6.0 + TIME * 4.0) * 0.1 * (1.0 - UV.y);
water, heat (a box over the level, color=#0000)
  vec2 at = SCREEN_UV + vec2(sin(UV.y * 40.0 + TIME * 4.0) * 0.004, 0.0);
  COLOR = vec4(texture(SCREEN_TEXTURE, at).rgb * vec3(0.7, 0.9, 1.1), 1.0);

CANVAS_ITEM ON THE WHOLE VIEW
shake
  COLOR = texture(TEXTURE, UV + (vec2(random(TIME), random(TIME + 9.0)) - 0.5) * 0.03 * amount);
big pixels
  vec2 n = vec2(120.0, 75.0);
  COLOR = texture(TEXTURE, (floor(UV * n) + 0.5) / n);
shock ring (tween amount 0 to 1)
  vec2 d = (UV - 0.5) / SCREEN_PIXEL_SIZE * SCREEN_PIXEL_SIZE.y;
  float ring = smoothstep(0.1, 0.0, abs(length(d) - amount)) * (1.0 - amount);
  COLOR = texture(TEXTURE, UV - d * ring * 0.2);
dark edges, grey
  COLOR.rgb = mix(COLOR.rgb, vec3(dot(COLOR.rgb, vec3(0.3, 0.6, 0.1))), amount) * (1.0 - dot(UV - 0.5, UV - 0.5));

SPATIAL
sea (vertex, on a flat box)
  if (NORMAL.y > 0.5) VERTEX.y += sin(VERTEX.x * 2.0 + TIME) * 0.1 + sin(VERTEX.z * 1.3 + TIME * 1.4) * 0.1;
ghost, shield
  ALPHA = 0.1 + 0.9 * pow(1.0 - abs(dot(NORMAL, VIEW)), 2.0);
SKY (in void sky() { })
  float up = max(EYEDIR.y, 0.0);
  COLOR = mix(vec3(0.8, 0.9, 1.0), vec3(0.2, 0.4, 0.8), up);
  COLOR = mix(COLOR, vec3(1.0), smoothstep(0.5, 0.8, noise(EYEDIR.xz / (up + 0.1) * 2.0 + TIME * 0.1)) * up);`;
