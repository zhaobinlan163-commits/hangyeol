# Run the same checks with Node 22 without changing the system PATH.
$ErrorActionPreference = 'Stop'
$oldPath = $env:Path
$oldBinary = $env:ESBUILD_BINARY_PATH
Push-Location (Join-Path $PSScriptRoot '..')
try {
    if (!(Get-Command npm.cmd -ErrorAction SilentlyContinue) -or (node -p "process.versions.node.split('.')[0]") -ne '22') {
        $npm = Get-Item "$HOME\.workbuddy\binaries\node\versions\22.*\npm.cmd" -ErrorAction SilentlyContinue |
            Sort-Object LastWriteTime -Descending | Select-Object -First 1
        if ($npm) { $env:Path = "$($npm.DirectoryName);$oldPath" }
    }
    if (!(Get-Command npm.cmd -ErrorAction SilentlyContinue)) { throw 'Install Node.js 22 with npm first.' }
    $version = node -p "require('esbuild/package.json').version"
    if ($LASTEXITCODE) { throw 'Run npm install --include=dev first.' }
    $binary = "node_modules\.pnpm\@esbuild+win32-x64@$version\node_modules\@esbuild\win32-x64\esbuild.exe"
    if (Test-Path -LiteralPath $binary) { $env:ESBUILD_BINARY_PATH = (Resolve-Path -LiteralPath $binary).Path }
    node --version
    foreach ($task in 'lint', 'test', 'build') {
        npm.cmd run $task
        if ($LASTEXITCODE) { throw "Failed: $task" }
    }
} finally {
    $env:Path = $oldPath
    $env:ESBUILD_BINARY_PATH = $oldBinary
    Pop-Location
}
