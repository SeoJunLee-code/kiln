shader_type canvas_item;
uniform float amount = 1.0;
void fragment() { vec2 d = UV - 0.5; COLOR.rgb *= 1.0 - smoothstep(0.1, 0.55, dot(d, d) * 1.3) * amount; }
