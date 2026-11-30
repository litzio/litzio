param(
    [Parameter(Mandatory)] [string] $Assets,
    [Parameter(Mandatory)] [string] $Results
)

$ErrorActionPreference = 'Stop'
$measure = Join-Path $PSScriptRoot 'measure.py'
$variants = @(
    'turbo-q5', 'turbo-q5-vad', 'turbo-q8', 'turbo-f16',
    'medium-q5', 'small-q5', 'distil-f16', 'onnx-int8', 'ct2-int8'
)

foreach ($variant in $variants) {
    foreach ($threads in 4, 8) {
        python $measure $Assets $variant en $threads --seconds 60 --timed --repeats 2 --max-attempts 24 |
            Tee-Object -FilePath $Results -Append
        if ($LASTEXITCODE) {
            Write-Warning "$variant/en/$threads did not complete the timing protocol (exit $LASTEXITCODE)"
        }
    }
    if ($variant -ne 'distil-f16') {
        foreach ($sample in 'ko', 'mixed') {
            python $measure $Assets $variant $sample 4 --seconds 90 |
                Tee-Object -FilePath $Results -Append
            if ($LASTEXITCODE) {
                Write-Warning "$variant/$sample did not complete the quality check (exit $LASTEXITCODE)"
            }
        }
    }
}
