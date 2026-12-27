# Run this in an elevated PowerShell (Run as Administrator) once, so your phone
# can reach the CareCall backend (4000) and the APK download server (8088) over Wi-Fi.
New-NetFirewallRule -DisplayName "CareCall API 4000" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 4000 -Profile Any
New-NetFirewallRule -DisplayName "CareCall APK download 8088" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 8088 -Profile Any
Write-Output "Firewall rules added for ports 4000 and 8088."
