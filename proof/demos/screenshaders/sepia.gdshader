shader_type canvas_item;
uniform float amount = 1.0;
uniform vec3 tone : source_color = vec3(1.0, 0.82, 0.58);
void fragment() { COLOR.rgb = mix(COLOR.rgb, dot(COLOR.rgb, vec3(0.3, 0.59, 0.11)) * tone, amount); }
