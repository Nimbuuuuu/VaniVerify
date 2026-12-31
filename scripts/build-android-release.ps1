param([switch]$SkipRust, [switch]$Offline, [switch]$SkipUnavailableLint)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
Set-Location $repo
$signingDir = Join-Path $repo 'android-signing'
$key = Join-Path $signingDir 'vaniverify-release.p12'
$passwordFile = Join-Path $signingDir 'password.dpapi'
$usingLocalKey = -not $env:VANI_ANDROID_KEYSTORE
if ($usingLocalKey) {
    if (!(Test-Path -LiteralPath $key) -or !(Test-Path -LiteralPath $passwordFile)) {
        throw 'Permanent release key not found. Restore the existing key and password or supply signing environment variables. Do not create a replacement key for app updates.'
    }
    $secure = Get-Content -LiteralPath $passwordFile | ConvertTo-SecureString
    $credential = [System.Net.NetworkCredential]::new('', $secure)
    $env:VANI_ANDROID_KEYSTORE = $key
    $env:VANI_ANDROID_STORE_PASSWORD = $credential.Password
    $env:VANI_ANDROID_KEY_PASSWORD = $credential.Password
    $env:VANI_ANDROID_KEY_ALIAS = 'vaniverify-android'
}
try {
    foreach ($name in @('VANI_ANDROID_KEYSTORE','VANI_ANDROID_STORE_PASSWORD','VANI_ANDROID_KEY_PASSWORD','VANI_ANDROID_KEY_ALIAS')) {
        if ([string]::IsNullOrWhiteSpace([Environment]::GetEnvironmentVariable($name))) { throw "Missing $name" }
    }
    $sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { Join-Path $env:LOCALAPPDATA 'Android\Sdk' }
    if (!$env:ANDROID_NDK_HOME) { $env:ANDROID_NDK_HOME = Join-Path $sdk 'ndk\27.2.12479018' }
    if (!$SkipRust) {
        $cargoOptions = if ($Offline) { @('--offline') } else { @() }
        cargo test --workspace @cargoOptions
        if ($LASTEXITCODE -ne 0) { throw 'Rust tests failed' }
        cargo ndk -t arm64-v8a -t armeabi-v7a -t x86_64 -o apps/android/app/src/main/jniLibs build --release @cargoOptions -p vani-android-bindings
        if ($LASTEXITCODE -ne 0) { throw 'Native build failed' }
    }
    $gradle = Get-Command gradle -ErrorAction SilentlyContinue
    $gradlePath = if ($env:VANI_GRADLE) { $env:VANI_GRADLE } elseif ($gradle) { $gradle.Source } else { Join-Path $env:LOCALAPPDATA 'Gradle\gradle-8.10.2\bin\gradle.bat' }
    if (!(Test-Path -LiteralPath $gradlePath)) { throw 'Gradle 8.10.2 not found' }
    $tasks = @('testReleaseUnitTest', 'assembleRelease', 'bundleRelease')
    if ($SkipUnavailableLint) {
        Write-Warning 'Release lint is explicitly skipped because the offline lint dependency is unavailable. Run lintRelease on a connected build machine before public distribution.'
        $tasks += @('-x','lintVitalRelease','-x','lintVitalAnalyzeRelease','-x','lintVitalReportRelease')
    }
    $gradleOptions = if ($Offline) { @('--offline') } else { @() }
    & $gradlePath -p apps/android @gradleOptions --no-daemon @tasks
    if ($LASTEXITCODE -ne 0) { throw 'Android release build failed' }
    $dist = Join-Path $repo 'android-dist'
    New-Item -ItemType Directory -Path $dist -Force | Out-Null
    $apkDir = Join-Path $repo 'apps/android/app/build/outputs/apk/release'
    $bundleDir = Join-Path $repo 'apps/android/app/build/outputs/bundle/release'
    $signer = Join-Path $sdk 'build-tools\35.0.0\apksigner.bat'
    $outputs = @{
        'app-universal-release.apk' = 'VaniVerify-Android.apk';
        'app-arm64-v8a-release.apk' = 'VaniVerify-Android-arm64.apk';
        'app-armeabi-v7a-release.apk' = 'VaniVerify-Android-armv7.apk';
        'app-x86_64-release.apk' = 'VaniVerify-Android-x86_64.apk'
    }
    $hashes = @()
    foreach ($source in $outputs.Keys) {
        $input = Join-Path $apkDir $source
        & $signer verify --verbose $input
        if ($LASTEXITCODE -ne 0) { throw "APK signature validation failed: $source" }
        $destination = Join-Path $dist $outputs[$source]
        Copy-Item -LiteralPath $input -Destination $destination -Force
        $hashes += "$( (Get-FileHash -Algorithm SHA256 $destination).Hash.ToLower() )  $($outputs[$source])"
    }
    $bundle = Join-Path $bundleDir 'app-release.aab'
    & jarsigner -verify $bundle
    if ($LASTEXITCODE -ne 0) { throw 'Bundle signature verification failed' }
    $bundleDestination = Join-Path $dist 'VaniVerify-Android.aab'
    Copy-Item -LiteralPath $bundle -Destination $bundleDestination -Force
    $hashes += "$( (Get-FileHash -Algorithm SHA256 $bundleDestination).Hash.ToLower() )  VaniVerify-Android.aab"
    $hashes | Sort-Object | Set-Content -LiteralPath (Join-Path $dist 'SHA256SUMS.txt') -Encoding ascii
    Write-Output 'Signed release artifacts are ready in android-dist.'
} finally {
    if ($usingLocalKey) {
        foreach ($name in @('VANI_ANDROID_KEYSTORE','VANI_ANDROID_STORE_PASSWORD','VANI_ANDROID_KEY_PASSWORD','VANI_ANDROID_KEY_ALIAS')) {
            Remove-Item -Path "Env:$name" -ErrorAction SilentlyContinue
        }
        $credential = $null
        $secure = $null
    }
}
