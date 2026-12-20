# scripts/deploy-vega.ps1 — Build + sideload Sing TV to the Fire TV.
#
# Requires:
#   - OpenSSH client on Windows (built-in)
#   - paramiko in the Python environment:  python -m pip install paramiko
#   - The Linux build VM "silas@10.0.0.49" with:
#       ~/singtv/vega (the project, same commit as this repo)
#       ~/platform-tools/adb (Google platform-tools, no sudo needed)
#       ~/vega/bin (Vega SDK CLI)
#       The Fire TV reachable at 10.0.0.83:5555 and authorized
#
# Set your SSH password once per shell before running:
#   $env:SSH_PASSWORD = "..."
#
# Usage (all run from the repo root):
#   .\scripts\deploy-vega.ps1              # build frontend locally, push, build vpkg on VM, sideload, launch
#   .\scripts\deploy-vega.ps1 -SkipWebBuild # reuse existing dist/ and vega/assets
#   .\scripts\deploy-vega.ps1 -InstallOnly  # only (re)install the existing release vpkg on the VM
#   .\scripts\deploy-vega.ps1 -Status       # connectivity status only
#
# Windows is NOT a supported Vega build host (Amazon supports macOS/Linux), so a
# fresh .vpkg is built on the VM. The script uses the app id com.singtv.app.main.

param(
  [switch]$Status,
  [switch]$InstallOnly,
  [switch]$SkipWebBuild
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$ssh = "python $root\scripts\ssh.py"
$vm = "silas@10.0.0.49"
$tv = "10.0.0.83:5555"

if (-not $env:SSH_PASSWORD) {
  throw "Set SSH_PASSWORD first:  ``$env:SSH_PASSWORD = `<password>``"
}

function Invoke-Remote([string]$cmd) {
  [Console]::Out.Flush()
  & python "$root\scripts\ssh.py" run $cmd
  if ($LASTEXITCODE -ne 0) { throw "Remote command failed (rc=$LASTEXITCODE): $cmd" }
}

function Invoke-RemoteSafe([string]$cmd) {
  [Console]::Out.Flush()
  & python "$root\scripts\ssh.py" run $cmd
  return $LASTEXITCODE
}

$remoteEnv = 'export PATH=$PATH:$HOME/platform-tools:/home/silas/vega/bin'

"### Sing TV deploy -> Fire TV ($vm / $tv)"

if ($Status) {
  Invoke-RemoteSafe "$remoteEnv; echo ==VM==; vega --version; echo ==ADB==; adb version | head -1; echo ==TV==; adb devices; echo ==COMMIT==; cd ~/singtv && git rev-parse HEAD"
  exit
}

if (-not $SkipWebBuild) {
  "### [1/4] Build frontend (Windows)"
  Push-Location $root
  try { npm run build | Out-Host; if ($LASTEXITCODE -ne 0) { throw "npm run build failed" } }
  finally { Pop-Location }
} else {
  "### [1/4] Skipping web build (-SkipWebBuild)"
}

"### Check VM project is in sync (local HEAD must match below)"
Push-Location $root
$localCommit = (git rev-parse HEAD).Trim()
Pop-Location
$vmCommit = Invoke-RemoteSafe "$remoteEnv; cd ~/singtv && git rev-parse HEAD"
"  local HEAD  = $localCommit"
"  VM HEAD     = $vmCommit"
if ($localCommit -ne $vmCommit) {
  "WARNING: commits differ. Continuing anyway (installing whichever vpkg is on the VM)."
}

"### [2/4] Stage web build into vega/assets and build .vpkg on VM"
# Push local changes: easiest is to sync the whole tree over git/rsync. Here we
# reuse the VM copy (assumed current). If you edited web code, sync first:
#   git push <vm-remote> main && on VM: cd ~/singtv && git pull
Invoke-RemoteSafe "$remoteEnv; cd ~/singtv && node scripts/package-vega.mjs && cd vega && vega build -t armv7 -b Release --build-version 0.2.0 --build-number 1 2>&1 | tail -25"

"### [3/4] Install .vpkg on Fire TV"
$vpkg = "~/singtv/vega/build/armv7-release/singtv-vega_armv7.vpkg"
Invoke-Remote "$remoteEnv; cd ~/singtv/vega && vega device install-app -d $tv -p build/armv7-release/singtv-vega_armv7.vpkg"
Invoke-Remote "$remoteEnv; vega device is-app-installed -d $tv -a com.singtv.app.main"

"### [4/4] Launch app"
Invoke-Remote "$remoteEnv; vega device launch-app -d $tv -a com.singtv.app.main"

"### Verify running (note: known on-device launch-gate may show not running)"
Invoke-RemoteSafe "$remoteEnv; vega device is-app-running -d $tv -a com.singtv.app.main"

"### Done. If the app does not come up, see VEGA-LAUNCH-DIAGNOSIS.md."