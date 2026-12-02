# Rebuilds animations + web assets.  Usage (from Sparky-3D):  .\tools\build-web.ps1   (add -SkipAnims to only re-export)
# The animation step runs the head/torso/floor collision pass on every key pose (~1 min).
param([switch]$SkipAnims)
$ErrorActionPreference = 'Continue'   # Blender prints deprecation warnings on stderr; failures are checked via exit codes
$root = Split-Path $PSScriptRoot -Parent; $B = 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe'
function Check($what) { if ($LASTEXITCODE -ne 0) { Write-Error "$what failed ($LASTEXITCODE)"; exit 1 } }
if (-not $SkipAnims) {
  & $B -b "$root\Sparky3D_P5_atlas.blend" --python "$root\tools\blender\anims.py" -- "$root\Sparky3D_P6_anim.blend" "$root\web\public\sparky_clips.json" 2>&1 | Select-String 'CLIPS|Error'
  Check 'anims'
}
& $B -b "$root\Sparky3D_P6_anim.blend" --python "$root\tools\blender\export_web.py" -- "$root\web\public\sparky.glb" 2>&1 | Select-String 'EXPORTED|Error'
Check 'export'
Copy-Item "$root\tools\face-sprites\out\face_atlas.png" "$root\web\public\face_atlas.png" -Force
Copy-Item "$root\tools\face-sprites\layout.json" "$root\web\public\face_layout.json" -Force
Push-Location "$root\web"
node tools/strip-anim.mjs public/sparky.glb public/sparky.glb; Check 'strip-anim'
npx gltf-transform resample public/sparky.glb "$env:TEMP\sp_r.glb"; Check 'resample'
npx gltf-transform meshopt "$env:TEMP\sp_r.glb" public/sparky_web.glb --level medium; Check 'meshopt'
npm run build; Check 'vite build'
Pop-Location
Remove-Item "$root\Sparky3D_P6_anim.blend1", "$env:TEMP\sp_r.glb" -ErrorAction SilentlyContinue
Write-Host "Done. Static site in web\dist (deploy anywhere). Dev: cd web; npm run dev"
