shader_type canvas_item;
uniform vec3 color : source_color = vec3(0.05, 0.05, 0.1);
uniform float amount = 1.0;
void fragment() { COLOR.rgb = mix(COLOR.rgb, color, amount); }
