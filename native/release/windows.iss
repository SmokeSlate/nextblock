#ifndef PublishDir
  #error PublishDir is required
#endif
#ifndef AppVersion
  #error AppVersion is required
#endif

[Setup]
AppId=gg.smke.wickcentral
AppName=Next Block
AppVersion={#AppVersion}
AppPublisher=SmokeSlate
DefaultDirName={localappdata}\Programs\WickCentral
DefaultGroupName=Next Block
OutputBaseFilename=NextBlock-Setup
OutputDir=.
Compression=lzma2
SolidCompression=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
CloseApplications=yes
RestartApplications=yes
UninstallDisplayIcon={app}\WickCentral.App.exe

[Files]
Source: "{#PublishDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\Next Block"; Filename: "{app}\WickCentral.App.exe"
Name: "{autodesktop}\Next Block"; Filename: "{app}\WickCentral.App.exe"; Tasks: desktopicon

[Tasks]
Name: desktopicon; Description: "Create a desktop shortcut"; Flags: unchecked

[Run]
Filename: "{app}\WickCentral.App.exe"; Description: "Open Next Block"; Flags: nowait postinstall skipifsilent
