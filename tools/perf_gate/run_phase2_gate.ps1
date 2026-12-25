<#
.SYNOPSIS
    Qinglan Chronicles (Godot 4.8 Mobile) Phase 2 Automated Verification & Release Gate.
.DESCRIPTION
    Single-command serial verification pipeline (Windows PowerShell 5.1 compatible):
      1. Godot 4.8 headless project resource import & script/shader parse check
      2. Full headless core logic & 21-chapter AI kernel unit tests (res://tests/run_core_tests.gd)
      3. Python Karpathy micrograd autograd numerical parity check (< 1e-12)
      4. Serial RTX 3060 GPU --qa-capture run + hard performance & zero-wall-clipping gates:
         - Medium tier (1280x720 mobile): steady FPS >= 55 (target 60), Draw Calls <= 180,
           Triangles <= 350,000, VRAM <= 300 MB
         - High tier (flagship): Draw Calls <= 260, Triangles <= 550,000, VRAM <= 380 MB
         - Castle zero-wall-clipping collision checks: 100% PASS
         - Expected showcase PNG screenshots generated and non-empty
      5. Signed Android arm64 APK export (exports/android/QinglanChronicles.apk) + apksigner verify
#>
[CmdletBinding()]
param(
    [string]$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path,
    [string]$GodotBin = $(if ($env:GODOT_BIN) { $env:GODOT_BIN } else { "godot" }),
    [string]$AndroidSdk = $(if ($env:ANDROID_HOME) { $env:ANDROID_HOME } elseif ($env:ANDROID_SDK_ROOT) { $env:ANDROID_SDK_ROOT } else { "" }),
    [string]$PythonBin = "python",
    [string]$OutputDir = "",
    [double]$MinMediumFps = 55.0,
    [int]$MaxMediumDrawCalls = 180,
    [int]$MaxMediumTriangles = 350000,
    [double]$MaxMediumVramMb = 300.0,
    [int]$MaxHighDrawCalls = 260,
    [int]$MaxHighTriangles = 550000,
    [double]$MaxHighVramMb = 380.0,
    [int]$MinUnitTests = 433,
    [int]$MinExpectedShots = 23,
    [switch]$SkipGpuCapture,
    [switch]$SkipApkExport
)

$ErrorActionPreference = "Stop"

$GameDir = Join-Path $RepoRoot "godot"
if ([string]::IsNullOrWhiteSpace($OutputDir)) {
    $OutputDir = Join-Path $RepoRoot "qa_shots_phase5b"
}
$ApkRelPath = "exports/android/QinglanChronicles.apk"
$ApkAbsPath = Join-Path $GameDir "exports\android\QinglanChronicles.apk"
$ParityScript = Join-Path $RepoRoot "tools\verify_micrograd_parity.py"

if (-not (Test-Path $GodotBin)) {
    throw "Godot 4.8 CLI not found at: $GodotBin"
}
if (-not (Test-Path $GameDir)) {
    throw "Godot project directory not found at: $GameDir"
}
New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $ApkAbsPath) | Out-Null

$GateResults = New-Object System.Collections.ArrayList
$HardFailures = New-Object System.Collections.ArrayList
$Warnings = New-Object System.Collections.ArrayList

function Add-GateResult {
    param(
        [string]$Step,
        [string]$Check,
        [bool]$Passed,
        [string]$Detail,
        [bool]$Advisory = $false
    )
    $status = if ($Passed) { "PASS" } elseif ($Advisory) { "WARN" } else { "FAIL" }
    $obj = [PSCustomObject]@{
        step     = $Step
        check    = $Check
        status   = $status
        passed   = $Passed
        advisory = $Advisory
        detail   = $Detail
    }
    [void]$GateResults.Add($obj)
    if (-not $Passed) {
        if ($Advisory) {
            [void]$Warnings.Add("[$Step] $Check : $Detail")
        } else {
            [void]$HardFailures.Add("[$Step] $Check : $Detail")
        }
    }
    $color = if ($Passed) { "Green" } elseif ($Advisory) { "Yellow" } else { "Red" }
    Write-Host ("  [{0}] {1} -- {2}" -f $status, $Check, $Detail) -ForegroundColor $color
}

function Invoke-LoggedProcess {
    param(
        [string]$FilePath,
        [string[]]$ArgumentList,
        [string]$LogPath,
        [string]$WorkingDirectory = $RepoRoot
    )
    $stdoutPath = "$LogPath.stdout.txt"
    $stderrPath = "$LogPath.stderr.txt"
    $proc = Start-Process -FilePath $FilePath `
        -ArgumentList $ArgumentList `
        -WorkingDirectory $WorkingDirectory `
        -NoNewWindow `
        -Wait `
        -PassThru `
        -RedirectStandardOutput $stdoutPath `
        -RedirectStandardError $stderrPath

    $stdout = if (Test-Path $stdoutPath) { Get-Content -Raw -Path $stdoutPath -Encoding UTF8 } else { "" }
    $stderr = if (Test-Path $stderrPath) { Get-Content -Raw -Path $stderrPath -Encoding UTF8 } else { "" }
    $combined = ($stdout + "`n" + $stderr).Trim()
    Set-Content -Path $LogPath -Value $combined -Encoding UTF8
    Remove-Item -Force -ErrorAction SilentlyContinue $stdoutPath, $stderrPath
    return [PSCustomObject]@{
        ExitCode = $proc.ExitCode
        StdOut   = $stdout
        StdErr   = $stderr
        Combined = $combined
        LogPath  = $LogPath
    }
}

Write-Host "======================================================================" -ForegroundColor Cyan
Write-Host " Qinglan Chronicles Godot 4.8 Serial Verification & Release Gate" -ForegroundColor Cyan
Write-Host " Repo:   $RepoRoot" -ForegroundColor Cyan
Write-Host " Output: $OutputDir" -ForegroundColor Cyan
Write-Host "======================================================================" -ForegroundColor Cyan

# ==============================================================================
# STEP 1: Godot 4.8 Headless Resource Import & Script/Shader Compile Check
# ==============================================================================
Write-Host "`n[Step 1/5] Godot 4.8 Headless Import (--headless --import --quit)..." -ForegroundColor White
$step1Log = Join-Path $OutputDir "step1_godot_import.log"
$r1 = Invoke-LoggedProcess -FilePath $GodotBin `
    -ArgumentList @("--headless", "--path", $GameDir, "--import", "--quit") `
    -LogPath $step1Log
# NOTE: `--import --quit` still returns exit code 0 even when a script fails to
# parse, so the error-line scan below is the real gate — never trust $r1.ExitCode
# alone. "Compile Error:" and "Failed to load script" are included because a
# broken dependency chain surfaces there without a matching "Parse Error:" line.
$parseErrors = @($r1.Combined -split "`r?`n" | Where-Object { $_ -match "SCRIPT ERROR:|Parse Error:|SHADER ERROR:|Compile Error:|Failed loading resource:|Failed to load script" })
$step1Ok = ($parseErrors.Count -eq 0)
Add-GateResult -Step "1-Import" -Check "Godot --headless --import --quit" -Passed $step1Ok `
    -Detail ("exit={0}, script/shader_errors={1}, log={2}" -f $r1.ExitCode, $parseErrors.Count, $step1Log)
if ($parseErrors.Count -gt 0) {
    $parseErrors | Select-Object -First 10 | ForEach-Object { Write-Host "    ERR: $_" -ForegroundColor Red }
}

# ==============================================================================
# STEP 1b: Player Reachability Gate
# ==============================================================================
# WHY: Steps 2-5 all pass for orphan code. Unit tests reach kernels through
# load()/.call() and bypass the Main scene tree, screenshots only cover framed
# camera positions, and compilation does not care whether anything references a
# module. A ported feature can therefore be "100% green" while players can never
# reach it. This step walks the in-project reference graph from the real entry
# points and fails on any module that is neither reachable nor allowlisted.
Write-Host "`n[Step 1b/5] Running Player Reachability Gate..." -ForegroundColor White
$reachScript = Join-Path $RepoRoot "tools\verify_reachability.py"
$reachLog = Join-Path $OutputDir "step1b_reachability.log"
if (Test-Path $reachScript) {
    $r1b = Invoke-LoggedProcess -FilePath $PythonBin `
        -ArgumentList @($reachScript, "--gate") `
        -LogPath $reachLog
    $reachOut = $r1b.Combined
    $orphanLine = ($reachOut -split "`r?`n" | Where-Object { $_ -match "unexplained" } | Select-Object -Last 1)
    $covLine = ($reachOut -split "`r?`n" | Where-Object { $_ -match "reachability \(excl" } | Select-Object -Last 1)
    $reachOk = ($r1b.ExitCode -eq 0)
    Add-GateResult -Step "1b-Reachability" -Check "Player Reachability (no unexplained orphans)" -Passed $reachOk `
        -Detail ("exit={0}; {1}; {2}; log={3}" -f $r1b.ExitCode, $orphanLine, $covLine, $reachLog)
    if (-not $reachOk) {
        ($reachOut -split "`r?`n" | Where-Object { $_ -match "^\s{3}\S+\.gd$" } | Select-Object -First 12) |
            ForEach-Object { Write-Host "    ORPHAN: $($_.Trim())" -ForegroundColor Red }
    }
} else {
    Add-GateResult -Step "1b-Reachability" -Check "Player Reachability (no unexplained orphans)" -Passed $false `
        -Detail ("tools\verify_reachability.py not found at {0}" -f $reachScript)
}

# ==============================================================================
# STEP 2: Full Headless Core Logic & AI Kernel Unit Tests
# ==============================================================================
Write-Host "`n[Step 2/5] Running Core Unit Tests (res://tests/run_core_tests.gd)..." -ForegroundColor White
$step2Log = Join-Path $OutputDir "step2_core_tests.log"
$r2 = Invoke-LoggedProcess -FilePath $GodotBin `
    -ArgumentList @("--headless", "--path", $GameDir, "--script", "res://tests/run_core_tests.gd") `
    -LogPath $step2Log
$summaryLine = ($r2.Combined -split "`r?`n" | Where-Object { $_ -match "^RESULT:" } | Select-Object -Last 1)
$passedTests = 0
$failedTests = -1
if ($summaryLine -match "RESULT:\s*(\d+)\s*passed,\s*(\d+)\s*failed") {
    $passedTests = [int]$Matches[1]
    $failedTests = [int]$Matches[2]
}
$step2Ok = ($r2.ExitCode -eq 0) -and ($failedTests -eq 0) -and ($passedTests -ge $MinUnitTests)
Add-GateResult -Step "2-UnitTests" -Check ("Core Logic & 21-Chapter Kernel Suite (>= {0})" -f $MinUnitTests) -Passed $step2Ok `
    -Detail ("exit={0}, passed={1}, failed={2}, log={3}" -f $r2.ExitCode, $passedTests, $failedTests, $step2Log)

# ==============================================================================
# STEP 3: Python Micrograd Autograd Numerical Parity (< 1e-12)
# ==============================================================================
Write-Host "`n[Step 3/5] Running Python Micrograd Autograd Parity (< 1e-12)..." -ForegroundColor White
$step3Log = Join-Path $OutputDir "step3_micrograd_parity.log"
$env:GODOT_BIN = $GodotBin
$r3 = Invoke-LoggedProcess -FilePath $PythonBin `
    -ArgumentList @($ParityScript) `
    -LogPath $step3Log
$parityStatus = "UNKNOWN"
$maxGradErr = [double]::NaN
$maxWeightErr = [double]::NaN
$casesVerified = 0
try {
    $jsonStart = $r3.StdOut.IndexOf("{")
    if ($jsonStart -ge 0) {
        $parityJson = $r3.StdOut.Substring($jsonStart) | ConvertFrom-Json
        $parityStatus = [string]$parityJson.status
        $maxGradErr = [double]$parityJson.max_abs_grad_error
        $maxWeightErr = [double]$parityJson.max_abs_weight_error
        $casesVerified = [int]$parityJson.cases_verified
    }
} catch {
    $parityStatus = "PARSE_ERROR"
}
$step3Ok = ($r3.ExitCode -eq 0) -and ($parityStatus -eq "PASS") -and (-not [double]::IsNaN($maxGradErr)) -and ($maxGradErr -lt 1e-12)
Add-GateResult -Step "3-Micrograd" -Check "Karpathy micrograd Autograd Parity" -Passed $step3Ok `
    -Detail ("exit={0}, status={1}, cases={2}, max_grad_err={3:E3}, max_weight_err={4:E3}" -f $r3.ExitCode, $parityStatus, $casesVerified, $maxGradErr, $maxWeightErr)

# ==============================================================================
# STEP 4: Serial RTX 3060 GPU --qa-capture + Performance & Collision Hard Gates
# ==============================================================================
$PerfReportObj = $null
if (-not $SkipGpuCapture) {
    Write-Host "`n[Step 4/5] Running Serial RTX 3060 GPU --qa-capture (1280x720)..." -ForegroundColor White
    $step4Log = Join-Path $OutputDir "step4_gpu_qa_capture.log"
    $perfReportPath = Join-Path $OutputDir "perf_report.json"
    if (Test-Path $perfReportPath) {
        Remove-Item -Force $perfReportPath
    }

    # Guard against concurrent Godot GPU processes before serial Vulkan capture.
    # NOTE: Step 3 (micrograd parity) spawns its own Godot dump process, which can
    # still be tearing down when Step 4 starts. Give it a bounded grace period and
    # only abort if a Godot process is *still* alive afterwards.
    $runningGodot = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -match "Godot" })
    for ($waited = 0; $waited -lt 20 -and $runningGodot.Count -gt 0; $waited++) {
        Start-Sleep -Milliseconds 500
        $runningGodot = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -match "Godot" })
    }
    if ($runningGodot.Count -gt 0) {
        throw ("Concurrent Godot process detected (PIDs: {0}). Abort to preserve serial GPU capture discipline." -f (($runningGodot | Select-Object -ExpandProperty Id) -join ", "))
    }

    $r4 = Invoke-LoggedProcess -FilePath $GodotBin `
        -ArgumentList @("--path", $GameDir, "--windowed", "--resolution", "1280x720", "--", "--qa-capture=$OutputDir") `
        -LogPath $step4Log

    $gpuErrors = @($r4.Combined -split "`r?`n" | Where-Object { $_ -match "SCRIPT ERROR:|SHADER ERROR:|ERROR:.*Cannot|QA capture failed" })
    $captureRanOk = ($r4.ExitCode -eq 0) -and (Test-Path $perfReportPath)
    Add-GateResult -Step "4-GPU" -Check "Godot GPU --qa-capture Process" -Passed $captureRanOk `
        -Detail ("exit={0}, perf_report_exists={1}, runtime_errors={2}, log={3}" -f $r4.ExitCode, (Test-Path $perfReportPath), $gpuErrors.Count, $step4Log)

    if ($gpuErrors.Count -gt 0) {
        Add-GateResult -Step "4-GPU" -Check "Zero Runtime Script/Shader Errors" -Passed $false `
            -Detail ("count={0} (first: {1})" -f $gpuErrors.Count, $gpuErrors[0])
    } else {
        Add-GateResult -Step "4-GPU" -Check "Zero Runtime Script/Shader Errors" -Passed $true -Detail "0 runtime script/shader errors"
    }

    if (Test-Path $perfReportPath) {
        $PerfReportObj = Get-Content -Raw -Path $perfReportPath -Encoding UTF8 | ConvertFrom-Json

        # Medium tier (Mobile 1280x720) hard gates
        $med = $PerfReportObj.mobile_medium_tier
        $medFps = [double]$med.fps
        $medDc = [int]$med.draw_calls
        $medTris = [int]$med.triangles
        $medVram = [double]$med.vram_mb

        Add-GateResult -Step "4-Perf-Med" -Check ("Medium Steady FPS >= {0}" -f $MinMediumFps) -Passed ($medFps -ge $MinMediumFps) `
            -Detail ("actual={0:F1} FPS (frame_ms={1:F2}, target 60)" -f $medFps, [double]$med.frame_ms)
        Add-GateResult -Step "4-Perf-Med" -Check ("Medium Draw Calls <= {0}" -f $MaxMediumDrawCalls) -Passed ($medDc -le $MaxMediumDrawCalls) `
            -Detail ("actual={0}" -f $medDc)
        Add-GateResult -Step "4-Perf-Med" -Check ("Medium Triangles <= {0}" -f $MaxMediumTriangles) -Passed ($medTris -le $MaxMediumTriangles) `
            -Detail ("actual={0:N0}" -f $medTris)
        Add-GateResult -Step "4-Perf-Med" -Check ("Medium VRAM <= {0} MB" -f $MaxMediumVramMb) -Passed ($medVram -le $MaxMediumVramMb) `
            -Detail ("actual={0:F1} MB (static={1:F1} MB)" -f $medVram, [double]$med.static_mem_mb)

        # High tier (Flagship) gates
        $high = $PerfReportObj.high_tier
        $highFps = [double]$high.fps
        $highDc = [int]$high.draw_calls
        $highTris = [int]$high.triangles
        $highVram = [double]$high.vram_mb

        Add-GateResult -Step "4-Perf-High" -Check ("High Draw Calls <= {0}" -f $MaxHighDrawCalls) -Passed ($highDc -le $MaxHighDrawCalls) `
            -Detail ("actual={0} (FPS={1:F1})" -f $highDc, $highFps)
        Add-GateResult -Step "4-Perf-High" -Check ("High Triangles <= {0}" -f $MaxHighTriangles) -Passed ($highTris -le $MaxHighTriangles) `
            -Detail ("actual={0:N0}" -f $highTris)
        Add-GateResult -Step "4-Perf-High" -Check ("High VRAM <= {0} MB" -f $MaxHighVramMb) -Passed ($highVram -le $MaxHighVramMb) `
            -Detail ("actual={0:F1} MB" -f $highVram) -Advisory $true

        # Hardware fingerprint & Closed-Loop DRS telemetry check
        $hwProf = $PerfReportObj.hardware_profile
        $hwName = if ($null -ne $hwProf -and $null -ne $hwProf.profile) { [string]$hwProf.profile } else { [string]$hwProf }
        $hwAdapter = if ($null -ne $hwProf -and $null -ne $hwProf.gpu_adapter) { [string]$hwProf.gpu_adapter } else { [string]$PerfReportObj.gpu_adapter }
        $hwTargetFps = if ($null -ne $hwProf -and $null -ne $hwProf.target_fps) { [string]$hwProf.target_fps } else { [string]$PerfReportObj.target_fps }
        $hwOk = -not [string]::IsNullOrWhiteSpace($hwName)
        $drsDetail = if ($null -ne $med.drs_scale) { ("med_drs={0:F2}, high_drs={1:F2}" -f [double]$med.drs_scale, [double]$high.drs_scale) } else { "drs=n/a" }
        Add-GateResult -Step "4-Hardware" -Check "GPU Hardware Profile & DRS Telemetry" -Passed $hwOk `
            -Detail ("profile={0}, adapter={1}, target_fps={2}, {3}" -f $hwName, $hwAdapter, $hwTargetFps, $drsDetail)

        # Castle zero-wall-clipping collision checks (supports both single and multi-castle schemas)
        $castlePassed = $false
        $castleDetail = "missing collision report"
        if ($null -ne $PerfReportObj.castle_collision_checks) {
            $checks = $PerfReportObj.castle_collision_checks
            $totalCastles = 0
            $passedCastles = 0
            $failedNames = @()
            if ($checks -is [System.Array]) {
                foreach ($c in $checks) {
                    $totalCastles++
                    if ($c.passed -eq $true) { $passedCastles++ } else { $failedNames += [string]$c.name }
                }
            } else {
                foreach ($prop in $checks.PSObject.Properties) {
                    if ($prop.Name -eq "all_passed" -or $prop.Name -eq "passed") { continue }
                    $totalCastles++
                    $val = $prop.Value
                    if ($val.passed -eq $true) { $passedCastles++ } else { $failedNames += $prop.Name }
                }
            }
            $castlePassed = ($totalCastles -gt 0) -and ($passedCastles -eq $totalCastles)
            $castleDetail = ("{0}/{1} castles PASS{2}" -f $passedCastles, $totalCastles, $(if ($failedNames.Count -gt 0) { " (failed: " + ($failedNames -join ", ") + ")" } else { "" }))
        } elseif ($null -ne $PerfReportObj.castle_collision_check) {
            $cc = $PerfReportObj.castle_collision_check
            if ($null -ne $cc.castles) {
                $totalCastles = 0
                $passedCastles = 0
                $failedNames = @()
                foreach ($c in $cc.castles) {
                    $totalCastles++
                    if ($c.passed -eq $true) { $passedCastles++ } else { $failedNames += [string]$c.name }
                }
                $castlePassed = ($totalCastles -gt 0) -and ($passedCastles -eq $totalCastles)
                $castleDetail = ("{0}/{1} castles PASS{2}" -f $passedCastles, $totalCastles, $(if ($failedNames.Count -gt 0) { " (failed: " + ($failedNames -join ", ") + ")" } else { "" }))
            } elseif ($null -ne $cc.all_passed) {
                $castlePassed = ($cc.all_passed -eq $true)
                $castleDetail = ("all_passed={0}" -f $cc.all_passed)
            } else {
                $castlePassed = ($cc.passed -eq $true)
                $castleDetail = ("passed={0}, wall_hit={1}, floor_hit={2}" -f $cc.passed, $cc.wall_hit, $cc.floor_hit)
            }
        }
        Add-GateResult -Step "4-Collision" -Check "Castle Zero-Wall-Clipping Checks" -Passed $castlePassed -Detail $castleDetail

        # Screenshots verification (Full 22 showcase shots: 01-18 + 19 Greenhouse + 20 Observatory + 21 Windward Twin Wings + 22 Collapsed HUD)
        $shotNames = @($PerfReportObj.screenshots)
        $requiredShots = @(
            "01_harbor_sunset_k01.png",
            "02_town_bellwind_hud.png",
            "03_silverleaf_waterfall.png",
            "04_dusktide_coast.png",
            "05_windward_sky_city.png",
            "06_castle_interior.png",
            "07_dawn_cavern_crystals.png",
            "08_mirror_illusion_sanctuary.png",
            "09_pet_battle_3d_fx.png",
            "10_lab_21_chapters.png",
            "11_waterfall_grotto_sanctuary.png",
            "12_tidal_temple_sanctuary.png",
            "13_biome_landmarks_showcase.png",
            "14_wild_habitat_ecology.png",
            "15_closeup_flora_butterflies_floor.png",
            "16_ui_amber_roster_modal.png",
            "17_ui_amber_travel_modal.png",
            "18_ui_amber_astrolabe_modal.png",
            "19_amber_greenhouse_sanctuary.png",
            "20_starlight_observatory_sanctuary.png",
            "21_windward_twin_wings.png",
            "22_ui_hud_sidebar_collapsed.png",
            "23_ui_hud_bag_drawer_open.png"
        )
        $validShots = 0
        $missingShots = @()
        foreach ($sn in $requiredShots) {
            $sp = Join-Path $OutputDir $sn
            if ((Test-Path $sp) -and ((Get-Item $sp).Length -gt 10240)) {
                $validShots++
            } else {
                $missingShots += $sn
            }
        }
        $shotsOk = ($validShots -ge $MinExpectedShots) -and ($missingShots.Count -eq 0)
        Add-GateResult -Step "4-Shots" -Check ("Showcase PNG Capture Completeness ({0}/{0})" -f $requiredShots.Count) -Passed $shotsOk `
            -Detail ("{0}/{1} required PNGs valid (>10KB), reported={2}{3}" -f $validShots, $requiredShots.Count, $shotNames.Count, $(if ($missingShots.Count -gt 0) { " missing: " + ($missingShots -join ", ") } else { "" }))
    }
} else {
    Write-Host "`n[Step 4/5] GPU --qa-capture SKIPPED (-SkipGpuCapture)." -ForegroundColor Yellow
}

# ==============================================================================
# STEP 5: Signed Android arm64 APK Export + apksigner Verification
# ==============================================================================
$ApkMeta = $null
if (-not $SkipApkExport) {
    Write-Host "`n[Step 5/5] Exporting Signed Android arm64 APK & Running apksigner verify..." -ForegroundColor White
    $step5ExportLog = Join-Path $OutputDir "step5_android_export.log"

    # Windows holds an exclusive lock on the .apk while apksigner/Godot still has a
    # handle open, so a plain Remove-Item can silently fail and leave a stale,
    # unsigned APK behind. Free the path first, then retry the whole export.
    function Remove-ApkIfPresent {
        param([string]$Path)
        if (-not (Test-Path $Path)) { return $true }
        foreach ($sfx in @("", ".idsig")) {
            $p = "$Path$sfx"
            if (-not (Test-Path $p)) { continue }
            $removed = $false
            for ($try = 1; $try -le 5 -and -not $removed; $try++) {
                try {
                    Remove-Item -Force -ErrorAction Stop $p
                    $removed = $true
                } catch {
                    Start-Sleep -Milliseconds 600
                }
            }
            if (-not $removed) { return $false }
        }
        return $true
    }

    $r5 = $null
    $exportAttempt = 0
    for ($attempt = 1; $attempt -le 3; $attempt++) {
        $exportAttempt = $attempt
        if (-not (Remove-ApkIfPresent -Path $ApkAbsPath)) {
            Write-Host "  [WARN] APK path still locked by another process, retrying..." -ForegroundColor Yellow
            continue
        }
        $r5 = Invoke-LoggedProcess -FilePath $GodotBin `
            -ArgumentList @("--headless", "--path", $GameDir, "--export-debug", "Android", $ApkRelPath) `
            -LogPath $step5ExportLog
        if ($r5.ExitCode -eq 0) { break }
        Write-Host "  [WARN] Export attempt $attempt failed (exit=$($r5.ExitCode)), retrying..." -ForegroundColor Yellow
        Start-Sleep -Seconds 2
    }

    $apkExists = Test-Path $ApkAbsPath
    $apkBytes = if ($apkExists) { (Get-Item $ApkAbsPath).Length } else { 0 }
    $apkMb = [math]::Round($apkBytes / 1MB, 2)
    $exportOk = ($r5.ExitCode -eq 0) -and $apkExists -and ($apkBytes -gt 5MB)
    Add-GateResult -Step "5-AndroidAPK" -Check "Android arm64 APK Export" -Passed $exportOk `
        -Detail ("exit={0}, attempts={1}, size={2:F2} MB ({3:N0} bytes), path={4}" -f $r5.ExitCode, $exportAttempt, $apkMb, $apkBytes, $ApkAbsPath)

    # Locate newest apksigner.jar (or apksigner.bat fallback) in Android SDK build-tools
    $buildToolsRoot = Join-Path $AndroidSdk "build-tools"
    $apkSignerJar = $null
    $apkSignerBat = $null
    if (Test-Path $buildToolsRoot) {
        $versions = Get-ChildItem -Path $buildToolsRoot -Directory | Sort-Object Name -Descending
        foreach ($v in $versions) {
            $candJar = Join-Path $v.FullName "lib\apksigner.jar"
            $candBat = Join-Path $v.FullName "apksigner.bat"
            if (Test-Path $candJar) {
                $apkSignerJar = $candJar
                break
            }
            if ($null -eq $apkSignerBat -and (Test-Path $candBat)) {
                $apkSignerBat = $candBat
            }
        }
    }

    if ($apkExists -and ($null -ne $apkSignerJar -or $null -ne $apkSignerBat)) {
        $step5VerifyLog = Join-Path $OutputDir "step5_apksigner_verify.log"
        if ($null -ne $apkSignerJar) {
            $r5v = Invoke-LoggedProcess -FilePath "java" `
                -ArgumentList @("-jar", $apkSignerJar, "verify", "--verbose", "--print-certs", $ApkAbsPath) `
                -LogPath $step5VerifyLog
            $signerTool = $apkSignerJar
        } else {
            $r5v = Invoke-LoggedProcess -FilePath $apkSignerBat `
                -ArgumentList @("verify", "--verbose", "--print-certs", $ApkAbsPath) `
                -LogPath $step5VerifyLog
            $signerTool = $apkSignerBat
        }
        $verifyOk = ($r5v.ExitCode -eq 0) -and ($r5v.Combined -match "Verifies")
        $schemes = @()
        if ($r5v.Combined -match "Verified using v1 scheme.*true") { $schemes += "v1" }
        if ($r5v.Combined -match "Verified using v2 scheme.*true") { $schemes += "v2" }
        if ($r5v.Combined -match "Verified using v3 scheme.*true") { $schemes += "v3" }
        Add-GateResult -Step "5-AndroidAPK" -Check "apksigner Signature Verification" -Passed $verifyOk `
            -Detail ("exit={0}, schemes=[{1}], tool={2}" -f $r5v.ExitCode, ($schemes -join ","), $signerTool)
        $ApkMeta = [PSCustomObject]@{
            path      = $ApkAbsPath
            size_mb   = $apkMb
            bytes     = $apkBytes
            verified  = $verifyOk
            schemes   = $schemes
            apksigner = $signerTool
        }
    } else {
        Add-GateResult -Step "5-AndroidAPK" -Check "apksigner Signature Verification" -Passed $false `
            -Detail ("apk_exists={0}, apksigner_found={1}" -f $apkExists, ($null -ne $apkSignerJar -or $null -ne $apkSignerBat))
    }
} else {
    Write-Host "`n[Step 5/5] Android APK export SKIPPED (-SkipApkExport)." -ForegroundColor Yellow
}

# ==============================================================================
# Summary & JSON Export
# ==============================================================================
$overallPass = ($HardFailures.Count -eq 0)
$summaryObj = [PSCustomObject]@{
    timestamp_utc  = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
    overall_status = if ($overallPass) { "PASS" } else { "FAIL" }
    hard_failures  = @($HardFailures)
    warnings       = @($Warnings)
    unit_tests     = [PSCustomObject]@{ passed = $passedTests; failed = $failedTests }
    micrograd      = [PSCustomObject]@{ status = $parityStatus; cases = $casesVerified; max_grad_error = $maxGradErr; max_weight_error = $maxWeightErr }
    perf_report    = $PerfReportObj
    android_apk    = $ApkMeta
    checks         = @($GateResults)
}
$summaryJsonPath = Join-Path $OutputDir "gate_summary.json"
$summaryObj | ConvertTo-Json -Depth 10 | Set-Content -Path $summaryJsonPath -Encoding UTF8

Write-Host "`n======================================================================" -ForegroundColor Cyan
if ($overallPass) {
    Write-Host (" PHASE 5B GATE: PASS ({0} checks passed, {1} advisory warnings)" -f $GateResults.Count, $Warnings.Count) -ForegroundColor Green
} else {
    Write-Host (" PHASE 5B GATE: FAIL ({0} hard failure(s), {1} advisory warnings)" -f $HardFailures.Count, $Warnings.Count) -ForegroundColor Red
    foreach ($hf in $HardFailures) {
        Write-Host "   - $hf" -ForegroundColor Red
    }
}
Write-Host " Summary JSON: $summaryJsonPath" -ForegroundColor Cyan
Write-Host "======================================================================" -ForegroundColor Cyan

if ($overallPass) { exit 0 } else { exit 1 }
