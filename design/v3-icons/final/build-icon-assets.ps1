Add-Type -AssemblyName System.Drawing
$ErrorActionPreference = 'Stop'

$root = 'D:\orca\projects\yewuchen\design\v3-icons\final'
$srcPath = Join-Path $root 'icon-final-1254.png'
$src = [System.Drawing.Bitmap]::FromFile($srcPath)

# Foreground: bone-white mark on transparent, normalized to a single ink color
$fg = New-Object System.Drawing.Bitmap(1024, 1024, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$g = [System.Drawing.Graphics]::FromImage($fg)
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
$g.Clear([System.Drawing.Color]::Transparent)
$g.DrawImage($src, (New-Object System.Drawing.Rectangle(0, 0, 1024, 1024)), (New-Object System.Drawing.Rectangle(0, 0, $src.Width, $src.Height)), [System.Drawing.GraphicsUnit]::Pixel)
$g.Dispose()

$rect = New-Object System.Drawing.Rectangle(0, 0, 1024, 1024)
$data = $fg.LockBits($rect, [System.Drawing.Imaging.ImageLockMode]::ReadWrite, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$bytes = New-Object byte[] ($data.Stride * 1024)
[System.Runtime.InteropServices.Marshal]::Copy($data.Scan0, $bytes, 0, $bytes.Length)
for ($y = 0; $y -lt 1024; $y++) {
  $row = $y * $data.Stride
  for ($x = 0; $x -lt 1024; $x++) {
    $i = $row + $x * 4
    $b = [int]$bytes[$i]; $gg = [int]$bytes[$i + 1]; $r = [int]$bytes[$i + 2]
    $lum = [Math]::Max($r, [Math]::Max($gg, $b))
    if ($lum -lt 16) {
      $a = 0
    } else {
      $a = [int][Math]::Min(255, [Math]::Round((($lum - 16) / 219.0) * 255))
    }
    $bytes[$i] = 228; $bytes[$i + 1] = 235; $bytes[$i + 2] = 241; $bytes[$i + 3] = $a
  }
}
[System.Runtime.InteropServices.Marshal]::Copy($bytes, 0, $data.Scan0, $bytes.Length)
$fg.UnlockBits($data)
$fg.Save((Join-Path $root 'foreground-1024.png'), [System.Drawing.Imaging.ImageFormat]::Png)

# Background: flat black
$bg = New-Object System.Drawing.Bitmap(1024, 1024, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
$gb = [System.Drawing.Graphics]::FromImage($bg)
$gb.Clear([System.Drawing.Color]::FromArgb(0, 0, 0))
$gb.Dispose()
$bg.Save((Join-Path $root 'background-1024.png'), [System.Drawing.Imaging.ImageFormat]::Png)

# Start icon: rounded black tile + mark, transparent corners
$start = New-Object System.Drawing.Bitmap(1024, 1024, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$gs = [System.Drawing.Graphics]::FromImage($start)
$gs.Clear([System.Drawing.Color]::Transparent)
$gs.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$gs.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
$gs.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$r = 232
$d = $r * 2
$path = New-Object System.Drawing.Drawing2D.GraphicsPath
$path.AddArc(0, 0, $d, $d, 180, 90)
$path.AddArc(1024 - $d, 0, $d, $d, 270, 90)
$path.AddArc(1024 - $d, 1024 - $d, $d, $d, 0, 90)
$path.AddArc(0, 1024 - $d, $d, $d, 90, 90)
$path.CloseFigure()
$brush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::Black)
$gs.FillPath($brush, $path)
$gs.DrawImage($fg, 0, 0, 1024, 1024)
$brush.Dispose(); $path.Dispose(); $gs.Dispose()
$start.Save((Join-Path $root 'startIcon-1024.png'), [System.Drawing.Imaging.ImageFormat]::Png)

$src.Dispose(); $fg.Dispose(); $bg.Dispose(); $start.Dispose()
Write-Output 'built foreground-1024.png background-1024.png startIcon-1024.png'
