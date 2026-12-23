shader_type canvas_item;
uniform float amount = 1.0;
void fragment() { COLOR.rgb = mix(COLOR.rgb, vec3(1.0), amount * (0.5 + 0.5 * sin(TIME * 16.0))); }
