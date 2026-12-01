namespace WickCentral.App;

public partial class WinApp : MauiWinUIApplication
{
    public WinApp() => InitializeComponent();
    protected override MauiApp CreateMauiApp() => MauiProgram.CreateMauiApp();
}
