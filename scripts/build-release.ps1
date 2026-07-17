$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot
$artifactDir = Join-Path $projectRoot "artifacts"
$installerDir = Join-Path $projectRoot "src-tauri\target\release\bundle\nsis"

function Get-Sha256([string]$Path) {
    $algorithm = [System.Security.Cryptography.SHA256]::Create()
    $stream = [System.IO.File]::OpenRead($Path)
    try {
        return -join ($algorithm.ComputeHash($stream) | ForEach-Object { $_.ToString("x2") })
    }
    finally {
        $stream.Dispose()
        $algorithm.Dispose()
    }
}

Push-Location $projectRoot
try {
    & npm.cmd run app:build
    if ($LASTEXITCODE -ne 0) {
        throw "Сборка приложения завершилась с ошибкой. Папка target оставлена для диагностики."
    }

    $installer = Get-ChildItem -LiteralPath $installerDir -Filter "*-setup.exe" -File |
        Sort-Object LastWriteTimeUtc -Descending |
        Select-Object -First 1
    if (-not $installer) {
        throw "NSIS-установщик не найден: $installerDir"
    }

    New-Item -ItemType Directory -Force -Path $artifactDir | Out-Null
    $destination = Join-Path $artifactDir $installer.Name
    Copy-Item -LiteralPath $installer.FullName -Destination $destination -Force

    $hash = Get-Sha256 $destination
    Set-Content -LiteralPath (Join-Path $artifactDir "SHA256SUMS.txt") -Value "$hash *$($installer.Name)" -Encoding ascii

    & cargo clean --manifest-path (Join-Path $projectRoot "src-tauri\Cargo.toml")
    if ($LASTEXITCODE -ne 0) {
        throw "Установщик сохранён в artifacts, но Cargo не смог очистить target."
    }
}
finally {
    Pop-Location
}
