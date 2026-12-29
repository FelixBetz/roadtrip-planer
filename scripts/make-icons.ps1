# Renders the PWA icons in static/icons/ from the SVG sources with headless Chrome.
# Run after changing static/favicon.svg or scripts/icons/maskable.svg:
#   powershell -File scripts/make-icons.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$chrome = @(
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $chrome) { throw 'make-icons: Chrome or Edge not found' }

# source SVG, output file, size in px
$icons = @(
    @('static/favicon.svg', 'icon-192.png', 192),
    @('static/favicon.svg', 'icon-512.png', 512),
    @('scripts/icons/maskable.svg', 'maskable-512.png', 512),
    @('scripts/icons/maskable.svg', 'apple-touch-icon.png', 180)
)
$tmp = Join-Path ([IO.Path]::GetTempPath()) 'roadtrip-icons'
New-Item -ItemType Directory -Force $tmp | Out-Null
foreach ($i in $icons) {
    $src, $name, $size = $i
    $svg = [Uri]::new((Join-Path $root $src)).AbsoluteUri
    $html = Join-Path $tmp "$name.html"
    [IO.File]::WriteAllText($html, "<html><body style=`"margin:0;background:transparent`"><img src=`"$svg`" width=`"$size`" height=`"$size`" style=`"display:block`"></body></html>")
    $out = Join-Path $root "static/icons/$name"
    # own profile folder: leaves the normal browser profile alone; Chrome logs to stderr, so ignore it
    $chromeArgs = @('--headless=new', '--disable-gpu', '--hide-scrollbars', '--default-background-color=00000000',
        "--user-data-dir=$tmp\profile", "--window-size=$size,$size", "--screenshot=$out", ([Uri]::new($html).AbsoluteUri))
    Start-Process -FilePath $chrome -ArgumentList $chromeArgs -Wait -WindowStyle Hidden
    if (-not (Test-Path $out)) { throw "make-icons: $name not written" }
    Write-Host "make-icons $name ${size}px"
}
Remove-Item -Recurse -Force $tmp
