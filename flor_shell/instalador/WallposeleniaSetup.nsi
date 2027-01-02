; Instalador oficial de Wallposelenia Studio (NSIS 3, Unicode, HiDPI, por usuario, sin permisos de administrador)
Unicode true
ManifestDPIAware true
SetCompressor /SOLID lzma

!include "MUI2.nsh"
!include "FileFunc.nsh"
!include "nsDialogs.nsh"
!include "LogicLib.nsh"

!ifndef APP_VERSION
  !define APP_VERSION "v1 Beta"
!endif
!ifndef STAGE_DIR
  !define STAGE_DIR "stage"
!endif
!ifndef OUT_FILE
  !define OUT_FILE "dist\WallposeleniaSetup-v1-beta.exe"
!endif

!define APP_NAME "Wallposelenia Studio"
!define APP_PUBLISHER "Mistic_Labs"
!define APP_EXE "flor_shell.exe"
!define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\WallposeleniaStudio"
!define RUN_KEY "Software\Microsoft\Windows\CurrentVersion\Run"

Name "${APP_NAME} ${APP_VERSION}"
BrandingText "${APP_NAME} · ${APP_VERSION}"
OutFile "${OUT_FILE}"
InstallDir "$LOCALAPPDATA\FlorDeNoche"
InstallDirRegKey HKCU "${UNINST_KEY}" "InstallLocation"
RequestExecutionLevel user
ShowInstDetails show
ShowUninstDetails show

; Branding, Tema Oscuro Nocturno & Iconos
!define MUI_ICON "..\icons\icon.ico"
!define MUI_UNICON "..\icons\icon.ico"
!define MUI_BGCOLOR "0E101E"
!define MUI_TEXTCOLOR "F2F4FF"
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_RIGHT
!define MUI_HEADERIMAGE_BITMAP "arte\header.bmp"
!define MUI_HEADERIMAGE_UNBITMAP "arte\header.bmp"
!define MUI_HEADERIMAGE_BITMAP_STRETCH AspectFitHeight
!define MUI_HEADERIMAGE_UNBITMAP_STRETCH AspectFitHeight
!define MUI_WELCOMEFINISHPAGE_BITMAP "arte\sidebar.bmp"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "arte\sidebar_uninst.bmp"
!define MUI_WELCOMEFINISHPAGE_BITMAP_STRETCH AspectFitHeight
!define MUI_UNWELCOMEFINISHPAGE_BITMAP_STRETCH AspectFitHeight
!define MUI_CUSTOMFUNCTION_GUIINIT TemaOscuroVentana
!define MUI_CUSTOMFUNCTION_UNGUIINIT un.TemaOscuroVentana
!define MUI_ABORTWARNING

; Macro reutilizable para aplicar barra Win11 oscura, borde lavanda y controles oscuros en $HWNDPARENT
!macro APLICAR_DWM_OSCURO
  ; DWMWA_USE_IMMERSIVE_DARK_MODE (20) = 1
  System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 20, *i 1, i 4)'
  ; DWMWA_CAPTION_COLOR (35) = #0B0D19 (BGR 0x00190D0B)
  System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 35, *i 0x00190D0B, i 4)'
  ; DWMWA_TEXT_COLOR (36) = #F2F4FF (BGR 0x00FFF4F2)
  System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 36, *i 0x00FFF4F2, i 4)'
  ; DWMWA_BORDER_COLOR (34) = #6474B8 (BGR 0x00B87464)
  System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 34, *i 0x00B87464, i 4)'

  SetCtlColors $HWNDPARENT F2F4FF 0E101E
  ; Cabecera (fondo 1034, título 1037, subtítulo 1038) y pie de marca (1028, 1256)
  GetDlgItem $0 $HWNDPARENT 1034
  SetCtlColors $0 F2F4FF 0E101E
  GetDlgItem $0 $HWNDPARENT 1037
  SetCtlColors $0 F4F6FF 0E101E
  GetDlgItem $0 $HWNDPARENT 1038
  SetCtlColors $0 B6C2E8 0E101E
  GetDlgItem $0 $HWNDPARENT 1028
  SetCtlColors $0 8892B8 0E101E
  GetDlgItem $0 $HWNDPARENT 1256
  SetCtlColors $0 8892B8 0E101E

  ; Botones nativos Windows 11 en modo oscuro (Siguiente=1, Cancelar=2, Atrás=3) sin halo blanco
  GetDlgItem $0 $HWNDPARENT 1
  SetCtlColors $0 F2F4FF 0E101E
  System::Call 'uxtheme::SetWindowTheme(p r0, w "DarkMode_Explorer", p 0)'
  GetDlgItem $0 $HWNDPARENT 2
  SetCtlColors $0 F2F4FF 0E101E
  System::Call 'uxtheme::SetWindowTheme(p r0, w "DarkMode_Explorer", p 0)'
  GetDlgItem $0 $HWNDPARENT 3
  SetCtlColors $0 F2F4FF 0E101E
  System::Call 'uxtheme::SetWindowTheme(p r0, w "DarkMode_Explorer", p 0)'
!macroend

; Páginas del asistente (incluye página visual de introducción al Estudio)
!define MUI_WELCOMEPAGE_TITLE "Bienvenido a ${APP_NAME} ${APP_VERSION}"
!define MUI_WELCOMEPAGE_TITLE_3LINES
!define MUI_WELCOMEPAGE_TEXT "Estás a punto de instalar ${APP_NAME} (${APP_VERSION}) en tu equipo.$\r$\n$\r$\nUn estudio ligero y 100 % local en Rust nativo con fondos animados WebGL2, 10 widgets ornamentales y propios, paleta multi-app, barras por tema, menú rápido y 9 utilidades integradas.$\r$\n$\r$\n• Sin permisos de administrador ni Python (instalación por usuario)$\r$\n• Mientras se instala, Luma abrirá una guía visual interactiva para explicarte cada función$\r$\n$\r$\nHaz clic en Siguiente para continuar."
!insertmacro MUI_PAGE_WELCOME

Page custom IntroEstudioCreate

!define MUI_PAGE_CUSTOMFUNCTION_SHOW TemaOscuroLicencia
!insertmacro MUI_PAGE_LICENSE "arte\LICENSE_nsis.txt"

!define MUI_PAGE_CUSTOMFUNCTION_SHOW TemaOscuroComponentes
!insertmacro MUI_PAGE_COMPONENTS

!define MUI_PAGE_CUSTOMFUNCTION_SHOW TemaOscuroCarpeta
!insertmacro MUI_PAGE_DIRECTORY

!define MUI_PAGE_CUSTOMFUNCTION_SHOW TemaOscuroProgreso
!insertmacro MUI_PAGE_INSTFILES

!define MUI_FINISHPAGE_TITLE "${APP_NAME} está listo"
!define MUI_FINISHPAGE_TEXT "La instalación terminó correctamente.$\r$\n$\r$\nConsejo rápido: pulsa Win + Alt + Espacio en cualquier momento para abrir el menú radial y cambiar temas o rutinas al instante.$\r$\n$\r$\nHaz clic en Terminar para cerrar el asistente."
!define MUI_FINISHPAGE_RUN "$INSTDIR\${APP_EXE}"
!define MUI_FINISHPAGE_RUN_PARAMETERS "--estudio"
!define MUI_FINISHPAGE_RUN_TEXT "Abrir ${APP_NAME} ahora"
!define MUI_FINISHPAGE_SHOWREADME "$INSTDIR\guia_luma.html"
!define MUI_FINISHPAGE_SHOWREADME_NOTCHECKED
!define MUI_FINISHPAGE_SHOWREADME_TEXT "Volver a abrir la guía visual con Luma"
!define MUI_PAGE_CUSTOMFUNCTION_SHOW TemaOscuroFinal
!insertmacro MUI_PAGE_FINISH

; Páginas del desinstalador (MUI2 reutiliza MUI_WELCOMEPAGE_* / MUI_FINISHPAGE_* justo antes de cada macro)
!define MUI_WELCOMEPAGE_TITLE "Desinstalar ${APP_NAME}"
!define MUI_WELCOMEPAGE_TITLE_3LINES
!define MUI_WELCOMEPAGE_TEXT "Este asistente eliminará ${APP_NAME}, sus accesos directos y su arranque automático del sistema.$\r$\n$\r$\nTus proyectos originales en Documentos nunca se borran.$\r$\n$\r$\nHaz clic en Siguiente para continuar."
!insertmacro MUI_UNPAGE_WELCOME

!define MUI_PAGE_CUSTOMFUNCTION_SHOW un.TemaOscuroConfirmar
!insertmacro MUI_UNPAGE_CONFIRM

!define MUI_PAGE_CUSTOMFUNCTION_SHOW un.TemaOscuroProgreso
!insertmacro MUI_UNPAGE_INSTFILES

!define MUI_FINISHPAGE_TITLE "${APP_NAME} fue desinstalado"
!define MUI_FINISHPAGE_TEXT "El programa se eliminó limpiamente de tu equipo.$\r$\n$\r$\nHaz clic en Terminar para cerrar el asistente."
!insertmacro MUI_UNPAGE_FINISH

!insertmacro MUI_LANGUAGE "Spanish"

; ==================== TEMA OSCURO Y PÁGINA DE INTRODUCCIÓN ====================
Var IntroDialog
Var IntroBmpCtrl
Var IntroBmpHandle



Function TemaOscuroVentana
  !insertmacro APLICAR_DWM_OSCURO
FunctionEnd

Function un.TemaOscuroVentana
  !insertmacro APLICAR_DWM_OSCURO
FunctionEnd

Function IntroEstudioCreate
  !insertmacro MUI_HEADER_TEXT "Conoce ${APP_NAME}" "Un vistazo rápido a lo que puedes hacer en tu escritorio."
  nsDialogs::Create 1018
  Pop $IntroDialog
  ${If} $IntroDialog == error
    Abort
  ${EndIf}
  SetCtlColors $IntroDialog F2F4FF 0E101E

  ${NSD_CreateBitmap} 0u 0u 100% 100% ""
  Pop $IntroBmpCtrl
  ${NSD_SetStretchedImage} $IntroBmpCtrl "$PLUGINSDIR\intro_estudio.bmp" $IntroBmpHandle

  nsDialogs::Show
  ${NSD_FreeImage} $IntroBmpHandle
FunctionEnd

Function TemaOscuroLicencia
  FindWindow $0 "#32770" "" $HWNDPARENT
  SetCtlColors $0 F2F4FF 0E101E
  GetDlgItem $1 $0 1006
  SetCtlColors $1 D2DAF5 0E101E
  GetDlgItem $1 $0 1040
  SetCtlColors $1 B4BEE0 0E101E
  GetDlgItem $1 $0 1000
  ; Fondo oscuro #16182C (BGR 0x002C1816) y texto claro #DCE4FF (BGR 0x00FFE4DC) en RichEdit
  SendMessage $1 0x0443 0 0x002C1816
  System::Call '*(i 92, i 0x40000000, i 0, i 0, i 0, i 0x00FFE4DC, &t34 "") p.r2'
  SendMessage $1 0x0444 4 $2
  System::Free $2
  System::Call 'uxtheme::SetWindowTheme(p r1, w "DarkMode_Explorer", p 0)'
FunctionEnd

Function TemaOscuroComponentes
  FindWindow $0 "#32770" "" $HWNDPARENT
  SetCtlColors $0 F2F4FF 0E101E
  ; Ocultar controles sin uso de tipos de instalación (ComboBox 1017 y su etiqueta 1021)
  GetDlgItem $1 $0 1017
  ShowWindow $1 0
  GetDlgItem $1 $0 1021
  ShowWindow $1 0
  SetCtlColors $1 0E101E 0E101E
  GetDlgItem $1 $0 1006
  SetCtlColors $1 D2DAF5 0E101E
  GetDlgItem $1 $0 1022
  SetCtlColors $1 B4BEE0 0E101E
  GetDlgItem $1 $0 1023
  SetCtlColors $1 93B4FF 0E101E
  GetDlgItem $1 $0 1042
  System::Call 'uxtheme::SetWindowTheme(p r1, w "", w "")'
  SetCtlColors $1 B4BEE0 0E101E
  GetDlgItem $1 $0 1043
  SetCtlColors $1 D2DAF5 0E101E
  GetDlgItem $1 $0 1032
  SendMessage $1 0x111D 0 0x002C1816
  SendMessage $1 0x111E 0 0x00FFF4F2
  System::Call 'uxtheme::SetWindowTheme(p r1, w "DarkMode_Explorer", p 0)'
FunctionEnd

Function TemaOscuroCarpeta
  FindWindow $0 "#32770" "" $HWNDPARENT
  SetCtlColors $0 F2F4FF 0E101E
  GetDlgItem $1 $0 1006
  SetCtlColors $1 D2DAF5 0E101E
  GetDlgItem $1 $0 1020
  System::Call 'uxtheme::SetWindowTheme(p r1, w "", w "")'
  SetCtlColors $1 B4BEE0 0E101E
  GetDlgItem $1 $0 1019
  SetCtlColors $1 F2F4FF 16182C
  System::Call 'uxtheme::SetWindowTheme(p r1, w "DarkMode_CFD", p 0)'
  GetDlgItem $1 $0 1001
  SetCtlColors $1 F2F4FF 0E101E
  System::Call 'uxtheme::SetWindowTheme(p r1, w "DarkMode_Explorer", p 0)'
  GetDlgItem $1 $0 1023
  SetCtlColors $1 93B4FF 0E101E
  GetDlgItem $1 $0 1024
  SetCtlColors $1 B4BEE0 0E101E
FunctionEnd

Function TemaOscuroProgreso
  FindWindow $0 "#32770" "" $HWNDPARENT
  SetCtlColors $0 F2F4FF 0E101E
  GetDlgItem $1 $0 1006
  SetCtlColors $1 D2DAF5 0E101E
  GetDlgItem $1 $0 1027
  System::Call 'uxtheme::SetWindowTheme(p r1, w "DarkMode_Explorer", p 0)'
  GetDlgItem $1 $0 1016
  SendMessage $1 0x1001 0 0x002C1816
  SendMessage $1 0x1026 0 0x002C1816
  SendMessage $1 0x1024 0 0x00FFE4DC
  System::Call 'uxtheme::SetWindowTheme(p r1, w "DarkMode_Explorer", p 0)'
FunctionEnd

Function TemaOscuroFinal
  GetDlgItem $0 $mui.FinishPage.Run 0
  ; sin tema visual, o Windows ignora el color del texto y las casillas no se leen
  System::Call 'uxtheme::SetWindowTheme(p $mui.FinishPage.Run, w " ", w " ")'
  System::Call 'uxtheme::SetWindowTheme(p $mui.FinishPage.ShowReadme, w " ", w " ")'
  SetCtlColors $mui.FinishPage.Run F2F4FF 0E101E
  SetCtlColors $mui.FinishPage.ShowReadme F2F4FF 0E101E
FunctionEnd

Function un.TemaOscuroConfirmar
  FindWindow $0 "#32770" "" $HWNDPARENT
  SetCtlColors $0 F2F4FF 0E101E
  GetDlgItem $1 $0 1006
  SetCtlColors $1 D2DAF5 0E101E
  GetDlgItem $1 $0 1002
  SetCtlColors $1 B4BEE0 0E101E
  GetDlgItem $1 $0 1001
  SetCtlColors $1 F2F4FF 16182C
FunctionEnd

Function un.TemaOscuroProgreso
  FindWindow $0 "#32770" "" $HWNDPARENT
  SetCtlColors $0 F2F4FF 0E101E
  GetDlgItem $1 $0 1006
  SetCtlColors $1 D2DAF5 0E101E
  GetDlgItem $1 $0 1027
  System::Call 'uxtheme::SetWindowTheme(p r1, w "DarkMode_Explorer", p 0)'
  GetDlgItem $1 $0 1016
  SendMessage $1 0x1001 0 0x002C1816
  SendMessage $1 0x1026 0 0x002C1816
  SendMessage $1 0x1024 0 0x00FFE4DC
  System::Call 'uxtheme::SetWindowTheme(p r1, w "DarkMode_Explorer", p 0)'
FunctionEnd

; ==================== SECCIONES DE INSTALACIÓN ====================
Section "Núcleo de Wallposelenia" SecCore
  SectionIn RO

  ; Abrir la guía visual de Luma en paralelo mientras se copian los archivos
  IfSilent skip_guia_inst
    DetailPrint "Abriendo guía visual interactiva con Luma..."
    ExecShell "open" "$PLUGINSDIR\guia_luma.html"
  skip_guia_inst:

  ; Cerrar instancia previa si está abierta para poder actualizar sin bloqueo
  DetailPrint "Cerrando instancias activas de Wallposelenia Studio..."
  nsExec::ExecToLog 'taskkill /F /IM ${APP_EXE}'
  Sleep 600

  SetOutPath "$INSTDIR"
  File "${STAGE_DIR}\flor_shell.exe"
  File "${STAGE_DIR}\README.md"
  File "${STAGE_DIR}\GUIA_LUMA.md"
  File "${STAGE_DIR}\guia_luma.html"
  File "${STAGE_DIR}\instalar-crear-ia.ps1"
  File "${STAGE_DIR}\requirements-directml.lock"
  File "${STAGE_DIR}\requirements-nvidia.lock"
  File "${STAGE_DIR}\LICENSE.txt"
  File "${STAGE_DIR}\PRIVACY.md"
  File "${STAGE_DIR}\THIRD_PARTY_LICENSES.txt"
  File "${STAGE_DIR}\CHANGELOG.md"
  File "${STAGE_DIR}\version.json"

  SetOutPath "$INSTDIR\motor"
  File /r "${STAGE_DIR}\motor\*.*"

  SetOutPath "$INSTDIR\sidecar\gpu"
  File /r "${STAGE_DIR}\sidecar\gpu\*.*"

  ; Accesos en Menú Inicio (incluye acceso directo a la guía visual de Luma)
  ; (los scripts Python heredados ya no son necesarios en v1 Beta: todo corre en Rust)

  ; Fondo de muestra 100 % original (Aurora Nocturna): se instala solo si aún no existe,
  ; y se marca como activo únicamente si el usuario no tenía ningún fondo configurado.
  IfFileExists "$APPDATA\com.flordenoche.studio\wallpapers\aurora-nocturna\index.html" skip_muestra
    SetOutPath "$APPDATA\com.flordenoche.studio\wallpapers\aurora-nocturna"
    File /r "${STAGE_DIR}\muestra\aurora-nocturna\*.*"
  skip_muestra:
  IfFileExists "$APPDATA\com.flordenoche.studio\wallpaper_activo.txt" skip_activar_muestra
    FileOpen $0 "$APPDATA\com.flordenoche.studio\wallpaper_activo.txt" w
    FileWrite $0 "$APPDATA\com.flordenoche.studio\wallpapers\aurora-nocturna"
    FileClose $0
  skip_activar_muestra:
  SetOutPath "$INSTDIR"

  ; Accesos en Menú Inicio
  CreateDirectory "$SMPROGRAMS\${APP_NAME}"
  CreateShortcut "$SMPROGRAMS\${APP_NAME}\${APP_NAME}.lnk" "$INSTDIR\${APP_EXE}" "--estudio" "$INSTDIR\${APP_EXE}" 0
  CreateShortcut "$SMPROGRAMS\${APP_NAME}\Fondo animado (${APP_NAME}).lnk" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\${APP_EXE}" 0
  CreateShortcut "$SMPROGRAMS\${APP_NAME}\Guía visual con Luma.lnk" "$INSTDIR\guia_luma.html" "" "$INSTDIR\${APP_EXE}" 0
  Delete "$SMPROGRAMS\${APP_NAME}\Instalar Crear con IA (Mirada).lnk"   ; de ediciones anteriores: abría PowerShell
  CreateShortcut "$SMPROGRAMS\${APP_NAME}\Desinstalar ${APP_NAME}.lnk" "$INSTDIR\Desinstalar.exe" "" "$INSTDIR\Desinstalar.exe" 0

  ; Registro en Configuración de Windows > Aplicaciones (HKCU, sin admin)
  WriteUninstaller "$INSTDIR\Desinstalar.exe"
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0

  WriteRegStr HKCU "${UNINST_KEY}" "DisplayName" "${APP_NAME}"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKCU "${UNINST_KEY}" "Publisher" "${APP_PUBLISHER}"
  WriteRegStr HKCU "${UNINST_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayIcon" "$INSTDIR\${APP_EXE},0"
  WriteRegStr HKCU "${UNINST_KEY}" "UninstallString" '"$INSTDIR\Desinstalar.exe"'
  WriteRegStr HKCU "${UNINST_KEY}" "QuietUninstallString" '"$INSTDIR\Desinstalar.exe" /S'
  WriteRegDWORD HKCU "${UNINST_KEY}" "EstimatedSize" "$0"
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoRepair" 1
SectionEnd

Section "Acceso en Escritorio" SecDesktop
  CreateShortcut "$DESKTOP\${APP_NAME}.lnk" "$INSTDIR\${APP_EXE}" "--estudio" "$INSTDIR\${APP_EXE}" 0
SectionEnd

Section "Arrancar con Windows" SecStartup
  WriteRegStr HKCU "${RUN_KEY}" "FlorDeNoche" '"$INSTDIR\${APP_EXE}"'
SectionEnd

Section /o "Crear con IA + Mirada (modelos CUDA / DirectML)" SecCrearIA
  DetailPrint "Instalando «Crear con IA»: descarga de 5 a 8 GB, puede tardar bastante."
  DetailPrint "La barra se queda quieta mientras baja cada archivo grande. No cierres esta ventana."
  nsExec::ExecToLog 'powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$INSTDIR\instalar-crear-ia.ps1" -BaseDir "$INSTDIR"'
  Pop $0
  ${If} $0 != "0"
    SetErrorLevel 2
    MessageBox MB_OK|MB_ICONEXCLAMATION "Wallposelenia quedó instalado, pero «Crear con IA» no terminó.$\r$\n$\r$\nEl motivo está en el detalle del instalador. Para reintentar, vuelve a abrir el instalador: la casilla sale marcada y lo ya descargado no se repite." /SD IDOK
  ${EndIf}
SectionEnd

; Descripciones en el selector de componentes
!insertmacro MUI_FUNCTION_DESCRIPTION_BEGIN
  !insertmacro MUI_DESCRIPTION_TEXT ${SecCore} "Ejecutable principal, motor WebGL2 optimizado, 10 widgets Rust, paleta, biblioteca, utilidades y código de Mirada."
  !insertmacro MUI_DESCRIPTION_TEXT ${SecDesktop} "Crea un acceso directo a Wallposelenia Studio en tu Escritorio."
  !insertmacro MUI_DESCRIPTION_TEXT ${SecStartup} "Arranca tu fondo animado y barra automáticamente al iniciar sesión en Windows."
  !insertmacro MUI_DESCRIPTION_TEXT ${SecCrearIA} "Opcional (descarga de 5 a 8 GB): descarga Python 3.11 aislado + modelos de IA y Mirada (NVIDIA CUDA o AMD/Intel DirectML) para convertir cualquier imagen en fondo animado."
!insertmacro MUI_FUNCTION_DESCRIPTION_END

; ==================== DESINSTALADOR ====================
Section "Uninstall"
  nsExec::ExecToLog 'taskkill /F /IM ${APP_EXE}'
  Sleep 600

  ; Quitar arranque y accesos directos
  DeleteRegValue HKCU "${RUN_KEY}" "FlorDeNoche"
  DeleteRegKey HKCU "${UNINST_KEY}"
  Delete "$DESKTOP\${APP_NAME}.lnk"
  RMDir /r "$SMPROGRAMS\${APP_NAME}"

  ; Borrar archivos del programa (conserva archivos de usuario salvo que confirme)
  Delete "$INSTDIR\${APP_EXE}"
  Delete "$INSTDIR\instalar-crear-ia.ps1"
  Delete "$INSTDIR\requirements-directml.lock"
  Delete "$INSTDIR\requirements-nvidia.lock"
  Delete "$INSTDIR\README.md"
  Delete "$INSTDIR\GUIA_LUMA.md"
  Delete "$INSTDIR\guia_luma.html"
  Delete "$INSTDIR\LICENSE.txt"
  Delete "$INSTDIR\PRIVACY.md"
  Delete "$INSTDIR\THIRD_PARTY_LICENSES.txt"
  Delete "$INSTDIR\CHANGELOG.md"
  Delete "$INSTDIR\version.json"
  Delete "$INSTDIR\Desinstalar.exe"
  RMDir /r "$INSTDIR\motor"
  RMDir /r "$INSTDIR\scripts"

  IfSilent skip_user_data
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 \
      "¿Deseas eliminar también tus ajustes personales y fondos instalados en AppData?$\r$\n$\r$\n(Tus proyectos originales en Documentos nunca se borran.)" \
      IDNO skip_user_data
    RMDir /r "$APPDATA\com.flordenoche.studio"
    RMDir /r "$INSTDIR"
  skip_user_data:
  RMDir "$INSTDIR"
SectionEnd

Function .onInit
  InitPluginsDir
  File "/oname=$PLUGINSDIR\intro_estudio.bmp" "arte\intro_estudio.bmp"
  File "/oname=$PLUGINSDIR\guia_luma.html" "guia_luma.html"
  ; «Crear con IA» viene marcado mientras falte, para que la instalacion quede entera (se puede desmarcar)
  ${IfNot} ${Silent}
  ${AndIfNot} ${FileExists} "$INSTDIR\sidecar\flor-estudio-sidecar.cmd"
    SectionSetFlags ${SecCrearIA} 1
  ${EndIf}
  ; /CREAR marca «Crear con IA» tambien en silencio (/S /CREAR)
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "/CREAR" $1
  ${IfNot} ${Errors}
    SectionSetFlags ${SecCrearIA} 1
  ${EndIf}
FunctionEnd
