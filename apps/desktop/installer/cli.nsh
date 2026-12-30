; This include is generated next to the bundled helper. Capture its build-time directory
; here, before macro expansion inside electron-builder's installer/uninstaller templates.
!define LITZIO_EXPLORER_SOURCE "${__FILEDIR__}\explorer-files.ps1"
!define LITZIO_LIFECYCLE_SOURCE "${__FILEDIR__}\prepare-installation.cjs"

; File Explorer's menu on a folder and on the empty area inside one, for the current user.
; The app ID separates rebranded builds.
!define LITZIO_FOLDER_MENU "Software\Classes\Directory\shell\@APP_ID@"
!define LITZIO_FOLDER_BACKGROUND_MENU "Software\Classes\Directory\Background\shell\@APP_ID@"

; ASCII-only NSIS diagnostics share the helper's UTF-8 log. Never fail on logging.
!macro litzioLog MESSAGE
  CreateDirectory "$APPDATA\@DATA_FOLDER@\logs"
  ClearErrors
  FileOpen $7 "$APPDATA\@DATA_FOLDER@\logs\desktop.log" a
  ${ifNot} ${Errors}
    FileSeek $7 0 END
    FileWrite $7 "installer: ${MESSAGE}$\r$\n"
    FileClose $7
  ${endif}
  ClearErrors
!macroend

!ifndef BUILD_UNINSTALLER
  Var litzioPreviousDir
  Var litzioRestoreDir
  Var litzioTimings
  Var litzioMark

  ; Add the time since the previous mark. Tick differences stay correct across the 32-bit wrap.
  !macro litzioTiming NAME
    System::Call 'kernel32::GetTickCount() i.r0'
    IntOp $1 $0 - $litzioMark
    StrCpy $litzioTimings "$litzioTimings${NAME}: $1 ms$\r$\n"
    StrCpy $litzioMark $0
  !macroend

  !macro customInit
    ; From process creation, so the installer's own integrity check is included (100ns units).
    System::Call 'kernel32::GetCurrentProcess() p.r0'
    System::Call 'kernel32::GetProcessTimes(p r0, *l.r1, *l.r2, *l.r3, *l.r4)'
    System::Call 'kernel32::GetSystemTimeAsFileTime(*l.r2)'
    System::Int64Op $2 - $1
    Pop $1
    System::Int64Op $1 / 10000
    Pop $1
    StrCpy $2 "new install"
    ${if} ${FileExists} "$INSTDIR\@EXECUTABLE@.exe"
      StrCpy $2 "update"
    ${endif}
    StrCpy $litzioTimings "version: ${VERSION}$\r$\nmode: $2$\r$\nstart installer: $1 ms$\r$\n"
    System::Call 'kernel32::GetTickCount() i.r0'
    StrCpy $litzioMark $0
  !macroend

  !macro litzioDirectoryFailure
    !insertmacro litzioLog "Could not set or restore LITZIO_DAEMON_DIR."
    MessageBox MB_OK|MB_ICONEXCLAMATION "Cannot set or restore the daemon directory. Restart the PC and try again." /SD IDOK
    SetErrorLevel 1
    Quit
  !macroend

  ; The registered uninstaller embeds its own older record checks. Only isolate those
  ; checks after our helper has confirmed exit and reported records it could not remove.
  !macro litzioIsolateRecords
    System::Call 'kernel32::GetEnvironmentVariable(t "LITZIO_DAEMON_DIR", t .r2, i ${NSIS_MAX_STRLEN}) i.r0 ?e'
    Pop $3
    ${if} $0 >= ${NSIS_MAX_STRLEN}
      !insertmacro litzioDirectoryFailure
    ${endif}
    StrCpy $litzioPreviousDir $2
    StrCpy $litzioRestoreDir "restore"
    ${if} $0 == 0
      StrCpy $litzioPreviousDir ""
      ${if} $3 == 203 ; ERROR_ENVVAR_NOT_FOUND
        StrCpy $litzioRestoreDir "unset"
      ${elseIf} $3 != 0
        !insertmacro litzioDirectoryFailure
      ${endif}
    ${endif}
    System::Call 'kernel32::CreateDirectory(t "$PLUGINSDIR\empty-daemon", p 0) i.r0'
    ${if} $0 == 0
      !insertmacro litzioDirectoryFailure
    ${endif}
    System::Call 'kernel32::SetEnvironmentVariable(t "LITZIO_DAEMON_DIR", t "$PLUGINSDIR\empty-daemon") i.r0'
    ${if} $0 == 0
      !insertmacro litzioDirectoryFailure
    ${endif}
  !macroend

  !macro customFiles_x64
    ; After uninstallOldVersion, before customInstall and doStartApp.
    ${if} $litzioRestoreDir != ""
      ${if} $litzioRestoreDir == "unset"
        System::Call 'kernel32::SetEnvironmentVariable(t "LITZIO_DAEMON_DIR", p 0) i.r0'
      ${else}
        System::Call 'kernel32::SetEnvironmentVariable(t "LITZIO_DAEMON_DIR", t "$litzioPreviousDir") i.r0'
      ${endif}
      ${if} $0 == 0
        !insertmacro litzioDirectoryFailure
      ${endif}
      System::Call 'kernel32::GetEnvironmentVariable(t "LITZIO_DAEMON_DIR", t .r2, i ${NSIS_MAX_STRLEN}) i.r0 ?e'
      Pop $3
      ${if} $litzioRestoreDir == "unset"
        ${if} $0 != 0
        ${orIf} $3 != 203
          !insertmacro litzioDirectoryFailure
        ${endif}
      ${else}
        ${if} $2 S!= $litzioPreviousDir
          !insertmacro litzioDirectoryFailure
        ${endif}
      ${endif}
      !insertmacro litzioLog "Verified LITZIO_DAEMON_DIR ($litzioRestoreDir) after previous removal."
    ${endif}
    !insertmacro litzioTiming "remove previous version and place files"
  !macroend

  !macro litzioFolderMenu KEY
    WriteRegStr HKCU "${KEY}" "" "$0"
    WriteRegStr HKCU "${KEY}" "Icon" "$INSTDIR\@EXECUTABLE@.exe"
    ; "\." keeps the closing quote intact when %V is a drive root (C:\). REG_SZ leaves % in names alone.
    WriteRegStr HKCU "${KEY}\command" "" '"$INSTDIR\@EXECUTABLE@.exe" "--open-folder=%V\."'
  !macroend

  !macro customInstall
    ; Every installation and update registers, so a version without the menu gains it.
    ; Registration is optional: a failure never fails the installation.
    ${if} $LANGUAGE == ${LANG_KOREAN}
      StrCpy $0 "@MENU_KO@로 열기"
    ${else}
      StrCpy $0 "Open with @MENU_EN@"
    ${endif}
    !insertmacro litzioFolderMenu "${LITZIO_FOLDER_MENU}"
    !insertmacro litzioFolderMenu "${LITZIO_FOLDER_BACKGROUND_MENU}"
    ClearErrors
    !insertmacro litzioTiming "register and finish"
    ; Only the last installation. Diagnostics never fail it.
    CreateDirectory "$APPDATA\@DATA_FOLDER@\logs"
    ClearErrors
    FileOpen $0 "$APPDATA\@DATA_FOLDER@\logs\install-timing.txt" w
    ${ifNot} ${Errors}
      FileWrite $0 $litzioTimings
      FileClose $0
    ${endif}
    ClearErrors
  !macroend
!endif

; Windows refuses write access to the image of a running process. Leaves "free" in $1 when the
; executable opens and no daemon record needs the helper's cleanup; writes nothing.
!macro litzioQuickCheck
  StrCpy $1 0
  ${Do}
    ; GENERIC_READ|GENERIC_WRITE, all sharing, OPEN_EXISTING.
    System::Call 'kernel32::CreateFile(t "$INSTDIR\@EXECUTABLE@.exe", i 0xC0000000, i 7, p 0, i 3, i 0, p 0) p.r0'
    ${if} $0 != -1
      System::Call 'kernel32::CloseHandle(p r0)'
      ; App startup keeps discovery when it cannot confirm the owner has exited.
      ReadEnvStr $2 LITZIO_DAEMON_DIR
      ${if} $2 == ""
        StrCpy $2 "$PROFILE\@SHARED_FOLDER@\daemon"
      ${endif}
      ${ifNot} ${FileExists} "$2\stable\instance.json"
      ${andIfNot} ${FileExists} "$2\beta\instance.json"
      ${andIfNot} ${FileExists} "$2\development\instance.json"
        StrCpy $1 "free"
      ${endif}
      ${ExitDo}
    ${endif}
    ; The app may still be exiting: wait at most 3 seconds.
    IntOp $1 $1 + 1
    Sleep 100
  ${LoopUntil} $1 >= 30
  ClearErrors
!macroend

; Replace electron-builder's image-name kill path for BOTH setup and removal.
!macro litzioCheckRunning
  StrCpy $1 "free"
  ${if} ${FileExists} "$INSTDIR\@EXECUTABLE@.exe"
    !insertmacro litzioQuickCheck
  ${endif}
  ${if} $1 != "free"
    ; Always run our own payload: public beta.6 has no installed lifecycle helper.
    ; The installed exe supplies RunAsNode and remains the process identity target.
    InitPluginsDir
    File "/oname=$PLUGINSDIR\prepare-installation.cjs" "${LITZIO_LIFECYCLE_SOURCE}"
    GetTempFileName $6
    System::Call 'Kernel32::SetEnvironmentVariable(t "ELECTRON_RUN_AS_NODE", t "1") i.r0'
    nsExec::ExecToStack '"$INSTDIR\@EXECUTABLE@.exe" "$PLUGINSDIR\prepare-installation.cjs" --prepare-installation "$6"'
    Pop $0
    Pop $1
    System::Call 'Kernel32::SetEnvironmentVariable(t "ELECTRON_RUN_AS_NODE", p 0) i.r2'
    StrCpy $1 ""
    ClearErrors
    FileOpen $7 "$6" r
    ${ifNot} ${Errors}
      FileReadUTF16LE $7 $1
      FileClose $7
    ${endif}
    Delete "$6"
    ${if} $0 != 0
      ${if} $1 == ""
        StrCpy $1 "The installation check failed (exit $0). Restart the PC and try again."
        !insertmacro litzioLog "$1"
      ${endif}
      DetailPrint "@PRODUCT@ installation check failed: $0 $1"
      !ifdef BUILD_UNINSTALLER
        ; electron-builder sets Silent even for interactive one-click uninstall; inspect /S itself.
        ${GetParameters} $4
        ClearErrors
        ${GetOptions} $4 "/S" $5
        ${if} ${Errors}
          SetSilent normal
        ${endif}
      !endif
      MessageBox MB_OK|MB_ICONEXCLAMATION "@PRODUCT@ installation cannot continue.$\r$\n$1" /SD IDOK
      SetErrorLevel 1
      Quit
    ${endif}
    !ifndef BUILD_UNINSTALLER
      ${if} $1 == "records-retained"
        !insertmacro litzioIsolateRecords
      ${endif}
    !endif
    ClearErrors
  ${endif}
!macroend

!macro customCheckAppRunning
  ; The uninstaller expands this in un.onInit, before the registered location replaces $INSTDIR.
  ; customUnInstall checks the final path instead.
  !ifndef BUILD_UNINSTALLER
    !insertmacro litzioTiming "prepare"
    !insertmacro litzioCheckRunning
    !insertmacro litzioTiming "check running app"
    ; The installing window is already open and stays. From here the previous version gets removed,
    ; so later prompts take their /SD default: cancelling a failed file copy would leave no app.
    ${if} ${isUpdated}
      SetSilent silent
    ${endif}
  !endif
!macroend

!macro customUnInstall
  Var /GLOBAL litzioRemovalLog
  ; The only running-app check of a removal: every mode passes here right before deletion.
  !insertmacro litzioCheckRunning
  ; Updates replace the application tree, but preserve the external opt-in integration.
  ${ifNot} ${isUpdated}
    StrCpy $litzioRemovalLog ""
    GetTempFileName $6
    System::Call 'Kernel32::SetEnvironmentVariable(t "ELECTRON_RUN_AS_NODE", t "1") i.r0'
    ${if} ${FileExists} "$INSTDIR\resources\uninstall-cli.cjs"
      nsExec::ExecToStack '"$INSTDIR\@EXECUTABLE@.exe" "$INSTDIR\resources\uninstall-cli.cjs" --uninstall "$6"'
      Pop $0
      Pop $1
      ; A GUI RunAsNode process may not expose stderr to nsExec; use the helper's own report.
      ClearErrors
      FileOpen $7 "$6" r
      ${ifNot} ${Errors}
        FileReadUTF16LE $7 $1
        FileClose $7
      ${endif}
      ${if} $1 == ""
        StrCpy $1 "Cleanup helper did not report details: $INSTDIR\resources\uninstall-cli.cjs"
      ${endif}
    ${else}
      StrCpy $0 "missing helper"
      StrCpy $1 "Cleanup helper is missing: $INSTDIR\resources\uninstall-cli.cjs"
    ${endif}
    Delete "$6"
    System::Call 'Kernel32::SetEnvironmentVariable(t "ELECTRON_RUN_AS_NODE", p 0) i.r2'
    ClearErrors
    ${if} $0 != 0
      ; Optional cleanup must not block application removal. Never delete untrusted files here.
      StrCpy $3 "@PRODUCT@ CLI cleanup incomplete. App removal will continue.$\r$\nRemaining files or PATH entry may be at: $LOCALAPPDATA\@CLI_FOLDER@\bin$\r$\nOpen Windows Environment Variables > User Path and remove only that bin entry. Inspect the bin files; preserve files whose ownership is uncertain.$\r$\nHelper result: $0$\r$\n$1"
      CreateDirectory "$LOCALAPPDATA\@CLI_FOLDER@\uninstall-logs"
      ClearErrors
      GetTempFileName $2 "$LOCALAPPDATA\@CLI_FOLDER@\uninstall-logs"
      ${if} ${Errors}
        GetTempFileName $2 "$TEMP"
      ${endif}
      ClearErrors
      FileOpen $4 "$2" w
      ${ifNot} ${Errors}
        FileWriteUTF16LE $4 "$3$\r$\n"
        FileClose $4
        StrCpy $litzioRemovalLog $2
        StrCpy $3 "$3$\r$\nDiagnostic: $2"
      ${else}
        StrCpy $3 "$3$\r$\nThe diagnostic file could not be written."
      ${endif}
      DetailPrint "$3"
      ; electron-builder sets Silent even for interactive one-click uninstall; inspect /S itself.
      ${GetParameters} $4
      ClearErrors
      ${GetOptions} $4 "/S" $5
      ${if} ${Errors}
        SetSilent normal
        MessageBox MB_OK|MB_ICONEXCLAMATION "$3"
        SetSilent silent
      ${endif}
      ClearErrors
    ${endif}
    ; Run as Electron (not RunAsNode) for the current user's login item.
    ${if} ${FileExists} "$INSTDIR\@EXECUTABLE@.exe"
      nsExec::ExecToStack '"$INSTDIR\@EXECUTABLE@.exe" --remove-login-item'
      Pop $0
      Pop $1
      ${if} $0 != 0
        DetailPrint "@PRODUCT@ Windows startup cleanup failed: $0"
      ${endif}
    ${endif}
    ; electron-builder's RMDir ignores deletion errors. Remove the app image explicitly
    ; before its tree/registration removal, with at most 15 waits of 200ms (3 seconds).
    ; No /REBOOTOK: a remaining image is a failed removal, never a successful one.
    StrCpy $9 0
    ${Do}
      System::Call 'kernel32::DeleteFile(t "$INSTDIR\@EXECUTABLE@.exe") i.r0 ?e'
      Pop $1
      StrCpy $7 "Win32 error $1"
      ${if} $0 != 0
        StrCpy $1 0
        ${if} ${FileExists} "$INSTDIR\@EXECUTABLE@.exe"
          ; DeleteFile can succeed while a delete-sharing handle still keeps it present.
          StrCpy $1 32
          StrCpy $7 "DeleteFile succeeded but image is still present (deletion pending)"
        ${endif}
      ${endif}
      ${if} $1 == 2
      ${orIf} $1 == 3
        ; Already absent is the same successful outcome.
        StrCpy $1 0
      ${endif}
      ${if} $1 == 0
        ${if} $9 > 0
          FileOpen $8 "$litzioRemovalLog" a
          FileSeek $8 0 END
          FileWriteUTF16LE $8 "App executable deletion succeeded after $9 retries.$\r$\n"
          FileClose $8
          DetailPrint "App executable deletion succeeded after $9 retries."
        ${endif}
        ${ExitDo}
      ${endif}
      ${if} $litzioRemovalLog == ""
        CreateDirectory "$LOCALAPPDATA\@CLI_FOLDER@\uninstall-logs"
        ClearErrors
        GetTempFileName $litzioRemovalLog "$LOCALAPPDATA\@CLI_FOLDER@\uninstall-logs"
        ${if} ${Errors}
          GetTempFileName $litzioRemovalLog "$TEMP"
        ${endif}
      ${endif}
      IntOp $9 $9 + 1
      StrCpy $3 "App executable deletion attempt $9 failed: $7; $INSTDIR\@EXECUTABLE@.exe"
      DetailPrint "$3"
      ClearErrors
      FileOpen $8 "$litzioRemovalLog" a
      ${ifNot} ${Errors}
        FileSeek $8 0 END
        FileWriteUTF16LE $8 "$3$\r$\n"
        FileClose $8
      ${endif}
      ${if} $9 > 15
        StrCpy $3 "@PRODUCT@ removal failed: the app executable could not be deleted.$\r$\n$INSTDIR\@EXECUTABLE@.exe$\r$\n$7. Close applications using it and try removal again.$\r$\nDiagnostic: $litzioRemovalLog"
        FileOpen $8 "$litzioRemovalLog" a
        FileSeek $8 0 END
        FileWriteUTF16LE $8 "$3$\r$\n"
        FileClose $8
        DetailPrint "$3"
        ${GetParameters} $4
        ClearErrors
        ${GetOptions} $4 "/S" $5
        ${if} ${Errors}
          SetSilent normal
        ${endif}
        MessageBox MB_OK|MB_ICONEXCLAMATION "$3" /SD IDOK
        SetErrorLevel 1
        Quit
      ${endif}
      Sleep 200
    ${Loop}
    ; Only after the app is gone: a refused removal keeps a working menu. Failure is ignored.
    DeleteRegKey HKCU "${LITZIO_FOLDER_MENU}"
    DeleteRegKey HKCU "${LITZIO_FOLDER_BACKGROUND_MENU}"
    InitPluginsDir
    File "/oname=$PLUGINSDIR\explorer-files.ps1" "${LITZIO_EXPLORER_SOURCE}"
    ; The x86 uninstaller would start a cold WOW64 PowerShell via $SYSDIR.
    ; Use the same native PowerShell as Desktop. Retry only a timeout or a busy FileActions mutex.
    StrCpy $2 1
    ${Do}
      nsExec::ExecToStack /TIMEOUT=15000 '"$WINDIR\Sysnative\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\explorer-files.ps1" -AppId "@APP_ID@" -Remove -LogFolder "$APPDATA\@DATA_FOLDER@\logs"'
      Pop $0
      Pop $1
      ${if} $0 == 0
        !insertmacro litzioLog "File Explorer cleanup attempt $2: $1"
        ${ExitDo}
      ${endif}
      !insertmacro litzioLog "File Explorer cleanup attempt $2 failed (nsExec: $0)."
      ${if} $0 != "timeout"
      ${andIf} $0 != 2
        ${ExitDo}
      ${endif}
      IntOp $2 $2 + 1
    ${LoopUntil} $2 > 2
    ClearErrors
  ${endif}
!macroend
