# ADIEH工作台 - Windows 启动器（由 ADIEH工作台.cmd 调用）
$ErrorActionPreference = 'Stop'
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$Url = 'http://localhost:5173/'

function Test-Server {
    try {
        $null = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 1
        return $true
    } catch {
        return $false
    }
}

function Find-Node {
    $cmd = Get-Command node.exe -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    $candidates = @()
    if ($env:ProgramFiles) { $candidates += (Join-Path $env:ProgramFiles 'nodejs\node.exe') }
    if (${env:ProgramFiles(x86)}) { $candidates += (Join-Path ${env:ProgramFiles(x86)} 'nodejs\node.exe') }
    if ($env:LOCALAPPDATA) { $candidates += (Join-Path $env:LOCALAPPDATA 'Programs\nodejs\node.exe') }
    foreach ($p in $candidates) {
        if ($p -and (Test-Path -LiteralPath $p)) { return $p }
    }
    return $null
}

if (-not (Test-Server)) {
    $node = Find-Node
    if (-not $node) {
        Write-Host '找不到 Node.js。请先安装 Node.js 20.19+ 或 22.12+：https://nodejs.org/' -ForegroundColor Yellow
        exit 1
    }
    $viteRel = 'node_modules\vite\bin\vite.js'
    $vite = Join-Path $ProjectRoot $viteRel
    if (-not (Test-Path -LiteralPath $vite)) {
        Write-Host '依赖还没安装。请先双击项目根目录的 Setup-Windows.cmd，或在项目目录运行 pnpm install。' -ForegroundColor Yellow
        exit 1
    }
    $outLog = Join-Path $env:TEMP 'adieh-vite.log'
    $errLog = Join-Path $env:TEMP 'adieh-vite.err.log'
    $nodeArgs = @($viteRel, '--host', '--port', '5173', '--strictPort')
    Start-Process -FilePath $node -ArgumentList $nodeArgs `
        -WorkingDirectory $ProjectRoot -WindowStyle Hidden `
        -RedirectStandardOutput $outLog -RedirectStandardError $errLog | Out-Null

    $ready = $false
    for ($i = 0; $i -lt 60; $i++) {
        Start-Sleep -Milliseconds 500
        if (Test-Server) { $ready = $true; break }
    }
    if (-not $ready) {
        Write-Host '本地服务启动失败。日志：' -ForegroundColor Red
        if (Test-Path -LiteralPath $errLog) { Get-Content -LiteralPath $errLog -Tail 20 }
        if (Test-Path -LiteralPath $outLog) { Get-Content -LiteralPath $outLog -Tail 20 }
        exit 1
    }
}

Start-Process $Url
