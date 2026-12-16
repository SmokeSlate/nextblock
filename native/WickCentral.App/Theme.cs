namespace WickCentral.App;

internal enum ColorTheme { Evergreen, RoseSage, DuskGold }
internal enum Appearance { System, Light, Dark }

internal static class Theme
{
    private const string ColorKey = "wickcentral.colorTheme";
    private const string AppearanceKey = "wickcentral.appearance";

    public static ColorTheme Palette { get; private set; } = ReadColor();
    public static Appearance Mode { get; private set; } = ReadAppearance();
    public static event Action? Changed;

    public static void Initialize(Application app)
    {
        app.UserAppTheme = Mode switch
        {
            Appearance.Light => AppTheme.Light,
            Appearance.Dark => AppTheme.Dark,
            _ => AppTheme.Unspecified
        };
        Apply(app);
        app.RequestedThemeChanged += (_, args) => Apply(app, args.RequestedTheme);
    }

    public static void SetColor(ColorTheme color)
    {
        Palette = color;
        Preferences.Default.Set(ColorKey, color.ToString());
        if (Application.Current is { } app) Apply(app);
    }

    public static void SetAppearance(Appearance appearance)
    {
        Mode = appearance;
        Preferences.Default.Set(AppearanceKey, appearance.ToString());
        if (Application.Current is not { } app) return;
        app.UserAppTheme = appearance switch
        {
            Appearance.Light => AppTheme.Light,
            Appearance.Dark => AppTheme.Dark,
            _ => AppTheme.Unspecified
        };
        Apply(app);
    }

    private static ColorTheme ReadColor() => Preferences.Default.Get(ColorKey, "Evergreen") switch
    {
        "RoseSage" or "Ember" => ColorTheme.RoseSage,
        "DuskGold" or "Ocean" => ColorTheme.DuskGold,
        _ => ColorTheme.Evergreen
    };

    private static Appearance ReadAppearance() => Enum.TryParse<Appearance>(Preferences.Default.Get(AppearanceKey, "System"), out var mode)
        && Enum.IsDefined(typeof(Appearance), mode) ? mode : Appearance.System;

    private static void Apply(Application app, AppTheme? requestedTheme = null)
    {
        var dark = app.UserAppTheme == AppTheme.Dark || app.UserAppTheme == AppTheme.Unspecified && (requestedTheme ?? app.RequestedTheme) == AppTheme.Dark;
        var palette = (Palette, dark) switch
        {
            (ColorTheme.RoseSage, false) => new PaletteColors("#F5F0F1", "#FFFAFB", "#EDE3E6", "#16302B", "#5F464B", "#88A096", "#5F464B", "#D4AFB9", "#FFFFFF", "#16302B", "#E3E6D9"),
            (ColorTheme.RoseSage, true) => new PaletteColors("#16302B", "#203B35", "#2C4840", "#F7F1F3", "#B1B6A6", "#526B61", "#D4AFB9", "#3C554C", "#16302B", "#5F464B", "#F1DCE3"),
            (ColorTheme.DuskGold, false) => new PaletteColors("#F9F8F8", "#FFFFFF", "#EDEDF3", "#272838", "#575870", "#7E7F9A", "#272838", "#F3DE8A", "#FFFFFF", "#272838", "#F3DE8A"),
            (ColorTheme.DuskGold, true) => new PaletteColors("#272838", "#323347", "#3D3E55", "#F9F8F8", "#CDD0E1", "#7E7F9A", "#F3DE8A", "#49475A", "#272838", "#1D1E2C", "#EB9486"),
            (_, false) => new PaletteColors("#F6F5F1", "#FFFEFA", "#EEEEE7", "#24352F", "#737C75", "#E2E5DC", "#254B42", "#E8EFE8", "#FFFFFF", "#254B42", "#D4E9DD"),
            _ => new PaletteColors("#17211E", "#202D27", "#2A3931", "#E6ECE4", "#A1B0A5", "#36483D", "#9DD9B4", "#1C3C32", "#10221A", "#1A4235", "#D4E9DD")
        };
        var r = app.Resources;
        r["Wordmark"] = ImageSource.FromFile(dark ? "nextblock_cream.png" : "nextblock_forest.png");
        var subjects = new[] { "#C8BBE0", "#A7C9E2", "#B6D6B1", "#EEC29B", "#E9B5AD", "#AFDAD6", "#EDDA92" };
        for (var i = 0; i < subjects.Length; i++)
            r[$"Block{(char)('A' + i)}"] = Color.FromArgb(subjects[i]).WithAlpha(dark ? 0.24f : 0.54f);
        r["Page"] = Color.FromArgb(palette.Page);
        r["Surface"] = Color.FromArgb(palette.Surface);
        r["SurfaceAlt"] = Color.FromArgb(palette.SurfaceAlt);
        r["Text"] = Color.FromArgb(palette.Text);
        r["Muted"] = Color.FromArgb(palette.Muted);
        r["Outline"] = Color.FromArgb(palette.Outline);
        r["OutlineBrush"] = new SolidColorBrush((Color)r["Outline"]);
        r["Accent"] = Color.FromArgb(palette.Accent);
        r["AccentBrush"] = new SolidColorBrush((Color)r["Accent"]);
        r["AccentSoft"] = Color.FromArgb(palette.AccentSoft);
        r["OnAccent"] = Color.FromArgb(palette.OnAccent);
        r["Hero"] = Color.FromArgb(palette.Hero);
        r["OnHero"] = Colors.White;
        r["OnHeroMuted"] = Color.FromArgb(palette.HeroMuted);
        r["Danger"] = Color.FromArgb(dark ? "#F2A9A1" : "#BB4C43");
        r["Input"] = Color.FromArgb(dark ? palette.SurfaceAlt : "#FFFFFF");
        r["Tab"] = Color.FromArgb(dark ? palette.Page : "#FFFFFF");
        r["SegmentTrack"] = Color.FromArgb((Palette, dark) switch
        {
            (ColorTheme.RoseSage, false) => "#EAE0E3",
            (ColorTheme.RoseSage, true) => "#1B3530",
            (ColorTheme.DuskGold, false) => "#E8E8F0",
            (ColorTheme.DuskGold, true) => "#2C2D40",
            (_, false) => "#E8EBE5",
            _ => "#1B2723"
        });
        r["SegmentThumb"] = Color.FromArgb((Palette, dark) switch
        {
            (ColorTheme.RoseSage, false) => "#FFFFFF",
            (ColorTheme.RoseSage, true) => "#304F47",
            (ColorTheme.DuskGold, false) => "#FFFFFF",
            (ColorTheme.DuskGold, true) => "#42445E",
            (_, false) => "#FFFFFF",
            _ => "#2E4037"
        });
        var iconVariant = $"{Palette.ToString().ToLowerInvariant()}_{(dark ? "dark" : "light")}";
        foreach (var kind in new[] { "advisory", "assembly", "free", "other", "lunch" })
            r[$"PeriodIcon_{kind}"] = ImageSource.FromFile($"period_{kind}_{iconVariant}.png");
        Changed?.Invoke();
    }

    private sealed record PaletteColors(string Page, string Surface, string SurfaceAlt, string Text,
        string Muted, string Outline, string Accent, string AccentSoft, string OnAccent, string Hero, string HeroMuted);
}
