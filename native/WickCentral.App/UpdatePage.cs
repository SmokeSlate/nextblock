using WickCentral.Core;

namespace WickCentral.App;

public sealed class UpdatePage : ContentPage
{
    private readonly NativeUpdater updater;
    private UpdateRelease? release;
    private readonly Label status = Ui.Detail("Checking for updates...");
    private readonly Label notes = Ui.Detail("");
    private readonly Button install = Ui.Action("Download and install");
    private readonly ProgressBar progress = new() { IsVisible = false };
    private bool busy;
    private CancellationTokenSource? downloadCancellation;

    public UpdatePage(NativeUpdater updater, UpdateRelease? knownRelease = null)
    {
        this.updater = updater;
        release = knownRelease;
        Title = "App updates";
        this.SetDynamicResource(BackgroundColorProperty, "Page");
        Shell.SetNavBarIsVisible(this, false);
        install.IsVisible = false;
        install.Clicked += async (_, _) => await Install();
        var check = Ui.QuietAction("Check again", async (_, _) => await Check());
        var close = Ui.QuietAction("Close", async (_, _) => await Navigation.PopModalAsync());
        Content = new ScrollView
        {
            Content = new VerticalStackLayout
            {
                Padding = new Thickness(28, 32),
                Spacing = 16,
                HorizontalOptions = LayoutOptions.Fill,
                MaximumWidthRequest = 560,
                Children =
                {
                    Ui.PageHeader("App updates", $"Installed version {updater.CurrentVersion}"),
                    Ui.Card(status, notes, progress, install),
                    check,
                    close
                }
            }
        };
    }

    protected override void OnAppearing()
    {
        base.OnAppearing();
        if (release is null) _ = Check();
        else ShowRelease();
    }

    protected override void OnDisappearing()
    {
        downloadCancellation?.Cancel();
        base.OnDisappearing();
    }

    private async Task Check()
    {
        if (busy) return;
        busy = true;
        status.Text = "Checking for updates...";
        notes.Text = "";
        install.IsVisible = false;
        try
        {
            release = await updater.Check();
            if (release is null) status.Text = "You have the latest version.";
            else ShowRelease();
        }
        catch (Exception error) { status.Text = $"Couldn't check for updates: {error.Message}"; }
        finally { busy = false; }
    }

    private void ShowRelease()
    {
        if (release is null) return;
        status.Text = $"Version {release.Version} is available.";
        notes.Text = release.Notes;
        install.IsVisible = true;
    }

    private async Task Install()
    {
        if (busy || release is null) return;
        busy = true;
        install.IsEnabled = false;
        progress.IsVisible = true;
        status.Text = "Downloading update...";
        var report = new Progress<double>(value =>
        {
            progress.Progress = value;
            status.Text = value >= 1 ? "Opening installer..." : $"Downloading update... {value:P0}";
        });
        downloadCancellation = new CancellationTokenSource();
        try
        {
            await updater.Install(release, report, downloadCancellation.Token);
            status.Text = "Finish installation in the system installer, then reopen WickCentral.";
        }
        catch (OperationCanceledException) { status.Text = "Download canceled."; }
        catch (Exception error) { status.Text = $"Couldn't install update: {error.Message}"; }
        finally { downloadCancellation.Dispose(); downloadCancellation = null; busy = false; install.IsEnabled = true; }
    }
}
