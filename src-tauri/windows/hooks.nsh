; Перехід з версій на Electron (1.x): вони стояли в %LOCALAPPDATA%\Programs\NG Femida під іншим записом у «Програмах».
; Нову версію вже записано — тепер тихо прибираємо стару. Дані (%APPDATA%\NG Femida) не чіпаються: обидві версії
; зберігають їх там, а старий видаляльник їх не видаляє.
!include "FileFunc.nsh"

!define FEMIDA_OLD_GUID "d202ac54-eaa0-5b16-905e-95ccb69256e5"
!define FEMIDA_OLD_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${FEMIDA_OLD_GUID}"

!macro NSIS_HOOK_POSTINSTALL
  ReadRegStr $R0 HKCU "${FEMIDA_OLD_KEY}" "UninstallString"
  ${If} $R0 != ""
    ; Тека старої версії: з її запису, інакше стандартна
    ReadRegStr $R3 HKCU "Software\${FEMIDA_OLD_GUID}" "InstallLocation"
    ${If} $R3 == ""
      StrCpy $R3 "$LOCALAPPDATA\Programs\NG Femida"
    ${EndIf}
    ${If} ${FileExists} "$R3\Uninstall NG Femida.exe"
    ${AndIf} $R3 != $INSTDIR
      ; _?= — видаляльник працює на місці, тож ExecWait справді чекає, поки він закінчить.
      ; --updated: він лишає автозапуск і нічого не питає
      ExecWait '"$R3\Uninstall NG Femida.exe" /S /currentuser --updated _?=$R3' $R1
      RMDir /r "$R3"
    ${EndIf}
    ; З --updated старий видаляльник лишає ярлики (він думає, що ставиться новіша 1.x) — прибираємо самі
    Delete "$SMPROGRAMS\Феміда NG.lnk"
    Delete "$DESKTOP\Феміда NG.lnk"
    DeleteRegKey HKCU "${FEMIDA_OLD_KEY}"
    DeleteRegKey HKCU "Software\${FEMIDA_OLD_GUID}"
    ; Завантажені старим оновлювачем установники більше не потрібні
    RMDir /r "$LOCALAPPDATA\ng-femida-updater"
  ${EndIf}
  ; Оновлення з версії на Electron передає --force-run: застосунок відкривається сам, як і раніше
  ClearErrors
  ${GetOptions} $CMDLINE "--force-run" $R2
  ${IfNot} ${Errors}
    Exec '"$INSTDIR\NG Femida.exe"'
  ${EndIf}
!macroend

; Під час оновлення автозапуск лишається
!macro NSIS_HOOK_PREUNINSTALL
  ClearErrors
  ${GetOptions} $CMDLINE "/UPDATE" $R2
  ${If} ${Errors}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "NG Femida"
  ${EndIf}
!macroend
