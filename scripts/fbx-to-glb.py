# Convertit chaque FBX d'un dossier en GLB (Blender en ligne de commande, voir import-decor-kits.sh).
# Usage : Blender -b --factory-startup --python fbx-to-glb.py -- <dossier des FBX> <dossier des GLB>
import os
import sys

import bpy

source, target = sys.argv[sys.argv.index("--") + 1 :][:2]
for name in sorted(os.listdir(source)):
    if not name.lower().endswith(".fbx"):
        continue
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=os.path.join(source, name))
    out = os.path.join(target, os.path.splitext(name)[0] + ".glb")
    bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", export_apply=True)
    print("converti", out, file=sys.stderr)
