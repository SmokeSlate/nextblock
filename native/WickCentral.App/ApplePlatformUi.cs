#if IOS || MACCATALYST
using Microsoft.Maui.Handlers;
using Microsoft.Maui.Platform;
using UIKit;
#if IOS
using Microsoft.Maui.Controls.Handlers.Compatibility;
using Microsoft.Maui.Controls.Platform.Compatibility;
#endif

namespace WickCentral.App;

internal static class ApplePlatformUi
{
    public static void Configure(IMauiHandlersCollection handlers)
    {
#if IOS
        handlers.AddHandler<HomeShell, WickShellRenderer>();
        ScrollViewHandler.Mapper.AppendToMapping("EdgeToEdgeGlassScroll", (handler, _) =>
        {
            handler.PlatformView.ContentInsetAdjustmentBehavior = UIScrollViewContentInsetAdjustmentBehavior.Never;
        });
#endif
        ImageHandler.Mapper.AppendToMapping("SfSymbol", ApplySfSymbol);
        ImageHandler.Mapper.AppendToMapping(nameof(Microsoft.Maui.IImage.Source), ApplySfSymbol);
    }

#if IOS
    public static async Task<bool> TryOpenUniversalLinkAsync(Uri uri)
    {
        try
        {
            var nsUrl = Foundation.NSUrl.FromString(uri.AbsoluteUri);
            if (nsUrl is null) return false;
            return await MainThread.InvokeOnMainThreadAsync(() =>
                UIApplication.SharedApplication.OpenUrlAsync(nsUrl, new UIApplicationOpenUrlOptions { UniversalLinksOnly = true }));
        }
        catch
        {
            return false;
        }
    }
#endif

    private static void ApplySfSymbol(IImageHandler handler, Microsoft.Maui.IImage view)
    {
        if (view is not BindableObject bindable) return;
        var name = SfSymbol.GetName(bindable);
        if (string.IsNullOrWhiteSpace(name)) return;
        var pointSize = (nfloat)SfSymbol.GetPointSize(bindable);
        var weight = SfSymbol.GetBold(bindable) ? UIImageSymbolWeight.Semibold : UIImageSymbolWeight.Medium;
        var config = UIImageSymbolConfiguration.Create(pointSize, weight);
        var image = UIImage.GetSystemImage(name, config) ?? UIImage.GetSystemImage(name);
        if (image is null) return;
        var platformView = handler.PlatformView;
        platformView.ContentMode = UIViewContentMode.ScaleAspectFit;
        platformView.Image = image.ImageWithRenderingMode(UIImageRenderingMode.AlwaysTemplate);
        var tint = SfSymbol.GetTintColor(bindable);
        if (tint is not null) platformView.TintColor = tint.ToPlatform();
    }
}

#if IOS
internal sealed class WickShellRenderer : ShellRenderer
{
    protected override IShellTabBarAppearanceTracker CreateTabBarAppearanceTracker() => new WickTabBarAppearanceTracker();

    private sealed class WickTabBarAppearanceTracker : ShellTabBarAppearanceTracker
    {
        private static readonly Dictionary<string, (string Normal, string Selected)> TabSymbols = new(StringComparer.OrdinalIgnoreCase)
        {
            ["Today"] = ("calendar", "calendar"),
            ["Work"] = ("checklist", "checklist"),
            ["Classes"] = ("books.vertical", "books.vertical.fill"),
            ["Lunch"] = ("fork.knife", "fork.knife"),
            ["Settings"] = ("gearshape", "gearshape.fill")
        };

        private static readonly Dictionary<(string Name, bool Selected), UIImage> SymbolCache = new();
        private WeakReference<UITabBarController>? trackedController;

        public WickTabBarAppearanceTracker()
        {
            Theme.Changed += OnThemeChanged;
        }

        private void OnThemeChanged()
        {
            if (trackedController is null || !trackedController.TryGetTarget(out var controller)) return;
            MainThread.BeginInvokeOnMainThread(() => ApplyLiquidGlassAndSymbols(controller));
        }

        public override void SetAppearance(UITabBarController controller, ShellAppearance appearance)
        {
            trackedController = new WeakReference<UITabBarController>(controller);
            base.SetAppearance(controller, appearance);
            ApplyLiquidGlassAndSymbols(controller);
        }

        public override void UpdateLayout(UITabBarController controller)
        {
            trackedController = new WeakReference<UITabBarController>(controller);
            base.UpdateLayout(controller);
            ApplyLiquidGlassAndSymbols(controller);
        }

        protected override void Dispose(bool disposing)
        {
            Theme.Changed -= OnThemeChanged;
            base.Dispose(disposing);
        }

        private static void ApplyLiquidGlassAndSymbols(UITabBarController controller)
        {
            var tabBar = controller.TabBar;
            tabBar.Translucent = true;
            tabBar.BackgroundImage = null;
            tabBar.ShadowImage = null;
            tabBar.BarTintColor = null;

            var accentColor = ResolveThemeColor("Accent", UIColor.SystemGreen);
            var mutedColor = ResolveThemeColor("Muted", UIColor.SecondaryLabel);

            tabBar.TintColor = accentColor;
            tabBar.UnselectedItemTintColor = mutedColor;

            var tabAppearance = new UITabBarAppearance();
            tabAppearance.ConfigureWithDefaultBackground();

            ConfigureItemAppearance(tabAppearance.StackedLayoutAppearance, accentColor, mutedColor);
            ConfigureItemAppearance(tabAppearance.InlineLayoutAppearance, accentColor, mutedColor);
            ConfigureItemAppearance(tabAppearance.CompactInlineLayoutAppearance, accentColor, mutedColor);

            tabBar.StandardAppearance = tabAppearance;
            tabBar.ScrollEdgeAppearance = tabAppearance;

            if (controller.ViewControllers is not null)
            {
                foreach (var child in controller.ViewControllers)
                {
                    child.EdgesForExtendedLayout = UIRectEdge.All;
                    child.ExtendedLayoutIncludesOpaqueBars = true;
                }
            }

            if (tabBar.Items is null) return;
            foreach (var item in tabBar.Items)
            {
                var title = item.Title ?? "";
                if (!TabSymbols.TryGetValue(title, out var names)) continue;
                var normalImg = GetCachedSymbol(names.Normal, selected: false);
                var selectedImg = GetCachedSymbol(names.Selected, selected: true);
                if (normalImg is not null && !ReferenceEquals(item.Image, normalImg))
                    item.Image = normalImg;
                if (selectedImg is not null && !ReferenceEquals(item.SelectedImage, selectedImg))
                    item.SelectedImage = selectedImg;
            }
        }

        private static void ConfigureItemAppearance(UITabBarItemAppearance itemAppearance, UIColor accent, UIColor muted)
        {
            itemAppearance.Selected.IconColor = accent;
            itemAppearance.Selected.TitleTextAttributes = new UIStringAttributes { ForegroundColor = accent };
            itemAppearance.Normal.IconColor = muted;
            itemAppearance.Normal.TitleTextAttributes = new UIStringAttributes { ForegroundColor = muted };
        }

        private static UIColor ResolveThemeColor(string key, UIColor fallback)
        {
            if (Application.Current?.Resources.TryGetValue(key, out var raw) == true && raw is Color color)
                return color.ToPlatform();
            return fallback;
        }

        private static UIImage? GetCachedSymbol(string name, bool selected)
        {
            var key = (name, selected);
            if (SymbolCache.TryGetValue(key, out var cached)) return cached;
            var config = UIImageSymbolConfiguration.Create((nfloat)18, selected ? UIImageSymbolWeight.Semibold : UIImageSymbolWeight.Medium);
            var img = (UIImage.GetSystemImage(name, config) ?? UIImage.GetSystemImage(name))?.ImageWithRenderingMode(UIImageRenderingMode.AlwaysTemplate);
            if (img is not null) SymbolCache[key] = img;
            return img;
        }
    }
}
#endif
#endif
