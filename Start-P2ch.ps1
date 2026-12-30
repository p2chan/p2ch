[CmdletBinding()]
param(
    [switch]$NoBrowser,
    [string]$FreenetExe
)

$ErrorActionPreference = 'Stop'
$web = Join-Path $PSScriptRoot 'web'
$runtime = Join-Path (Split-Path -Parent $PSScriptRoot) 'work\freenet-local'
if (!(Test-Path -LiteralPath "$runtime\bin\freenet.exe")) {
    $runtime = Join-Path $PSScriptRoot '.dev-node'
}
$site = 'http://127.0.0.1:5174/'
$node = (Get-Command node.exe -ErrorAction Stop).Source
$vite = Join-Path $web 'node_modules\vite\bin\vite.js'

function Test-LocalPort([int]$Port) {
    $tcp = [Net.Sockets.TcpClient]::new()
    try {
        $tcp.Connect('127.0.0.1', $Port)
        return $true
    } catch { return $false }
    finally { $tcp.Dispose() }
}

function Start-LocalService($Name, $Executable, $Arguments, $Directory, $Port) {
    if (Test-LocalPort $Port) {
        Write-Host "$Name already listening on $Port"
        return
    }
    $log = Join-Path $runtime "$Name-$PID"
    $process = Start-Process -FilePath $Executable -ArgumentList $Arguments -WorkingDirectory $Directory -WindowStyle Hidden -PassThru -RedirectStandardOutput "$log.out.log" -RedirectStandardError "$log.err.log"
    $until = (Get-Date).AddSeconds(30)
    while (!$process.HasExited -and (Get-Date) -lt $until) {
        if (Test-LocalPort $Port) {
            Write-Host "$Name started on $Port (PID $($process.Id))"
            return
        }
        Start-Sleep -Milliseconds 250
    }
    throw "$Name failed to start. See $log.err.log and $log.out.log"
}

foreach ($dir in 'config','data','logs') {
    New-Item -ItemType Directory -Force -Path (Join-Path $runtime $dir) | Out-Null
}
if (!(Test-Path -LiteralPath $vite)) {
    Push-Location $web
    try {
        npm.cmd ci --no-fund --no-audit
        if ($LASTEXITCODE) { throw 'npm ci failed' }
    } finally { Pop-Location }
}

if (!$FreenetExe) {
    $FreenetExe = "$runtime\bin\freenet.exe"
    if (!(Test-Path -LiteralPath $FreenetExe) -and !(Test-LocalPort 7510)) {
        $FreenetExe = (Get-Command freenet.exe -ErrorAction Stop).Source
    }
}
$localArgs = 'local --ws-api-address 127.0.0.1 --ws-api-port 7510 --config-dir "{0}\config" --data-dir "{0}\data" --log-dir "{0}\logs"' -f $runtime
Start-LocalService Freenet $FreenetExe $localArgs $runtime 7510
Start-LocalService Vite $node ('"{0}"' -f $vite) $web 5174

$page = Invoke-WebRequest -UseBasicParsing -Uri $site -TimeoutSec 10
if ($page.Content -notmatch 'id="watch-list"') { throw "Another site is running at $site" }

# Check the board's WebSocket route through the Vite proxy.
@"
const ws = new WebSocket('ws://127.0.0.1:5174/v1/contract/command?encodingProtocol=flatbuffers');
const timeout = setTimeout(() => process.exit(1), 8000);
ws.onopen = () => { ws.onerror = null; ws.close(1000); };
ws.onerror = () => process.exit(1);
ws.onclose = () => clearTimeout(timeout);
"@ | & $node --input-type=module
if ($LASTEXITCODE) { throw 'Freenet connection failed through Vite. Check ports 7510 and 5174.' }
Write-Host "p2ch ready at $site"
if (!$NoBrowser) { Start-Process -FilePath $site }
