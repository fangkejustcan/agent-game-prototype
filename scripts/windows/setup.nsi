Unicode true
!include "MUI2.nsh"
!include "x64.nsh"
!include "LogicLib.nsh"
!define UNINSTALL "Software\Microsoft\Windows\CurrentVersion\Uninstall\DevCast"
!define WEBVIEW "Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
Name "DevCast"
OutFile "${OUTPUT}"
InstallDir "$LOCALAPPDATA\Programs\DevCast"
InstallDirRegKey HKCU "${UNINSTALL}" "InstallLocation"
RequestExecutionLevel user
; Extract directly to the selected drive, even when the system temp drive is nearly full.
SetCompressor zlib
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "DevCast"
VIAddVersionKey "FileDescription" "DevCast 游戏开发工作台"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "DevCast contributors"
!define MUI_ICON "${WORK}\DevCast.ico"
!define MUI_UNICON "${WORK}\DevCast.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "安装 DevCast"
!define MUI_WELCOMEPAGE_TEXT "本地游戏开发、实时解说与试玩反馈。$\r$\n$\r$\n将为当前用户安装独立桌面工作台、Codex CLI、Git、Node.js 和离线语音转录组件。不改变系统 PATH。缺少 WebView2 时需联网安装微软运行时。$\r$\n$\r$\n安装后可新建或打开项目，在工作台中登录 ChatGPT 或填写 API Key。默认后台下载更新，退出工作台时安装，托盘菜单中可关闭。"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\DevCast.exe"
!define MUI_FINISHPAGE_RUN_TEXT "打开 DevCast"
!define MUI_FINISHPAGE_TEXT "双击桌面快捷方式打开独立窗口。关闭窗口会退出工作台并安装已就绪的更新。如需后台运行，可右键点击系统托盘中的 DevCast 图标，选择「隐藏到托盘」。"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"

!macro Guard
  System::Call 'kernel32::OpenMutexW(i 0x100000, i 0, w "Local\DevCastStudio") p.r0'
  ${If} $0 != 0
    System::Call 'kernel32::CloseHandle(p r0)'
    MessageBox MB_ICONEXCLAMATION|MB_OK "请先从系统托盘退出 DevCast，然后重试。" /SD IDOK
    Abort
  ${EndIf}
!macroend
Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_OK "需要 64 位 Windows。" /SD IDOK
    Abort
  ${EndIf}
  !insertmacro Guard
FunctionEnd
Function un.onInit
  !insertmacro Guard
FunctionEnd

Section "DevCast"
  System::Call 'kernel32::CreateMutexW(p 0, i 0, w "Local\DevCastInstalling") p.r0 ?e'
  Pop $1
  StrCmp $0 0 abortInstall
  StrCmp $1 183 abortInstall
  !insertmacro Guard
  IfFileExists "$INSTDIR\DevCast.exe" install
  IfFileExists "$INSTDIR\*.*" 0 install
  MessageBox MB_ICONEXCLAMATION|MB_OK "请选择空的安装文件夹。" /SD IDOK
  Abort
  install:
  ; The 32-bit installer reads EdgeUpdate's 32-bit registry view.
  ; Check both machine-wide and per-user Evergreen before touching the old app.
  ReadRegStr $2 HKLM "${WEBVIEW}" "pv"
  StrCmp $2 "0.0.0.0" +2
  StrCmp $2 "" 0 runtimeReady
  ReadRegStr $2 HKCU "${WEBVIEW}" "pv"
  StrCmp $2 "0.0.0.0" +2
  StrCmp $2 "" 0 runtimeReady
  InitPluginsDir
  SetOutPath "$PLUGINSDIR"
  File "${WORK}\MicrosoftEdgeWebview2Setup.exe"
  DetailPrint "正在安装 Microsoft Edge WebView2 运行时…"
  ClearErrors
  ExecWait '"$PLUGINSDIR\MicrosoftEdgeWebview2Setup.exe" /silent /install' $2
  IfErrors runtimeFailed
  StrCmp $2 0 runtimeReady
  runtimeFailed:
  MessageBox MB_ICONEXCLAMATION|MB_OK "未能安装 Microsoft Edge WebView2。请检查网络，或从微软网站安装 WebView2 运行时后重试。" /SD IDOK
  Goto abortInstall
  runtimeReady:
  ; Extract before replacing any installed file. Keep the old tree available
  ; to roll back a locked launcher or directory rename.
  ClearErrors
  SetOutPath "$INSTDIR"
  GetTempFileName $R0 "$INSTDIR"
  IfErrors abortInstall
  Delete "$R0"
  SetOutPath "$R0\new"
  File "${WORK}\DevCast.exe"
  SetOutPath "$R0\new\app"
  File /r "${WORK}\app\*.*"
  SetOutPath "$INSTDIR"
  CreateDirectory "$R0\old"
  IfErrors abortInstall
  !insertmacro Guard
  ClearErrors
  IfFileExists "$INSTDIR\DevCast.exe" 0 activate
  Rename "$INSTDIR\DevCast.exe" "$R0\old\DevCast.exe"
  IfErrors abortInstall
  Rename "$INSTDIR\app" "$R0\old\app"
  IfErrors restoreLauncher
  activate:
  Rename "$R0\new\app" "$INSTDIR\app"
  IfErrors restoreApp
  Rename "$R0\new\DevCast.exe" "$INSTDIR\DevCast.exe"
  IfErrors rollback
  RMDir "$R0\new"
  IfFileExists "$R0\old\DevCast.exe" 0 cleaned
  ; Vite changes the entry hashes in each release. Limit cleanup to the
  ; previous installation's generated assets and leave unknown files intact.
  Delete "$R0\old\app\dist\assets\index-????????.js"
  Delete "$R0\old\app\dist\assets\index-????????.css"
  !define TREE "$R0\old"
  !include "${WORK}\uninstall.nsh"
  !undef TREE
  Delete "$R0\old\DevCast.exe"
  cleaned:
  RMDir "$R0\old"
  RMDir "$R0"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortCut "$SMPROGRAMS\DevCast.lnk" "$INSTDIR\DevCast.exe"
  CreateShortCut "$DESKTOP\DevCast.lnk" "$INSTDIR\DevCast.exe"
  WriteRegStr HKCU "${UNINSTALL}" "DisplayName" "DevCast"
  WriteRegStr HKCU "${UNINSTALL}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINSTALL}" "DisplayIcon" "$INSTDIR\DevCast.exe"
  WriteRegStr HKCU "${UNINSTALL}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALL}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${UNINSTALL}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTALL}" "NoRepair" 1
  Goto done
  rollback:
  Rename "$INSTDIR\app" "$R0\new\app"
  restoreApp:
  Rename "$R0\old\app" "$INSTDIR\app"
  restoreLauncher:
  Rename "$R0\old\DevCast.exe" "$INSTDIR\DevCast.exe"
  abortInstall:
  SetErrorLevel 2
  Abort
  done:
SectionEnd

Section "Uninstall"
  Delete "$DESKTOP\DevCast.lnk"
  Delete "$SMPROGRAMS\DevCast.lnk"
  DeleteRegKey HKCU "${UNINSTALL}"
  !define TREE "$INSTDIR"
  !include "${WORK}\uninstall.nsh"
  Delete "$INSTDIR\DevCast.exe"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
