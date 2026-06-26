# PowerShell script for Sage Focus Local Helper Server
# Requires Administrator privileges to modify the hosts file.

# 1. Force Elevation
$currentPrincipal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
$isAdmin = $currentPrincipal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)

if (-not $isAdmin) {
    Write-Host "Requesting Administrator privileges to run the server and edit hosts file..." -ForegroundColor Cyan
    Start-Process powershell -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`"" -Verb RunAs
    exit
}

# Clear any legacy host block rules on start
$hostsPath = "C:\Windows\System32\drivers\etc\hosts"
$blockMarkerStart = "# SAGE_FOCUS_BLOCK_START"
$blockMarkerEnd = "# SAGE_FOCUS_BLOCK_END"

$blockSites = @(
    "facebook.com", "www.facebook.com", "m.facebook.com",
    "instagram.com", "www.instagram.com",
    "youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be",
    "twitter.com", "www.twitter.com", "x.com", "www.x.com",
    "reddit.com", "www.reddit.com",
    "tiktok.com", "www.tiktok.com",
    "pinterest.com", "www.pinterest.com"
)

function Unblock-Sites {
    if (Test-Path $hostsPath) {
        $content = Get-Content -Path $hostsPath -Raw
        $pattern = "(?s)\r?\n?# SAGE_FOCUS_BLOCK_START.*# SAGE_FOCUS_BLOCK_END\r?\n?"
        if ($content -match $pattern) {
            $newContent = $content -replace $pattern, ""
            Set-Content -Path $hostsPath -Value $newContent -Encoding utf8
            ipconfig /flushdns > $null
            Write-Host "[Sage Focus] Website blocking deactivated." -ForegroundColor Yellow
        }
    }
}

function Block-Sites {
    Unblock-Sites # Prevent duplicate entries
    $blockContent = "`r`n$blockMarkerStart`r`n"
    foreach ($site in $blockSites) {
        $blockContent += "127.0.0.1 $site`r`n"
    }
    $blockContent += "$blockMarkerEnd`r`n"
    Add-Content -Path $hostsPath -Value $blockContent -Encoding utf8
    ipconfig /flushdns > $null
    Write-Host "[Sage Focus] Website blocking activated." -ForegroundColor Green
}

# Run initial cleanup
Unblock-Sites

# Initialize local HTTP listener
$port = 8080
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$port/")

try {
    $listener.Start()
    Write-Host "=============================================" -ForegroundColor Green
    Write-Host "  Sage Focus Helper Server is running!" -ForegroundColor Green
    Write-Host "  URL: http://localhost:$port" -ForegroundColor Cyan
    Write-Host "  Press Ctrl+C in this window to stop & exit." -ForegroundColor White
    Write-Host "=============================================" -ForegroundColor Green

    # Automatically open browser to the app
    Start-Process "http://localhost:$port"

    while ($listener.IsListening) {
        $context = $listener.GetContext()
        $request = $context.Request
        $response = $context.Response
        $url = $request.Url.LocalPath

        # Handle CORS for local requests if needed
        $response.AddHeader("Access-Control-Allow-Origin", "*")
        $response.AddHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        $response.AddHeader("Access-Control-Allow-Headers", "Content-Type")

        if ($request.HttpMethod -eq "OPTIONS") {
            $response.StatusCode = 200
            $response.Close()
            continue
        }

        # Route matching
        if ($url -eq "/api/status") {
            $response.ContentType = "application/json"
            $hasBlock = (Get-Content -Path $hostsPath -Raw).Contains($blockMarkerStart)
            $statusObj = @{
                admin = $true
                blocked = $hasBlock
            }
            $json = ConvertTo-Json $statusObj
            $buffer = [System.Text.Encoding]::UTF8.GetBytes($json)
            $response.ContentLength64 = $buffer.Length
            $response.OutputStream.Write($buffer, 0, $buffer.Length)
            $response.Close()
        }
        elseif ($url -eq "/api/block" -and $request.HttpMethod -eq "POST") {
            Block-Sites
            $response.ContentType = "application/json"
            $json = '{"status":"blocked"}'
            $buffer = [System.Text.Encoding]::UTF8.GetBytes($json)
            $response.ContentLength64 = $buffer.Length
            $response.OutputStream.Write($buffer, 0, $buffer.Length)
            $response.Close()
        }
        elseif ($url -eq "/api/unblock" -and $request.HttpMethod -eq "POST") {
            Unblock-Sites
            $response.ContentType = "application/json"
            $json = '{"status":"unblocked"}'
            $buffer = [System.Text.Encoding]::UTF8.GetBytes($json)
            $response.ContentLength64 = $buffer.Length
            $response.OutputStream.Write($buffer, 0, $buffer.Length)
            $response.Close()
        }
        else {
            # Serve static files from public/ directory
            if ($url -eq "/") {
                $url = "/index.html"
            }
            
            $filePath = [System.IO.Path]::GetFullPath([System.IO.Path]::Combine("$PSScriptRoot/public", $url.TrimStart('/')))
            $publicDir = [System.IO.Path]::GetFullPath("$PSScriptRoot/public")

            # Simple security check to prevent path traversal
            if ($filePath.StartsWith($publicDir) -and (Test-Path $filePath -PathType Leaf)) {
                $ext = [System.IO.Path]::GetExtension($filePath)
                $mimeType = switch ($ext) {
                    ".html" { "text/html; charset=utf-8" }
                    ".css"  { "text/css; charset=utf-8" }
                    ".js"   { "application/javascript; charset=utf-8" }
                    ".png"  { "image/png" }
                    ".jpg"  { "image/jpeg" }
                    ".ico"  { "image/x-icon" }
                    default { "application/octet-stream" }
                }

                $response.ContentType = $mimeType
                $bytes = [System.IO.File]::ReadAllBytes($filePath)
                $response.ContentLength64 = $bytes.Length
                $response.OutputStream.Write($bytes, 0, $bytes.Length)
            }
            else {
                $response.StatusCode = 404
                $response.ContentType = "text/plain"
                $buffer = [System.Text.Encoding]::UTF8.GetBytes("File Not Found")
                $response.ContentLength64 = $buffer.Length
                $response.OutputStream.Write($buffer, 0, $buffer.Length)
            }
            $response.Close()
        }
    }
}
finally {
    # This block executes when the server stops or encounters a terminal error
    Write-Host "`nShutting down Sage Focus Server. Restoring hosts..." -ForegroundColor Yellow
    Unblock-Sites
    if ($listener.IsListening) {
        $listener.Stop()
        $listener.Close()
    }
}
