# Dot-source this file: sets the toolchain paths for Cinevyx builds.
$env:CINEVYX_TOOLS = "C:\Users\impra\cinevyx-tools"
$env:JAVA_HOME = "$env:CINEVYX_TOOLS\jdk21"
$env:ANDROID_HOME = "$env:CINEVYX_TOOLS\android-sdk"
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
$env:Path = "$env:JAVA_HOME\bin;$env:CINEVYX_TOOLS\ffmpeg\bin;$env:ANDROID_HOME\platform-tools;$env:Path"
