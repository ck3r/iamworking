<#
.SYNOPSIS
  Drives a fit-statUSB light from Claude Code: service status, usage limits, and activity.

.DESCRIPTION
  Called by Claude Code in two ways:
    - as the status line command  (-Event statusline): reads rate_limits from stdin,
      refreshes the cached status.claude.com check, prints a one-line status bar.
    - from hooks (-Event working|waiting|idle): records what Claude is doing.
  Every call recomputes one color from the shared state and writes it to the light
  only when it changes (or every few minutes, in case the light was replugged).

  Color priority (highest first):
    outage (Claude Code partial/major outage)  red-blue "police" blink
    5-hour usage >= 90%                        blinking red
    waiting for your permission/input          blinking yellow
    working                                    blue
    5-hour usage 75-90%                        solid orange
    idle                                       green
  A 5-hour window that resets while you were at >= 75% plays a short party cycle.

.PARAMETER Event
  statusline | working | waiting | idle | test | show
.PARAMETER Port
  COM port (e.g. COM8). Defaults to $env:CLAUDE_LIGHT_PORT, then claude-light.config.json,
  then the only USB serial device found.
.PARAMETER DryRun
  Log the command instead of writing to the serial port.
#>
[CmdletBinding(PositionalBinding = $false)]
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('statusline', 'working', 'waiting', 'idle', 'test', 'show')]
    [string]$Event,
    [string]$Port,
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'

# ---- settings ---------------------------------------------------------------
$Colors = [ordered]@{
    outage  = 'B#FF0000-0200#000000-0020#0000FF-0200#000000-0020'
    limit   = 'B#FF0000-0600#000000-0200'
    waiting = 'B#FF6600-0600#000000-0200'
    working = '#0000FF'
    warning = '#FF2200'
    idle    = '#00FF00'
    reset   = 'B#FF0000-0100#00FF00-0100#0000FF-0100'
}
$WarnPct          = 75
$LimitPct         = 90
$StatusTtlSec     = 60     # how often to poll status.claude.com
$PartySec         = 20     # how long the reset party lasts
$RewriteSec       = 300    # resend the current color this often anyway
$StaleSec         = 900    # treat "working" older than this as idle
$StatusUrl        = 'https://status.claude.com/api/v2/summary.json'
$ComponentName    = 'Claude Code'

$StateDir  = Join-Path $env:LOCALAPPDATA 'claude-light'
$StateFile = Join-Path $StateDir 'state.json'
$LogFile   = Join-Path $StateDir 'claude-light.log'
$ConfigFile = Join-Path $PSScriptRoot 'claude-light.config.json'

# ---- helpers ----------------------------------------------------------------
function Get-Now { [DateTimeOffset]::UtcNow.ToUnixTimeSeconds() }

function Write-Log([string]$msg) {
    try {
        $line = '{0:yyyy-MM-dd HH:mm:ss} [{1}] {2}' -f (Get-Date), $Event, $msg
        Add-Content -Path $LogFile -Value $line -Encoding utf8
        # keep the log small
        if ((Get-Item $LogFile).Length -gt 256KB) {
            Get-Content $LogFile -Tail 500 | Set-Content $LogFile -Encoding utf8
        }
    } catch { }
}

function Read-Stdin {
    if (-not [Console]::IsInputRedirected) { return $null }
    $raw = [Console]::In.ReadToEnd()
    if ([string]::IsNullOrWhiteSpace($raw)) { return $null }
    try { return $raw | ConvertFrom-Json } catch { Write-Log "bad stdin json: $_"; return $null }
}

function New-State {
    [pscustomobject]@{
        activity      = 'idle'
        activity_at   = 0
        five_hour     = $null   # { pct, resets_at }
        seven_day     = $null
        status        = $null   # { indicator, description, component, fetched_at }
        party_until   = 0
        last_cmd      = ''
        last_write_at = 0
        port          = ''
    }
}

function Read-State {
    if (Test-Path $StateFile) {
        try {
            $s = Get-Content $StateFile -Raw | ConvertFrom-Json
            $d = New-State
            foreach ($p in $d.PSObject.Properties.Name) {
                if (-not $s.PSObject.Properties[$p]) { $s | Add-Member -NotePropertyName $p -NotePropertyValue $d.$p }
            }
            return $s
        } catch { Write-Log "state unreadable, starting fresh: $_" }
    }
    return New-State
}

function Save-State($s) {
    $tmp = "$StateFile.tmp"
    $s | ConvertTo-Json -Depth 5 | Set-Content -Path $tmp -Encoding utf8
    Move-Item -Path $tmp -Destination $StateFile -Force
}

function Resolve-Port($s) {
    if ($Port) { return $Port }
    if ($env:CLAUDE_LIGHT_PORT) { return $env:CLAUDE_LIGHT_PORT }
    if (Test-Path $ConfigFile) {
        try {
            $cfg = Get-Content $ConfigFile -Raw | ConvertFrom-Json
            if ($cfg.port) { return [string]$cfg.port }
        } catch { Write-Log "bad config file: $_" }
    }
    if ($s.port) { return $s.port }   # cached auto-detect result
    # Auto-detect: the single USB serial device (ignores Bluetooth serial links).
    $usb = @(Get-CimInstance Win32_PnPEntity -ErrorAction SilentlyContinue |
        Where-Object { $_.DeviceID -like 'USB\*' -and $_.Name -match '\((COM\d+)\)' } |
        ForEach-Object { if ($_.Name -match '\((COM\d+)\)') { $Matches[1] } })
    if ($usb.Count -eq 1) { $s.port = $usb[0]; return $usb[0] }
    if ($usb.Count -gt 1) { Write-Log "several USB serial ports ($($usb -join ', ')); set the port in claude-light.config.json" }
    return $null
}

function Send-Light([string]$cmd, $s) {
    # Report "not sent" so a later real run still writes this color.
    if ($DryRun) { Write-Log "DRYRUN -> $cmd"; return $false }
    $p = Resolve-Port $s
    if (-not $p) { Write-Log "no port found; not sending $cmd"; return $false }
    $sp = New-Object System.IO.Ports.SerialPort $p
    $sp.WriteTimeout = 1000
    try {
        $sp.Open()
        $sp.WriteLine($cmd)
        Write-Log "$p <- $cmd"
        return $true
    } catch {
        Write-Log "write to $p failed: $($_.Exception.Message)"
        $s.port = ''   # forget a cached auto-detected port; re-detect next time
        return $false
    } finally {
        if ($sp.IsOpen) { $sp.Close() }
        $sp.Dispose()
    }
}

function Update-ServiceStatus($s) {
    $now = Get-Now
    if ($s.status -and ($now - $s.status.fetched_at) -lt $StatusTtlSec) { return }
    try {
        $r = Invoke-RestMethod -Uri $StatusUrl -TimeoutSec 3 -UseBasicParsing
        $comp = $r.components | Where-Object { $_.name -eq $ComponentName } | Select-Object -First 1
        $s.status = [pscustomobject]@{
            indicator   = $r.status.indicator
            description = $r.status.description
            component   = if ($comp) { $comp.status } else { 'unknown' }
            fetched_at  = $now
        }
    } catch {
        Write-Log "status check failed: $($_.Exception.Message)"
        # keep the old value, but retry no sooner than the TTL
        if ($s.status) { $s.status.fetched_at = $now }
        else { $s.status = [pscustomobject]@{ indicator = 'unknown'; description = 'status unavailable'; component = 'unknown'; fetched_at = $now } }
    }
}

function Update-Window($s, [string]$name, $incoming) {
    $now = Get-Now
    $old = $s.$name
    # Window reset since we last looked, while usage was high -> celebrate.
    if ($name -eq 'five_hour' -and $old -and $old.resets_at -gt 0 -and $now -ge $old.resets_at -and $old.pct -ge $WarnPct) {
        $s.party_until = $now + $PartySec
    }
    if ($incoming) {
        $s.$name = [pscustomobject]@{ pct = [double]$incoming.used_percentage; resets_at = [int64]$incoming.resets_at }
    } elseif ($old -and $old.resets_at -gt 0 -and $now -ge $old.resets_at) {
        $s.$name = [pscustomobject]@{ pct = 0; resets_at = 0 }   # window passed, no fresh data yet
    }
}

function Get-FiveHourPct($s) {
    $w = $s.five_hour
    if (-not $w) { return 0 }
    if ($w.resets_at -gt 0 -and (Get-Now) -ge $w.resets_at) { return 0 }
    return [double]$w.pct
}

function Get-DesiredColor($s) {
    $now = Get-Now
    $pct = Get-FiveHourPct $s
    $st  = $s.status
    if ($st -and ($st.component -in @('partial_outage', 'major_outage') -or $st.indicator -in @('major', 'critical'))) { return 'outage' }
    if ($now -lt $s.party_until) { return 'reset' }
    if ($pct -ge $LimitPct) { return 'limit' }
    if ($s.activity -eq 'waiting') { return 'waiting' }
    # An interrupted turn may never send Stop; don't stay blue forever.
    if ($s.activity -eq 'working' -and ($now - $s.activity_at) -lt $StaleSec) { return 'working' }
    if ($pct -ge $WarnPct) { return 'warning' }
    return 'idle'
}

function Format-Reset([int64]$epoch) {
    if ($epoch -le 0) { return '' }
    $t = [DateTimeOffset]::FromUnixTimeSeconds($epoch).ToLocalTime()
    $mins = [int][math]::Ceiling(($t - [DateTimeOffset]::Now).TotalMinutes)
    if ($mins -le 0) { return '' }
    if ($mins -lt 60) { return " (resets in ${mins}m)" }
    if ($t.Date -eq [DateTime]::Today) { return " (resets $($t.ToString('HH:mm')))" }
    return " (resets $($t.ToString('ddd HH:mm')))"
}

function Get-StatusText($s, $in, [string]$color) {
    $parts = @()
    if ($in -and $in.model -and $in.model.display_name) { $parts += $in.model.display_name }
    if ($s.five_hour) { $parts += ('5h {0:0}%{1}' -f (Get-FiveHourPct $s), (Format-Reset $s.five_hour.resets_at)) }
    if ($s.seven_day -and $s.seven_day.resets_at -gt 0) { $parts += ('7d {0:0}%' -f $s.seven_day.pct) }
    if ($s.status) {
        if ($s.status.component -eq 'operational' -and $s.status.indicator -eq 'none') { $parts += 'Claude OK' }
        else { $parts += "Claude: $($s.status.description)" }
    }
    $parts += "light: $color"
    return ($parts -join ' | ')
}

# ---- manual modes -----------------------------------------------------------
if (-not (Test-Path $StateDir)) { New-Item -ItemType Directory -Path $StateDir -Force | Out-Null }

if ($Event -eq 'test') {
    $s = Read-State
    foreach ($k in $Colors.Keys) {
        Write-Host "$k  $($Colors[$k])"
        [void](Send-Light $Colors[$k] $s)
        Start-Sleep -Seconds 3
    }
    $s.last_cmd = ''   # force the real color on the next update
    Save-State $s
    exit 0
}

# ---- main -------------------------------------------------------------------
$in = Read-Stdin
$mutex = New-Object System.Threading.Mutex($false, 'Local\claude-light')
$haveLock = $false
try {
    try { $haveLock = $mutex.WaitOne(5000) } catch [System.Threading.AbandonedMutexException] { $haveLock = $true }
    if (-not $haveLock) { Write-Log 'lock timeout'; exit 0 }

    $s = Read-State
    $now = Get-Now

    switch ($Event) {
        'statusline' {
            if ($in -and $in.rate_limits) {
                Update-Window $s 'five_hour' $in.rate_limits.five_hour
                Update-Window $s 'seven_day' $in.rate_limits.seven_day
            } else {
                Update-Window $s 'five_hour' $null
                Update-Window $s 'seven_day' $null
            }
            Update-ServiceStatus $s
        }
        { $_ -in 'working', 'waiting', 'idle' } {
            $s.activity = $Event
            $s.activity_at = $now
        }
    }

    $color = Get-DesiredColor $s
    $cmd = $Colors[$color]
    if ($cmd -ne $s.last_cmd -or ($now - $s.last_write_at) -ge $RewriteSec) {
        if (Send-Light $cmd $s) {
            $s.last_cmd = $cmd
            $s.last_write_at = $now
        }
    }
    Save-State $s

    if ($Event -in 'statusline', 'show') {
        [Console]::Out.WriteLine((Get-StatusText $s $in $color))
    }
} catch {
    Write-Log "error: $($_.Exception.Message)"
    if ($Event -eq 'statusline') { [Console]::Out.WriteLine('claude-light: error (see log)') }
} finally {
    if ($haveLock) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
}
exit 0
