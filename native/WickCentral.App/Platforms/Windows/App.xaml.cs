namespace WickCentral.App;

public partial class WinApp : MauiWinUIApplication
{
    public WinApp()
    {
        InitializeComponent();
#if WICKCENTRAL_WNS
        WindowsRemotePush.Initialize();
#endif
    }
    protected override MauiApp CreateMauiApp() => MauiProgram.CreateMauiApp();
}
