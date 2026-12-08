!include nsDialogs.nsh

!ifndef BUILD_UNINSTALLER
  Var WorkRailDirectoryInitialized
!endif

# The assisted install-mode page recalculates $INSTDIR whenever a mode is selected.
!macro customInstallMode
  !ifndef BUILD_UNINSTALLER
    StrCpy $WorkRailDirectoryInitialized ""
  !endif
!macroend

!macro customInit
  ${If} ${Silent}
    Call WorkRailDefaultDirectory
  ${EndIf}
!macroend

# Inline commands work with the Windows default script-file policy without
# changing policy, requesting elevation, or bypassing language/application controls.
# Environment variables carry paths without interpreting them as PowerShell code.
!macro PlanrailStartup ACTION
  InitPluginsDir
  File /oname=$PLUGINSDIR\planrail-login-startup.ps1 "${PROJECT_DIR}\resources\windows\login-startup.ps1"
  System::Call 'kernel32::SetEnvironmentVariableW(w "PLANRAIL_STARTUP_TARGET", w "$INSTDIR\${APP_EXECUTABLE_FILENAME}") i.r0'
  ${If} $0 == 0
    SetErrorLevel 2
    Quit
  ${EndIf}
  System::Call 'kernel32::SetEnvironmentVariableW(w "PLANRAIL_STARTUP_ACTION", w "${ACTION}") i.r0'
  ${If} $0 == 0
    SetErrorLevel 2
    Quit
  ${EndIf}
  System::Call 'kernel32::SetEnvironmentVariableW(w "PLANRAIL_STARTUP_SCRIPT", w "$PLUGINSDIR\planrail-login-startup.ps1")'
  nsExec::ExecToStack /TIMEOUT=15000 `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -Command "& ([ScriptBlock]::Create([IO.File]::ReadAllText($$env:PLANRAIL_STARTUP_SCRIPT))) -InstallerState"`
  Pop $0
  Pop $1
  System::Call 'kernel32::SetEnvironmentVariableW(w "PLANRAIL_STARTUP_TARGET", p 0)'
  System::Call 'kernel32::SetEnvironmentVariableW(w "PLANRAIL_STARTUP_ACTION", p 0)'
  ${If} $0 != 0
    MessageBox MB_OK|MB_ICONEXCLAMATION "$(WorkRailStartupError)" /SD IDOK
    SetErrorLevel 2
    Quit
  ${EndIf}
!macroend

# The shared custom include can precede plugin directories and common.nsh.
# Emit functions only after builder has initialized both through customHeader.
!macro customHeader
LangString WorkRailStartupError ${LANG_ENGLISH} "Could not apply the Windows startup settings. Check your permissions and Windows policy."
LangString WorkRailStartupError ${LANG_KOREAN} "Windows 시작 설정을 적용하지 못했습니다. 권한과 Windows 정책을 확인해 주세요."
LangString WorkRailStartupError ${LANG_JAPANESE} "Windows のスタートアップ設定を適用できませんでした。アクセス許可と Windows のポリシーを確認してください。"
LangString WorkRailStartupError ${LANG_SIMPCHINESE} "无法应用 Windows 启动设置。请检查权限和 Windows 策略。"

LangString WorkRailExitError ${LANG_ENGLISH} "Could not confirm that WorkRail has closed. Quit WorkRail and run the installer again."
LangString WorkRailExitError ${LANG_KOREAN} "WorkRail 종료를 안전하게 확인하지 못했습니다. 앱을 종료한 뒤 설치 프로그램을 다시 실행해 주세요."
LangString WorkRailExitError ${LANG_JAPANESE} "WorkRail の終了を確認できませんでした。アプリを終了してからインストーラーをもう一度実行してください。"
LangString WorkRailExitError ${LANG_SIMPCHINESE} "无法确认 WorkRail 已退出。请退出应用后重新运行安装程序。"

!ifndef BUILD_UNINSTALLER
LangString WorkRailRepairDetail ${LANG_ENGLISH} "Start shortcut icon repair did not complete ($0)."
LangString WorkRailRepairDetail ${LANG_KOREAN} "시작 메뉴 바로가기 아이콘을 복구하지 못했습니다 ($0)."
LangString WorkRailRepairDetail ${LANG_JAPANESE} "スタートメニューのショートカットアイコンを修復できませんでした ($0)。"
LangString WorkRailRepairDetail ${LANG_SIMPCHINESE} "未能修复开始菜单快捷方式图标 ($0)。"

LangString WorkRailStartupTitle ${LANG_ENGLISH} "Windows startup settings"
LangString WorkRailStartupTitle ${LANG_KOREAN} "Windows 시작 설정"
LangString WorkRailStartupTitle ${LANG_JAPANESE} "Windows のスタートアップ設定"
LangString WorkRailStartupTitle ${LANG_SIMPCHINESE} "Windows 启动设置"

LangString WorkRailStartupDetail ${LANG_ENGLISH} "Choose whether WorkRail opens at sign-in. You can launch it after installation separately."
LangString WorkRailStartupDetail ${LANG_KOREAN} "로그인 시 실행과 설치 후 즉시 실행은 별도 선택입니다."
LangString WorkRailStartupDetail ${LANG_JAPANESE} "ログイン時に起動するかを選びます。インストール直後の起動は別に選択できます。"
LangString WorkRailStartupDetail ${LANG_SIMPCHINESE} "选择是否在登录时启动 WorkRail。安装后立即启动可单独选择。"

LangString WorkRailStartupCheckbox ${LANG_ENGLISH} "Open WorkRail when I sign in to Windows"
LangString WorkRailStartupCheckbox ${LANG_KOREAN} "Windows 로그인 시 WorkRail 자동 실행"
LangString WorkRailStartupCheckbox ${LANG_JAPANESE} "Windows へのログイン時に WorkRail を起動する"
LangString WorkRailStartupCheckbox ${LANG_SIMPCHINESE} "登录 Windows 时自动启动 WorkRail"

LangString WorkRailStartupDisabled ${LANG_ENGLISH} "Windows disabled startup. To turn it on after installation, use the WorkRail tray menu."
LangString WorkRailStartupDisabled ${LANG_KOREAN} "Windows에서 사용 중지했습니다. 설치 후 트레이에서 자동 실행을 켤 수 있습니다."
LangString WorkRailStartupDisabled ${LANG_JAPANESE} "Windows で無効になっています。インストール後、トレイのメニューから自動起動を有効にできます。"
LangString WorkRailStartupDisabled ${LANG_SIMPCHINESE} "Windows 已禁用自动启动。安装后可通过 WorkRail 的托盘菜单启用。"

!endif

!ifndef BUILD_UNINSTALLER
Var PlanrailStartupCheckbox
Var PlanrailStartupInitial
Var PlanrailStartupChecked
Var PlanrailStartupChoice

Function WorkRailDefaultDirectory
  # Going Back from startup options must retain the user's directory edit.
  ${If} $WorkRailDirectoryInitialized == "1"
    Return
  ${EndIf}
  StrCpy $WorkRailDirectoryInitialized "1"
  ${If} $installMode == "CurrentUser"
  ${AndIf} $perUserInstallationFolder == ""
    Push $0
    !insertmacro GetDParameter $0
    ${If} $0 == ""
      # Builder resolved UserProgramFiles (including redirection) and its fallback.
      ${GetParent} "$INSTDIR" $0
      StrCpy $INSTDIR "$0\Workrail"
    ${EndIf}
    Pop $0
  ${EndIf}
FunctionEnd

# Update only the icon on the builder's retained Start link. A missing or
# customized link, or a shell error, must never block product installation.
Function WorkRailRepairStartIcon
  IfFileExists "$newStartMenuLink" 0 done
  IfFileExists "$INSTDIR\resources\$%ST_SHELL_ICON_NAME%" 0 done
  InitPluginsDir
  File /oname=$PLUGINSDIR\workrail-repair-start-icon.exe "$%ST_START_ICON_HELPER%"
  Push $0
  ClearErrors
  ExecWait '"$PLUGINSDIR\workrail-repair-start-icon.exe" "$newStartMenuLink" "$appExe" "$INSTDIR\resources\$%ST_SHELL_ICON_NAME%" "${APP_ID}"' $0
  IfErrors repairFailed
  StrCmp $0 0 repairDone
repairFailed:
  DetailPrint "$(WorkRailRepairDetail)"
repairDone:
  Pop $0
  ClearErrors
done:
FunctionEnd

Function PlanrailStartupPage
  ${If} ${isUpdated}
    Abort
  ${EndIf}
  !insertmacro PlanrailStartup Read
  StrCpy $PlanrailStartupInitial $1
  ${If} $1 != "on"
  ${AndIf} $1 != "off"
  ${AndIf} $1 != "unset"
  ${AndIf} $1 != "disabled"
    SetErrorLevel 2
    Quit
  ${EndIf}
  !insertmacro MUI_HEADER_TEXT "$(WorkRailStartupTitle)" "$(WorkRailStartupDetail)"
  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}
  ${NSD_CreateCheckbox} 0 12u 100% 24u "$(WorkRailStartupCheckbox)"
  Pop $PlanrailStartupCheckbox
  StrCpy $PlanrailStartupChecked ${BST_UNCHECKED}
  ${If} $PlanrailStartupInitial == "on"
  ${OrIf} $PlanrailStartupInitial == "unset"
    StrCpy $PlanrailStartupChecked ${BST_CHECKED}
  ${EndIf}
  ${NSD_SetState} $PlanrailStartupCheckbox $PlanrailStartupChecked
  ${If} $PlanrailStartupInitial == "disabled"
    EnableWindow $PlanrailStartupCheckbox 0
    ${NSD_CreateLabel} 0 44u 100% 30u "$(WorkRailStartupDisabled)"
    Pop $0
  ${EndIf}
  nsDialogs::Show
FunctionEnd

Function PlanrailStartupLeave
  ${NSD_GetState} $PlanrailStartupCheckbox $0
  StrCpy $PlanrailStartupChoice "Preserve"
  ${If} $PlanrailStartupInitial == "disabled"
    StrCpy $PlanrailStartupChoice "Preserve"
  ${ElseIf} $0 == ${BST_CHECKED}
    ${If} $PlanrailStartupInitial != "on"
      StrCpy $PlanrailStartupChoice "On"
    ${EndIf}
  ${ElseIf} $PlanrailStartupInitial != "disabled"
    StrCpy $PlanrailStartupChoice "Off"
  ${EndIf}
FunctionEnd
!endif
!macroend

# Keep the standard directory page: builder's sanitizer changes custom paths.
!macro customPageAfterChangeDir
  !define MUI_PAGE_CUSTOMFUNCTION_PRE WorkRailDefaultDirectory
  !insertmacro MUI_PAGE_DIRECTORY
  Page custom PlanrailStartupPage PlanrailStartupLeave
!macroend

!macro customInstall
  Call WorkRailRepairStartIcon
  # Silent/updated preserve state, including an unset 0.8.0 installation.
  ${If} ${Silent}
    !insertmacro PlanrailStartup Preserve
  ${ElseIf} ${isUpdated}
    !insertmacro PlanrailStartup Preserve
  ${ElseIf} $PlanrailStartupChoice == "On"
    !insertmacro PlanrailStartup On
  ${ElseIf} $PlanrailStartupChoice == "Off"
    !insertmacro PlanrailStartup Off
  ${Else}
    !insertmacro PlanrailStartup Preserve
  ${EndIf}
!macroend

!macro customUnInstall
  ${IfNot} ${isUpdated}
    !insertmacro PlanrailStartup Remove
  ${EndIf}
!macroend

!macro customCheckAppRunning
  # A pwsh parent exports incompatible modules to Windows PowerShell. Clear only
  # module discovery for this installer and its legacy-uninstaller children.
  ReadEnvStr $0 "PSModulePath"
  ClearErrors
  ${If} $0 != ""
    System::Call 'kernel32::SetEnvironmentVariableW(w "PSModulePath", p 0) i.r0'
    ${If} $0 == 0
      SetErrorLevel 2
      Quit
    ${EndIf}
  ${EndIf}
  InitPluginsDir
  File /oname=$PLUGINSDIR\planrail-install-gate.ps1 "${PROJECT_DIR}\resources\windows\install-gate.ps1"
  System::Call 'kernel32::SetEnvironmentVariableW(w "PLANRAIL_INSTALL_TARGET", w "$INSTDIR\${APP_EXECUTABLE_FILENAME}") i.r0'
  ${If} $0 == 0
    SetErrorLevel 2
    Quit
  ${EndIf}
  # Standalone uninstall and update uninstalls only wait. They never request exit.
  System::Call 'kernel32::SetEnvironmentVariableW(w "PLANRAIL_INSTALL_MANUAL", w "0") i.r0'
  !ifndef BUILD_UNINSTALLER
    ${IfNot} ${Silent}
    ${AndIfNot} ${isUpdated}
      System::Call 'kernel32::SetEnvironmentVariableW(w "PLANRAIL_INSTALL_MANUAL", w "1") i.r0'
    ${EndIf}
  !endif
  ${If} $0 == 0
    SetErrorLevel 2
    Quit
  ${EndIf}
  System::Call 'kernel32::SetEnvironmentVariableW(w "PLANRAIL_INSTALL_SCRIPT", w "$PLUGINSDIR\planrail-install-gate.ps1")'
  nsExec::ExecToStack /TIMEOUT=55000 `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -Command "& ([ScriptBlock]::Create([IO.File]::ReadAllText($$env:PLANRAIL_INSTALL_SCRIPT)))"`
  Pop $0
  Pop $1
  System::Call 'kernel32::SetEnvironmentVariableW(w "PLANRAIL_INSTALL_TARGET", p 0)'
  System::Call 'kernel32::SetEnvironmentVariableW(w "PLANRAIL_INSTALL_MANUAL", p 0)'
  ${If} $0 != 0
    MessageBox MB_OK|MB_ICONEXCLAMATION "$(WorkRailExitError)$\r$\n$0: $1" /SD IDOK
    SetErrorLevel 2
    Quit
  ${EndIf}
!macroend
