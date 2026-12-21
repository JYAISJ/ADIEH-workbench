# ADIEH工作台 — Windows 一键部署脚本
# 用法：在项目根目录双击 Setup-Windows.cmd，或运行：
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\setup-windows.ps1
$ErrorActionPreference = 'Stop'
$ProjectRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $ProjectRoot

function Test-Server {
    try {
        $null = Invoke-WebRequest -Uri 'http://localhost:5173/' -UseBasicParsing -TimeoutSec 1
        return $true
    } catch {
        return $false
    }
}

function Find-Node {
    $cmd = Get-Command node.exe -ErrorAction SilentlyContinue
    if (-not $cmd) { $cmd = Get-Command node -ErrorAction SilentlyContinue }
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

function Test-NodeVersion {
    param([string]$NodePath)
    try {
        $v = (& $NodePath -v 2>$null).TrimStart('v')
        $parsed = [version]$v
        $major = $parsed.Major
        $minor = $parsed.Minor
        if (($major -eq 20 -and $minor -ge 19) -or ($major -eq 22 -and $minor -ge 12) -or ($major -gt 22)) { return $true }
        return $false
    } catch {
        return $false
    }
}

function Invoke-Pnpm {
    param([Parameter(ValueFromRemainingArguments=$true)][string[]]$PnpmArgs)
    if ($script:PnpmExe) {
        & $script:PnpmExe @PnpmArgs
    } elseif ($script:NpxExe) {
        & $script:NpxExe --yes pnpm@11.28.5 @PnpmArgs
    } else {
        throw '找不到 pnpm 或 npx。请安装 Node.js LTS 后重新运行本脚本。'
    }
    if ($LASTEXITCODE -ne 0) {
        throw "pnpm 命令失败（退出码 $LASTEXITCODE）。"
    }
}

Write-Host "项目目录：$ProjectRoot"

$node = Find-Node
if ((!$node) -or (-not (Test-NodeVersion $node))) {
    if (Get-Command winget -ErrorAction SilentlyContinue) {
        Write-Host '未找到可用的 Node.js (20.19+ / 22.12+)，尝试通过 winget 安装 Node.js LTS…'
        & winget install --id OpenJS.NodeJS.LTS -e --source winget --accept-source-agreements --accept-package-agreements
        $machinePath = [Environment]::GetEnvironmentVariable('Path', 'Machine')
        $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
        if ($machinePath -or $userPath) { $env:Path = "$machinePath;$userPath" }
        $node = Find-Node
    }
}
if ((!$node) -or (-not (Test-NodeVersion $node))) {
    throw '需要 Node.js 20.19+ 或 22.12+。请从 https://nodejs.org/ 安装 LTS 后重新运行。'
}
Write-Host "Node：$node"

$pnpmCmd = Get-Command pnpm.exe -ErrorAction SilentlyContinue
if (-not $pnpmCmd) { $pnpmCmd = Get-Command pnpm -ErrorAction SilentlyContinue }
if ($pnpmCmd) {
    $script:PnpmExe = $pnpmCmd.Source
    Write-Host "pnpm：$script:PnpmExe"
} else {
    $npxCmd = Get-Command npx.cmd -ErrorAction SilentlyContinue
    if (-not $npxCmd) { $npxCmd = Get-Command npx -ErrorAction SilentlyContinue }
    if ($npxCmd) {
        $script:NpxExe = $npxCmd.Source
        Write-Host "未找到 pnpm，将通过 npx 使用 pnpm@11.28.5。"
    } else {
        throw '找不到 pnpm 或 npx。请安装 Node.js LTS（自带 npm/npx）后重试。'
    }
}

Write-Host '安装依赖（pnpm install）…'
Invoke-Pnpm install

$vite = Join-Path $ProjectRoot 'node_modules\vite\bin\vite.js'
if (-not (Test-Path -LiteralPath $vite)) {
    throw '依赖安装后仍找不到 Vite，请确认在项目根目录执行 pnpm install。'
}

if (-not (Test-Path -LiteralPath (Join-Path $ProjectRoot 'public\imgly\resources.json'))) {
    Write-Host '未找到 public\imgly 自托管模型，以下载方式补齐（约 95MB）…'
    Invoke-Pnpm run download:imgly
}

# 创建桌面快捷方式
$desktop = [Environment]::GetFolderPath('Desktop')
$cmdPath = Join-Path $ProjectRoot 'ADIEH工作台.cmd'
if ($desktop -and (Test-Path -LiteralPath $cmdPath)) {
    try {
        $wsh = New-Object -ComObject WScript.Shell
        $shortcut = $wsh.CreateShortcut((Join-Path $desktop 'ADIEH工作台.lnk'))
        $shortcut.TargetPath = $cmdPath
        $shortcut.WorkingDirectory = $ProjectRoot
        $shortcut.Description = 'ADIEH工作台'
        $shortcut.IconLocation = "$env:SystemRoot\System32\imageres.dll,197"
        $shortcut.Save()
        Write-Host "已创建桌面快捷方式：$desktop\ADIEH工作台.lnk"
    } catch {
        Write-Host '桌面快捷方式创建失败，可直接双击项目根目录的 ADIEH工作台.cmd。' -ForegroundColor Yellow
    }
}

Write-Host ''
Write-Host '部署完成。' -ForegroundColor Green
Write-Host 'Windows 启动：双击桌面上的「ADIEH工作台」，或双击项目根目录的 ADIEH工作台.cmd。'
Write-Host '浏览器地址：http://localhost:5173/'
Write-Host '首次抠图会加载约 95MB 本地模型，第一次稍慢。'
