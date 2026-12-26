; ImageLab Windows Explorer Document Icons (.ilb, legacy .imagelab & .psd)
; -----------------------------------------------------------
; Overrides the default app-icon file association entries written by Tauri's
; APP_ASSOCIATE macro with dedicated Windows 11 document sheet .ico files
; bundled under $INSTDIR\icons\, then notifies Explorer to refresh immediately.

!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr SHELL_CONTEXT "Software\Classes\ImageLab Project\DefaultIcon" "" "$\"$INSTDIR\icons\file-imagelab.ico$\",0"
  WriteRegStr SHELL_CONTEXT "Software\Classes\Photoshop Document\DefaultIcon" "" "$\"$INSTDIR\icons\file-psd.ico$\",0"
  !insertmacro UPDATEFILEASSOC
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  !insertmacro UPDATEFILEASSOC
!macroend

