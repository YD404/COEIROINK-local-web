param(
    [ValidateSet("all", "windows", "mac", "linux")]
    [string]$Target = "all"
)

$ErrorActionPreference = "Stop"

$RootDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$env:npm_config_cache = Join-Path $RootDir ".cache\npm"
$env:GOPATH = Join-Path $RootDir ".cache\go"
$env:GOCACHE = Join-Path $RootDir ".cache\go-build"
$env:GOMODCACHE = Join-Path $RootDir ".cache\go\pkg\mod"
$env:GOTMPDIR = Join-Path $RootDir ".cache\tmp"

$goExe = Join-Path $RootDir ".tools\go\bin\go.exe"
if (-not (Test-Path $goExe)) {
    $fallbackGo = Join-Path $env:USERPROFILE ".local\go\bin\go.exe"
    if (Test-Path $fallbackGo) {
        $goExe = $fallbackGo
    } else {
        $goExe = "go"
    }
}

Write-Host "=== [1/3] フロントエンドの依存関係確認とビルド ===" -ForegroundColor Cyan
Push-Location (Join-Path $RootDir "web")
try {
    if (-not (Test-Path "node_modules\@mui\icons-material\package.json")) {
        npm ci --no-audit --no-fund
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    }
    node .\node_modules\typescript\bin\tsc --noEmit
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    node .\node_modules\next\dist\bin\next build
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} finally {
    Pop-Location
}

Write-Host "=== [2/3] 静的ファイルを build\web へ配置 ===" -ForegroundColor Cyan
$buildWeb = Join-Path $RootDir "build\web"
if (Test-Path $buildWeb) {
    Remove-Item -Recurse -Force $buildWeb
}
Move-Item (Join-Path $RootDir "web\out") $buildWeb

Write-Host "=== [3/3] バイナリのビルドとREADME同梱ZIPの生成 ===" -ForegroundColor Cyan
Push-Location (Join-Path $RootDir "server")
try {
    & $goExe run ./cmd/pack -root $RootDir -target $Target
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} finally {
    Pop-Location
}

Write-Host "完了: $RootDir\build\release" -ForegroundColor Green
