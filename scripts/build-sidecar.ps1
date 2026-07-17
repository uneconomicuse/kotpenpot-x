param(
    [string]$Python = "python"
)

$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot
$targetTriple = "x86_64-pc-windows-msvc"
$binaryName = "penpot2pptx-$targetTriple"
$binaryDir = Join-Path $projectRoot "src-tauri\binaries"
$workDir = Join-Path $projectRoot "src-tauri\.sidecar-build"
$localPython = Join-Path $projectRoot ".build-env\Scripts\python.exe"
$pythonCommand = if ($Python -eq "python" -and (Test-Path $localPython)) { $localPython } else { $Python }

& $pythonCommand -c "import pptx, PIL, PyInstaller" 2>$null
if ($LASTEXITCODE -ne 0) {
    throw "Нужны зависимости сборки. Выполните: $pythonCommand -m pip install -r requirements-build.txt"
}

New-Item -ItemType Directory -Force -Path $binaryDir | Out-Null
Remove-Item -Force -ErrorAction SilentlyContinue (Join-Path $binaryDir "$binaryName.exe")

& $pythonCommand -m PyInstaller `
    --noconfirm `
    --clean `
    --onefile `
    --name $binaryName `
    --distpath $binaryDir `
    --workpath $workDir `
    --specpath $workDir `
    (Join-Path $projectRoot "penpot2pptx.py")

if ($LASTEXITCODE -ne 0) {
    throw "PyInstaller не смог собрать sidecar."
}
