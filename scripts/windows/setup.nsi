Unicode true
!include "MUI2.nsh"
!include "x64.nsh"
!include "LogicLib.nsh"
!define UNINSTALL "Software\Microsoft\Windows\CurrentVersion\Uninstall\DevCast"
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
!define MUI_WELCOMEPAGE_TEXT "本地游戏开发、实时解说与试玩反馈。$\r$\n$\r$\n将为当前用户安装工作台、Codex CLI、Git、Node.js 和离线语音转录组件。无需管理员权限，不改变系统 PATH。$\r$\n$\r$\n安装后可直接试玩，或在工作台中登录 ChatGPT、填写 API Key。"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\DevCast.exe"
!define MUI_FINISHPAGE_RUN_TEXT "打开 DevCast"
!define MUI_FINISHPAGE_TEXT "双击桌面快捷方式打开工作台。关闭浏览器后工作台会继续运行。要彻底退出，请右键点击系统托盘中的 DevCast 图标，选择退出。"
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
  !insertmacro Guard
  IfFileExists "$INSTDIR\DevCast.exe" install
  IfFileExists "$INSTDIR\*.*" 0 install
  MessageBox MB_ICONEXCLAMATION|MB_OK "请选择空的安装文件夹。" /SD IDOK
  Abort
  install:
  SetOutPath "$INSTDIR"
  File "${WORK}\DevCast.exe"
  SetOutPath "$INSTDIR\app"
  File /r "${WORK}\app\*.*"
  SetOutPath "$INSTDIR"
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
SectionEnd

Section "Uninstall"
  Delete "$DESKTOP\DevCast.lnk"
  Delete "$SMPROGRAMS\DevCast.lnk"
  DeleteRegKey HKCU "${UNINSTALL}"
  !include "${WORK}\uninstall.nsh"
  Delete "$INSTDIR\DevCast.exe"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
