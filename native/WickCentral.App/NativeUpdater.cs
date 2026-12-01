using WickCentral.Core;

#if WINDOWS
using System.Diagnostics;
#endif
#if ANDROID
using Android.Content;
using Android.Content.PM;
using Android.OS;
using Android.Provider;
using AndroidX.Core.Content;
#endif

namespace WickCentral.App;

public sealed class NativeUpdater(HttpClient http)
{
    private static readonly Uri Feed = new("https://wc.smke.gg/native-releases/stable.json");
    private readonly UpdateClient client = new(http, Feed);

    public string CurrentVersion => $"{AppInfo.Current.VersionString} ({AppInfo.Current.BuildString})";

    public async Task<UpdateRelease?> Check(CancellationToken cancellation = default)
    {
#if WINDOWS || MACCATALYST || ANDROID
#if WINDOWS
        const string platform = "windows";
#elif MACCATALYST
        const string platform = "macos";
#elif ANDROID
        const string platform = "android";
#endif
        _ = int.TryParse(AppInfo.Current.BuildString, out var build);
        return await client.Check(platform, AppInfo.Current.VersionString, build, cancellation);
#else
        return null;
#endif
    }

    public async Task Install(UpdateRelease release, IProgress<double>? progress = null, CancellationToken cancellation = default)
    {
#if WINDOWS || MACCATALYST || ANDROID
#if WINDOWS
        const string platform = "windows";
        const string extension = ".exe";
#elif MACCATALYST
        const string platform = "macos";
        const string extension = ".pkg";
#elif ANDROID
        const string platform = "android";
        const string extension = ".apk";
#endif
        if (!release.Platforms.TryGetValue(platform, out var artifact)) throw new InvalidDataException("No update for this device.");
        var directory = Path.Combine(FileSystem.CacheDirectory, "updates");
        Directory.CreateDirectory(directory);
        var destination = Path.Combine(directory, $"WickCentral-{release.Version}-{release.Build}{extension}");
        if (!File.Exists(destination) || !await Matches(destination, artifact))
            await client.Download(artifact, destination, progress, cancellation);
        else progress?.Report(1);

#if WINDOWS
        Process.Start(new ProcessStartInfo(destination) { UseShellExecute = true });
#elif MACCATALYST
        await Launcher.Default.OpenAsync(new OpenFileRequest("Install WickCentral", new ReadOnlyFile(destination)));
#elif ANDROID
        var context = Android.App.Application.Context;
        if (OperatingSystem.IsAndroidVersionAtLeast(26) && !EnsureInstallPermission(context))
            throw new InvalidOperationException("Allow WickCentral to install updates, then tap Install again.");
        var uri = AndroidX.Core.Content.FileProvider.GetUriForFile(context, context.PackageName + ".fileprovider", new Java.IO.File(destination));
        var intent = new Intent(Intent.ActionView);
        intent.SetDataAndType(uri, "application/vnd.android.package-archive");
        intent.AddFlags(ActivityFlags.NewTask | ActivityFlags.GrantReadUriPermission);
        context.StartActivity(intent);
#endif
#else
        throw new PlatformNotSupportedException("Updates are unavailable on this platform.");
#endif
    }

    private static async Task<bool> Matches(string path, UpdateArtifact artifact)
    {
        var file = new FileInfo(path);
        if (file.Length != artifact.Size) return false;
        await using var stream = File.OpenRead(path);
        var digest = await System.Security.Cryptography.SHA256.HashDataAsync(stream);
        return Convert.ToHexString(digest).Equals(artifact.Sha256, StringComparison.OrdinalIgnoreCase);
    }

#if ANDROID
    [System.Runtime.Versioning.SupportedOSPlatform("android26.0")]
    private static bool EnsureInstallPermission(Context context)
    {
        if (context.PackageManager!.CanRequestPackageInstalls()) return true;
        var settings = new Intent(Settings.ActionManageUnknownAppSources,
            Android.Net.Uri.Parse("package:" + context.PackageName));
        settings.AddFlags(ActivityFlags.NewTask);
        context.StartActivity(settings);
        return false;
    }
#endif
}
