# Puts your Anthropic API key in .env without showing it on screen, in shell
# history or on a command line. Run it in your own terminal:
#
#   powershell -ExecutionPolicy Bypass -File scripts\set-key.ps1
#
# It asks for the key (typing is hidden; paste works), then writes
# ANTHROPIC_API_KEY to .env at the project root, keeping any other settings
# already there. .env is ignored by git.

$ErrorActionPreference = 'Stop'
$envPath = Join-Path (Split-Path $PSScriptRoot -Parent) '.env'

$secure = Read-Host -AsSecureString 'Paste the Anthropic API key and press Enter (nothing will show)'
$key = [System.Net.NetworkCredential]::new('', $secure).Password.Trim()

if (-not $key) { Write-Host 'Nothing entered. .env was not changed.'; exit 1 }
if ($key -notmatch '^sk-ant-\S+$') {
    Write-Host 'That does not look like an Anthropic key (they start with sk-ant-). .env was not changed.'
    exit 1
}

$lines = @()
if (Test-Path $envPath) {
    $lines = @(Get-Content $envPath | Where-Object { $_ -notmatch '^\s*ANTHROPIC_API_KEY\s*=' })
}
$lines = @("ANTHROPIC_API_KEY=$key") + $lines

# No byte-order mark: Node's .env reader would take it as part of the first name.
[System.IO.File]::WriteAllLines($envPath, [string[]]$lines, [System.Text.UTF8Encoding]::new($false))

Write-Host "Saved to $envPath ($($key.Length) characters). Start the game with: npm start"
