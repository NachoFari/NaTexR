#define MyAppName "NaTexR"
#define MyAppVersion "1.2.0"
#define MyAppPublisher "NachoFari"
#define MyAppURL "https://github.com/NachoFari/NaTexR"
#define MyAppExeName "NaTexR.exe"

[Setup]
AppId={{9B4E2D1A-6C87-4F3E-A15D-8E72C4B90F12}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
AppSupportURL={#MyAppURL}
AppUpdatesURL={#MyAppURL}
DefaultDirName={userappdata}\{#MyAppName}
DisableProgramGroupPage=yes
DisableDirPage=auto
OutputDir=dist_installer
OutputBaseFilename=NaTexR-Setup-v{#MyAppVersion}
SetupIconFile=natex.ico
UninstallDisplayIcon={app}\natex.ico
Compression=lzma2/normal
SolidCompression=yes
WizardStyle=modern
PrivilegesRequired=lowest
CloseApplications=yes

[Languages]
Name: "spanish"; MessagesFile: "compiler:Languages\Spanish.isl"
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "NaTexR-v2.exe"; DestDir: "{app}"; DestName: "{#MyAppExeName}"; Flags: ignoreversion
Source: "WebView2Loader.dll"; DestDir: "{app}"; Flags: ignoreversion
Source: "natex.ico"; DestDir: "{app}"; Flags: ignoreversion
Source: "README.md"; DestDir: "{app}"; Flags: ignoreversion
Source: "LICENSE"; DestDir: "{app}"; Flags: ignoreversion
Source: "static\*"; DestDir: "{app}\static"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "templates\*"; DestDir: "{app}\templates"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "templates_typst\*"; DestDir: "{app}\templates_typst"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "compiler\*"; DestDir: "{app}\compiler"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "tools\*"; DestDir: "{app}\tools"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "projects\Mi_Primer_Documento\*"; DestDir: "{app}\projects\Mi_Primer_Documento"; Excludes: ".history\*,*.aux,*.log"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "projects\Tutorial_Typst_ES\*"; DestDir: "{app}\projects\Tutorial_Typst_ES"; Excludes: ".history\*,*.aux,*.log"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "projects\Tutorial_Typst_EN\*"; DestDir: "{app}\projects\Tutorial_Typst_EN"; Excludes: ".history\*,*.aux,*.log"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "projects\Tutorial_LaTeX_ES\*"; DestDir: "{app}\projects\Tutorial_LaTeX_ES"; Excludes: ".history\*,*.aux,*.log"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "projects\Tutorial_LaTeX_EN\*"; DestDir: "{app}\projects\Tutorial_LaTeX_EN"; Excludes: ".history\*,*.aux,*.log"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; IconFilename: "{app}\natex.ico"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; IconFilename: "{app}\natex.ico"; Tasks: desktopicon

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#StringChange(MyAppName, '&', '&&')}}"; Flags: nowait postinstall skipifsilent
