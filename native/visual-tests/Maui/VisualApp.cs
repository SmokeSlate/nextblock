using System.Globalization;
using Microsoft.Maui.Media;
using WickCentral.Core;

namespace WickCentral.App;

public static class MauiProgram
{
    public static MauiApp CreateMauiApp() => MauiApp.CreateBuilder().UseMauiApp<VisualApp>()
        .ConfigureFonts(fonts =>
        {
            fonts.AddFont("NextBlockDisplay-Regular.ttf", "NextBlockDisplay");
            fonts.AddFont("Inter-Variable.ttf", "Inter");
        }).Build();
}

public sealed class VisualApp : Application
{
    public VisualApp()
    {
        CultureInfo.DefaultThreadCurrentCulture = CultureInfo.GetCultureInfo("en-US");
        Theme.Initialize(this);
        Theme.SetColor(ColorTheme.Evergreen);
        var host = new ContentPage();
        MainPage = host;
        host.Loaded += Render;

        async void Render(object? sender, EventArgs args)
        {
            host.Loaded -= Render;
            var folder = Path.Combine(FileSystem.AppDataDirectory, "visual");
            Directory.CreateDirectory(folder);
            foreach (var mode in new[] { Appearance.Light, Appearance.Dark })
            {
                Theme.SetAppearance(mode);
                var layout = Day();
                var ready = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
                layout.SizeChanged += (_, _) =>
                {
                    if (layout.Width > 0 && layout.Height > 0) ready.TrySetResult();
                };
                host.Content = layout;
                await ready.Task.WaitAsync(TimeSpan.FromSeconds(8));
                var file = Path.Combine(folder, mode == Appearance.Dark ? "day-dark.png" : "day-light.png");
                await StableCapture(layout, file);
            }
            host.Content = new Label { Text = "Captures saved in " + folder };
        }
    }

    private static VerticalStackLayout Day()
    {
        var day = new VerticalStackLayout
        {
            Spacing = 8, Padding = 14, WidthRequest = DeviceInfo.Idiom == DeviceIdiom.Phone ? 340 : 680,
            HorizontalOptions = LayoutOptions.Center, VerticalOptions = LayoutOptions.Start,
            Children =
            {
                Ui.PageHeader("Tuesday, September 8", "North Campus · 10:00 AM"),
                Ui.Banner("Now", "Honors Chemistry", "Science 112 · 20 minutes left"),
                Ui.PeriodRow(new ScheduleSlot("B", "09:20", "10:20", "class", "B"),
                    "Honors Chemistry", "Science 112", true, false, out _),
                Ui.PeriodRow(new ScheduleSlot("C", "10:30", "11:20", "class", "C"),
                    "Modern World History and International Relations Seminar", "History 208", false, false, out _),
                Ui.Empty("No work due", "Upcoming assignments will appear here.")
            }
        };
        day.SetDynamicResource(VisualElement.BackgroundColorProperty, "Page");
        return day;
    }

    private static async Task StableCapture(View view, string file)
    {
#if WINDOWS
        var native = (Microsoft.UI.Xaml.UIElement)view.Handler!.PlatformView!;
#else
        var native = (Android.Views.View)view.Handler!.PlatformView!;
#endif
        byte[]? prior = null;
        for (var i = 0; i < 6; i++)
        {
            await Task.Delay(30 << i);
            var shot = await Screenshot.Default.CaptureAsync(native)
                ?? throw new InvalidOperationException("Native capture unavailable");
            using var output = new MemoryStream();
            await shot.CopyToAsync(output, ScreenshotFormat.Png);
            var current = output.ToArray();
            if (prior != null && current.SequenceEqual(prior))
            {
                await File.WriteAllBytesAsync(file, current);
                return;
            }
            prior = current;
        }
        throw new InvalidOperationException("Native view did not stabilize");
    }
}
