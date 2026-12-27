# Run this once (as your normal user, no admin needed) to make `flutter`, `dart`
# and `adb` available in every new terminal, and to apply the fix for the
# Windows 11 "Unable to establish loopback connection" Gradle bug.
[Environment]::SetEnvironmentVariable("JAVA_HOME", "C:\flutter-setup\jdk-extracted\jdk-17.0.21.1+2", "User")
[Environment]::SetEnvironmentVariable("ANDROID_HOME", "C:\Android\sdk", "User")
[Environment]::SetEnvironmentVariable("JAVA_TOOL_OPTIONS", "-Djdk.net.unixdomain.tmpdir=C:\jtmp", "User")

$userPath = [Environment]::GetEnvironmentVariable("PATH", "User")
$additions = @("C:\flutter\bin", "C:\Android\sdk\platform-tools", "C:\Android\sdk\cmdline-tools\latest\bin")
foreach ($p in $additions) {
    if ($userPath -notlike "*$p*") { $userPath = "$userPath;$p" }
}
[Environment]::SetEnvironmentVariable("PATH", $userPath, "User")

Write-Output "Done. Close and reopen your terminal, then run 'flutter doctor' to verify."
