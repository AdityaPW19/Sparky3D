# Rebuilds Sparky after editing face sprites.  Usage (from the Sparky-3D folder):  .\tools\rebuild-face.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$B = 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe'
$FS = "$root\tools\face-sprites"; $BL = "$root\tools\blender"
Push-Location $FS
node build.mjs; node sheet.mjs
$env:PX_PER_CM = '10.56'; node build.mjs --preview=eye=0,mouth=0 | Out-Null; Copy-Item out\preview.png out\preview_face.png -Force; $env:PX_PER_CM = ''
node build.mjs | Out-Null
Pop-Location
& $B -b "$root\Sparky3D_P3_weights.blend" --python "$BL\p4_faceuv.py" -- "$root\Sparky3D_P5_atlas.blend" | Out-Null
& $B -b "$root\Sparky3D_P5_atlas.blend" --python "$BL\p4_shader.py" -- "$FS\out\face_atlas.png" "$FS\layout.json" "$root\Sparky3D_P5_atlas.blend" | Out-Null
& $B -b "$root\Sparky3D_P5_atlas.blend" --python "$BL\p4_look.py" -- "$root\review\P5\P5_nose_check.png" | Out-Null
& $B -b "$root\Sparky3D_P5_atlas.blend" --python "$BL\p4_export.py" -- "$root\web\public\sparky_spike.glb" | Out-Null
Copy-Item "$FS\out\face_atlas.png" "$root\web\public\face_atlas.png" -Force
Copy-Item "$FS\layout.json" "$root\web\public\face_layout.json" -Force
Remove-Item "$root\Sparky3D_P5_atlas.blend1" -ErrorAction SilentlyContinue
Write-Host "Done. Check: tools\face-sprites\out\preview_face.png, out\sheet.png, review\P5\P5_nose_check.png, or open Sparky3D_P5_atlas.blend"
