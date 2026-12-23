shader_type canvas_item;
uniform float amount = 1.0;
void fragment() { COLOR.rgb = mix(COLOR.rgb, 1.0 - COLOR.rgb, amount); }
