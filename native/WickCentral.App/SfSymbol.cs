namespace WickCentral.App;

internal static class SfSymbol
{
    public static readonly BindableProperty NameProperty = BindableProperty.CreateAttached(
        "Name", typeof(string), typeof(SfSymbol), null, propertyChanged: OnPropertyChanged);

    public static readonly BindableProperty TintColorProperty = BindableProperty.CreateAttached(
        "TintColor", typeof(Color), typeof(SfSymbol), null, propertyChanged: OnPropertyChanged);

    public static readonly BindableProperty PointSizeProperty = BindableProperty.CreateAttached(
        "PointSize", typeof(double), typeof(SfSymbol), 16.0, propertyChanged: OnPropertyChanged);

    public static readonly BindableProperty BoldProperty = BindableProperty.CreateAttached(
        "Bold", typeof(bool), typeof(SfSymbol), false, propertyChanged: OnPropertyChanged);

    public static string? GetName(BindableObject view) => (string?)view.GetValue(NameProperty);
    public static void SetName(BindableObject view, string? value) => view.SetValue(NameProperty, value);

    public static Color? GetTintColor(BindableObject view) => (Color?)view.GetValue(TintColorProperty);
    public static void SetTintColor(BindableObject view, Color? value) => view.SetValue(TintColorProperty, value);

    public static double GetPointSize(BindableObject view) => (double)view.GetValue(PointSizeProperty);
    public static void SetPointSize(BindableObject view, double value) => view.SetValue(PointSizeProperty, value);

    public static bool GetBold(BindableObject view) => (bool)view.GetValue(BoldProperty);
    public static void SetBold(BindableObject view, bool value) => view.SetValue(BoldProperty, value);

    private static void OnPropertyChanged(BindableObject bindable, object oldValue, object newValue)
    {
        if (bindable is VisualElement element) element.Handler?.UpdateValue("SfSymbol");
    }
}
