shader_type canvas_item;
uniform float amount = 0.0;
void fragment() { COLOR.rgb = mix(COLOR.rgb, vec3(dot(COLOR.rgb, vec3(0.2125, 0.7154, 0.0721))), amount); }
