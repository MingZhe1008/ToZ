Add-Type -AssemblyName System.Drawing
$iconRoot = $PSScriptRoot
# Both native icons and the desktop title bar use the same 32-unit silhouette.
[xml]$logo = Get-Content (Join-Path $iconRoot '../desktop/brand.svg') -Raw
$points = foreach ($pair in $logo.svg.polygon.points.Split(' ')) {
  $x,$y = $pair.Split(',')
  [System.Drawing.PointF]::new([float]$x,[float]$y)
}
function Draw-ToZMark([System.Drawing.Graphics]$canvas, [float]$scale, [float]$size) {
  $canvas.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $canvas.TranslateTransform(($size - 31*$scale)/2, ($size - 31*$scale)/2)
  $canvas.ScaleTransform($scale,$scale)
  $canvas.FillPolygon([System.Drawing.Brushes]::White,[System.Drawing.PointF[]]$points)
}
# Monochrome 18pt @2x template for the macOS menu bar.
$template = [System.Drawing.Bitmap]::new(36,36)
$canvas = [System.Drawing.Graphics]::FromImage($template)
Draw-ToZMark $canvas 1.1 36
$template.Save((Join-Path $iconRoot '../desktop/brandTemplate.png'),[System.Drawing.Imaging.ImageFormat]::Png)
$canvas.Dispose();$template.Dispose()
$bitmap = [System.Drawing.Bitmap]::new(1024,1024)
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$shape = [System.Drawing.Drawing2D.GraphicsPath]::new()
$shape.AddArc(32,32,400,400,180,90);$shape.AddArc(592,32,400,400,270,90)
$shape.AddArc(592,592,400,400,0,90);$shape.AddArc(32,592,400,400,90,90)
$shape.CloseFigure()
$brush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(16,16,18))
$graphics.FillPath($brush,$shape)
Draw-ToZMark $graphics 26 1024
$bitmap.Save((Join-Path $iconRoot 'icon.png'),[System.Drawing.Imaging.ImageFormat]::Png)
$graphics.Dispose();$shape.Dispose();$brush.Dispose()
$sizes = @(16,24,32,48,64,128,256)
$entries = @()
foreach($size in $sizes){
  $small = [System.Drawing.Bitmap]::new($size,$size)
  $canvas = [System.Drawing.Graphics]::FromImage($small)
  $canvas.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $canvas.DrawImage($bitmap,0,0,$size,$size)
  $memory = [System.IO.MemoryStream]::new()
  $small.Save($memory,[System.Drawing.Imaging.ImageFormat]::Png)
  $entries += ,$memory.ToArray()
  $memory.Dispose();$canvas.Dispose();$small.Dispose()
}
$bitmap.Dispose()
$stream = [System.IO.File]::Create((Join-Path $iconRoot 'icon.ico'))
$writer = [System.IO.BinaryWriter]::new($stream)
$writer.Write([uint16]0);$writer.Write([uint16]1);$writer.Write([uint16]$sizes.Count)
$offset = 6 + 16 * $sizes.Count
for($index=0;$index -lt $sizes.Count;$index++){
  $dimension = if($sizes[$index] -eq 256){0}else{$sizes[$index]}
  $writer.Write([byte]$dimension);$writer.Write([byte]$dimension);$writer.Write([byte]0);$writer.Write([byte]0)
  $writer.Write([uint16]1);$writer.Write([uint16]32);$writer.Write([uint32]$entries[$index].Length);$writer.Write([uint32]$offset)
  $offset += $entries[$index].Length
}
foreach($entry in $entries){$writer.Write([byte[]]$entry)}
$writer.Dispose()
