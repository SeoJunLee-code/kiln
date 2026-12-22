import re,os,sys,collections
root=sys.argv[1]; base={'Node','Node2D','Node3D','Control','Label','Button','VBoxContainer','HBoxContainer','MarginContainer','PanelContainer','Panel','CenterContainer','GridContainer','ColorRect','Sprite2D','Camera2D','Camera3D','CollisionShape2D','CollisionShape3D','MeshInstance3D','DirectionalLight3D','CanvasLayer','Timer','WorldEnvironment','HSeparator','VSeparator','StaticBody2D','StaticBody3D','TextureRect','Marker2D','Marker3D','AnimationPlayer','AudioStreamPlayer','ScrollContainer','CollisionPolygon2D','Window','Sprite3D'}
for d,dn,fs in sorted(os.walk(root)):
    if 'project.godot' not in fs: continue
    nodes=collections.Counter(); ext=set(); scripts=0; shaders=0; res=set(); api=set()
    for dd,_,ff in os.walk(d):
        for f in ff:
            p=os.path.join(dd,f)
            if f.endswith('.tscn'):
                t=open(p,errors='ignore').read(); nodes.update(re.findall(r'\[node name="[^"]*" type="(\w+)"',t)); res.update(re.findall(r'\[sub_resource type="(\w+)"',t))
            if f.endswith(('.gd','.cs')):
                t=open(p,errors='ignore').read(); scripts+=t.count('\n'); api.update(re.findall(r'\b(DisplayServer|RenderingServer|PhysicsServer[23]D|OS|FileAccess|ConfigFile|JSON|RegEx|TranslationServer|AudioServer|ENetMultiplayerPeer|WebSocketPeer|WebRTC\w+|Thread|ResourceLoader|AStar\w+|RenderingDevice|FastNoiseLite|SurfaceTool|ArrayMesh|MultiMesh|Input\.(?:get_accelerometer|get_gyroscope|start_joy_vibration)|InputEvent\w+|InputMap|XRServer|XRInterface|ZIPReader|Logger|NavigationServer[23]D|Geometry[23]D|draw_\w+|SceneTree|change_scene\w*|move_and_slide|create_tween|_integrate_forces|get_viewport\(\)\.get_texture|AudioEffect\w+|AudioStreamGenerator\w*|tts_speak|mouse_mode)\b',t))
            if f.endswith('.gdshader') or f.endswith('.glsl'): shaders+=1
    n=[k for k,_ in nodes.most_common() if k not in base]
    r=[x for x in sorted(res) if re.search('Shader|Sky|Noise|Physical|Joint|Vehicle|Particle|Nav|Tile|Trail|Effect|Light|Skelet|Blend|StateMachine|Occl|Label|Text|Curve|Gradient',x) and not x.startswith(('StyleBox','Texture2D','LabelSettings','CurveTexture','GradientTexture'))]
    print(f"{os.path.relpath(d,root)} [{scripts}l sh{shaders}] N:{','.join(n[:16])} R:{','.join(r[:9])} A:{','.join(sorted(api))[:260]}")
