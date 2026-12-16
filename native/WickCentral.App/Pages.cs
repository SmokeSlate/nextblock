using WickCentral.Core;
using Microsoft.Maui.Controls.Shapes;
using Microsoft.Maui.Dispatching;
using Microsoft.Maui.Layouts;
using System.Globalization;

namespace WickCentral.App;

internal sealed class SegmentedSwitch : Border
{
    private readonly (string Key, string Label)[] options;
    private readonly Func<string, Task> onSelected;
    private readonly Border thumb;
    private readonly Label[] labels;
    private readonly Grid track;
    private readonly Grid? todaySection;
    private readonly double todayTargetWidth;
    private bool todayVisible;
    private int selectedIndex;

    public SegmentedSwitch(
        (string Key, string Label)[] options,
        string initialKey,
        Func<string, Task> onSelected,
        bool compact = false,
        Func<Task>? onTodayTap = null,
        double? fixedTrackWidth = null)
    {
        this.options = options;
        this.onSelected = onSelected;
        selectedIndex = Math.Max(0, Array.FindIndex(options, o => o.Key == initialKey));

        var height = compact ? 38 : 36;
        StrokeThickness = 1;
        StrokeShape = new RoundRectangle { CornerRadius = new CornerRadius(height / 2.0) };
        Padding = new Thickness(2);
        HeightRequest = height;
        VerticalOptions = LayoutOptions.Center;
        this.SetDynamicResource(BackgroundColorProperty, "SegmentTrack");
        this.SetDynamicResource(StrokeProperty, "OutlineBrush");

        track = new Grid { ColumnSpacing = 0 };
        if (fixedTrackWidth is { } width) track.WidthRequest = width;
        else if (onTodayTap is not null) track.WidthRequest = compact ? 142 : 204;
        for (var i = 0; i < options.Length; i++) track.ColumnDefinitions.Add(new ColumnDefinition(GridLength.Star));

        thumb = new Border
        {
            StrokeThickness = 0,
            StrokeShape = new RoundRectangle { CornerRadius = new CornerRadius((height - 4) / 2.0) },
            HorizontalOptions = LayoutOptions.Start,
            VerticalOptions = LayoutOptions.Fill
        };
        thumb.SetDynamicResource(BackgroundColorProperty, "SegmentThumb");
        Grid.SetColumnSpan(thumb, options.Length);
        track.Children.Add(thumb);

        labels = new Label[options.Length];
        for (var i = 0; i < options.Length; i++)
        {
            var idx = i;
            var opt = options[i];
            var lbl = new Label
            {
                Text = opt.Label,
                FontSize = compact ? 11.5 : 13,
                FontAttributes = FontAttributes.Bold,
                HorizontalTextAlignment = TextAlignment.Center,
                VerticalTextAlignment = TextAlignment.Center,
                LineBreakMode = LineBreakMode.NoWrap,
                MaxLines = 1
            };
            labels[i] = lbl;
            var hit = new Border
            {
                BackgroundColor = Colors.Transparent,
                StrokeThickness = 0,
                Content = lbl,
                AutomationId = opt.Label
            };
            SemanticProperties.SetDescription(hit, opt.Label);
            hit.GestureRecognizers.Add(new TapGestureRecognizer
            {
                Command = new Command(async () =>
                {
                    if (selectedIndex == idx) return;
                    Ui.HapticClick();
                    Select(opt.Key, animate: true);
                    await this.onSelected(opt.Key);
                })
            });
            Grid.SetColumn(hit, i);
            track.Children.Add(hit);
        }

        if (onTodayTap is not null)
        {
            todayTargetWidth = compact ? 54 : 64;
            var todayLabel = new Label
            {
                Text = "Today",
                FontSize = compact ? 11.5 : 12.5,
                FontAttributes = FontAttributes.Bold,
                HorizontalTextAlignment = TextAlignment.Center,
                VerticalTextAlignment = TextAlignment.Center,
                LineBreakMode = LineBreakMode.NoWrap,
                MaxLines = 1
            };
            todayLabel.SetDynamicResource(Label.TextColorProperty, "Text");

            var todayHit = new Border
            {
                BackgroundColor = Colors.Transparent,
                StrokeThickness = 0,
                Padding = new Thickness(6, 0, 4, 0),
                Content = todayLabel,
                AutomationId = "Today"
            };
            SemanticProperties.SetDescription(todayHit, "Today");
            todayHit.GestureRecognizers.Add(new TapGestureRecognizer
            {
                Command = new Command(async () =>
                {
                    Ui.HapticClick();
                    _ = Ui.AnimateTap(todayHit);
                    await onTodayTap();
                })
            });

            var divider = new Border
            {
                WidthRequest = 1,
                HeightRequest = compact ? 14 : 16,
                StrokeThickness = 0,
                Opacity = 0.65,
                VerticalOptions = LayoutOptions.Center,
                Margin = new Thickness(2, 0, 4, 0)
            };
            divider.SetDynamicResource(BackgroundColorProperty, "Outline");

            todaySection = new Grid
            {
                ColumnDefinitions = new ColumnDefinitionCollection { new(GridLength.Star), new(GridLength.Auto) },
                WidthRequest = 0,
                Opacity = 0,
                IsClippedToBounds = true,
                IsVisible = false
            };
            todaySection.Children.Add(todayHit);
            Grid.SetColumn(divider, 1);
            todaySection.Children.Add(divider);

            var shell = new HorizontalStackLayout
            {
                Spacing = 0,
                Children = { todaySection, track }
            };
            Content = shell;
        }
        else
        {
            if (fixedTrackWidth is null) WidthRequest = compact ? 162 : 216;
            Content = track;
        }

        ApplyLabelColors();
        track.SizeChanged += (_, _) => PositionThumb(animate: false);
    }

    public void Select(string key, bool animate = true)
    {
        var idx = Array.FindIndex(options, o => o.Key == key);
        if (idx < 0) return;
        var changed = idx != selectedIndex;
        selectedIndex = idx;
        ApplyLabelColors();
        PositionThumb(animate && changed);
    }

    public void SetTodayVisible(bool show, bool animate = true)
    {
        if (todaySection is null || todayVisible == show) return;
        todayVisible = show;
        todaySection.AbortAnimation("TodayExpand");
        var inner = todaySection.Children.FirstOrDefault() as VisualElement;
        if (!animate)
        {
            todaySection.IsVisible = show;
            todaySection.WidthRequest = show ? todayTargetWidth : 0;
            todaySection.Opacity = show ? 1 : 0;
            if (inner is not null) inner.TranslationX = 0;
            return;
        }
        if (show) todaySection.IsVisible = true;
        var startW = Math.Max(0, todaySection.WidthRequest);
        var endW = show ? todayTargetWidth : 0;
        var startO = todaySection.Opacity;
        var endO = show ? 1.0 : 0.0;
        var startX = inner?.TranslationX ?? (show ? -10.0 : 0.0);
        var endX = show ? 0.0 : -10.0;
        var anim = new Animation(v =>
        {
            todaySection.WidthRequest = startW + (endW - startW) * v;
            todaySection.Opacity = startO + (endO - startO) * v;
            if (inner is not null) inner.TranslationX = startX + (endX - startX) * v;
        });
        anim.Commit(todaySection, "TodayExpand", 8, 280, Easing.CubicInOut, (_, _) =>
        {
            if (!todayVisible)
            {
                todaySection.IsVisible = false;
                todaySection.WidthRequest = 0;
            }
            if (inner is not null) inner.TranslationX = 0;
        });
    }

    private void ApplyLabelColors()
    {
        for (var i = 0; i < labels.Length; i++)
            labels[i].SetDynamicResource(Label.TextColorProperty, i == selectedIndex ? "Text" : "Muted");
    }

    private void PositionThumb(bool animate)
    {
        if (track.Width <= 0 || options.Length == 0) return;
        var segWidth = track.Width / options.Length;
        thumb.WidthRequest = segWidth;
        var targetX = selectedIndex * segWidth;
        if (!animate)
        {
            Microsoft.Maui.Controls.ViewExtensions.CancelAnimations(thumb);
            thumb.TranslationX = targetX;
            return;
        }
        Microsoft.Maui.Controls.ViewExtensions.CancelAnimations(thumb);
        _ = Ui.Translate(thumb, targetX, 0, 220, Easing.CubicOut);
    }
}

internal static class Ui
{
    public static async Task CloseCurrentModal(INavigation navigation, Page owner)
    {
        if (ReferenceEquals(navigation.ModalStack.LastOrDefault(), owner))
            await navigation.PopModalAsync();
    }

    public static Image Icon(string name, double size = 20, string tintKey = "Accent")
    {
        return new Image
        {
            Source = $"{name}.png",
            WidthRequest = size,
            HeightRequest = size,
            VerticalOptions = LayoutOptions.Center,
            Aspect = Aspect.AspectFit
        };
    }

    public static DateOnly StepDate(DateOnly current, string view, int step, bool skipWeekendsOnDay)
    {
        if (view == "month") return Weekday(current.AddMonths(step));
        if (view == "week") return current.AddDays(7 * step);
        var next = current.AddDays(step);
        if (skipWeekendsOnDay)
        {
            while (next.DayOfWeek is DayOfWeek.Saturday or DayOfWeek.Sunday)
                next = next.AddDays(step > 0 ? 1 : -1);
        }
        return next;
    }

    public static Image Symbol(string sfName, string fallbackPng, double size = 16, string tintKey = "Accent", bool bold = false)
    {
        var image = new Image
        {
            WidthRequest = size,
            HeightRequest = size,
            VerticalOptions = LayoutOptions.Center,
            HorizontalOptions = LayoutOptions.Center,
            Aspect = Aspect.AspectFit
        };
        image.Source = $"{fallbackPng}.png";
        return image;
    }

    public static Image PeriodIcon(string kind, bool current = false)
    {
        var image = new Image { WidthRequest = 20, HeightRequest = 20, VerticalOptions = LayoutOptions.Center, Aspect = Aspect.AspectFit };
        image.SetDynamicResource(Image.SourceProperty, $"PeriodIcon_{kind}");
        return image;
    }

    public static Border ActionPill(string text, string sfName, string fallbackPng, Func<Task> onTap, bool compact = false)
    {
        var label = new Label
        {
            Text = text,
            FontSize = compact ? 11.5 : 13,
            FontAttributes = FontAttributes.Bold,
            VerticalTextAlignment = TextAlignment.Center,
            LineBreakMode = LineBreakMode.NoWrap,
            MaxLines = 1
        };
        label.SetDynamicResource(Microsoft.Maui.Controls.Label.TextColorProperty, "Accent");
        var inner = new HorizontalStackLayout
        {
            Spacing = compact ? 5 : 7,
            HorizontalOptions = LayoutOptions.Center,
            VerticalOptions = LayoutOptions.Center,
            Children = { Symbol(sfName, fallbackPng, compact ? 12 : 14, "Accent", bold: true), label }
        };
        var pill = new Border
        {
            HeightRequest = compact ? 32 : 36,
            Padding = new Thickness(compact ? 9 : 13, 0),
            StrokeThickness = 0,
            StrokeShape = new RoundRectangle { CornerRadius = new CornerRadius(compact ? 12 : 14) },
            Content = inner,
            AutomationId = text
        };
        SemanticProperties.SetDescription(pill, text);
        pill.SetDynamicResource(Border.BackgroundColorProperty, "AccentSoft");
        pill.GestureRecognizers.Add(new TapGestureRecognizer
        {
            Command = new Command(async () =>
            {
                _ = AnimateTap(pill);
                await onTap();
            })
        });
        return pill;
    }

    public static Border IconCircleButton(string sfName, string fallbackPng, Func<Task> onTap, string automationId, double size = 32, string tintKey = "Accent", bool spinOnTap = false)
    {
        var icon = Symbol(sfName, fallbackPng, size * 0.5, tintKey, bold: true);
        var button = new Border
        {
            WidthRequest = size,
            HeightRequest = size,
            StrokeThickness = 1,
            StrokeShape = new RoundRectangle { CornerRadius = new CornerRadius(size / 2.0) },
            Content = icon,
            VerticalOptions = LayoutOptions.Center,
            AutomationId = automationId
        };
        SemanticProperties.SetDescription(button, automationId);
        button.SetDynamicResource(Border.BackgroundColorProperty, "Surface");
        button.SetDynamicResource(Border.StrokeProperty, "OutlineBrush");
        button.GestureRecognizers.Add(new TapGestureRecognizer
        {
            Command = new Command(async () =>
            {
                _ = AnimateTap(button);
                if (spinOnTap) _ = SpinIcon(icon);
                await onTap();
            })
        });
        return button;
    }

    public static Task Translate(VisualElement view, double x, double y, uint length, Easing? easing = null) =>
#if NET10_0_OR_GREATER
        view.TranslateToAsync(x, y, length, easing);
#else
        view.TranslateTo(x, y, length, easing);
#endif

    public static Task Fade(VisualElement view, double opacity, uint length, Easing? easing = null) =>
#if NET10_0_OR_GREATER
        view.FadeToAsync(opacity, length, easing);
#else
        view.FadeTo(opacity, length, easing);
#endif

    public static Task Scale(VisualElement view, double scale, uint length, Easing? easing = null) =>
#if NET10_0_OR_GREATER
        view.ScaleToAsync(scale, length, easing);
#else
        view.ScaleTo(scale, length, easing);
#endif

    public static Task Rotate(VisualElement view, double rotation, uint length, Easing? easing = null) =>
#if NET10_0_OR_GREATER
        view.RotateToAsync(rotation, length, easing);
#else
        view.RotateTo(rotation, length, easing);
#endif

    public static async Task AnimateTap(View view)
    {
        try
        {
            await Scale(view, 0.92, 65, Easing.CubicOut);
            await Scale(view, 1.0, 120, Easing.CubicOut);
        }
        catch { }
    }

    public static async Task SpinIcon(View view)
    {
        try
        {
            Microsoft.Maui.Controls.ViewExtensions.CancelAnimations(view);
            view.Rotation = 0;
            await Rotate(view, 360, 440, Easing.CubicInOut);
            view.Rotation = 0;
        }
        catch { }
    }

    public static async Task OpenExternalAppOrBrowser(Uri uri, Uri? fallbackUniversal = null)
    {
        await Browser.Default.OpenAsync(uri, BrowserLaunchMode.SystemPreferred);
    }

    public static void HapticClick()
    {
        try { HapticFeedback.Default.Perform(HapticFeedbackType.Click); }
        catch { }
    }

    public static void AnimateSwap(View view, int direction)
    {
        Microsoft.Maui.Controls.ViewExtensions.CancelAnimations(view);
        view.Opacity = 0.2;
        view.TranslationX = direction > 0 ? 48 : direction < 0 ? -48 : 0;
        view.TranslationY = direction == 0 ? 10 : 0;
        _ = Task.WhenAll(
            Fade(view, 1, 220, Easing.CubicOut),
            Translate(view, 0, 0, 260, Easing.CubicOut));
    }

    public static void AnimateCrossSlide(View? outgoing, View incoming, int direction, Action? onOutgoingDone = null)
    {
        var sign = direction > 0 ? 1 : direction < 0 ? -1 : 0;
        if (outgoing is not null && outgoing != incoming && sign != 0)
        {
            Microsoft.Maui.Controls.ViewExtensions.CancelAnimations(outgoing);
            outgoing.InputTransparent = true;
            _ = Task.WhenAll(
                Fade(outgoing, 0, 190, Easing.CubicOut),
                Translate(outgoing, -sign * 46, 0, 210, Easing.CubicOut))
                .ContinueWith(_ => MainThread.BeginInvokeOnMainThread(() =>
                {
                    if (outgoing.InputTransparent)
                    {
                        outgoing.IsVisible = false;
                        outgoing.Opacity = 1;
                        outgoing.TranslationX = 0;
                        outgoing.InputTransparent = false;
                        onOutgoingDone?.Invoke();
                    }
                }));
        }
        else if (outgoing is not null && outgoing != incoming)
        {
            outgoing.IsVisible = false;
            onOutgoingDone?.Invoke();
        }

        Microsoft.Maui.Controls.ViewExtensions.CancelAnimations(incoming);
        incoming.InputTransparent = false;
        incoming.IsVisible = true;
        incoming.Opacity = sign == 0 ? 0.25 : 0.12;
        incoming.TranslationX = sign * 58;
        incoming.TranslationY = sign == 0 ? 10 : 0;
        _ = Task.WhenAll(
            Fade(incoming, 1, 230, Easing.CubicOut),
            Translate(incoming, 0, 0, 270, Easing.CubicOut));
    }

    public static void AnimateFade(View view)
    {
        Microsoft.Maui.Controls.ViewExtensions.CancelAnimations(view);
        view.Opacity = 0.45;
        _ = Fade(view, 1, 170, Easing.CubicOut);
    }

    public static async Task ShowDatePickerModal(INavigation navigation, DateOnly current, string title, string subtitle, string confirmLabel, Func<DateOnly, Task> onSelected)
    {
        var picker = new DatePicker
        {
            Date = current.ToDateTime(TimeOnly.MinValue),
            Format = "dddd, MMMM d, yyyy",
            MaximumDate = DateTime.Today.AddYears(2),
            MinimumDate = DateTime.Today.AddYears(-2)
        };
        picker.SetDynamicResource(DatePicker.TextColorProperty, "Text");
        var page = new ContentPage { Title = title, Padding = new Thickness(24) };
        page.SetDynamicResource(ContentPage.BackgroundColorProperty, "Page");
        page.Content = new VerticalStackLayout
        {
            Spacing = 14,
            Children =
            {
                PageHeader(title, subtitle),
                Card(picker),
                Action(confirmLabel, async (_, _) =>
                {
                    var chosen = DateOnly.FromDateTime(Convert.ToDateTime(picker.Date));
                    await navigation.PopModalAsync();
                    await onSelected(chosen);
                }),
                QuietAction("Cancel", async (_, _) => await navigation.PopModalAsync())
            }
        };
        await navigation.PushModalAsync(page);
    }

    public static Image Wordmark(double width = 164)
    {
        var logo = new Image { WidthRequest = width, HeightRequest = width / 7.46, Aspect = Aspect.AspectFit, HorizontalOptions = LayoutOptions.Start };
        logo.SetDynamicResource(Image.SourceProperty, "Wordmark");
        SemanticProperties.SetDescription(logo, "Next Block");
        return logo;
    }

    public static Border BrandMark()
    {
        var mark = new Image
        {
            Source = "logo_mark.png",
            WidthRequest = 30,
            HeightRequest = 32,
            HorizontalOptions = LayoutOptions.Center,
            VerticalOptions = LayoutOptions.Center,
            Aspect = Aspect.AspectFit
        };
        var border = new Border { WidthRequest = 44, HeightRequest = 46, StrokeThickness = 0, StrokeShape = new RoundRectangle { CornerRadius = new CornerRadius(13) }, Content = mark };
        border.SetDynamicResource(Border.BackgroundColorProperty, "Hero");
        return border;
    }

    public static Label Heading(string text)
    {
        var phone = DeviceInfo.Current.Idiom == DeviceIdiom.Phone;
        var label = new Label { Text = text, FontFamily = "Georgia", FontSize = phone ? 21 : 24, Margin = phone ? new Thickness(0, 9, 0, 4) : new Thickness(0, 18, 0, 7) };
        label.SetDynamicResource(Microsoft.Maui.Controls.Label.TextColorProperty, "Text");
        return label;
    }

    public static View PageHeader(string title, string detail)
    {
        var phone = DeviceInfo.Current.Idiom == DeviceIdiom.Phone;
        var name = new Label { Text = title, FontFamily = "Georgia", FontSize = phone ? 28 : 36, LineBreakMode = LineBreakMode.WordWrap };
        name.SetDynamicResource(Microsoft.Maui.Controls.Label.TextColorProperty, "Text");
        var subtitle = Detail(detail);
        if (phone) subtitle.FontSize = 12;
        return new VerticalStackLayout { Spacing = phone ? 3 : 6, Margin = phone ? new Thickness(0, 0, 0, 7) : new Thickness(0, 4, 0, 18), Children = { name, subtitle } };
    }

    public static Label Label(string text)
    {
        var label = new Label { Text = text, FontSize = 16, LineBreakMode = LineBreakMode.WordWrap };
        label.SetDynamicResource(Microsoft.Maui.Controls.Label.TextColorProperty, "Text");
        return label;
    }

    public static Label AssignmentInstructions(string text)
    {
        var label = Label("");
        var formatted = new FormattedString();
        foreach (var part in AssignmentLinks.Parse(text))
        {
            var span = new Span { Text = part.Text };
            if (part.Url is { } url)
            {
                span.TextDecorations = TextDecorations.Underline;
                span.SetDynamicResource(Span.TextColorProperty, "Accent");
                span.GestureRecognizers.Add(new TapGestureRecognizer
                {
                    Command = new Command(async () => await Browser.Default.OpenAsync(url, BrowserLaunchMode.SystemPreferred))
                });
            }
            formatted.Spans.Add(span);
        }
        label.FormattedText = formatted;
        return label;
    }

    public static Label Detail(string text)
    {
        var label = new Label { Text = text, FontSize = 13, LineBreakMode = LineBreakMode.WordWrap };
        label.SetDynamicResource(Microsoft.Maui.Controls.Label.TextColorProperty, "Muted");
        return label;
    }

    public static Label Eyebrow(string text)
    {
        var label = new Label { Text = text.ToUpperInvariant(), FontSize = 11, FontAttributes = FontAttributes.Bold, CharacterSpacing = 1.4 };
        label.SetDynamicResource(Microsoft.Maui.Controls.Label.TextColorProperty, "Accent");
        return label;
    }

    public static Button Action(string text)
    {
        var button = new Button { Text = text, CornerRadius = 14, FontAttributes = FontAttributes.Bold, FontSize = 15, Padding = new Thickness(18, 12), MinimumHeightRequest = 48 };
        button.SetDynamicResource(Button.BackgroundColorProperty, "Accent");
        button.SetDynamicResource(Button.TextColorProperty, "OnAccent");
        return button;
    }

    public static Button Action(string text, EventHandler clicked)
    {
        var button = Action(text);
        button.Clicked += clicked;
        return button;
    }

    public static Button QuietAction(string text)
    {
        var button = new Button { Text = text, CornerRadius = 14, FontSize = 14, Padding = new Thickness(14, 10), MinimumHeightRequest = 42 };
        button.SetDynamicResource(Button.BackgroundColorProperty, "AccentSoft");
        button.SetDynamicResource(Button.TextColorProperty, "Accent");
        return button;
    }

    public static Button QuietAction(string text, EventHandler clicked)
    {
        var button = QuietAction(text);
        button.Clicked += clicked;
        return button;
    }

    public static Entry Input(string placeholder)
    {
        var phone = DeviceInfo.Current.Idiom == DeviceIdiom.Phone;
        var input = new Entry { Placeholder = placeholder, FontSize = phone ? 14 : 15, HeightRequest = phone ? 44 : 52 };
        input.SetDynamicResource(Entry.TextColorProperty, "Text");
        input.SetDynamicResource(Entry.PlaceholderColorProperty, "Muted");
        input.SetDynamicResource(Entry.BackgroundColorProperty, "Input");
        return input;
    }

    public static Border Card(params View[] contents)
    {
        var stack = new VerticalStackLayout { Spacing = 7 };
        foreach (var content in contents) stack.Children.Add(content);
        var card = new Border
        {
            StrokeThickness = PhoneDaybook.Enabled ? 0 : 1,
            StrokeShape = new RoundRectangle { CornerRadius = new CornerRadius(PhoneDaybook.Enabled ? 21 : 17) },
            Padding = PhoneDaybook.Enabled ? new Thickness(16) : new Thickness(20, 18),
            Margin = new Thickness(0, 0, 0, 7),
            Content = stack
        };
        card.SetDynamicResource(Border.StrokeProperty, "OutlineBrush");
        card.SetDynamicResource(Border.BackgroundColorProperty, "Surface");
        return card;
    }

    public static Border Banner(string kicker, string title, string detail)
    {
        var small = new Label { Text = kicker.ToUpperInvariant(), FontSize = 11, CharacterSpacing = 1.5, FontAttributes = FontAttributes.Bold };
        small.SetDynamicResource(Microsoft.Maui.Controls.Label.TextColorProperty, "OnHeroMuted");
        var large = new Label { Text = title, FontFamily = "Georgia", FontSize = 30, LineBreakMode = LineBreakMode.WordWrap };
        large.SetDynamicResource(Microsoft.Maui.Controls.Label.TextColorProperty, "OnHero");
        var sub = new Label { Text = detail, FontSize = 14, LineBreakMode = LineBreakMode.WordWrap };
        sub.SetDynamicResource(Microsoft.Maui.Controls.Label.TextColorProperty, "OnHeroMuted");
        var banner = new Border
        {
            StrokeThickness = 0,
            StrokeShape = new RoundRectangle { CornerRadius = new CornerRadius(24) },
            Padding = new Thickness(24, 26),
            Margin = new Thickness(0, 4, 0, 10),
            Content = new VerticalStackLayout { Spacing = 8, Children = { small, large, sub } }
        };
        banner.SetDynamicResource(Border.BackgroundColorProperty, "Hero");
        return banner;
    }

    public static Border PinnedHero(bool isCurrent, bool hasNext, string title, string detail, string? countdown, double? progress, out Label? countdownView, out ProgressBar? progressView, Func<Task<bool>>? onToggleLiveActivity = null, bool liveActivityActive = false, string? caption = null)
    {
        countdownView = null;
        progressView = null;
        var phone = DeviceInfo.Current.Idiom == DeviceIdiom.Phone;

        Border? MakeLivePill()
        {
            if (onToggleLiveActivity is null) return null;
            var active = liveActivityActive;
            var icon = Symbol("dot.radiowaves.left.and.right", "spark", 11.5, active ? "OnAccent" : "Accent", bold: true);
            var text = new Label
            {
                Text = active ? "Live on" : "Live",
                FontSize = 11,
                FontAttributes = FontAttributes.Bold,
                VerticalTextAlignment = TextAlignment.Center,
                LineBreakMode = LineBreakMode.NoWrap,
                MaxLines = 1
            };
            var pill = new Border
            {
                HeightRequest = 26,
                Padding = new Thickness(9, 0),
                StrokeThickness = 0,
                StrokeShape = new RoundRectangle { CornerRadius = new CornerRadius(13) },
                VerticalOptions = LayoutOptions.Center,
                AutomationId = "Toggle Live Activity",
                Content = new HorizontalStackLayout
                {
                    Spacing = 4,
                    VerticalOptions = LayoutOptions.Center,
                    Children = { icon, text }
                }
            };
            void Paint()
            {
                text.Text = active ? "Live on" : "Live";
                pill.SetDynamicResource(Border.BackgroundColorProperty, active ? "Accent" : "AccentSoft");
                text.SetDynamicResource(Microsoft.Maui.Controls.Label.TextColorProperty, active ? "OnAccent" : "Accent");
            }
            Paint();
            var busy = false;
            pill.GestureRecognizers.Add(new TapGestureRecognizer
            {
                Command = new Command(async () =>
                {
                    if (busy) return;
                    busy = true;
                    try
                    {
                        HapticClick();
                        _ = AnimateTap(pill);
                        active = await onToggleLiveActivity();
                        Paint();
                    }
                    finally { busy = false; }
                })
            });
            return pill;
        }

        if (phone)
            return PhoneDaybook.Feature(caption ?? (isCurrent ? "In class" : countdown is null ? "First period" : "Up next"),
                title, detail, countdown, out countdownView, MakeLivePill());

        if (!hasNext)
        {
            var clearTitle = new Label
            {
                Text = title,
                FontFamily = "Georgia",
                FontSize = phone ? 17 : 20,
                VerticalTextAlignment = TextAlignment.Center,
                LineBreakMode = LineBreakMode.TailTruncation,
                MaxLines = 1
            };
            clearTitle.SetDynamicResource(Microsoft.Maui.Controls.Label.TextColorProperty, "OnHero");
            var clearDetail = new Label
            {
                Text = string.IsNullOrWhiteSpace(detail) ? "All done" : detail,
                FontSize = phone ? 11.5 : 13,
                VerticalTextAlignment = TextAlignment.Center,
                HorizontalTextAlignment = TextAlignment.End,
                LineBreakMode = LineBreakMode.TailTruncation,
                MaxLines = 1
            };
            clearDetail.SetDynamicResource(Microsoft.Maui.Controls.Label.TextColorProperty, "OnHeroMuted");
            var livePill = MakeLivePill();
            var rightItems = new HorizontalStackLayout
            {
                Spacing = 8,
                VerticalOptions = LayoutOptions.Center,
                HorizontalOptions = LayoutOptions.End,
                Children = { clearDetail }
            };
            if (livePill is not null) rightItems.Children.Add(livePill);
            var strip = new Grid
            {
                ColumnDefinitions = new ColumnDefinitionCollection { new(GridLength.Star), new(GridLength.Auto) },
                ColumnSpacing = 10
            };
            strip.Children.Add(clearTitle);
            Grid.SetColumn(rightItems, 1);
            strip.Children.Add(rightItems);
            var clearCard = new Border
            {
                StrokeThickness = 0,
                StrokeShape = new RoundRectangle { CornerRadius = new CornerRadius(15) },
                Padding = phone ? new Thickness(14, 10) : new Thickness(18, 12),
                Content = strip
            };
            clearCard.SetDynamicResource(Border.BackgroundColorProperty, "Hero");
            return clearCard;
        }

        var content = new VerticalStackLayout { Spacing = phone ? 5 : 8 };
        var topRow = new Grid
        {
            ColumnDefinitions = new ColumnDefinitionCollection { new(GridLength.Star), new(GridLength.Auto) },
            ColumnSpacing = 8
        };
        var state = new Label
        {
            Text = isCurrent ? "IN CLASS" : countdown is null ? "FIRST PERIOD" : "UP NEXT",
            FontSize = 11, FontAttributes = FontAttributes.Bold, CharacterSpacing = 1.1,
            VerticalOptions = LayoutOptions.Center
        };
        state.SetDynamicResource(Microsoft.Maui.Controls.Label.TextColorProperty, "OnHeroMuted");
        topRow.Children.Add(state);
        var name = new Label
        {
            Text = title, FontFamily = "NextBlockDisplay", FontSize = phone ? 30 : 40,
            MaxLines = 2, LineBreakMode = LineBreakMode.TailTruncation
        };
        name.SetDynamicResource(Microsoft.Maui.Controls.Label.TextColorProperty, "OnHero");

        if (!string.IsNullOrWhiteSpace(countdown))
        {
            var time = new Label
            {
                Text = countdown,
                FontSize = phone ? 11.5 : 12.5,
                FontAttributes = FontAttributes.Bold,
                Padding = new Thickness(9, 4),
                LineBreakMode = LineBreakMode.NoWrap,
                MaxLines = 1
            };
            countdownView = time;
            time.SetDynamicResource(Microsoft.Maui.Controls.Label.TextColorProperty, "Accent");
            var pill = new Border
            {
                StrokeThickness = 0,
                StrokeShape = new RoundRectangle { CornerRadius = new CornerRadius(11) },
                VerticalOptions = LayoutOptions.Center,
                Content = time
            };
            pill.SetDynamicResource(Border.BackgroundColorProperty, "AccentSoft");
            Grid.SetColumn(pill, 1);
            topRow.Children.Add(pill);
        }

        content.Children.Add(topRow);
        content.Children.Add(name);

        var location = new Label
        {
            Text = detail,
            FontSize = phone ? 14 : 16,
            VerticalTextAlignment = TextAlignment.Center,
            LineBreakMode = LineBreakMode.TailTruncation,
            MaxLines = 1
        };
        location.SetDynamicResource(Microsoft.Maui.Controls.Label.TextColorProperty, "OnHeroMuted");
        var heroLivePill = MakeLivePill();
        if (heroLivePill is not null)
        {
            var detailRow = new Grid
            {
                ColumnDefinitions = new ColumnDefinitionCollection { new(GridLength.Star), new(GridLength.Auto) },
                ColumnSpacing = 8
            };
            detailRow.Children.Add(location);
            Grid.SetColumn(heroLivePill, 1);
            detailRow.Children.Add(heroLivePill);
            content.Children.Add(detailRow);
        }
        else
        {
            content.Children.Add(location);
        }

        if (progress is { } value)
        {
            var bar = new ProgressBar
            {
                Progress = Math.Clamp(value, 0, 1),
                HeightRequest = 4,
                Margin = new Thickness(0, 2, 0, 0)
            };
            progressView = bar;
            bar.SetDynamicResource(ProgressBar.ProgressColorProperty, "OnHero");
            bar.SetDynamicResource(ProgressBar.BackgroundColorProperty, "OnHeroMuted");
            content.Children.Add(bar);
        }

        var campus = new Image
        {
            Source = "daybook_campus.png", Aspect = Aspect.AspectFit, InputTransparent = true,
            WidthRequest = phone ? 164 : 290, HeightRequest = phone ? 81 : 143,
            HorizontalOptions = LayoutOptions.End, VerticalOptions = LayoutOptions.End,
            Opacity = phone ? 0.4 : 0.8
        };
        content.Padding = phone ? new Thickness(17, 13) : new Thickness(24, 21);
        var card = new Border
        {
            StrokeThickness = 0,
            StrokeShape = new RoundRectangle { CornerRadius = new CornerRadius(19) },
            Content = new Grid { Children = { campus, content } }
        };
        card.SetDynamicResource(Border.BackgroundColorProperty, "Hero");
        return card;
    }

    public static Border Empty(string title, string detail) => Card(new VerticalStackLayout
    {
        Spacing = 6,
        Padding = new Thickness(0, 12),
        Children = { Label(title), Detail(detail) }
    });

    public static Grid Columns(View primary, View secondary)
    {
        var grid = new Grid { ColumnSpacing = 22, RowSpacing = 12 };
        grid.Children.Add(primary);
        grid.Children.Add(secondary);
        bool? wide = null;
        grid.SizeChanged += (_, _) => Arrange();
        Arrange();
        return grid;

        void Arrange()
        {
            var next = grid.Width >= 760;
            if (wide == next) return;
            wide = next;
            grid.ColumnDefinitions.Clear();
            grid.RowDefinitions.Clear();
            grid.ColumnDefinitions.Add(new ColumnDefinition(GridLength.Star));
            if (next) grid.ColumnDefinitions.Add(new ColumnDefinition(new GridLength(292)));
            grid.RowDefinitions.Add(new RowDefinition(GridLength.Auto));
            if (!next) grid.RowDefinitions.Add(new RowDefinition(GridLength.Auto));
            Grid.SetColumn(secondary, next ? 1 : 0);
            Grid.SetRow(secondary, next ? 0 : 1);
        }
    }

    public static Grid CardGrid(IReadOnlyList<View> cards)
    {
        var grid = new Grid { ColumnSpacing = 14, RowSpacing = 6 };
        foreach (var card in cards) grid.Children.Add(card);
        bool? wide = null;
        grid.SizeChanged += (_, _) => Arrange();
        Arrange();
        return grid;

        void Arrange()
        {
            var next = grid.Width >= 720;
            if (wide == next) return;
            wide = next;
            grid.ColumnDefinitions.Clear();
            grid.RowDefinitions.Clear();
            grid.ColumnDefinitions.Add(new ColumnDefinition(GridLength.Star));
            if (next) grid.ColumnDefinitions.Add(new ColumnDefinition(GridLength.Star));
            for (var row = 0; row < (cards.Count + (next ? 1 : 0)) / (next ? 2 : 1); row++)
                grid.RowDefinitions.Add(new RowDefinition(GridLength.Auto));
            for (var index = 0; index < cards.Count; index++)
            {
                Grid.SetColumn(cards[index], next ? index % 2 : 0);
                Grid.SetRow(cards[index], next ? index / 2 : index);
            }
        }
    }

    public static DateOnly Weekday(DateOnly date)
    {
        if (date.DayOfWeek == DayOfWeek.Saturday) return date.Day == 1 ? date.AddDays(2) : date.AddDays(-1);
        if (date.DayOfWeek == DayOfWeek.Sunday) return date.AddDays(1).Month == date.Month ? date.AddDays(1) : date.AddDays(-2);
        return date;
    }

    public static DateOnly WeekMonday(DateOnly date) => date.AddDays(-(((int)date.DayOfWeek + 6) % 7));

    public static IReadOnlyList<DateOnly> MonthDates(DateOnly selected)
    {
        var first = new DateOnly(selected.Year, selected.Month, 1);
        var last = first.AddMonths(1).AddDays(-1);
        var start = WeekMonday(first);
        var end = WeekMonday(last).AddDays(6);
        return Enumerable.Range(0, end.DayNumber - start.DayNumber + 1).Select(start.AddDays).ToList();
    }

    public static IReadOnlyList<DateOnly> MonthWeekdays(DateOnly selected)
    {
        return MonthDates(selected).Where(on => on.DayOfWeek is not DayOfWeek.Saturday and not DayOfWeek.Sunday).ToList();
    }

    public static View WeekStrip(DateOnly selected, Func<int, Task> move, Func<DateOnly, Task> choose)
    {
        if (PhoneDaybook.Enabled) return PhoneDaybook.Dates(selected, choose);
        var grid = new Grid { ColumnSpacing = 3, HeightRequest = 34 };
        var today = SchoolClock.Today();

        static Border NavArrow(string sfName, string fallbackGlyph, Func<Task> onTap, string label)
        {
            var icon = new Label
            {
                Text = fallbackGlyph,
                FontSize = 16,
                FontAttributes = FontAttributes.Bold,
                HorizontalTextAlignment = TextAlignment.Center,
                VerticalTextAlignment = TextAlignment.Center
            };
            icon.SetDynamicResource(Microsoft.Maui.Controls.Label.TextColorProperty, "Muted");
            var hit = new Border
            {
                WidthRequest = 24,
                HeightRequest = 32,
                StrokeThickness = 0,
                BackgroundColor = Colors.Transparent,
                StrokeShape = new RoundRectangle { CornerRadius = new CornerRadius(12) },
                Content = icon,
                AutomationId = label
            };
            SemanticProperties.SetDescription(hit, label);
            hit.GestureRecognizers.Add(new TapGestureRecognizer
            {
                Command = new Command(async () =>
                {
                    _ = AnimateTap(hit);
                    await onTap();
                })
            });
            return hit;
        }

        var previous = NavArrow("chevron.left", "‹", () => move(-1), "Previous week");
        var next = NavArrow("chevron.right", "›", () => move(1), "Next week");

        bool? compact = null;
        grid.SizeChanged += (_, _) => Arrange(grid.Width < 560);
        Arrange(DeviceInfo.Current.Idiom == DeviceIdiom.Phone);
        return grid;

        void Arrange(bool hideWeekends)
        {
            if (compact == hideWeekends) return;
            compact = hideWeekends;
            var start = WeekMonday(selected);
            var count = hideWeekends ? 5 : 7;
            grid.Children.Clear();
            grid.ColumnDefinitions.Clear();
            grid.ColumnDefinitions.Add(new ColumnDefinition(new GridLength(24)));
            for (var index = 0; index < count; index++) grid.ColumnDefinitions.Add(new ColumnDefinition(GridLength.Star));
            grid.ColumnDefinitions.Add(new ColumnDefinition(new GridLength(24)));
            Grid.SetColumn(next, count + 1);
            grid.Children.Add(previous);
            grid.Children.Add(next);
            for (var index = 0; index < count; index++)
            {
                var on = start.AddDays(index);
                var active = on == selected;
                var isToday = on == today;
                var colorKey = active ? "OnAccent" : isToday ? "Accent" : "Muted";
                var weekday = new Label
                {
                    Text = on.ToString("ddd"),
                    FontSize = 10.5,
                    FontAttributes = active || isToday ? FontAttributes.Bold : FontAttributes.None,
                    MaxLines = 1,
                    LineBreakMode = LineBreakMode.NoWrap,
                    VerticalTextAlignment = TextAlignment.Center
                };
                var number = new Label
                {
                    Text = on.Day.ToString(),
                    FontSize = 12,
                    FontAttributes = FontAttributes.Bold,
                    MaxLines = 1,
                    LineBreakMode = LineBreakMode.NoWrap,
                    VerticalTextAlignment = TextAlignment.Center
                };
                weekday.SetDynamicResource(Microsoft.Maui.Controls.Label.TextColorProperty, colorKey);
                number.SetDynamicResource(Microsoft.Maui.Controls.Label.TextColorProperty, colorKey);

                var chipContent = new HorizontalStackLayout
                {
                    Spacing = 3,
                    HorizontalOptions = LayoutOptions.Center,
                    VerticalOptions = LayoutOptions.Center,
                    Children = { weekday, number }
                };
                var tile = new Border
                {
                    Content = chipContent,
                    HeightRequest = 32,
                    StrokeThickness = 0,
                    StrokeShape = new RoundRectangle { CornerRadius = new CornerRadius(16) }
                };
                if (active) tile.SetDynamicResource(Border.BackgroundColorProperty, "Accent");
                else if (isToday) tile.SetDynamicResource(Border.BackgroundColorProperty, "AccentSoft");
                else tile.BackgroundColor = Colors.Transparent;

                tile.GestureRecognizers.Add(new TapGestureRecognizer
                {
                    Command = new Command(async () =>
                    {
                        _ = AnimateTap(tile);
                        await choose(on);
                    })
                });
                Grid.SetColumn(tile, index + 1);
                grid.Children.Add(tile);
            }
        }
    }

    public static View PlannerBoard(IReadOnlyList<View> cards, int selected)
    {
        var row = new HorizontalStackLayout { Spacing = 7, VerticalOptions = LayoutOptions.Start };
        foreach (var card in cards) row.Children.Add(card);
        var board = new ScrollView { Orientation = ScrollOrientation.Horizontal, Content = row };
        double lastWidth = 0;
        board.SizeChanged += (_, _) =>
        {
            if (board.Width <= 0 || Math.Abs(lastWidth - board.Width) < 1) return;
            lastWidth = board.Width;
            var visible = lastWidth >= 545 ? 5 : 3;
            var width = Math.Max(86, (lastWidth - (visible - 1) * row.Spacing) / visible);
            foreach (var card in cards) card.WidthRequest = width;
            var first = visible == 5 && selected < 5 ? 0 : Math.Clamp(selected - visible / 2, 0, Math.Max(0, cards.Count - visible));
            board.Dispatcher.Dispatch(() => _ = board.ScrollToAsync(first * (width + row.Spacing), 0, false));
        };
        return board;
    }

    public static View WeekBoard(IReadOnlyList<View> cards)
    {
        var grid = new Grid { ColumnSpacing = 9, RowSpacing = 10 };
        foreach (var card in cards) grid.Children.Add(card);
        if (OperatingSystem.IsWindows())
        {
            var columns = 0;
            grid.SizeChanged += (_, _) => ArrangeDesktop(grid.Width);
            ArrangeDesktop(0);
            return grid;

            void ArrangeDesktop(double width)
            {
                var nextColumns = width >= 1050 ? 7 : width >= 640 ? 4 : width >= 360 ? 2 : 1;
                if (columns == nextColumns) return;
                columns = nextColumns;
                grid.ColumnDefinitions.Clear();
                grid.RowDefinitions.Clear();
                for (var index = 0; index < columns; index++)
                    grid.ColumnDefinitions.Add(new ColumnDefinition(GridLength.Star));
                for (var index = 0; index < cards.Count; index++)
                {
                    if (index % columns == 0) grid.RowDefinitions.Add(new RowDefinition(GridLength.Auto));
                    Grid.SetColumn(cards[index], index % columns);
                    Grid.SetRow(cards[index], index / columns);
                }
            }
        }

        var viewport = new ScrollView { Orientation = ScrollOrientation.Horizontal, Content = grid, HorizontalScrollBarVisibility = ScrollBarVisibility.Default };
        bool? compact = null;
        viewport.SizeChanged += (_, _) => Arrange(viewport.Width < 720);
        Arrange(DeviceInfo.Current.Idiom == DeviceIdiom.Phone);
        return viewport;

        void Arrange(bool hideWeekends)
        {
            if (compact == hideWeekends) return;
            compact = hideWeekends;
            var count = hideWeekends ? 5 : 7;
            grid.ColumnDefinitions.Clear();
            grid.RowDefinitions.Clear();
            for (var index = 0; index < (hideWeekends ? 1 : count); index++) grid.ColumnDefinitions.Add(new ColumnDefinition(GridLength.Star));
            for (var index = 0; index < (hideWeekends ? count : 1); index++) grid.RowDefinitions.Add(new RowDefinition(GridLength.Auto));
            grid.MinimumWidthRequest = hideWeekends ? 0 : 1200;
            for (var index = 0; index < cards.Count; index++)
            {
                cards[index].IsVisible = index < count;
                Grid.SetColumn(cards[index], hideWeekends ? 0 : index);
                Grid.SetRow(cards[index], hideWeekends ? index : 0);
            }
        }
    }

    public static View MonthBoard(IReadOnlyList<View> cards)
    {
        var grid = new Grid { ColumnSpacing = 7, RowSpacing = 7 };
        var headings = new List<View>();
        for (var column = 0; column < 7; column++)
        {
            var heading = Eyebrow(new[] { "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun" }[column]);
            heading.HorizontalTextAlignment = TextAlignment.Center;
            Grid.SetColumn(heading, column);
            grid.Children.Add(heading);
            headings.Add(heading);
        }
        for (var index = 0; index < cards.Count; index++)
        {
            grid.Children.Add(cards[index]);
        }
        var viewport = new ScrollView { Orientation = ScrollOrientation.Horizontal, Content = grid, HorizontalScrollBarVisibility = ScrollBarVisibility.Default };
        Arrange(DeviceInfo.Current.Idiom == DeviceIdiom.Phone);
        return viewport;

        void Arrange(bool hideWeekends)
        {
            grid.ColumnDefinitions.Clear();
            grid.RowDefinitions.Clear();
            for (var column = 0; column < (hideWeekends ? 5 : 7); column++) grid.ColumnDefinitions.Add(new ColumnDefinition(GridLength.Star));
            for (var row = 0; row <= cards.Count / 7; row++) grid.RowDefinitions.Add(new RowDefinition(GridLength.Auto));
            grid.MinimumWidthRequest = hideWeekends ? DeviceInfo.Current.Idiom == DeviceIdiom.Phone ? 0 : 570 : 770;
            grid.ColumnSpacing = grid.RowSpacing = hideWeekends && DeviceInfo.Current.Idiom == DeviceIdiom.Phone ? 4 : 7;
            for (var column = 0; column < headings.Count; column++)
            {
                headings[column].IsVisible = !hideWeekends || column < 5;
                Grid.SetColumn(headings[column], hideWeekends && column >= 5 ? 0 : column);
            }
            for (var index = 0; index < cards.Count; index++)
            {
                var column = index % 7;
                cards[index].IsVisible = !hideWeekends || column < 5;
                Grid.SetColumn(cards[index], hideWeekends && column >= 5 ? 0 : column);
                Grid.SetRow(cards[index], index / 7 + 1);
            }
        }
    }

    public static Grid CalendarWithDetail(View calendar, View detail)
    {
        var grid = new Grid { ColumnSpacing = 18, RowSpacing = 12 };
        grid.Children.Add(calendar);
        grid.Children.Add(detail);
        bool? wide = null;
        grid.SizeChanged += (_, _) => Arrange();
        Arrange();
        return grid;

        void Arrange()
        {
            var next = grid.Width >= 1480;
            if (wide == next) return;
            wide = next;
            grid.ColumnDefinitions.Clear();
            grid.RowDefinitions.Clear();
            grid.ColumnDefinitions.Add(new ColumnDefinition(GridLength.Star));
            if (next) grid.ColumnDefinitions.Add(new ColumnDefinition(new GridLength(310)));
            grid.RowDefinitions.Add(new RowDefinition(GridLength.Auto));
            if (!next) grid.RowDefinitions.Add(new RowDefinition(GridLength.Auto));
            Grid.SetColumn(detail, next ? 1 : 0);
            Grid.SetRow(detail, next ? 0 : 1);
        }
    }

    public static Border CompactDay(DateOnly on, DateOnly selected, bool inMonth, params View[] content) =>
        CompactDay(on, selected, inMonth, false, content);

    public static Border CompactDay(DateOnly on, DateOnly selected, bool inMonth, bool compact, params View[] content)
    {
        var stack = new VerticalStackLayout { Spacing = compact ? 2 : 7 };
        var number = Label(on.Day.ToString());
        number.FontSize = compact ? 15 : 19;
        number.FontAttributes = FontAttributes.Bold;
        number.SetDynamicResource(Microsoft.Maui.Controls.Label.TextColorProperty, inMonth ? "Text" : "Muted");
        stack.Children.Add(number);
        foreach (var item in content) stack.Children.Add(item);
        var card = new Border { Content = stack, Padding = compact ? new Thickness(5, 6) : new Thickness(12, 10), MinimumHeightRequest = compact ? 76 : 106, StrokeThickness = 1, StrokeShape = new RoundRectangle { CornerRadius = new CornerRadius(13) } };
        card.SetDynamicResource(Border.BackgroundColorProperty, "Surface");
        card.SetDynamicResource(Border.StrokeProperty, on == selected ? "AccentBrush" : "OutlineBrush");
        return card;
    }

    public static string DateTimeLabel(string? value) => DateTimeOffset.TryParse(value, out var date)
        ? date.ToLocalTime().ToString("MMM d, h:mm tt") : "No due date";

    public static string ClockTime(string value) => TimeOnly.TryParse(value, CultureInfo.InvariantCulture, DateTimeStyles.None, out var time)
        ? time.ToString("h:mm tt", CultureInfo.InvariantCulture) : value;

    public static string ClockRange(string start, string end) => $"{ClockTime(start)}–{ClockTime(end)}";

    public static Border PeriodRow(ScheduleSlot slot, string name, string? room, bool current, bool past, out View? chevronView)
    {
        chevronView = null;
        var phone = DeviceInfo.Current.Idiom == DeviceIdiom.Phone;
        if (phone) return PhoneDaybook.Period(slot, name, room, current, past, out chevronView);
        var lunchPeriod = slot.Type == "lunch" || slot.ContainsLunch;

        View badgeContent;
        if (lunchPeriod) badgeContent = PeriodIcon("lunch", current);
        else if (slot.Type == "class")
        {
            var letter = new Label
            {
                Text = slot.Block ?? "·",
                FontSize = phone ? 15 : 16,
                FontAttributes = FontAttributes.Bold,
                HorizontalTextAlignment = TextAlignment.Center,
                VerticalTextAlignment = TextAlignment.Center
            };
            letter.SetDynamicResource(Microsoft.Maui.Controls.Label.TextColorProperty, current ? "OnAccent" : "Accent");
            badgeContent = letter;
        }
        else badgeContent = PeriodIcon(slot.Type switch
        {
            "advisory" => "advisory",
            "assembly" => "assembly",
            "free" => "free",
            _ => "other"
        }, current);

        var badgeSize = phone ? 32 : 35;
        var badge = new Border
        {
            WidthRequest = badgeSize,
            HeightRequest = badgeSize,
            StrokeThickness = 0,
            StrokeShape = new RoundRectangle { CornerRadius = new CornerRadius(10) },
            VerticalOptions = LayoutOptions.Center,
            Content = badgeContent
        };
        badge.SetDynamicResource(Border.BackgroundColorProperty, current ? "Accent" : slot.Block is { Length: 1 } block ? $"Block{block}" : "AccentSoft");

        var title = Label(name);
        title.FontSize = phone ? 14 : 15;
        title.FontAttributes = FontAttributes.Bold;
        title.LineBreakMode = LineBreakMode.TailTruncation;
        title.MaxLines = 2;

        var info = new VerticalStackLayout { Spacing = 2, VerticalOptions = LayoutOptions.Center, Children = { title } };
        if (slot.Type == "class")
        {
            var sub = Detail(string.IsNullOrWhiteSpace(room) ? "Class period" : room.Any(char.IsLetter) ? room : $"Room {room}");
            sub.FontSize = phone ? 12 : 13;
            sub.LineBreakMode = LineBreakMode.TailTruncation;
            sub.MaxLines = 1;
            info.Children.Add(sub);
        }
        else if (lunchPeriod)
        {
            var sub = Detail("Choose lunch order");
            sub.FontSize = phone ? 12 : 13;
            sub.LineBreakMode = LineBreakMode.TailTruncation;
            sub.MaxLines = 1;
            info.Children.Add(sub);
        }

        var start = new Label
        {
            Text = ClockTime(slot.Start),
            FontSize = phone ? 12 : 13,
            FontAttributes = FontAttributes.Bold,
            HorizontalTextAlignment = TextAlignment.End,
            LineBreakMode = LineBreakMode.NoWrap,
            MaxLines = 1,
            Opacity = 0.92
        };
        start.SetDynamicResource(Microsoft.Maui.Controls.Label.TextColorProperty, "Text");

        var end = new Label
        {
            Text = ClockTime(slot.End),
            FontSize = phone ? 11 : 12,
            HorizontalTextAlignment = TextAlignment.End,
            LineBreakMode = LineBreakMode.NoWrap,
            MaxLines = 1
        };
        end.SetDynamicResource(Microsoft.Maui.Controls.Label.TextColorProperty, "Muted");

        var time = new VerticalStackLayout
        {
            Spacing = 1,
            VerticalOptions = LayoutOptions.Center,
            HorizontalOptions = LayoutOptions.End,
            Children = { start }
        };
        if (!string.IsNullOrWhiteSpace(slot.Transition))
        {
            var mid = new Label
            {
                Text = ClockTime(slot.Transition),
                FontSize = phone ? 10.5 : 11.5,
                FontAttributes = FontAttributes.Bold,
                HorizontalTextAlignment = TextAlignment.End,
                LineBreakMode = LineBreakMode.NoWrap,
                MaxLines = 1
            };
            mid.SetDynamicResource(Microsoft.Maui.Controls.Label.TextColorProperty, "Accent");
            time.Children.Add(mid);
        }
        time.Children.Add(end);

        var layout = new Grid
        {
            ColumnDefinitions = new ColumnDefinitionCollection
            {
                new(GridLength.Auto), new(badgeSize), new(GridLength.Star), new(GridLength.Auto)
            },
            ColumnSpacing = phone ? 10 : 14
        };
        layout.Children.Add(time);
        Grid.SetColumn(badge, 1);
        layout.Children.Add(badge);
        Grid.SetColumn(info, 2);
        layout.Children.Add(info);
        if (lunchPeriod || current)
        {
            var marker = lunchPeriod ? (View)Symbol("chevron.right", "info", 14, "Muted", bold: true) : Eyebrow("NOW");
            marker.VerticalOptions = LayoutOptions.Center;
            if (lunchPeriod) chevronView = marker;
            Grid.SetColumn(marker, 3);
            layout.Children.Add(marker);
        }
        var rule = new BoxView { HeightRequest = 1, Margin = new Thickness(0, 8, 0, 0) };
        rule.SetDynamicResource(BoxView.ColorProperty, "Outline");
        return new Border
        {
            StrokeThickness = 0,
            Padding = new Thickness(1, 7, 1, 0),
            Content = new VerticalStackLayout { Children = { layout, rule } },
            Opacity = past ? 0.78 : 1
        };

    }
}

public sealed class SplashPage : ContentPage
{
    public SplashPage()
    {
        BackgroundColor = Color.FromArgb("#254B42");
        var logo = new Image
        {
            Source = "logo_mark.png",
            WidthRequest = 116,
            HeightRequest = 116,
            Aspect = Aspect.AspectFit,
            HorizontalOptions = LayoutOptions.Center,
            VerticalOptions = LayoutOptions.Center
        };
        var root = new Grid
        {
            BackgroundColor = Color.FromArgb("#254B42"),
            Children = { logo }
        };
        Content = root;
    }
}

public sealed class ConnectPage : ContentPage
{
    public ConnectPage(NativeSignIn attempts, NativeOAuth oauth, Action connected)
    {
        Title = "Sign in";
        NavigationPage.SetHasNavigationBar(this, false);
        this.SetDynamicResource(BackgroundColorProperty, "Page");
        var token = Ui.Input("wc_pat_...");
        token.IsPassword = true;
        token.ClearButtonVisibility = ClearButtonVisibility.WhileEditing;
        var status = Ui.Detail("Checking sign-in options…");
        var signInChoices = new VerticalStackLayout { Spacing = 8 };
        var connect = Ui.Action("Connect");
        var showToken = Ui.QuietAction("Use a personal API token");
        Disappearing += (_, _) => attempts.Cancel();
        async Task Submit(Button source, Func<Task<bool>> begin)
        {
            if (attempts.Busy) return;
            var label = source.Text;
            var school = source != connect;
            connect.IsEnabled = token.IsEnabled = showToken.IsEnabled = false;
            foreach (var choice in signInChoices.Children.OfType<Button>()) choice.IsEnabled = choice == source;
            if (school) source.Text = "Cancel sign-in";
            status.Text = school ? "Opening Next Block..." : "Connecting...";
            try
            {
                if (await begin())
                {
                    token.Text = "";
                    connected();
                }
                else status.Text = "Sign in was cancelled.";
            }
            catch (OperationCanceledException) { status.Text = "Sign in timed out. Try again."; }
            catch (Exception error) { status.Text = error.Message; }
            finally
            {
                source.Text = label;
                connect.IsEnabled = token.IsEnabled = showToken.IsEnabled = true;
                foreach (var choice in signInChoices.Children.OfType<Button>()) choice.IsEnabled = true;
            }
        }
        void AddSignInChoice(string provider, string label)
        {
            var signIn = Ui.Action(label);
            signIn.IsEnabled = !attempts.Busy;
            signInChoices.Children.Add(signIn);
            signIn.Clicked += async (_, _) =>
            {
                if (attempts.Busy) { attempts.Cancel(); return; }
                await Submit(signIn, () => attempts.WithSchool(ct =>
                    oauth.SignIn(provider, message => status.Text = message, ct)));
            };
        }
        Loaded += async (_, _) =>
        {
            if (signInChoices.Children.Count > 0) return;
            status.Text = "Checking sign-in options…";
            try
            {
                using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(8));
                var choices = await oauth.SignInChoices(timeout.Token);
                if (signInChoices.Children.Count == 0)
                    foreach (var choice in choices) AddSignInChoice(choice.Provider, choice.Label);
            }
            catch
            {
                if (signInChoices.Children.Count == 0) AddSignInChoice("", "Continue with your school account");
            }
            finally
            {
                if (!attempts.Busy) status.Text = "";
            }
        };
        connect.Clicked += async (_, _) =>
        {
            var value = token.Text?.Trim() ?? "";
            if (!value.StartsWith("wc_pat_", StringComparison.Ordinal)) { status.Text = "Paste a Next Block API token."; return; }
            await Submit(connect, () => attempts.WithToken(value));
        };
        var web = Ui.QuietAction("Open Next Block Settings");
        web.Clicked += async (_, _) => await Browser.Default.OpenAsync(new Uri(WickCentralApi.ProductionOrigin, "#settings"), BrowserLaunchMode.External);
        var tokenPanel = Ui.Card(Ui.Label("Personal API token"), Ui.Detail("Use the API token from your Next Block settings."), token, connect);
        tokenPanel.IsVisible = false;
        showToken.Clicked += (_, _) =>
        {
            tokenPanel.IsVisible = !tokenPanel.IsVisible;
            showToken.Text = tokenPanel.IsVisible ? "Hide token entry" : "Use a personal API token";
        };
        var connectContent = new VerticalStackLayout
        {
            Padding = PhoneDaybook.Enabled ? new Thickness(18, 20, 18, 42) : new Thickness(22, 36), Spacing = 14,
            HorizontalOptions = LayoutOptions.Center,
            Children =
            {
                PhoneDaybook.Enabled ? PhoneDaybook.Welcome() : Ui.Wordmark(218),
                Ui.Heading("Sign in"), Ui.Detail("Use your school account. Confirm the code in your browser to finish."), signInChoices, status,
                showToken, tokenPanel,
                web
            }
        };
        var connectScroll = new ScrollView { Content = connectContent };
        connectScroll.SizeChanged += (_, _) => connectContent.WidthRequest = Math.Min(490, connectScroll.Width);
        Content = connectScroll;
    }

}

public sealed class HomeShell : Shell
{
    private readonly (string Title, string Icon, Func<Page> Create)[] sections;
    private readonly Dictionary<string, Border> sidebarRows = new();
    private bool? wide;
    private Window? trackedWindow;

    public HomeShell(WickCentralApi api, NativeNotifications notifications, NativeUpdater updater, CredentialStore secrets, Action signOut)
    {
        sections =
        [
            ("Today", "today", () => new TodayPage(api)),
            ("Work", "work", () => new WorkPage(api)),
            ("Classes", "classes", () => new ClassesPage(api, notifications)),
            ("Lunch", "lunch", () => new LunchPage(api)),
            ("Settings", "settings", () => new SettingsPage(api, notifications, updater, signOut))
        ];
        SetDynamicResource(Shell.BackgroundColorProperty, "Page");
        SetDynamicResource(Shell.ForegroundColorProperty, "Text");
        SetDynamicResource(Shell.TitleColorProperty, "Text");
        SetDynamicResource(Shell.TabBarBackgroundColorProperty, "Tab");
        SetDynamicResource(Shell.TabBarForegroundColorProperty, "Accent");
        SetDynamicResource(Shell.TabBarUnselectedColorProperty, "Muted");
        SetDynamicResource(Shell.FlyoutBackgroundColorProperty, "Surface");
        FlyoutWidth = 230;
        FlyoutContent = BuildSidebar();
        Navigated += (_, _) => UpdateSidebar();
        Configure(false);
        Loaded += (_, _) =>
        {
            trackedWindow = Window;
            if (trackedWindow is null) return;
            trackedWindow.SizeChanged += OnWindowSizeChanged;
            OnWindowSizeChanged(trackedWindow, EventArgs.Empty);
        };
        Unloaded += (_, _) =>
        {
            if (trackedWindow is not null) trackedWindow.SizeChanged -= OnWindowSizeChanged;
            trackedWindow = null;
        };
    }

    private void OnWindowSizeChanged(object? sender, EventArgs args)
    {
        if (trackedWindow is null) return;
        var shouldBeWide = trackedWindow.Width >= 620;
        if (wide != shouldBeWide) Dispatcher.Dispatch(() => Configure(trackedWindow?.Width >= 620));
        FlyoutWidth = trackedWindow.Width < 760 ? 205 : 230;
    }

    private void Configure(bool useSidebar)
    {
        if (wide == useSidebar) return;
        var selected = wide == true ? CurrentItem?.Title : CurrentItem?.CurrentItem?.Title;
        wide = useSidebar;
        Items.Clear();
        FlyoutBehavior = useSidebar ? FlyoutBehavior.Locked : FlyoutBehavior.Disabled;
        if (useSidebar)
        {
            foreach (var (title, icon, create) in sections)
            {
                var item = new FlyoutItem { Title = title, Icon = $"{icon}.png" };
                item.Items.Add(Tab(title, icon, create));
                Items.Add(item);
            }
            CurrentItem = Items.FirstOrDefault(item => item.Title == selected) ?? Items[0];
            UpdateSidebar();
        }
        else
        {
            var bar = new TabBar();
            foreach (var (title, icon, create) in sections) bar.Items.Add(Tab(title, $"tab_{icon}", create));
            Items.Add(bar);
            bar.CurrentItem = bar.Items.FirstOrDefault(item => item.Title == selected) ?? bar.Items[0];
        }
    }

    private View BuildSidebar()
    {
        View brand = Ui.Wordmark(167);
        var nav = new VerticalStackLayout { Spacing = 6, Children = { brand, new BoxView { HeightRequest = 18, Color = Colors.Transparent } } };
        foreach (var (title, _, _) in sections)
        {
            if (title == "Settings") continue;
            nav.Children.Add(SidebarRow(title));
        }
        var footer = SidebarRow("Settings");
        var layout = new Grid { Padding = new Thickness(18, 34, 18, 18), RowDefinitions = new RowDefinitionCollection { new(GridLength.Star), new(GridLength.Auto) } };
        Grid.SetRow(footer, 1);
        layout.Children.Add(nav);
        layout.Children.Add(footer);
        layout.SetDynamicResource(BackgroundColorProperty, "Surface");
        return layout;
    }

    private Border SidebarRow(string title)
    {
        var label = Ui.Label(title);
        label.FontSize = 14;
        label.VerticalTextAlignment = TextAlignment.Center;
        var content = new HorizontalStackLayout { Spacing = 13, Children = { Ui.Icon(sections.First(section => section.Title == title).Icon, 19), label } };
        var row = new Border { Content = content, HeightRequest = 47, Padding = new Thickness(14, 0), StrokeThickness = 0, StrokeShape = new RoundRectangle { CornerRadius = new CornerRadius(12) } };
        row.GestureRecognizers.Add(new TapGestureRecognizer { Command = new Command(() =>
        {
            CurrentItem = Items.FirstOrDefault(item => item.Title == title) ?? CurrentItem;
            UpdateSidebar();
        }) });
        sidebarRows[title] = row;
        return row;
    }

    private void UpdateSidebar()
    {
        if (wide != true) return;
        var selected = CurrentItem?.Title;
        foreach (var (title, row) in sidebarRows)
        {
            var active = title == selected;
            row.SetDynamicResource(BackgroundColorProperty, active ? "AccentSoft" : "Surface");
            if (row.Content is Microsoft.Maui.Controls.Layout content && content.Children.LastOrDefault() is Label label)
                label.SetDynamicResource(Microsoft.Maui.Controls.Label.TextColorProperty, active ? "Accent" : "Muted");
        }
    }

    public void NavigateTo(string title)
    {
        if (wide == true)
            CurrentItem = Items.FirstOrDefault(item => item.Title == title) ?? CurrentItem;
        else if (CurrentItem is TabBar bar)
            bar.CurrentItem = bar.Items.FirstOrDefault(item => item.Title == title) ?? bar.CurrentItem;
        UpdateSidebar();
    }

    private static Tab Tab(string title, string icon, Func<Page> create)
    {
        var tab = new Tab { Title = title, Icon = $"{icon}.png" };
        tab.Items.Add(new ShellContent { Title = title, ContentTemplate = new DataTemplate(create) });
        return tab;
    }
}

public abstract class DataPage : ContentPage
{
    protected readonly WickCentralApi Api;
    protected readonly VerticalStackLayout PinnedHeader = new() { Spacing = 8 };
    protected readonly VerticalStackLayout Body = new() { Spacing = DeviceInfo.Current.Idiom == DeviceIdiom.Phone ? 7 : 9 };
    protected readonly ScrollView BodyScroll;
    protected readonly bool IsModal;
    private readonly Label status = Ui.Detail("");
    private readonly Border pinnedDivider;
    private readonly PageReload reload = new();

    protected DataPage(string title, WickCentralApi api, bool inlineRefresh = false, bool modal = false)
    {
        Title = title;
        Api = api;
        IsModal = modal;
        this.SetDynamicResource(BackgroundColorProperty, "Page");
        Shell.SetNavBarIsVisible(this, false);

        status.FontSize = 11.5;
        status.IsVisible = false;

        var headerInner = new VerticalStackLayout
        {
            Spacing = 6,
            HorizontalOptions = LayoutOptions.Start,
            Children = { PinnedHeader, status }
        };

        pinnedDivider = new Border
        {
            HeightRequest = 1,
            StrokeThickness = 0,
            Opacity = 0.55
        };
        pinnedDivider.SetDynamicResource(Border.BackgroundColorProperty, "Outline");

        var headerBar = new VerticalStackLayout
        {
            Spacing = 0,
            Children = { headerInner, pinnedDivider }
        };
        headerBar.SetDynamicResource(BackgroundColorProperty, "Page");

        var pageContent = new VerticalStackLayout
        {
            Padding = new Thickness(42, 14, 42, 56),
            Spacing = 6,
            HorizontalOptions = LayoutOptions.Start,
            Children = { Body }
        };

        BodyScroll = new ScrollView
        {
            Content = pageContent
        };

        var root = new Grid
        {
            RowDefinitions = new RowDefinitionCollection { new(GridLength.Auto), new(GridLength.Star) },
            RowSpacing = 0
        };
        root.Children.Add(headerBar);
        View scrollHost = BodyScroll;
        if (PhoneDaybook.Enabled && !modal)
        {
            var refresh = new RefreshView { Content = BodyScroll };
            refresh.SetDynamicResource(RefreshView.RefreshColorProperty, "Accent");
            refresh.Refreshing += async (_, _) =>
            {
                try { Api.InvalidateAll(); await Reload(showLoading: false); }
                finally { refresh.IsRefreshing = false; }
            };
            scrollHost = refresh;
        }
        Grid.SetRow(scrollHost, 1);
        root.Children.Add(scrollHost);

        void ApplyResponsiveWidth(double availableWidth)
        {
            if (availableWidth <= 0) return;
            var compact = availableWidth < 700;
            var phone = DeviceInfo.Current.Idiom == DeviceIdiom.Phone;
            var width = Math.Min(1400, availableWidth);
            var leftMargin = Math.Max(0, (availableWidth - width) / 2);

            headerInner.Padding = compact
                ? phone ? new Thickness(17, 10, 17, 10) : new Thickness(20, 12, 20, 10)
                : new Thickness(42, 16, 42, 12);
            headerInner.WidthRequest = width;
            headerInner.Margin = new Thickness(leftMargin, 0, 0, 0);

            pageContent.Padding = compact
                ? phone ? new Thickness(17, 10, 17, 118) : new Thickness(20, 14, 20, 52)
                : new Thickness(42, 16, 42, 56);
            pageContent.WidthRequest = width;
            pageContent.Margin = new Thickness(leftMargin, 0, 0, 0);
        }

        root.SizeChanged += (_, _) => ApplyResponsiveWidth(root.Width);
        Content = root;

        // Default pinned header template; pages can customize via SetPinnedHeader.
        SetPinnedHeader(title);
    }

    protected override void OnAppearing()
    {
        base.OnAppearing();
        var hasCached = RenderFromCache();
        _ = Reload(showLoading: !hasCached);
    }

    protected virtual bool RenderFromCache() => false;

    protected void AttachHorizontalSwipe(Func<int, Task> onStep, Func<int, Task>? onHeaderStep = null)
    {
        foreach (var target in new View[] { BodyScroll, PinnedHeader })
        {
            var handle = target == PinnedHeader && onHeaderStep is not null ? onHeaderStep : onStep;
            var swipeLeft = new SwipeGestureRecognizer { Direction = SwipeDirection.Left, Threshold = 26 };
            swipeLeft.Swiped += async (_, _) => { Ui.HapticClick(); await handle(1); };
            var swipeRight = new SwipeGestureRecognizer { Direction = SwipeDirection.Right, Threshold = 26 };
            swipeRight.Swiped += async (_, _) => { Ui.HapticClick(); await handle(-1); };
            target.GestureRecognizers.Add(swipeLeft);
            target.GestureRecognizers.Add(swipeRight);
        }
    }

    protected Border CreateRefreshCircleButton()
    {
        var phone = DeviceInfo.Current.Idiom == DeviceIdiom.Phone;
        return Ui.IconCircleButton(
            "arrow.clockwise",
            "sync",
            async () =>
            {
                Api.InvalidateAll();
                await Reload(showLoading: false);
            },
            "Refresh data",
            size: phone ? 32 : 36,
            tintKey: "Accent",
            spinOnTap: true);
    }

    protected void SetPinnedHeader(string title, string? eyebrow = null, Func<Task>? onTitleTap = null, View? trailing = null, bool showRefresh = true, params View[] extraRows)
    {
        var phone = DeviceInfo.Current.Idiom == DeviceIdiom.Phone;
        PinnedHeader.Children.Clear();

        var titleLabel = new Label
        {
            Text = title,
            FontFamily = "Georgia",
            FontSize = phone ? 30 : 28,
            FontAttributes = phone ? FontAttributes.None : FontAttributes.Bold,
            VerticalTextAlignment = TextAlignment.Center,
            LineBreakMode = LineBreakMode.TailTruncation,
            MaxLines = 1
        };
        titleLabel.SetDynamicResource(Label.TextColorProperty, "Text");

        View titleBlock;
        if (onTitleTap is not null)
        {
            var titleLine = new HorizontalStackLayout
            {
                Spacing = 4,
                VerticalOptions = LayoutOptions.Center,
                Children = { titleLabel }
            };
            var caret = new Label { Text = "▾", FontSize = 13, VerticalTextAlignment = TextAlignment.Center };
            caret.SetDynamicResource(Label.TextColorProperty, "Accent");
            titleLine.Children.Add(caret);
            titleBlock = titleLine;
        }
        else
        {
            titleBlock = titleLabel;
        }

        View leftView;
        if (!string.IsNullOrWhiteSpace(eyebrow))
        {
            var small = new Label
            {
                Text = eyebrow.ToUpperInvariant(),
                FontSize = 9.5,
                FontAttributes = FontAttributes.Bold,
                CharacterSpacing = 1.2,
                LineBreakMode = LineBreakMode.TailTruncation,
                MaxLines = 1
            };
            small.SetDynamicResource(Label.TextColorProperty, "Accent");
            leftView = new VerticalStackLayout { Spacing = 1, VerticalOptions = LayoutOptions.Center, Children = { small, titleBlock } };
        }
        else
        {
            leftView = titleBlock;
        }

        if (onTitleTap is not null)
        {
            var tapHost = new Border
            {
                StrokeThickness = 0,
                BackgroundColor = Colors.Transparent,
                Padding = new Thickness(0, 1),
                Content = leftView,
                AutomationId = "Choose date"
            };
            SemanticProperties.SetDescription(tapHost, "Choose date");
            tapHost.GestureRecognizers.Add(new TapGestureRecognizer
            {
                Command = new Command(async () =>
                {
                    _ = Ui.AnimateTap(tapHost);
                    await onTitleTap();
                })
            });
            leftView = tapHost;
        }

        var rightRow = new HorizontalStackLayout
        {
            Spacing = 6,
            VerticalOptions = LayoutOptions.Center,
            HorizontalOptions = LayoutOptions.End
        };
        if (trailing is not null) rightRow.Children.Add(trailing);
        if (IsModal)
        {
            var close = Ui.QuietAction("Close", async (_, _) => await Navigation.PopModalAsync());
            close.HeightRequest = close.MinimumHeightRequest = 32;
            close.Padding = new Thickness(12, 0);
            close.FontSize = 12;
            close.CornerRadius = 16;
            rightRow.Children.Add(close);
        }
        else if (showRefresh && !phone)
        {
            rightRow.Children.Add(CreateRefreshCircleButton());
        }

        var topBar = new Grid
        {
            ColumnDefinitions = new ColumnDefinitionCollection { new(GridLength.Star), new(GridLength.Auto) },
            ColumnSpacing = 8
        };
        topBar.Children.Add(leftView);
        Grid.SetColumn(rightRow, 1);
        topBar.Children.Add(rightRow);

        PinnedHeader.Children.Add(topBar);
        foreach (var extra in extraRows) PinnedHeader.Children.Add(extra);
    }

    protected async Task Reload(bool showLoading = true)
    {
        await reload.Run(async () =>
        {
            if (showLoading) SetStatus("Loading...");
            try { await Render(); SetStatus(""); }
            catch (CacheInvalidatedException) { throw; }
            catch (WickCentralApiException error) when (error.StatusCode == 401)
            { SetStatus("Your API token expired or was revoked. Reconnect in Settings."); }
            catch (Exception error) { SetStatus(error.Message); }
        });
    }

    private void SetStatus(string text)
    {
        status.Text = text;
        status.IsVisible = !string.IsNullOrWhiteSpace(text);
    }

    protected Task ShowError(string title, string message)
    {
#if NET10_0_OR_GREATER
        return DisplayAlertAsync(title, message, "OK");
#else
        return DisplayAlert(title, message, "OK");
#endif
    }

    protected abstract Task Render();
}

internal sealed class SchedulePinnedBar
{
    private readonly Label eyebrowLabel;
    private readonly Label titleLabel;
    private readonly SegmentedSwitch viewSwitch;
    private readonly Grid weekStripHost;
    private readonly string? fixedEyebrow;
    private readonly Func<int, Task> onMoveWeek;
    private readonly Func<Task> onJumpToday;
    private string? renderedView;
    private readonly Func<DateOnly, Task> onChooseDay;
    private DateOnly? renderedWeekDate;
    private bool initialized;

    public VerticalStackLayout Container { get; }
    public Grid HeroHost { get; }

    public SchedulePinnedBar(
        string? fixedEyebrow,
        string initialView,
        Func<Task> onOpenDatePicker,
        Func<string, Task> onChangeView,
        Func<Task> onJumpToday,
        Func<int, Task> onMoveWeek,
        Func<DateOnly, Task> onChooseDay,
        Border refreshButton,
        bool includeHeroSlot = false)
    {
        this.fixedEyebrow = fixedEyebrow;
        this.onMoveWeek = onMoveWeek;
        this.onJumpToday = onJumpToday;
        this.onChooseDay = onChooseDay;
        var phone = DeviceInfo.Current.Idiom == DeviceIdiom.Phone;

        eyebrowLabel = new Label
        {
            Text = (fixedEyebrow ?? "TODAY").ToUpperInvariant(),
            FontSize = 9.5,
            FontAttributes = FontAttributes.Bold,
            CharacterSpacing = 1.2,
            LineBreakMode = LineBreakMode.TailTruncation,
            MaxLines = 1
        };
        eyebrowLabel.SetDynamicResource(Label.TextColorProperty, "Accent");

        titleLabel = new Label
        {
            Text = "",
            FontFamily = "Georgia",
            FontSize = 26,
            FontAttributes = phone ? FontAttributes.None : FontAttributes.Bold,
            VerticalTextAlignment = TextAlignment.Center,
            LineBreakMode = LineBreakMode.TailTruncation,
            MaxLines = 1
        };
        titleLabel.SetDynamicResource(Label.TextColorProperty, "Text");

        var titleLine = new Grid
        {
            ColumnSpacing = 4,
            ColumnDefinitions = new() { new(GridLength.Star), new(GridLength.Auto) },
            HorizontalOptions = LayoutOptions.Start,
            VerticalOptions = LayoutOptions.Center,
            Children = { titleLabel }
        };
        var caret = new Label { Text = "▾", FontSize = 13, VerticalTextAlignment = TextAlignment.Center };
        caret.SetDynamicResource(Label.TextColorProperty, "Accent");
        titleLine.Children.Add(caret);

        Grid.SetColumn((View)titleLine.Children[1], 1);
        eyebrowLabel.IsVisible = !phone || fixedEyebrow is not null;
        var titleTap = new Border
        {
            StrokeThickness = 0,
            BackgroundColor = Colors.Transparent,
            Padding = new Thickness(0, 1),
            AutomationId = "Choose date",
            Content = new VerticalStackLayout { Spacing = 1, VerticalOptions = LayoutOptions.Center, Children = { eyebrowLabel, titleLine } }
        };
        SemanticProperties.SetDescription(titleTap, "Choose date");
        titleTap.GestureRecognizers.Add(new TapGestureRecognizer
        {
            Command = new Command(async () =>
            {
                _ = Ui.AnimateTap(titleTap);
                await onOpenDatePicker();
            })
        });

        viewSwitch = new SegmentedSwitch(
            [("day", "Day"), ("week", "Week"), ("month", "Month")],
            initialView,
            onChangeView,
            compact: phone,
            onTodayTap: phone ? null : onJumpToday);

        var rightRow = new HorizontalStackLayout
        {
            Spacing = phone ? 5 : 8,
            VerticalOptions = LayoutOptions.Center,
            HorizontalOptions = LayoutOptions.End,
            Children = { viewSwitch }
        };

        var topBar = new Grid
        {
            ColumnDefinitions = new ColumnDefinitionCollection { new(GridLength.Star), new(GridLength.Auto) },
            ColumnSpacing = 6
        };
        topBar.Children.Add(titleTap);
        Grid.SetColumn(rightRow, 1);
        topBar.Children.Add(rightRow);

        weekStripHost = new Grid();
        HeroHost = new Grid { IsVisible = false };

        Container = new VerticalStackLayout { Spacing = 8 };
        if (!phone) rightRow.Children.Add(refreshButton);
        else topBar.SizeChanged += (_, _) =>
        {
            var narrow = topBar.Width < 335;
            titleLabel.FontSize = narrow ? 20 : topBar.Width < 365 ? 23 : 26;
            viewSwitch.WidthRequest = narrow ? 141 : 162;
        };
        Container.Children.Add(topBar);
        Container.Children.Add(weekStripHost);
        if (includeHeroSlot && !phone) Container.Children.Add(HeroHost);
    }

    public void Update(DateOnly date, string view)
    {
        var phone = DeviceInfo.Current.Idiom == DeviceIdiom.Phone;
        var periodStart = Ui.WeekMonday(date);

        eyebrowLabel.Text = (fixedEyebrow ?? view switch
        {
            "week" => "Week",
            "month" => "Month",
            _ => date.ToString("dddd")
        }).ToUpperInvariant();

        titleLabel.Text = phone ? date.ToString(view == "day" ? "ddd, MMM d" : "MMMM") : view switch
        {
            "week" => $"Week of {periodStart:MMMM d}",
            "month" => date.ToString("MMMM yyyy"),
            _ => date.ToString("dddd, MMMM d")
        };

        viewSwitch.Select(view, animate: initialized);
        viewSwitch.SetTodayVisible(date != SchoolClock.Today() || view != "day", animate: initialized);
        initialized = true;

        weekStripHost.IsVisible = phone || view != "month";
        if (renderedWeekDate != date || renderedView != view)
        {
            renderedWeekDate = date;
            renderedView = view;
            weekStripHost.Children.Clear();
            weekStripHost.Children.Add(phone && view != "day"
                ? PhoneDaybook.NavigationRow(date, view, onMoveWeek, onJumpToday)
                : Ui.WeekStrip(date, onMoveWeek, onChooseDay));
        }
    }

    public void SetHero(View? hero, int direction = 0)
    {
        if (PhoneDaybook.Enabled) return;
        if (hero is null)
        {
            HeroHost.IsVisible = false;
            HeroHost.Children.Clear();
            return;
        }
        HeroHost.Children.Clear();
        HeroHost.Children.Add(hero);
        HeroHost.IsVisible = true;
        if (direction != 0)
        {
            Microsoft.Maui.Controls.ViewExtensions.CancelAnimations(hero);
            hero.Opacity = 0.35;
            hero.TranslationX = direction > 0 ? 18 : -18;
            _ = Task.WhenAll(
                Ui.Fade(hero, 1, 200, Easing.CubicOut),
                Ui.Translate(hero, 0, 0, 230, Easing.CubicOut));
        }
        else Ui.AnimateFade(hero);
    }
}

public sealed class TodayPage : DataPage
{
    private DateOnly date = SchoolClock.Today();
    private DateOnly lastShownDate = SchoolClock.Today();
    private DateOnly lastSchoolDate = SchoolClock.Today();
    private string view = "day";
    private List<Course>? savedCourses;
    private ScheduleSettings? savedSettings;
    private List<Assignment>? savedAssignments;
    private int displayedVisibility = -1;
    private List<LunchMenu> savedLunch = [];
    private readonly Dictionary<DateOnly, List<Announcement>> savedNotices = new();
    private readonly Grid dayScenesHost = new();
    private readonly Dictionary<DateOnly, DayScene> dayScenes = new();
    private DayScene? activeDayScene;
    private VerticalStackLayout? renderedCampusPreview;
    private Border? renderedHero;
    private int dayScenesGeneration;
    private sealed record DayScene(VerticalStackLayout View, Border Hero, VerticalStackLayout CampusPreview,
        Label? Countdown, ProgressBar? Progress, TimeOnly? Start, TimeOnly? End, DateOnly Date, bool Current, TimeOnly? CurrentEnds);
    private IDispatcherTimer? countdownTimer;
    private Label? liveCountdown;
    private ProgressBar? liveProgress;
    private TimeOnly? liveStart;
    private TimeOnly? liveEnd;
    private DateOnly liveDate;
    private bool liveCurrent;
    private TimeOnly? currentEnds;
    private bool lunchOrderExpanded;
    private bool transitionLoading;
    private TimeOnly? lastTransitionBoundary;
    private readonly SchedulePinnedBar pinnedBar;

    public TodayPage(WickCentralApi api) : base("Today", api, inlineRefresh: true)
    {
        pinnedBar = new SchedulePinnedBar(
            fixedEyebrow: null,
            initialView: view,
            onOpenDatePicker: ChooseDate,
            onChangeView: async key =>
            {
                view = key;
                if (view != "day" && !PhoneDaybook.Enabled) date = Ui.Weekday(date);
                await ShowSelection(animateDirection: 0);
            },
            onJumpToday: async () =>
            {
                var prev = date;
                date = SchoolClock.Today();
                view = "day";
                await ShowSelection(animateDirection: date.CompareTo(prev));
            },
            onMoveWeek: async step =>
            {
                date = view == "month" ? date.AddMonths(step) : date.AddDays(7 * step);
                await ShowSelection(animateDirection: step);
            },
            onChooseDay: async on =>
            {
                var dir = on.CompareTo(date);
                if (dir == 0 && view == "day") return;
                date = on;
                await ShowSelection(animateDirection: dir);
            },
            refreshButton: CreateRefreshCircleButton(),
            includeHeroSlot: true);

        PinnedHeader.Children.Clear();
        PinnedHeader.Children.Add(pinnedBar.Container);
        pinnedBar.Update(date, view);

        AttachHorizontalSwipe(async step =>
        {
            if (view == "week") return; // The board owns horizontal scrolling.
            var next = Ui.StepDate(date, view, step, skipWeekendsOnDay: false);
            if (next == date) return;
            date = next;
            await ShowSelection(animateDirection: step);
        }, PhoneDaybook.Enabled ? async step =>
        {
            date = view == "month" ? date.AddMonths(step) : date.AddDays(7 * step);
            await ShowSelection(animateDirection: step);
        } : null);
    }

    protected override bool RenderFromCache()
    {
        if (displayedVisibility != Api.VisibilityVersion)
        {
            displayedVisibility = Api.VisibilityVersion;
            savedAssignments = [];
            activeDayScene = null;
            dayScenes.Clear();
            dayScenesHost.Children.Clear();
        }
        var selectedDate = date;
        if (!Api.TryCachedDays(selectedDate, 1, out var days, out _) ||
            !Api.TryCachedCourses(out var courses, out _) ||
            !Api.TryCachedScheduleSettings(out var settings, out _))
            return false;

        savedCourses = courses;
        savedSettings = settings;
        savedAssignments = Api.TryCachedAssignments("upcoming", out var cachedAssignments, out _) ? cachedAssignments : savedAssignments ?? [];
        if (Api.TryCachedLunch(Ui.WeekMonday(SchoolClock.Today()), 21, out var cachedLunch, out _)) savedLunch = cachedLunch;
        if (Api.TryCachedAnnouncements(selectedDate, out var cachedNotices, out _)) savedNotices[selectedDate] = cachedNotices;

        if (view == "day")
        {
            if (activeDayScene is not null && activeDayScene.Date == selectedDate && dayScenesHost.Children.Count > 0)
            {
                pinnedBar.Update(selectedDate, view);
                return true;
            }
            var day = days[0];
            var scene = BuildDaySceneSync(selectedDate, day, savedCourses, savedSettings, savedAssignments);
            dayScenes[selectedDate] = scene;
            ActivateDayScene(scene, animateDirection: null);
            LiveActivityService.SyncFromCache(Api);
            return true;
        }
        return false;
    }

    private DayScene BuildDaySceneSync(DateOnly selectedDate, SchoolDay day,
        IReadOnlyList<Course> courses, ScheduleSettings settings, IReadOnlyList<Assignment> assignments)
    {
        var previousDate = date;
        var previousScene = activeDayScene;
        var previousBoundary = lastTransitionBoundary;
        var content = new VerticalStackLayout { Spacing = Body.Spacing };
        date = selectedDate;
        try
        {
            RenderDayInto(day, courses, settings, assignments, content);
            return new DayScene(content, renderedHero!, renderedCampusPreview!, liveCountdown, liveProgress, liveStart, liveEnd, liveDate, liveCurrent, currentEnds);
        }
        finally
        {
            date = previousDate;
            RestoreCountdown(previousScene);
            lastTransitionBoundary = previousBoundary;
        }
    }

    protected override void OnAppearing()
    {
        base.OnAppearing();
        countdownTimer ??= Dispatcher.CreateTimer();
        countdownTimer.Interval = TimeSpan.FromSeconds(1);
        countdownTimer.Tick -= OnCountdownTick;
        countdownTimer.Tick += OnCountdownTick;
        countdownTimer.Start();
    }

    protected override void OnDisappearing()
    {
        countdownTimer?.Stop();
        base.OnDisappearing();
    }

    private void OnCountdownTick(object? sender, EventArgs args)
    {
        var today = SchoolClock.Today();
        if (today != lastSchoolDate)
        {
            var wasToday = date == lastSchoolDate;
            lastSchoolDate = today;
            if (wasToday) date = today;
            dayScenes.Clear();
            activeDayScene = null;
            _ = Reload(false);
            return;
        }
        if (liveCountdown is null || liveEnd is null || liveStart is null || liveDate != today) return;
        var now = TimeOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, TimeZoneInfo.FindSystemTimeZoneById("America/New_York")));
        // A passing period can begin before the upcoming class starts.
        var boundary = currentEnds ?? (liveCurrent ? liveEnd.Value : liveStart.Value);
        if (now >= boundary)
        {
            liveCountdown.Text = liveCurrent ? "Ending now" : "Starting now";
            if (!transitionLoading && lastTransitionBoundary != boundary)
            {
                transitionLoading = true;
                lastTransitionBoundary = boundary;
                _ = RefreshAtBoundary();
            }
            return;
        }
        var remaining = CountdownText((liveCurrent ? liveEnd.Value : liveStart.Value) - now, liveCurrent);
        if (liveCountdown.Text != remaining) liveCountdown.Text = remaining;
        if (liveCurrent && liveProgress is not null)
            liveProgress.Progress = Math.Clamp((now - liveStart.Value).TotalSeconds / Math.Max(1, (liveEnd.Value - liveStart.Value).TotalSeconds), 0, 1);
    }

    private async Task RefreshAtBoundary()
    {
        try
        {
            dayScenes.Remove(date);
            activeDayScene = null;
            await Reload();
            LiveActivityService.SyncFromCache(Api, force: true);
        }
        finally { transitionLoading = false; }
    }

    private static string CountdownText(TimeSpan remaining, bool current)
    {
        var seconds = Math.Max(0, (int)Math.Ceiling(remaining.TotalSeconds));
        if (PhoneDaybook.Enabled)
        {
            var minutes = (int)Math.Ceiling(seconds / 60d);
            var shortTime = minutes >= 60 ? $"{minutes / 60}h {minutes % 60}m" : seconds < 60 ? $"{seconds}s" : $"{minutes} min";
            return current ? $"{shortTime} left" : $"In {shortTime}";
        }
        var value = TimeSpan.FromSeconds(seconds);
        var clock = value.TotalHours >= 1 ? $"{(int)value.TotalHours}:{value.Minutes:00}:{value.Seconds:00}" : $"{(int)value.TotalMinutes}:{value.Seconds:00}";
        return current ? $"{clock} left" : $"In {clock}";
    }

    protected override async Task Render()
    {
        var selectedDate = date;
        pinnedBar.Update(selectedDate, view);
        var hasFreshDays = Api.TryCachedDays(selectedDate, 1, out var cachedDayList, out var daysExpired) && !daysExpired;
        var hasFreshCourses = Api.TryCachedCourses(out var cachedCourses, out var coursesExpired) && !coursesExpired;
        var hasFreshSettings = Api.TryCachedScheduleSettings(out var cachedSettings, out var settingsExpired) && !settingsExpired;
        var hasFreshAssignments = Api.TryCachedAssignments("upcoming", out var cachedAssignments, out var assignExpired) && !assignExpired;
        var hasFreshLunch = Api.TryCachedLunch(Ui.WeekMonday(SchoolClock.Today()), 21, out var cachedLunch, out var lunchExpired) && !lunchExpired;
        var hasFreshNotices = Api.TryCachedAnnouncements(selectedDate, out var cachedNotices, out var noticesExpired) && !noticesExpired;

        if (hasFreshDays && hasFreshCourses && hasFreshSettings && hasFreshAssignments && hasFreshLunch &&
            view == "day" && activeDayScene is not null && activeDayScene.Date == selectedDate && dayScenesHost.Children.Count > 0)
        {
            savedCourses = cachedCourses;
            savedSettings = cachedSettings;
            savedAssignments = cachedAssignments;
            savedLunch = cachedLunch;
            if (hasFreshNotices) savedNotices[selectedDate] = cachedNotices;
            LiveActivityService.SyncFromCache(Api);
            return;
        }

        var dayRequest = hasFreshDays ? Task.FromResult(cachedDayList[0]) : Api.Day(selectedDate);
        var coursesRequest = hasFreshCourses ? Task.FromResult(cachedCourses) : Api.Courses();
        var settingsRequest = hasFreshSettings ? Task.FromResult(cachedSettings) : Api.GetScheduleSettings();
        var assignmentsRequest = hasFreshAssignments ? Task.FromResult(cachedAssignments) : Api.Assignments();
        var lunchRequest = hasFreshLunch ? Task.FromResult(cachedLunch) : Api.Lunch(Ui.WeekMonday(SchoolClock.Today()), 21);
        var noticesRequest = hasFreshNotices ? Task.FromResult(cachedNotices) : Api.Announcements(selectedDate);
        _ = UpdateCampusPreview(selectedDate, lunchRequest, noticesRequest);
        await Task.WhenAll(dayRequest, coursesRequest, settingsRequest, assignmentsRequest);
        savedCourses = await coursesRequest;
        savedSettings = await settingsRequest;
        savedAssignments = await assignmentsRequest;
        if (selectedDate != date)
        {
            Dispatcher.Dispatch(() => _ = ShowSelection(0));
            return;
        }
        dayScenesGeneration++;
        dayScenes.Clear();
        dayScenesHost.Children.Clear();
        activeDayScene = null;
        if (view == "day")
        {
            var scene = await BuildDayScene(selectedDate, await dayRequest, savedCourses, savedSettings, savedAssignments);
            dayScenes[selectedDate] = scene;
            dayScenesHost.Children.Add(scene.View);
            ActivateDayScene(scene, animateDirection: null);
        }
        else await RenderPage(await dayRequest, savedCourses, savedSettings, savedAssignments);
        LiveActivityService.SyncFromCache(Api, force: true);
        Api.PrefetchAll();
    }

    private async Task ShowSelection(int? animateDirection = null)
    {
        pinnedBar.Update(date, view);
        if (PhoneDaybook.Enabled && BodyScroll.ScrollY > 0) await BodyScroll.ScrollToAsync(0, 0, false);
        var dir = animateDirection ?? date.CompareTo(lastShownDate);
        var start = view == "month" ? Ui.MonthDates(date)[0] : view == "week" ? Ui.WeekMonday(date) : date;
        var count = view == "month" ? Ui.MonthDates(date)[^1].DayNumber - start.DayNumber + 1 : view == "week" ? 7 : 1;
        if (savedCourses is null || savedSettings is null || savedAssignments is null ||
            !Api.TryCachedDays(start, count, out var days, out var expired))
        {
            await Reload();
            return;
        }
        var day = days.First(day => day.Date == date.ToString("yyyy-MM-dd"));
        if (view == "day")
        {
            if (PhoneDaybook.Enabled && date == SchoolClock.Today()) dayScenes.Remove(date);
            if (!dayScenes.TryGetValue(date, out var scene))
            {
                scene = await BuildDayScene(date, day, savedCourses, savedSettings, savedAssignments);
                dayScenes[date] = scene;
            }
            ActivateDayScene(scene, dir);
        }
        else
        {
            dayScenesGeneration++;
            if (activeDayScene is not null) activeDayScene.View.IsVisible = false;
            activeDayScene = null;
            pinnedBar.SetHero(null);
            await RenderPage(day, savedCourses, savedSettings, savedAssignments);
            Ui.AnimateSwap(Body, 0);
        }
        lastShownDate = date;
        if (expired) _ = Reload(false);
        else if (!savedNotices.ContainsKey(date)) _ = LoadNotices(date);
    }

    private async Task UpdateCampusPreview(DateOnly selectedDate, Task<List<LunchMenu>> lunch, Task<List<Announcement>> notices)
    {
        try { savedNotices[selectedDate] = await notices; }
        catch { savedNotices.TryAdd(selectedDate, []); }
        try { savedLunch = await lunch; }
        catch { /* Keep cached menus when dining is unavailable. */ }
        if (dayScenes.TryGetValue(selectedDate, out var scene)) FillCampusPreview(scene.CampusPreview, selectedDate);
    }

    private async Task LoadNotices(DateOnly selectedDate)
    {
        try { savedNotices[selectedDate] = await Api.Announcements(selectedDate); }
        catch { savedNotices[selectedDate] = []; }
        if (dayScenes.TryGetValue(selectedDate, out var scene)) FillCampusPreview(scene.CampusPreview, selectedDate);
    }

    private async Task<DayScene> BuildDayScene(DateOnly selectedDate, SchoolDay day,
        IReadOnlyList<Course> courses, ScheduleSettings settings, IReadOnlyList<Assignment> assignments)
    {
        var previousDate = date;
        var previousScene = activeDayScene;
        var previousBoundary = lastTransitionBoundary;
        var content = new VerticalStackLayout { Spacing = Body.Spacing };
        date = selectedDate;
        try
        {
            await RenderPage(day, courses, settings, assignments, content);
            return new DayScene(content, renderedHero!, renderedCampusPreview!, liveCountdown, liveProgress, liveStart, liveEnd, liveDate, liveCurrent, currentEnds);
        }
        finally
        {
            date = previousDate;
            RestoreCountdown(previousScene);
            lastTransitionBoundary = previousBoundary;
        }
    }

    private void ActivateDayScene(DayScene scene, int? animateDirection)
    {
        var returningToDay = activeDayScene is null;
        var previousScene = activeDayScene;
        if (!Body.Children.Contains(dayScenesHost))
        {
            Body.Children.Clear();
            Body.Children.Add(dayScenesHost);
        }
        if (!dayScenesHost.Children.Contains(scene.View)) dayScenesHost.Children.Add(scene.View);
        activeDayScene = scene;
        pinnedBar.Update(date, view);
        if (animateDirection is { } dir && previousScene is not null && previousScene != scene)
        {
            pinnedBar.SetHero(scene.Hero, dir);
            Ui.AnimateCrossSlide(previousScene.View, scene.View, dir);
        }
        else
        {
            if (previousScene is not null && previousScene != scene) previousScene.View.IsVisible = false;
            scene.View.IsVisible = true;
            scene.View.Opacity = 1;
            scene.View.TranslationX = 0;
            scene.View.TranslationY = 0;
            scene.View.InputTransparent = false;
            pinnedBar.SetHero(scene.Hero, 0);
            if (animateDirection is { } d) Ui.AnimateSwap(scene.View, d);
        }
        RestoreCountdown(scene);
        lastTransitionBoundary = null;
        lastShownDate = date;
        var selectedDate = date;
        Dispatcher.DispatchDelayed(TimeSpan.FromMilliseconds(300), () => KeepNearbyScenes(selectedDate));
        if (returningToDay && !PhoneDaybook.Enabled)
        {
            var start = Ui.WeekMonday(SchoolClock.Today());
            var order = Enumerable.Range(0, 21).Select(offset => start.AddDays(offset))
                .OrderBy(on => on == date ? 0 : on == date.AddDays(7) ? 1 : on == date.AddDays(-7) ? 2 : ShouldKeepScene(on, date) ? 3 : 4)
                .ThenBy(on => Math.Abs(on.DayNumber - date.DayNumber)).ToArray();
            QueueDayScenePrebuild(dayScenesGeneration, order, 0);
        }
    }

    private void KeepNearbyScenes(DateOnly selectedDate)
    {
        if (view != "day" || date != selectedDate) return;
        if (PhoneDaybook.Enabled)
        {
            foreach (var old in dayScenesHost.Children.OfType<View>().Where(v => v != activeDayScene?.View).ToArray())
                dayScenesHost.Children.Remove(old);
            foreach (var on in dayScenes.Keys.Where(on => Math.Abs(on.DayNumber - selectedDate.DayNumber) > 2).ToArray())
                dayScenes.Remove(on);
            return;
        }
        foreach (var (on, scene) in dayScenes)
        {
            var nearby = ShouldKeepScene(on, selectedDate);
            if (nearby && !dayScenesHost.Children.Contains(scene.View))
            {
                scene.View.IsVisible = false;
                dayScenesHost.Children.Add(scene.View);
            }
            else if (!nearby && dayScenesHost.Children.Contains(scene.View)) dayScenesHost.Children.Remove(scene.View);
        }
    }

    private static bool ShouldKeepScene(DateOnly on, DateOnly selectedDate)
    {
        var weekStart = selectedDate.AddDays(-(int)selectedDate.DayOfWeek);
        return on >= weekStart && on <= weekStart.AddDays(6) ||
            on == selectedDate.AddDays(-7) || on == selectedDate.AddDays(7);
    }

    private void RestoreCountdown(DayScene? scene)
    {
        liveCountdown = scene?.Countdown;
        liveProgress = scene?.Progress;
        liveStart = scene?.Start;
        liveEnd = scene?.End;
        liveDate = scene?.Date ?? default;
        liveCurrent = scene?.Current ?? false;
        currentEnds = scene?.CurrentEnds;
    }

    private void QueueDayScenePrebuild(int generation, DateOnly[] order, int offset)
    {
        if (offset >= order.Length) return;
        Dispatcher.DispatchDelayed(TimeSpan.FromMilliseconds(25), async () =>
        {
            if (generation != dayScenesGeneration || view != "day" || savedCourses is null || savedSettings is null || savedAssignments is null) return;
            var on = order[offset];
            if (!dayScenes.ContainsKey(on) && Api.TryCachedDays(on, 1, out var days, out _))
            {
                var scene = await BuildDayScene(on, days[0], savedCourses, savedSettings, savedAssignments);
                scene.View.IsVisible = false;
                dayScenes[on] = scene;
                if (ShouldKeepScene(on, date)) dayScenesHost.Children.Add(scene.View);
            }
            QueueDayScenePrebuild(generation, order, offset + 1);
        });
    }

    private async Task RenderPage(SchoolDay day, IReadOnlyList<Course> courses, ScheduleSettings settings, IReadOnlyList<Assignment> assignments, VerticalStackLayout? target = null)
    {
        var destination = target ?? Body;
        if (view != "day")
        {
            liveCountdown = null;
            liveProgress = null;
            liveStart = liveEnd = null;
            lastTransitionBoundary = null;
            destination.Children.Clear();
            pinnedBar.SetHero(null);
            await RenderOverview(courses, settings, assignments);
            return;
        }
        RenderDayInto(day, courses, settings, assignments, destination);
    }

    private void RenderDayInto(SchoolDay day, IReadOnlyList<Course> courses, ScheduleSettings settings, IReadOnlyList<Assignment> assignments, VerticalStackLayout destination)
    {
        liveCountdown = null;
        liveProgress = null;
        liveStart = liveEnd = null;
        liveDate = date;
        lastTransitionBoundary = null;
        destination.Children.Clear();
        var schoolNow = TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, TimeZoneInfo.FindSystemTimeZoneById("America/New_York"));
        var today = date == SchoolClock.Today();
        var current = today ? day.Slots.FirstOrDefault(slot => TimeOnly.TryParse(slot.Start, out var start) && TimeOnly.TryParse(slot.End, out var end) && start <= TimeOnly.FromDateTime(schoolNow) && end > TimeOnly.FromDateTime(schoolNow)) : null;
        var nextPeriod = day.Slots.FirstOrDefault(slot => !today || TimeOnly.TryParse(slot.Start, out var start) && start > TimeOnly.FromDateTime(schoolNow)) ?? current;
        var lastPeriod = current is not null && nextPeriod == current;
        currentEnds = !lastPeriod && TimeOnly.TryParse(current?.End, out var ends) ? ends : null;
        var hero = nextPeriod is null ? (day.Open ? "No more classes" : "No classes today") : ScheduleDisplay.For(nextPeriod, courses, settings).Name;
        var heroRoom = nextPeriod is null ? null : ScheduleDisplay.For(nextPeriod, courses, settings).Room;
        var heroDetail = nextPeriod is null ? day.Reason ?? "All done" : Ui.ClockRange(nextPeriod.Start, nextPeriod.End) + (string.IsNullOrWhiteSpace(heroRoom) ? "" : $" · {heroRoom}");
        string? countdown = null;
        double? progress = null;
        if (today && nextPeriod is not null && TimeOnly.TryParse(nextPeriod.Start, out var classStart) && TimeOnly.TryParse(nextPeriod.End, out var classEnd))
        {
            var now = TimeOnly.FromDateTime(schoolNow);
            liveDate = date;
            liveStart = classStart;
            liveEnd = classEnd;
            liveCurrent = lastPeriod;
            countdown = CountdownText((lastPeriod ? classEnd : classStart) - now, liveCurrent);
            if (lastPeriod) progress = (now - classStart).TotalMinutes / Math.Max(1, (classEnd - classStart).TotalMinutes);
        }
        var phone = PhoneDaybook.Enabled;
        var selected = date;
        DateOnly? previewDate = null;
        string? caption = null;
        if (phone && nextPeriod is null)
        {
            caption = day.Open ? "After school" : "No school";
            hero = day.Open ? "Done for the day" : "No classes";
            heroDetail = day.Reason ?? date.ToString("dddd, MMMM d");
            if (today)
            {
                for (var offset = 1; offset <= 20; offset++)
                {
                    var on = date.AddDays(offset);
                    if (!Api.TryCachedDays(on, 1, out var upcomingDays, out _)) break;
                    var nextDay = upcomingDays[0];
                    if (!nextDay.Open || nextDay.Slots.FirstOrDefault() is not { } first) continue;
                    previewDate = on;
                    var (name, room) = ScheduleDisplay.For(first, courses, settings);
                    caption = offset == 1 ? "Tomorrow" : $"Next · {on:ddd, MMM d}";
                    hero = name;
                    heroDetail = Ui.ClockTime(first.Start) + (string.IsNullOrWhiteSpace(room) ? "" : $" · {room}");
                    break;
                }
            }
        }
        else if (phone && nextPeriod is not null)
            heroDetail = Ui.ClockTime(nextPeriod.Start) + (string.IsNullOrWhiteSpace(heroRoom) ? "" : $" · {heroRoom}");

        renderedHero = Ui.PinnedHero(
            lastPeriod,
            nextPeriod is not null,
            hero,
            heroDetail,
            countdown,
            progress,
            out liveCountdown,
            out liveProgress,
            onToggleLiveActivity: today && LiveActivityService.IsSupported ? ToggleLiveActivityAsync : null,
            liveActivityActive: today && LiveActivityService.IsActivityActive, caption: caption);
        if (phone)
        {
            if (previewDate is { } upcomingDate)
                PhoneDaybook.Tap(renderedHero, $"Open {upcomingDate:dddd}, {hero}, {heroDetail}", async () =>
                {
                    date = upcomingDate;
                    await ShowSelection(1);
                });
            else if (nextPeriod is { Block.Length: > 0 } upcomingBlock && !upcomingBlock.ContainsLunch)
                PhoneDaybook.Tap(renderedHero, $"{hero}, {heroDetail}. Show class details",
                    () => PhoneDaybook.ShowPeriod(Navigation, upcomingBlock, hero, heroRoom, courses, assignments, Api,
                        () => Reload(showLoading: false), ShowError));
            destination.Children.Add(renderedHero);
        }

        var timeline = new VerticalStackLayout { Spacing = 2 };
        var heading = new Grid { ColumnDefinitions = new ColumnDefinitionCollection { new(GridLength.Star), new(GridLength.Auto) } };
        heading.Children.Add(Ui.Heading(today ? "Today" : phone ? date.ToString("dddd") : date.ToString("dddd, MMMM d")));
        if (day.Open && day.RotationIndex is not null)
        {
            var rotation = Ui.Detail($"Day {day.RotationIndex + 1}");
            rotation.VerticalOptions = LayoutOptions.Center;
            Grid.SetColumn(rotation, 1);
            heading.Children.Add(rotation);
        }
        if (phone && !today)
        {
            heading.ColumnDefinitions.Add(new(GridLength.Auto));
            var jump = Ui.QuietAction("Today", async (_, _) =>
            {
                date = SchoolClock.Today();
                await ShowSelection(date.CompareTo(selected));
            });
            jump.Margin = new Thickness(10, 0, 0, 0);
            jump.BackgroundColor = Colors.Transparent;
            heading.Add(jump, 2);
        }
        timeline.Children.Add(heading);
        if (day.Open && !string.IsNullOrWhiteSpace(day.Reason))
            timeline.Children.Add(new HorizontalStackLayout { Spacing = 8, Margin = new Thickness(4, 0, 0, 4), Children = { Ui.Symbol("info.circle", "info", 16, "Accent"), Ui.Detail(day.Reason) } });
        if (!day.Open)
        {
            timeline.Children.Add(Ui.Detail(day.Reason ?? "No classes scheduled."));
        }
        else
        {
            var earlier = new VerticalStackLayout { Spacing = 2, IsVisible = false };
            timeline.Children.Add(earlier);
            foreach (var slot in day.Slots)
            {
                var (name, room) = ScheduleDisplay.For(slot, courses, settings);
                var past = today && TimeOnly.TryParse(slot.End, out var end) && end <= TimeOnly.FromDateTime(schoolNow);
                var group = past && (nextPeriod is not null || phone) ? earlier : timeline;
                var row = Ui.PeriodRow(slot, name, room, slot == current, past, out var chevron);
                var lunchPeriod = slot.Type == "lunch" || slot.ContainsLunch;
                if (lunchPeriod)
                {
                    var picker = LunchOrderPicker(settings);
                    picker.IsVisible = lunchOrderExpanded;
                    if (chevron is not null) chevron.Rotation = lunchOrderExpanded ? 90 : 0;
                    row.AutomationId = "Choose lunch order";
                    if (lunchOrderExpanded) row.SetDynamicResource(Border.StrokeProperty, "AccentBrush");
                    row.GestureRecognizers.Add(new TapGestureRecognizer { Command = new Command(async () =>
                    {
                        _ = Ui.AnimateTap(row);
                        lunchOrderExpanded = !lunchOrderExpanded;
                        row.SetDynamicResource(Border.StrokeProperty, lunchOrderExpanded ? "AccentBrush" : "OutlineBrush");
                        if (chevron is not null) _ = Ui.Rotate(chevron, lunchOrderExpanded ? 90 : 0, 200, Easing.CubicOut);
                        if (lunchOrderExpanded)
                        {
                            picker.Opacity = 0;
                            picker.TranslationY = -6;
                            picker.IsVisible = true;
                            await Task.WhenAll(
                                Ui.Fade(picker, 1, 200, Easing.CubicOut),
                                Ui.Translate(picker, 0, 0, 200, Easing.CubicOut));
                        }
                        else
                        {
                            await Task.WhenAll(
                                Ui.Fade(picker, 0, 140, Easing.CubicIn),
                                Ui.Translate(picker, 0, -4, 140, Easing.CubicIn));
                            picker.IsVisible = false;
                        }
                    }) });
                    group.Children.Add(row);
                    group.Children.Add(picker);
                }
                else
                {
                    if (phone && !string.IsNullOrWhiteSpace(slot.Block))
                        PhoneDaybook.Tap(row, $"{name}, {Ui.ClockRange(slot.Start, slot.End)}, {room}. Show class details",
                            () => PhoneDaybook.ShowPeriod(Navigation, slot, name, room, courses, assignments, Api,
                                () => Reload(showLoading: false), ShowError));
                    group.Children.Add(row);
                }
            }
            if (earlier.Children.Count > 0)
            {
                var expand = Ui.QuietAction("Show earlier periods");
                if (phone)
                {
                    expand.HorizontalOptions = LayoutOptions.Start;
                    expand.Padding = new Thickness(0, 8);
                    expand.BackgroundColor = Colors.Transparent;
                }
                expand.Clicked += (_, _) =>
                {
                    earlier.IsVisible = !earlier.IsVisible;
                    expand.Text = earlier.IsVisible ? "Hide earlier periods" : "Show earlier periods";
                };
                timeline.Children.Add(expand);
            }
        }
        var upcoming = new VerticalStackLayout { Spacing = 7 };
        var zone = TimeZoneInfo.FindSystemTimeZoneById("America/New_York");
        var dueForDay = assignments.Where(a => DateTimeOffset.TryParse(a.DueAt, out var due)
            && DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(due, zone).DateTime) == date).ToList();
        if (dueForDay.Count > 0) assignments = dueForDay;
        upcoming.Children.Add(Ui.Heading(dueForDay.Count == 0 ? "Coming up" : today ? "Due today" : $"Due {date:MMM d}"));
        if (assignments.Count == 0) upcoming.Children.Add(Ui.Empty("All caught up", "Upcoming assignments will appear here."));
        else
        {
            foreach (var assignment in assignments.Take(4))
            {
                upcoming.Children.Add(AssignmentUi.Card(
                    assignment,
                    Api,
                    Navigation,
                    async () => await Reload(showLoading: false),
                    ShowError));
            }
        }
        upcoming.Children.Add(Ui.Heading("Lunch & notices"));
        var campusPreview = new VerticalStackLayout { Spacing = 11 };
        renderedCampusPreview = campusPreview;
        FillCampusPreview(campusPreview, date);
        var lunchCard = Ui.Card(campusPreview);
        lunchCard.GestureRecognizers.Add(new TapGestureRecognizer { Command = new Command(() => ((HomeShell)Shell.Current).NavigateTo("Lunch")) });
        if (phone) lunchCard.SetDynamicResource(BackgroundColorProperty, "AccentSoft");
        upcoming.Children.Add(lunchCard);
        destination.Children.Add(Ui.Columns(timeline, upcoming));
    }

    private void FillCampusPreview(VerticalStackLayout campusPreview, DateOnly selectedDate)
    {
        campusPreview.Children.Clear();
        foreach (var (school, label) in new[] { ("north", "North"), ("south", "South Campus") })
        {
            var menu = savedLunch.FirstOrDefault(item => item.Date == selectedDate.ToString("yyyy-MM-dd") && item.School == school);
            campusPreview.Children.Add(Ui.Eyebrow(label));
            campusPreview.Children.Add(Ui.Detail(menu?.Summary ?? "No menu published"));
        }
        foreach (var notice in (savedNotices.GetValueOrDefault(selectedDate) ?? []).Take(2))
            campusPreview.Children.Add(new VerticalStackLayout { Spacing = 2, Children = { Ui.Eyebrow("School notice"), Ui.Label(notice.Title), Ui.Detail(notice.Body) } });
    }

    private async Task<bool> ToggleLiveActivityAsync()
    {
        if (LiveActivityService.IsActivityActive)
        {
            LiveActivityService.EndLiveActivity(manual: true);
            return false;
        }
        var (ok, message) = await LiveActivityService.StartOrUpdateAsync(Api);
        if (!ok) await ShowError("Live Activity", message);
        return LiveActivityService.IsActivityActive;
    }

    private Task ChooseDate() => Ui.ShowDatePickerModal(
        Navigation,
        date,
        "Choose a day",
        "Jump to a date on your schedule.",
        "Show schedule",
        async chosen =>
        {
            var dir = chosen.CompareTo(date);
            date = chosen;
            view = "day";
            await ShowSelection(dir);
        });

    private View LunchOrderPicker(ScheduleSettings settings)
    {
        var selected = settings.LunchOrderDays?.GetValueOrDefault(date.ToString("yyyy-MM-dd")) ?? "";
        var buttons = new FlexLayout { Wrap = FlexWrap.Wrap, Direction = FlexDirection.Row, AlignItems = FlexAlignItems.Center };
        var saving = false;
        foreach (var (value, label) in new[] { ("", "Regular order"), ("meet_then_eat", "Meet then eat"), ("eat_then_meet", "Eat then meet") })
        {
            var button = Ui.QuietAction(label);
            button.Margin = new Thickness(0, 0, 7, 7);
            button.SetDynamicResource(Button.BackgroundColorProperty, selected == value ? "Accent" : "AccentSoft");
            button.SetDynamicResource(Button.TextColorProperty, selected == value ? "OnAccent" : "Accent");
            button.Clicked += async (_, _) =>
            {
                if (saving || selected == value) return;
                saving = true;
                try
                {
                    var days = new Dictionary<string, string>(settings.LunchOrderDays ?? []);
                    var key = date.ToString("yyyy-MM-dd");
                    if (value.Length == 0) days.Remove(key);
                    else days[key] = value;
                    await Api.UpdateScheduleSettings(new { lunchOrderDays = days });
                    await Reload();
                }
                catch (Exception error) { await ShowError("Lunch order", error.Message); }
                finally { saving = false; }
            };
            buttons.Children.Add(button);
        }
        return Ui.Card(Ui.Eyebrow($"Lunch order · {date:dddd}"), Ui.Detail("Choose the order for this date. Your schedule and calendar will update."), buttons);
    }

    private async Task RenderOverview(IReadOnlyList<Course> courses, ScheduleSettings settings, IReadOnlyList<Assignment> assignments)
    {
        var phone = DeviceInfo.Current.Idiom == DeviceIdiom.Phone;
        var requestedDate = date;
        var requestedView = view;
        var visibleDates = view == "month" ? Ui.MonthDates(date) : Enumerable.Range(0, 7).Select(offset => Ui.WeekMonday(date).AddDays(offset)).ToList();
        var start = visibleDates[0];
        var count = visibleDates[^1].DayNumber - start.DayNumber + 1;
        var days = Api.TryCachedDays(start, count, out var cached, out _) ? cached : await Api.Days(start, count);
        if (requestedView != view || date != requestedDate)
        {
            Dispatcher.Dispatch(() => _ = ShowSelection(0));
            return;
        }
        var cards = new List<View>();
        if (view == "month" && phone)
        {
            var zone = TimeZoneInfo.FindSystemTimeZoneById("America/New_York");
            int Due(DateOnly on) => assignments.Count(item => DateTimeOffset.TryParse(item.DueAt, out var at) &&
                DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(at, zone).DateTime) == on);
            Body.Children.Add(PhoneDaybook.Calendar(days, date, Due, async on =>
            {
                date = on;
                view = "day";
                await ShowSelection(0);
            }));
            Body.Children.Add(MonthDetail(days.FirstOrDefault(d => d.Date == date.ToString("yyyy-MM-dd")), courses, settings, assignments));
            return;
        }
        foreach (var day in days)
        {
            if (!DateOnly.TryParse(day.Date, out var on)) continue;
            var dueCount = assignments.Count(item => DateTimeOffset.TryParse(item.DueAt, out var due) &&
                DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(due, TimeZoneInfo.FindSystemTimeZoneById("America/New_York")).DateTime) == on);
            Border card;
            if (view == "week")
            {
                var title = Ui.Label(on.ToString("ddd d"));
                title.FontSize = 14;
                title.HorizontalTextAlignment = TextAlignment.Center;
                title.FontAttributes = FontAttributes.Bold;
                title.SetDynamicResource(Label.TextColorProperty, on == date ? "OnAccent" : "Text");
                var header = new Border { Content = title, Padding = 7, StrokeThickness = 0, StrokeShape = new RoundRectangle { CornerRadius = 11 } };
                if (on == date) header.SetDynamicResource(BackgroundColorProperty, "Accent");
                var content = new VerticalStackLayout { Spacing = 6, Children = { header } };
                if (!day.Open || !string.IsNullOrEmpty(day.Reason)) content.Children.Add(Ui.Detail(day.Reason ?? "No classes"));
                foreach (var slot in day.Slots)
                {
                    var (subject, room) = ScheduleDisplay.For(slot, courses, settings);
                    var name = Ui.Label(subject);
                    name.FontSize = 13;
                    name.MaxLines = 2;
                    name.LineBreakMode = LineBreakMode.TailTruncation;
                    var time = Ui.Detail((phone ? Ui.ClockTime(slot.Start).Split(' ')[0] : Ui.ClockTime(slot.Start)) + (string.IsNullOrWhiteSpace(slot.Block) ? "" : $" · {slot.Block}"));
                    time.FontSize = 11;
                    var contents = new VerticalStackLayout { Spacing = 3, Children = { name, time } };
                    if (!string.IsNullOrWhiteSpace(room))
                    {
                        var location = Ui.Detail(room);
                        location.FontSize = 11;
                        location.MaxLines = 1;
                        contents.Children.Add(location);
                    }
                    var cell = new Border { Content = contents, MinimumHeightRequest = phone ? 79 : 74, Padding = 7, StrokeThickness = 0, StrokeShape = new RoundRectangle { CornerRadius = 11 } };
                    cell.SetDynamicResource(BackgroundColorProperty, slot.Block is { Length: 1 } ? $"Block{slot.Block}" : "AccentSoft");
                    content.Children.Add(cell);
                }
                if (dueCount > 0) content.Children.Add(Ui.Eyebrow($"{dueCount} due"));
                card = new Border { Content = content, StrokeThickness = 0, VerticalOptions = LayoutOptions.Start };
            }
            else
            {
                var status = Ui.Detail(!day.Open ? "No school" : day.RotationIndex is null ? "School day" : $"Day {day.RotationIndex + 1}");
                status.MaxLines = 1;
                var blocks = day.Slots.Where(slot => slot.Type == "class" && !string.IsNullOrWhiteSpace(slot.Block)).Select(slot => slot.Block!).Distinct().ToList();
                if (phone)
                {
                    status.FontSize = 10;
                    var blockText = Ui.Detail(blocks.Count > 0 ? string.Join(" ", blocks) : "·");
                    blockText.FontSize = 10;
                    blockText.MaxLines = 1;
                    blockText.LineBreakMode = LineBreakMode.TailTruncation;
                    card = dueCount > 0
                        ? Ui.CompactDay(on, date, on.Month == date.Month, true, status, blockText, Ui.Detail($"{dueCount} due"))
                        : Ui.CompactDay(on, date, on.Month == date.Month, true, status, blockText);
                }
                else
                {
                    var blockLine = Ui.Detail(blocks.Count > 0 ? string.Join("  ", blocks) : day.Open ? "No blocks" : day.Reason ?? "No school");
                    blockLine.FontSize = 11;
                    blockLine.MaxLines = 1;
                    blockLine.LineBreakMode = LineBreakMode.TailTruncation;
                    card = dueCount > 0
                        ? Ui.CompactDay(on, date, on.Month == date.Month, status, blockLine, Ui.Eyebrow($"{dueCount} due"))
                        : Ui.CompactDay(on, date, on.Month == date.Month, status, blockLine);
                    card.WidthRequest = 146;
                }
            }
            card.GestureRecognizers.Add(new TapGestureRecognizer { Command = new Command(async () => { date = on; if (view == "week") view = "day"; await ShowSelection(); }) });
            cards.Add(card);
        }
        if (view == "week")
        {
            var work = new VerticalStackLayout { Spacing = 8, Children = { Ui.Heading("This week") } };
            var zone = TimeZoneInfo.FindSystemTimeZoneById("America/New_York");
            foreach (var item in assignments)
            {
                if (!DateTimeOffset.TryParse(item.DueAt, out var at)) continue;
                var due = DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(at, zone).DateTime);
                if (due < start || due >= start.AddDays(7)) continue;
                work.Children.Add(AssignmentUi.Card(item, Api, Navigation, async () => await Reload(showLoading: false), ShowError));
            }
            if (work.Children.Count == 1) work.Children.Add(Ui.Detail("No assignments due this week."));
            Body.Children.Add(Ui.Columns(Ui.PlannerBoard(cards, date.DayNumber - start.DayNumber), work));
        }
        else
        {
            var selectedDay = days.FirstOrDefault(day => day.Date == date.ToString("yyyy-MM-dd"));
            Body.Children.Add(Ui.CalendarWithDetail(Ui.MonthBoard(cards), MonthDetail(selectedDay, courses, settings, assignments)));
        }
    }

    private View MonthDetail(SchoolDay? day, IReadOnlyList<Course> courses, ScheduleSettings settings, IReadOnlyList<Assignment> assignments)
    {
        var title = Ui.Label(date.ToString("dddd, MMMM d"));
        title.FontFamily = "Georgia";
        title.FontSize = 24;
        var content = new VerticalStackLayout { Spacing = 10, Children = { Ui.Eyebrow("Selected day"), title } };
        if (day is null) content.Children.Add(Ui.Detail("No schedule is available for this day."));
        else
        {
            content.Children.Add(Ui.Detail(day.Open ? day.RotationIndex is null ? "School day" : $"Day {day.RotationIndex + 1}" : day.Reason ?? "No school"));
            foreach (var slot in day.Slots)
            {
                var (name, room) = ScheduleDisplay.For(slot, courses, settings);
                var label = Ui.Label(slot.Type == "lunch" || slot.ContainsLunch ? "Lunch" : name);
                label.FontSize = 13;
                label.FontAttributes = FontAttributes.Bold;
                var sub = Ui.Detail(Ui.ClockRange(slot.Start, slot.End) + (string.IsNullOrWhiteSpace(room) ? "" : $" · {room}"));
                var info = new VerticalStackLayout { Spacing = 2, Children = { label, sub } };
                var badge = Ui.Eyebrow(slot.Block ?? (slot.Type == "lunch" || slot.ContainsLunch ? "Lunch" : "·"));
                badge.CharacterSpacing = 0;
                badge.HorizontalTextAlignment = TextAlignment.Center;
                badge.VerticalTextAlignment = TextAlignment.Center;
                var row = new Grid { ColumnDefinitions = new ColumnDefinitionCollection { new(45), new(GridLength.Star) }, ColumnSpacing = 9, Padding = new Thickness(0, 6) };
                row.Children.Add(badge);
                Grid.SetColumn(info, 1);
                row.Children.Add(info);
                content.Children.Add(row);
            }
            if (day.Open && day.Slots.Count == 0) content.Children.Add(Ui.Detail("No classes on the schedule."));
        }
        var due = assignments.Where(item => DateTimeOffset.TryParse(item.DueAt, out var at) &&
            DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(at, TimeZoneInfo.FindSystemTimeZoneById("America/New_York")).DateTime) == date).ToList();
        if (due.Count > 0)
        {
            content.Children.Add(Ui.Eyebrow($"{due.Count} due"));
            foreach (var item in due.Take(3)) content.Children.Add(Ui.Detail(item.Title));
        }
        content.Children.Add(Ui.QuietAction("Open day", async (_, _) => { view = "day"; await ShowSelection(); }));
        return Ui.Card(content);
    }
}

internal static class AssignmentUi
{
    public static Entry EstimateField(int? minutes)
    {
        var field = Ui.Input("Minutes (optional)");
        field.Keyboard = Keyboard.Numeric;
        field.Text = minutes?.ToString();
        return field;
    }

    public static int? ReadEstimate(Entry field)
    {
        if (string.IsNullOrWhiteSpace(field.Text)) return null;
        if (int.TryParse(field.Text, out var minutes) && minutes is >= 1 and <= 1440) return minutes;
        throw new ArgumentException("Enter 1 to 1440 minutes or leave the estimate blank.");
    }

    public static readonly string[] Buckets = ["missing", "today", "tomorrow", "week", "later", "completed"];
    public static readonly HashSet<string> Completed = ["TURNED_IN", "RETURNED", "EXCUSED", "MANUALLY_COMPLETED"];

    public static string Bucket(Assignment item)
    {
        if (Completed.Contains(item.State ?? "")) return "completed";
        if (item.Late) return "missing";
        if (!DateTimeOffset.TryParse(item.DueAt, out var due)) return "later";
        var date = DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(due, TimeZoneInfo.FindSystemTimeZoneById("America/New_York")).DateTime);
        var today = SchoolClock.Today();
        if (date < today) return "missing";
        if (date == today) return "today";
        if (date == today.AddDays(1)) return "tomorrow";
        return date <= today.AddDays(7) ? "week" : "later";
    }

    public static Border Card(Assignment item, WickCentralApi api, INavigation navigation, Func<Task> onChanged, Func<string, string, Task> onError)
    {
        var bucket = Bucket(item);
        var phone = DeviceInfo.Current.Idiom == DeviceIdiom.Phone;
        var isDone = Completed.Contains(item.State ?? "");

        var stripe = new Border
        {
            WidthRequest = 3,
            StrokeThickness = 0,
            StrokeShape = new RoundRectangle { CornerRadius = new CornerRadius(2) },
            Margin = new Thickness(0, 2)
        };
        stripe.SetDynamicResource(Border.BackgroundColorProperty, bucket == "missing" ? "Danger" : bucket == "completed" ? "Muted" : "Accent");

        var title = Ui.Label(item.Title);
        title.FontSize = phone ? 14.5 : 15.5;
        title.FontAttributes = FontAttributes.Bold;
        title.MaxLines = 2;
        title.LineBreakMode = LineBreakMode.TailTruncation;
        if (isDone)
        {
            title.Opacity = 0.6;
            title.TextDecorations = TextDecorations.Strikethrough;
        }

        var provider = item.Source == "canvas" ? "Canvas" : "Classroom";
        var duration = item.EstimateMinutes is int minutes ? $" · {minutes} min" : "";
        var meta = Ui.Detail($"{item.CourseName} · {provider}{duration}");
        meta.FontSize = 12.5;
        meta.MaxLines = 1;
        meta.LineBreakMode = LineBreakMode.TailTruncation;

        var dueText = bucket == "missing" ? "Missing" : bucket == "completed" ? "Completed" : Ui.DateTimeLabel(item.DueAt);
        var dueLabel = new Label
        {
            Text = dueText,
            FontSize = 12,
            FontAttributes = FontAttributes.Bold,
            MaxLines = 1,
            LineBreakMode = LineBreakMode.TailTruncation
        };
        dueLabel.SetDynamicResource(Label.TextColorProperty, bucket == "missing" ? "Danger" : bucket == "completed" ? "Muted" : "Accent");

        var text = new VerticalStackLayout { Spacing = 2, VerticalOptions = LayoutOptions.Center, Children = { title, meta, dueLabel } };

        var trailing = new HorizontalStackLayout { Spacing = 6, VerticalOptions = LayoutOptions.Center, HorizontalOptions = LayoutOptions.End };

        var hasCompletionUrl = Uri.TryCreate(item.CompletionUrl, UriKind.Absolute, out var completionUrl) && completionUrl.Scheme == Uri.UriSchemeHttps;
        if (item.ManualCompletionAllowed || hasCompletionUrl)
        {
            var doneIcon = Ui.Symbol(isDone ? "checkmark.circle.fill" : "circle", "check", 19, isDone ? "Accent" : "Muted", bold: false);
            var doneBtn = new Border
            {
                WidthRequest = 36,
                HeightRequest = 36,
                StrokeThickness = 1,
                StrokeShape = new RoundRectangle { CornerRadius = new CornerRadius(18) },
                Content = doneIcon,
                VerticalOptions = LayoutOptions.Center,
                AutomationId = isDone ? "Mark incomplete" : "Mark as done"
            };
            SemanticProperties.SetDescription(doneBtn, isDone ? "Mark incomplete" : "Mark as done");
            doneBtn.SetDynamicResource(Border.BackgroundColorProperty, isDone ? "AccentSoft" : "SurfaceAlt");
            doneBtn.SetDynamicResource(Border.StrokeProperty, isDone ? "AccentBrush" : "OutlineBrush");

            var busy = false;
            doneBtn.GestureRecognizers.Add(new TapGestureRecognizer
            {
                Command = new Command(async () =>
                {
                    if (busy) return;
                    Ui.HapticClick();
                    _ = Ui.AnimateTap(doneBtn);
                    if (item.ManualCompletionAllowed)
                    {
                        busy = true;
                        var nextDone = !isDone;
                        isDone = nextDone;
                        doneBtn.Content = Ui.Symbol(nextDone ? "checkmark.circle.fill" : "circle", "check", 19, nextDone ? "Accent" : "Muted", bold: false);
                        doneBtn.SetDynamicResource(Border.BackgroundColorProperty, nextDone ? "AccentSoft" : "SurfaceAlt");
                        doneBtn.SetDynamicResource(Border.StrokeProperty, nextDone ? "AccentBrush" : "OutlineBrush");
                        title.Opacity = nextDone ? 0.6 : 1;
                        title.TextDecorations = nextDone ? TextDecorations.Strikethrough : TextDecorations.None;
                        try
                        {
                            await api.SetAssignmentDone(item, nextDone);
                            await onChanged();
                        }
                        catch (Exception error)
                        {
                            isDone = !nextDone;
                            await onError("Assignment", error.Message);
                            await onChanged();
                        }
                        finally { busy = false; }
                    }
                    else if (completionUrl is not null)
                    {
                        var itemUrl = Uri.TryCreate(item.Url, UriKind.Absolute, out var parsedUrl) && parsedUrl.Scheme == Uri.UriSchemeHttps ? parsedUrl : null;
                        await Ui.OpenExternalAppOrBrowser(completionUrl, itemUrl);
                    }
                })
            });
            trailing.Children.Add(doneBtn);
        }

        if (Uri.TryCreate(item.Url, UriKind.Absolute, out var url) && url.Scheme == Uri.UriSchemeHttps)
        {
            var openBtn = Ui.IconCircleButton(
                "arrow.up.right",
                "external",
                () => Ui.OpenExternalAppOrBrowser(url),
                "Open assignment",
                size: 32,
                tintKey: "Accent");
            trailing.Children.Add(openBtn);
        }

        var chev = Ui.Detail("›");
        chev.FontSize = 20;
        chev.VerticalTextAlignment = TextAlignment.Center;
        trailing.Children.Add(chev);

        var grid = new Grid
        {
            ColumnDefinitions = new ColumnDefinitionCollection { new(3), new(GridLength.Star), new(GridLength.Auto) },
            ColumnSpacing = 10
        };
        grid.Children.Add(stripe);
        Grid.SetColumn(text, 1);
        grid.Children.Add(text);
        Grid.SetColumn(trailing, 2);
        grid.Children.Add(trailing);

        var card = new Border
        {
            StrokeThickness = phone ? 0 : 1,
            StrokeShape = new RoundRectangle { CornerRadius = new CornerRadius(15) },
            Padding = phone ? new Thickness(14, 13) : new Thickness(15, 13),
            Content = grid
        };
        card.SetDynamicResource(Border.BackgroundColorProperty, "Surface");
        card.SetDynamicResource(Border.StrokeProperty, "OutlineBrush");
        card.GestureRecognizers.Add(new TapGestureRecognizer
        {
            Command = new Command(async () =>
            {
                _ = Ui.AnimateTap(card);
                await OpenDetails(item, api, navigation, onChanged, onError);
            })
        });
        return card;
    }

    public static async Task OpenDetails(Assignment item, WickCentralApi api, INavigation navigation, Func<Task> onChanged, Func<string, string, Task> onError)
    {
        var phone = DeviceInfo.Current.Idiom == DeviceIdiom.Phone;
        var bucket = Bucket(item);
        var complete = Completed.Contains(item.State ?? "");
        var provider = item.Source == "canvas" ? "Canvas" : "Google Classroom";

        var page = new ContentPage { Title = "Assignment" };
        page.SetDynamicResource(ContentPage.BackgroundColorProperty, "Page");

        var closeBtn = Ui.IconCircleButton("xmark", "info", () => navigation.PopModalAsync(), "Close", size: 36, tintKey: "Text");

        var topHeader = new Grid
        {
            ColumnDefinitions = new ColumnDefinitionCollection { new(GridLength.Star), new(GridLength.Auto) },
            ColumnSpacing = 12,
            Padding = phone ? new Thickness(18, 14, 18, 12) : new Thickness(28, 20, 28, 14)
        };
        var courseSub = Ui.Eyebrow(provider);
        var courseName = Ui.Label(item.CourseName);
        courseName.FontSize = phone ? 15 : 17;
        courseName.FontAttributes = FontAttributes.Bold;
        courseName.LineBreakMode = LineBreakMode.TailTruncation;
        courseName.MaxLines = 1;
        topHeader.Children.Add(new VerticalStackLayout { Spacing = 2, VerticalOptions = LayoutOptions.Center, Children = { courseSub, courseName } });
        Grid.SetColumn(closeBtn, 1);
        topHeader.Children.Add(closeBtn);

        var topRule = new Border { HeightRequest = 1, StrokeThickness = 0, Opacity = 0.5 };
        topRule.SetDynamicResource(Border.BackgroundColorProperty, "Outline");

        var titleLabel = new Label
        {
            Text = item.Title,
            FontFamily = "Georgia",
            FontSize = phone ? 27 : 33,
            FontAttributes = FontAttributes.Bold,
            LineBreakMode = LineBreakMode.WordWrap
        };
        titleLabel.SetDynamicResource(Label.TextColorProperty, "Text");

        var statusText = bucket == "missing" ? "Missing" : complete ? "Completed" : (item.State ?? "Assigned").Replace('_', ' ');
        var statusChipLabel = new Label
        {
            Text = statusText.ToUpperInvariant(),
            FontSize = 11.5,
            FontAttributes = FontAttributes.Bold,
            CharacterSpacing = 1.0,
            VerticalTextAlignment = TextAlignment.Center
        };
        statusChipLabel.SetDynamicResource(Label.TextColorProperty, bucket == "missing" ? "Danger" : complete ? "Muted" : "Accent");
        var statusChip = new Border
        {
            HeightRequest = 28,
            Padding = new Thickness(11, 0),
            StrokeThickness = 0,
            StrokeShape = new RoundRectangle { CornerRadius = new CornerRadius(14) },
            HorizontalOptions = LayoutOptions.Start,
            Content = statusChipLabel
        };
        statusChip.SetDynamicResource(Border.BackgroundColorProperty, "AccentSoft");

        var dueLabel = Ui.Label($"Due {Ui.DateTimeLabel(item.DueAt)}");
        dueLabel.FontSize = phone ? 16 : 18;
        dueLabel.FontAttributes = FontAttributes.Bold;

        var metaCard = Ui.Card(statusChip, dueLabel);
        metaCard.Padding = new Thickness(18, 16);

        var instructionsText = Ui.AssignmentInstructions(string.IsNullOrWhiteSpace(item.Description)
            ? "No instructions were provided for this assignment."
            : item.Description);
        instructionsText.FontSize = phone ? 16.5 : 17.5;
        instructionsText.LineHeight = 1.38;

        var instructionsCard = Ui.Card(Ui.Eyebrow("Instructions"), instructionsText);
        instructionsCard.Padding = new Thickness(18, 18);

        var actions = new VerticalStackLayout { Spacing = 10 };
        if (item.ManualCompletionAllowed)
        {
            var toggleBtn = Ui.Action(complete ? "Mark incomplete" : "Mark as done", async (_, _) =>
            {
                Ui.HapticClick();
                try
                {
                    await api.SetAssignmentDone(item, !complete);
                    await Ui.CloseCurrentModal(navigation, page);
                    await onChanged();
                }
                catch (Exception error) { await onError("Assignment", error.Message); }
            });
            toggleBtn.HeightRequest = 52;
            toggleBtn.FontSize = 16;
            actions.Children.Add(toggleBtn);
        }
        else if (Uri.TryCreate(item.CompletionUrl, UriKind.Absolute, out var completionUrl) && completionUrl.Scheme == Uri.UriSchemeHttps)
        {
            var itemUrl = Uri.TryCreate(item.Url, UriKind.Absolute, out var parsedUrl) && parsedUrl.Scheme == Uri.UriSchemeHttps ? parsedUrl : null;
            var doneWeb = Ui.Action("Mark done in Classroom", async (_, _) => await Ui.OpenExternalAppOrBrowser(completionUrl, itemUrl));
            doneWeb.HeightRequest = 52;
            doneWeb.FontSize = 16;
            actions.Children.Add(doneWeb);
        }

        if (Uri.TryCreate(item.Url, UriKind.Absolute, out var url) && url.Scheme == Uri.UriSchemeHttps)
        {
            var openBtn = Ui.QuietAction($"Open in {provider}", async (_, _) => await Ui.OpenExternalAppOrBrowser(url));
            openBtn.HeightRequest = 50;
            openBtn.FontSize = 15.5;
            openBtn.FontAttributes = FontAttributes.Bold;
            actions.Children.Add(openBtn);
        }

        var estimate = EstimateField(item.EstimateMinutes);
        var saveEstimate = Ui.QuietAction("Save estimate", async (_, _) =>
        {
            try
            {
                var minutes = ReadEstimate(estimate);
                if (minutes != item.EstimateMinutes) await api.SetAssignmentEstimate(item, minutes);
                await Ui.CloseCurrentModal(navigation, page);
                await onChanged();
            }
            catch (Exception error) { await onError("Time estimate", error.Message); }
        });
        var estimateCard = Ui.Card(Ui.Eyebrow("Time estimate"), estimate, saveEstimate);
        var note = Ui.Detail("Submissions and teacher feedback stay in your learning system.");
        note.FontSize = 13;
        note.Margin = new Thickness(2, 2, 2, 0);

        var scrollBody = new VerticalStackLayout
        {
            Spacing = 14,
            Padding = phone ? new Thickness(18, 14, 18, 36) : new Thickness(28, 18, 28, 42),
            Children = { titleLabel, metaCard, instructionsCard, estimateCard, actions, note }
        };

        var root = new Grid
        {
            RowDefinitions = new RowDefinitionCollection { new(GridLength.Auto), new(GridLength.Auto), new(GridLength.Star) },
            RowSpacing = 0
        };
        root.Children.Add(topHeader);
        Grid.SetRow(topRule, 1);
        root.Children.Add(topRule);
        var scroller = new ScrollView { Content = scrollBody };
        Grid.SetRow(scroller, 2);
        root.Children.Add(scroller);

        page.Content = root;
        await navigation.PushModalAsync(page);
    }
}

public sealed class WorkPage : DataPage
{
    private string filter = "upcoming";
    private List<Assignment>? savedAssignments;
    private int displayedVisibility = -1;
    private List<PersonalTask>? savedTasks;
    private readonly SegmentedSwitch filterSwitch;

    public WorkPage(WickCentralApi api) : base("Work", api, inlineRefresh: true)
    {
        var phone = DeviceInfo.Current.Idiom == DeviceIdiom.Phone;
        filterSwitch = new SegmentedSwitch(
            [("upcoming", "To do"), ("week", "7 days"), ("done", "Done"), ("all", "All")],
            filter,
            key =>
            {
                filter = key;
                if (savedAssignments is not null && savedTasks is not null)
                {
                    DrawWork(savedAssignments, savedTasks, animate: true);
                    return Task.CompletedTask;
                }
                return Reload(showLoading: false);
            },
            compact: phone,
            fixedTrackWidth: phone ? null : 320);
        if (phone)
        {
            filterSwitch.WidthRequest = -1;
            filterSwitch.HorizontalOptions = LayoutOptions.Fill;
        }

        var addBtn = Ui.ActionPill("Add", "plus", "add", () => OpenTaskEditor(null), compact: false);
        addBtn.HeightRequest = phone ? 36 : 38;
        addBtn.StrokeShape = new RoundRectangle { CornerRadius = new CornerRadius(18) };

        SetPinnedHeader("Work", trailing: addBtn, showRefresh: true, extraRows: filterSwitch);
    }

    protected override bool RenderFromCache()
    {
        if (displayedVisibility != Api.VisibilityVersion)
        {
            displayedVisibility = Api.VisibilityVersion;
            savedAssignments = null;
            Body.Children.Clear();
        }
        if (!Api.TryCachedAssignments("all", out var assignments, out _) ||
            !Api.TryCachedTasks(out var tasks, out _))
            return false;
        savedAssignments = assignments;
        savedTasks = tasks;
        DrawWork(savedAssignments, savedTasks, animate: false);
        return true;
    }

    protected override async Task Render()
    {
        var hasFreshAssignments = Api.TryCachedAssignments("all", out var cachedA, out var expA) && !expA;
        var hasFreshTasks = Api.TryCachedTasks(out var cachedT, out var expT) && !expT;
        if (hasFreshAssignments && hasFreshTasks && ReferenceEquals(savedAssignments, cachedA) &&
            ReferenceEquals(savedTasks, cachedT) && Body.Children.Count > 0)
            return;

        var assignmentsRequest = hasFreshAssignments ? Task.FromResult(cachedA) : Api.Assignments("all");
        var tasksRequest = hasFreshTasks ? Task.FromResult(cachedT) : Api.Tasks();
        await Task.WhenAll(assignmentsRequest, tasksRequest);
        savedAssignments = await assignmentsRequest;
        savedTasks = await tasksRequest;
        DrawWork(savedAssignments, savedTasks, animate: false);
    }

    private void DrawWork(List<Assignment> assignments, List<PersonalTask> tasks, bool animate)
    {
        var groups = AssignmentUi.Buckets.ToDictionary(bucket => bucket, bucket => assignments.Where(item => AssignmentUi.Bucket(item) == bucket).ToList());
        var phone = DeviceInfo.Current.Idiom == DeviceIdiom.Phone;
        Body.Children.Clear();

        if (!phone)
        {
            var summary = new[]
            {
                ("Missing", "missing", groups["missing"].Count > 0 ? "Danger" : "Text"),
                ("Today", "today", groups["today"].Count > 0 ? "Accent" : "Text"),
                ("Tomorrow", "tomorrow", "Text"),
                ("Week", "week", "Text")
            };
            var statGrid = new Grid { ColumnSpacing = 0 };
            for (var i = 0; i < summary.Length; i++)
            {
                if (i > 0) statGrid.ColumnDefinitions.Add(new ColumnDefinition(new GridLength(1)));
                statGrid.ColumnDefinitions.Add(new ColumnDefinition(GridLength.Star));
            }
            for (var i = 0; i < summary.Length; i++)
            {
                var (caption, bucket, colorKey) = summary[i];
                if (i > 0)
                {
                    var sep = new Border { WidthRequest = 1, Margin = new Thickness(0, 6), StrokeThickness = 0, Opacity = 0.5 };
                    sep.SetDynamicResource(Border.BackgroundColorProperty, "Outline");
                    Grid.SetColumn(sep, i * 2 - 1);
                    statGrid.Children.Add(sep);
                }
                var value = new Label
                {
                    Text = groups[bucket].Count.ToString(),
                    FontSize = 22,
                    FontAttributes = FontAttributes.Bold,
                    HorizontalTextAlignment = TextAlignment.Center
                };
                value.SetDynamicResource(Label.TextColorProperty, colorKey);
                var cap = new Label
                {
                    Text = caption,
                    FontSize = 11.5,
                    HorizontalTextAlignment = TextAlignment.Center,
                    LineBreakMode = LineBreakMode.NoWrap,
                    MaxLines = 1
                };
                cap.SetDynamicResource(Label.TextColorProperty, "Muted");
                var cell = new VerticalStackLayout { Spacing = 1, Padding = new Thickness(4, 2), Children = { value, cap } };
                Grid.SetColumn(cell, i * 2);
                statGrid.Children.Add(cell);
            }
            var statBar = new Border
            {
                StrokeThickness = 1,
                StrokeShape = new RoundRectangle { CornerRadius = new CornerRadius(15) },
                Padding = new Thickness(12, 12),
                Margin = new Thickness(0, 0, 0, 4),
                Content = statGrid
            };
            statBar.SetDynamicResource(Border.BackgroundColorProperty, "Surface");
            statBar.SetDynamicResource(Border.StrokeProperty, "OutlineBrush");
            Body.Children.Add(statBar);
        }

        var tasksColumn = new VerticalStackLayout { Spacing = 7 };
        var assignmentsColumn = new VerticalStackLayout { Spacing = 7 };

        var shown = 0;
        foreach (var bucket in AssignmentUi.Buckets)
        {
            if (filter == "done" && bucket != "completed" || filter == "week" && bucket is "later" or "completed" || filter == "upcoming" && bucket == "completed") continue;
            var items = groups[bucket];
            if (items.Count == 0) continue;
            shown += items.Count;
            var label = bucket switch { "missing" => "Missing", "today" => "Due today", "tomorrow" => "Due tomorrow", "week" => "Later this week", "later" => "Later", _ => "Completed" };
            var sectionRow = new HorizontalStackLayout
            {
                Spacing = 6,
                Margin = new Thickness(2, shown == items.Count ? 4 : 10, 0, 2),
                Children = { Ui.Eyebrow(label), Ui.Detail($"· {items.Count}") }
            };
            assignmentsColumn.Children.Add(phone ? Ui.Heading(label) : sectionRow);
            foreach (var item in items)
                assignmentsColumn.Children.Add(AssignmentUi.Card(item, Api, Navigation, () => Reload(showLoading: false), ShowError));
        }
        if (shown == 0) assignmentsColumn.Children.Add(Ui.Empty("Nothing in this view", "Your assignments will show here once synced."));

        var taskHeading = new Grid
        {
            ColumnDefinitions = new ColumnDefinitionCollection { new(GridLength.Star), new(GridLength.Auto) },
            Margin = new Thickness(2, 12, 0, 4)
        };
        var remindersTitle = Ui.Eyebrow("Personal tasks");
        remindersTitle.VerticalTextAlignment = TextAlignment.Center;
        taskHeading.Children.Add(remindersTitle);

        var addPillText = new Label { Text = "Add task", FontSize = 13.5, FontAttributes = FontAttributes.Bold, VerticalTextAlignment = TextAlignment.Center };
        addPillText.SetDynamicResource(Label.TextColorProperty, "Accent");
        var addPill = new Border
        {
            HeightRequest = 40,
            Padding = new Thickness(14, 0),
            StrokeThickness = 1,
            StrokeShape = new RoundRectangle { CornerRadius = new CornerRadius(20) },
            AutomationId = "Add task",
            Content = new HorizontalStackLayout { Spacing = 6, VerticalOptions = LayoutOptions.Center, Children = { Ui.Symbol("plus", "add", 14, "Accent", bold: true), addPillText } }
        };
        addPill.SetDynamicResource(Border.BackgroundColorProperty, "AccentSoft");
        addPill.SetDynamicResource(Border.StrokeProperty, "OutlineBrush");
        addPill.GestureRecognizers.Add(new TapGestureRecognizer
        {
            Command = new Command(async () =>
            {
                Ui.HapticClick();
                _ = Ui.AnimateTap(addPill);
                await OpenTaskEditor(null);
            })
        });
        Grid.SetColumn(addPill, 1);
        taskHeading.Children.Add(addPill);
        tasksColumn.Children.Add(taskHeading);

        var shownTasks = tasks.Where(task => filter == "all" || filter == "done" ? filter == "all" || task.Done : !task.Done && (filter != "week" || !DateOnly.TryParse(task.DueDate, out var due) || due <= SchoolClock.Today().AddDays(7))).ToList();
        foreach (var task in shownTasks)
        {
            var isDone = task.Done;
            var checkIcon = Ui.Symbol(isDone ? "checkmark.circle.fill" : "circle", "check", 22, isDone ? "Accent" : "Muted", bold: false);
            var checkHit = new Border
            {
                WidthRequest = 40,
                HeightRequest = 40,
                StrokeThickness = 0,
                BackgroundColor = Colors.Transparent,
                Content = checkIcon
            };
            var titleLbl = Ui.Label(task.Title);
            titleLbl.FontSize = 14.5;
            titleLbl.FontAttributes = FontAttributes.Bold;
            titleLbl.Opacity = isDone ? 0.55 : 1;
            if (isDone) titleLbl.TextDecorations = TextDecorations.Strikethrough;

            checkHit.GestureRecognizers.Add(new TapGestureRecognizer
            {
                Command = new Command(async () =>
                {
                    Ui.HapticClick();
                    _ = Ui.AnimateTap(checkHit);
                    var nextDone = !isDone;
                    try
                    {
                        await Api.SetTaskDone(task.Id, nextDone);
                        await Reload(showLoading: false);
                    }
                    catch (Exception error) { await ShowError("Task", error.Message); }
                })
            });

            var taskText = new VerticalStackLayout { Spacing = 2, VerticalOptions = LayoutOptions.Center, Children = { titleLbl } };
            if (!string.IsNullOrWhiteSpace(task.DueDate) || task.EstimateMinutes is not null)
            {
                var dueLbl = Ui.Detail(string.Join(" · ", new[] { task.DueDate,
                    TimeOnly.TryParse(task.DueTime, out var clock) ? clock.ToString("h:mm tt") : null,
                    task.EstimateMinutes is int minutes ? $"{minutes} min" : null }.Where(value => !string.IsNullOrEmpty(value))));
                dueLbl.FontSize = 12;
                taskText.Children.Add(dueLbl);
            }

            var editBtn = Ui.IconCircleButton("pencil", "edit", () => OpenTaskEditor(task), "Edit task", size: 34, tintKey: "Muted");
            var deleteBtn = Ui.IconCircleButton("trash", "trash", async () =>
            {
                if (!await ConfirmDelete(task.Title)) return;
                try { await Api.DeleteTask(task.Id); await Reload(showLoading: false); }
                catch (Exception error) { await ShowError("Task", error.Message); }
            }, "Delete task", size: 34, tintKey: "Danger");

            var row = new Grid
            {
                ColumnDefinitions = new ColumnDefinitionCollection { new(40), new(GridLength.Star), new(GridLength.Auto), new(GridLength.Auto) },
                ColumnSpacing = 8
            };
            row.Children.Add(checkHit);
            Grid.SetColumn(taskText, 1);
            row.Children.Add(taskText);
            Grid.SetColumn(editBtn, 2);
            row.Children.Add(editBtn);
            Grid.SetColumn(deleteBtn, 3);
            row.Children.Add(deleteBtn);

            var taskCard = new Border
            {
                StrokeThickness = 1,
                StrokeShape = new RoundRectangle { CornerRadius = new CornerRadius(14) },
                Padding = new Thickness(10, 8),
                Content = row
            };
            taskCard.SetDynamicResource(Border.BackgroundColorProperty, "Surface");
            taskCard.SetDynamicResource(Border.StrokeProperty, "OutlineBrush");
            tasksColumn.Children.Add(taskCard);
        }
        if (shownTasks.Count == 0) tasksColumn.Children.Add(Ui.Empty("Nothing on your list", "Tap Add task whenever something comes up."));
        Body.Children.Add(Ui.Columns(assignmentsColumn, tasksColumn));
        if (animate) Ui.AnimateSwap(Body, 0);
    }

    private async Task OpenTaskEditor(PersonalTask? task)
    {
        var page = new ContentPage { Title = task is null ? "Add task" : "Edit task", Padding = new Thickness(22, 28) };
        page.SetDynamicResource(BackgroundColorProperty, "Page");
        var title = Ui.Input("What do you need to do?");
        page.Appearing += (_, _) => title.Focus();
        title.Text = task?.Title;
        title.MaxLength = 300;
        var hasDue = new Switch { IsToggled = task?.DueDate is not null };
        var due = new DatePicker { Date = DateTime.TryParse(task?.DueDate, out var parsed) ? parsed : DateTime.Today, IsVisible = hasDue.IsToggled };
        var notes = new Editor { Placeholder = "Notes", Text = task?.Notes, MaxLength = 2000, MinimumHeightRequest = 76, AutoSize = EditorAutoSizeOption.TextChanges };
        notes.SetDynamicResource(Editor.TextColorProperty, "Text");
        var estimate = AssignmentUi.EstimateField(task?.EstimateMinutes);
        var hasTime = new Switch { IsToggled = task?.DueTime is not null };
        var clock = new TimePicker { Time = TimeOnly.TryParse(task?.DueTime, out var time) ? time.ToTimeSpan() : TimeSpan.FromHours(16) };
        var remind = new Switch { IsToggled = task?.Notify == true };
        var timeRow = new HorizontalStackLayout { Spacing = 12, Children = { Ui.Label("Due time (Eastern)"), hasTime } };
        var reminderRow = new VerticalStackLayout
        {
            Spacing = 6,
            Children =
            {
                new HorizontalStackLayout { Spacing = 12, Children = { Ui.Label("Browser reminder"), remind } },
                Ui.Detail("On the due date, alerts go to browsers where you enabled notifications at nextblock.fyi under Settings → App & notifications.")
            }
        };
        void ShowDeadline()
        {
            due.IsVisible = timeRow.IsVisible = reminderRow.IsVisible = hasDue.IsToggled;
            clock.IsVisible = hasDue.IsToggled && hasTime.IsToggled;
        }
        hasDue.Toggled += (_, _) => ShowDeadline();
        hasTime.Toggled += (_, _) => ShowDeadline();
        ShowDeadline();
        var dueRow = new HorizontalStackLayout { Spacing = 12, Children = { Ui.Label("Due date"), hasDue } };
        var save = Ui.Action("Save task", async (_, _) =>
        {
            if (string.IsNullOrWhiteSpace(title.Text)) { await ShowError("Task", "Enter a task title."); return; }
            try
            {
                var dueDate = hasDue.IsToggled ? DateOnly.FromDateTime(Convert.ToDateTime(due.Date)) : (DateOnly?)null;
                TimeOnly? dueTime = clock.IsVisible ? TimeOnly.FromTimeSpan(clock.Time) : null;
                await Api.SaveTaskDetails(task, title.Text.Trim(), dueDate, dueTime, AssignmentUi.ReadEstimate(estimate),
                    task?.Done ?? false, notes: notes.Text?.Trim() ?? "", notify: remind.IsToggled);
                await Ui.CloseCurrentModal(Navigation, page);
                await Reload();
            }
            catch (Exception error) { await ShowError("Task", error.Message); }
        });
        page.Content = new ScrollView
        {
            Content = new VerticalStackLayout
            {
                Spacing = 14,
                Children =
                {
                    Ui.PageHeader(task is null ? "New task" : "Edit task", "Personal task"),
                    Ui.Card(Ui.Eyebrow("Title"), title, notes),
                    Ui.Card(dueRow, due, timeRow, clock, reminderRow),
                    Ui.Card(Ui.Eyebrow("Time estimate"), estimate),
                    save, Ui.QuietAction("Cancel", async (_, _) => await Navigation.PopModalAsync())
                }
            }
        };
        await Navigation.PushModalAsync(page);
    }

    private Task<bool> ConfirmDelete(string title)
    {
#if NET10_0_OR_GREATER
        return DisplayAlertAsync("Delete task?", title, "Delete", "Cancel");
#else
        return DisplayAlert("Delete task?", title, "Delete", "Cancel");
#endif
    }
}

public sealed class ClassesPage(WickCentralApi api, NativeNotifications notifications) : DataPage("Classes", api)
{
    private string search = "";
    private CourseList? savedCollection;
    private List<Assignment>? savedAssignments;
    private ScheduleSettings? savedSettings;

    protected override bool RenderFromCache()
    {
        if (!Api.TryCachedCourseCollection(out var collection, out _) ||
            !Api.TryCachedScheduleSettings(out var settings, out _))
            return false;
        savedCollection = collection;
        savedSettings = settings;
        savedAssignments = Api.TryCachedAssignments("upcoming", out var a, out _) ? a : [];
        DrawClasses(savedCollection, savedAssignments, savedSettings);
        return true;
    }

    protected override async Task Render()
    {
        var hasFreshCourses = Api.TryCachedCourseCollection(out var cachedCol, out var expCol) && !expCol;
        var hasFreshAssign = Api.TryCachedAssignments("upcoming", out var cachedAssign, out var expAssign) && !expAssign;
        var hasFreshSettings = Api.TryCachedScheduleSettings(out var cachedSet, out var expSet) && !expSet;
        if (hasFreshCourses && hasFreshAssign && hasFreshSettings && savedCollection is not null && Body.Children.Count > 0)
            return;

        var colTask = hasFreshCourses ? Task.FromResult(cachedCol) : Api.CourseCollection();
        var assignTask = hasFreshAssign ? Task.FromResult(cachedAssign) : Api.Assignments();
        var setTask = hasFreshSettings ? Task.FromResult(cachedSet) : Api.GetScheduleSettings();
        await Task.WhenAll(colTask, assignTask, setTask);
        savedCollection = await colTask;
        savedAssignments = await assignTask;
        savedSettings = await setTask;
        DrawClasses(savedCollection, savedAssignments, savedSettings);
    }

    private void DrawClasses(CourseList collection, List<Assignment> assignments, ScheduleSettings settings)
    {
        var allCourses = collection.Data;
        var courses = allCourses.Where(course => course.Visibility != "hidden" && course.Visibility != "removed" && Matches(course.Name, course.Section)).ToList();
        var hidden = allCourses.Where(course => course.Visibility == "hidden" && Matches(course.Name, course.Section)).ToList();
        var removed = collection.Removed.Where(course => Matches(course.Name, null)).ToList();
        Body.Children.Clear();
        SetPinnedHeader("Classes", $"{courses.Count} classes · {courses.Count(course => !string.IsNullOrWhiteSpace(course.Block))} scheduled");
        var query = Ui.Input("Find a class");
        query.Text = search;
        query.Completed += (_, _) => { search = query.Text?.Trim() ?? ""; DrawClasses(collection, assignments, settings); };
        Body.Children.Add(query);
        Body.Children.Add(Ui.Heading("This term"));
        var cards = new List<View>();
        foreach (var course in courses)
        {
            var provider = course.Source == "canvas" ? "Canvas" : course.Source == "classroom" ? "Google Classroom" : "Class";
            var details = string.Join(" · ", new[] { course.Section, course.Room }.Where(x => !string.IsNullOrWhiteSpace(x)));
            var name = Ui.Label(course.Name);
            name.FontSize = 18;
            name.FontAttributes = FontAttributes.Bold;
            var identity = new VerticalStackLayout { Spacing = 5, Children = { Ui.Eyebrow(provider), name } };
            if (!string.IsNullOrWhiteSpace(details)) identity.Children.Add(Ui.Detail(details));
            var block = ClassAction(string.IsNullOrWhiteSpace(course.Block) ? "Set block  ▾" : $"Block {course.Block}  ▾");
            block.Clicked += async (_, _) => await ChooseBlock(course);
            block.VerticalOptions = LayoutOptions.Start;
            var header = new Grid { ColumnDefinitions = new ColumnDefinitionCollection { new(GridLength.Star), new(GridLength.Auto) }, ColumnSpacing = 12 };
            Grid.SetColumn(block, 1);
            header.Children.Add(identity);
            header.Children.Add(block);
            var courseDetails = new VerticalStackLayout { Spacing = 11, Children = { header } };
            var related = assignments.Where(item => item.CourseId == course.Id).Take(2).ToList();
            if (related.Count > 0)
            {
                var next = Ui.Detail($"Up next · {related[0].Title}");
                next.LineBreakMode = LineBreakMode.TailTruncation;
                courseDetails.Children.Add(next);
            }
            var phone = DeviceInfo.Current.Idiom == DeviceIdiom.Phone;
            var actionViews = new List<View>();
            if (Uri.TryCreate(course.Url, UriKind.Absolute, out var url) && url.Scheme == Uri.UriSchemeHttps)
                actionViews.Add(Ui.ActionPill("Open", "arrow.up.right", "external", () => Ui.OpenExternalAppOrBrowser(url), compact: phone));
            if (course.Source == "manual")
                actionViews.Add(Ui.ActionPill("Edit class", "pencil", "edit", () =>
                    Ui.OpenExternalAppOrBrowser(new Uri(WickCentralApi.ProductionOrigin, "#settings/classes")), compact: phone));
            else
            {
                var privateForMatching = settings.HiddenCourses?.Contains(course.Id) == true;
                actionViews.Add(Ui.ActionPill("More", "ellipsis", "info", () => MoreCourseActions(course, privateForMatching, settings), compact: phone));
            }

            if (phone)
            {
                var actions = new Grid { ColumnSpacing = 6, IsVisible = false };
                for (var index = 0; index < actionViews.Count; index++)
                {
                    actions.ColumnDefinitions.Add(new ColumnDefinition(GridLength.Star));
                    Grid.SetColumn(actionViews[index], index);
                    actions.Children.Add(actionViews[index]);
                }
                var disclosure = Ui.QuietAction("Class options");
                disclosure.FontSize = 13;
                disclosure.MinimumHeightRequest = 36;
                disclosure.Padding = new Thickness(0, 4);
                disclosure.HorizontalOptions = LayoutOptions.Start;
                disclosure.BackgroundColor = Colors.Transparent;
                disclosure.Clicked += (_, _) =>
                {
                    Ui.HapticClick();
                    actions.IsVisible = !actions.IsVisible;
                    disclosure.Text = actions.IsVisible ? "Hide options" : "Class options";
                    if (actions.IsVisible) Ui.AnimateFade(actions);
                };
                courseDetails.Children.Add(disclosure);
                courseDetails.Children.Add(actions);
            }
            else
            {
                var actions = new HorizontalStackLayout { Spacing = 8 };
                foreach (var action in actionViews) actions.Children.Add(action);
                courseDetails.Children.Add(actions);
            }
            if (phone && course.Block is { Length: 1 } letter && "ABCDEFG".Contains(letter))
            {
                block.SetDynamicResource(Button.BackgroundColorProperty, $"Block{letter}");
                block.SetDynamicResource(Button.TextColorProperty, "Text");
            }
            var card = Ui.Card(courseDetails);
            card.Padding = new Thickness(18, 17);
            cards.Add(card);
        }
        if (cards.Count > 0) Body.Children.Add(Ui.CardGrid(cards));
        if (hidden.Count > 0)
        {
            Body.Children.Add(Ui.Heading("Hidden courses"));
            foreach (var course in hidden)
            {
                var show = ClassAction("Show course");
                show.Clicked += async (_, _) => await ChangeVisibility(course.Id, "visible");
                var remove = ClassAction("Remove from Next Block");
                remove.Clicked += async (_, _) => { if (await ConfirmRemove(course.Name)) await ChangeVisibility(course.Id, "removed"); };
                var actions = new FlexLayout { Wrap = FlexWrap.Wrap, Children = { show, remove } };
                Body.Children.Add(Ui.Card(Ui.Eyebrow("Hidden"), Ui.Label(course.Name), actions));
            }
        }
        if (removed.Count > 0)
        {
            Body.Children.Add(Ui.Heading("Removed from Next Block"));
            foreach (var course in removed)
            {
                var restore = ClassAction("Restore course");
                restore.Clicked += async (_, _) => await ChangeVisibility(course.Id, "visible");
                Body.Children.Add(Ui.Card(Ui.Eyebrow("Removed"), Ui.Label(course.Name), Ui.Detail("Restore on the next sync."), restore));
            }
        }
        if (courses.Count == 0)
        {
            var syncError = Api.TryCachedProfile(out var profile, out _) ? profile.SyncError : null;
            Body.Children.Add(allCourses.Count > 0 || removed.Count > 0
                ? Ui.Empty("No visible classes", "Show or restore a class above to see it on your schedule.")
                : Ui.Empty("No classes imported yet", string.IsNullOrWhiteSpace(syncError)
                    ? "Connect Google Classroom or Canvas in Next Block to import your classes."
                    : syncError));
            var setup = Ui.ActionPill("Open school connections", "arrow.up.right", "external", () => Browser.Default.OpenAsync(new Uri(WickCentralApi.ProductionOrigin, "#settings"), BrowserLaunchMode.External));
            Body.Children.Add(setup);
        }
    }

    private bool Matches(string name, string? section) => string.IsNullOrWhiteSpace(search) ||
        $"{name} {section}".Contains(search, StringComparison.OrdinalIgnoreCase);

    private static Button ClassAction(string text)
    {
        var phone = DeviceInfo.Current.Idiom == DeviceIdiom.Phone;
        var button = Ui.QuietAction(text);
        button.FontSize = phone ? 11 : 13;
        button.CornerRadius = 11;
        button.HeightRequest = button.MinimumHeightRequest = phone ? 34 : 38;
        button.Padding = new Thickness(phone ? 8 : 12, 0);
        button.Margin = phone ? new Thickness(0, 0, 4, 2) : new Thickness(0, 0, 8, 6);
        return button;
    }

    private async Task ChooseBlock(Course course)
    {
        var choice = await CourseMenu($"Schedule block · {course.Name}", ["Outside schedule", .. "ABCDEFG".Select(letter => $"Block {letter}")]);
        if (choice is null or "Cancel") return;
        var selected = choice == "Outside schedule" ? null : choice.StartsWith("Block ", StringComparison.Ordinal) ? choice[6..] : null;
        if (selected == course.Block) return;
        try
        {
            if (course.Source == "manual")
            {
                var settings = await Api.GetScheduleSettings();
                if (settings.ManualClasses is not { } classes || !classes.Any(c => c.Id == course.Id))
                {
                    await ShowError("Schedule block", "Refresh your classes and try again.");
                    return;
                }
                var manualClasses = classes.Select(c => c.Id == course.Id ? c with { Block = selected ?? "" } : c).ToList();
                await Api.UpdateScheduleSettings(new { manualClasses });
            }
            else await Api.SetCourseBlock(course.Id, selected);
            await Reload();
        }
        catch (Exception error) { await ShowError("Schedule block", error.Message); }
    }

    private async Task MoreCourseActions(Course course, bool privateForMatching, ScheduleSettings settings)
    {
        var matching = privateForMatching ? "Allow classmate matching" : "Hide from classmate matching";
        var choice = await CourseMenu(course.Name, [matching, "Hide course", "Remove from Next Block"]);
        if (choice == matching)
        {
            try
            {
                var excluded = (settings.HiddenCourses ?? []).ToHashSet();
                if (!excluded.Add(course.Id)) excluded.Remove(course.Id);
                await Api.UpdateScheduleSettings(new { hiddenCourses = excluded.ToList() });
                await Reload();
            }
            catch (Exception error) { await ShowError("Classmate matching", error.Message); }
        }
        else if (choice == "Hide course") await ChangeVisibility(course.Id, "hidden");
        else if (choice == "Remove from Next Block" && await ConfirmRemove(course.Name)) await ChangeVisibility(course.Id, "removed");
    }

    private async Task<string?> CourseMenu(string title, string[] actions)
    {
#if NET10_0_OR_GREATER
        return await DisplayActionSheetAsync(title, "Cancel", null, actions);
#else
        return await DisplayActionSheet(title, "Cancel", null, actions);
#endif
    }

    private async Task ChangeVisibility(string id, string visibility)
    {
        try
        {
            await Api.SetCourseVisibility(id, visibility);
            var refreshAlerts = notifications.RefreshAfterVisibilityChange();
            await Reload();
            await refreshAlerts;
        }
        catch (Exception error) { await ShowError("Classes", error.Message); }
    }

    private Task<bool> ConfirmRemove(string name)
    {
#if NET10_0_OR_GREATER
        return DisplayAlertAsync("Remove course?", $"{name} and its assignments will leave Next Block until you restore the course and sync again.", "Remove", "Cancel");
#else
        return DisplayAlert("Remove course?", $"{name} and its assignments will leave Next Block until you restore the course and sync again.", "Remove", "Cancel");
#endif
    }
}

public sealed class ClubsPage(WickCentralApi api, bool modal = false) : DataPage("Clubs", api, modal: modal)
{
    private string search = "";

    protected override async Task Render()
    {
        var all = await Api.Clubs();
        var clubs = all.Where(club => $"{club.Name} {club.Description} {club.Category} {string.Join(' ', club.Tags)}".Contains(search, StringComparison.OrdinalIgnoreCase)).ToList();
        Body.Children.Clear();
        SetPinnedHeader("Clubs", "Find your people");
        var query = Ui.Input("Search clubs or interests");
        query.Text = search;
        query.Completed += async (_, _) => { search = query.Text?.Trim() ?? ""; await Reload(); };
        Body.Children.Add(query);
        var mine = clubs.Where(club => club.Membership?.Status is "active" or "pending").ToList();
        if (mine.Count > 0)
        {
            Body.Children.Add(Ui.Heading("My clubs"));
            Body.Children.Add(Ui.CardGrid(mine.Select(ClubCard).Cast<View>().ToList()));
        }
        Body.Children.Add(Ui.Heading("Discover clubs"));
        if (clubs.Count == 0) Body.Children.Add(Ui.Empty("No clubs match", "Try another search or check back later."));
        else Body.Children.Add(Ui.CardGrid(clubs.Select(ClubCard).Cast<View>().ToList()));
    }

    private Border ClubCard(Club club)
    {
        var status = club.Membership?.Status == "pending" ? "Pending approval" : club.Membership?.Status == "active" ? club.Membership.Role == "leader" ? "Leader" : "Joined" : club.Category ?? "Student club";
        var card = Ui.Card(Ui.Eyebrow(status), Ui.Label(club.Name), Ui.Detail(club.Description ?? "Details are coming soon."),
            Ui.Detail($"{club.MeetingSchedule ?? "Time TBA"} · {club.Location ?? "Location TBA"} · {club.ActiveCount} members"));
        card.GestureRecognizers.Add(new TapGestureRecognizer { Command = new Command(async () => await OpenClub(club)) });
        return card;
    }

    private async Task OpenClub(Club club)
    {
        var detail = await Api.Club(club.Id);
        var page = new ContentPage { Title = detail.Name, Padding = new Thickness(22, 28) };
        page.SetDynamicResource(BackgroundColorProperty, "Page");
        var body = new VerticalStackLayout { Spacing = 10 };
        page.Content = new ScrollView { Content = body };
        body.Children.Add(Ui.PageHeader(detail.Name, detail.Category ?? "Student club"));
        body.Children.Add(Ui.Card(Ui.Label(detail.Description ?? "No description yet."), Ui.Detail($"Meets: {detail.MeetingSchedule ?? "To be announced"}"),
            Ui.Detail($"Location: {detail.Location ?? "To be announced"}"), Ui.Detail($"Members: {detail.ActiveCount}"),
            Ui.Detail($"Joining: {(detail.MembershipMode == "open" ? "Open to students" : "Request approval")}")));
        if (detail.Leaders.Count > 0) body.Children.Add(Ui.Detail("Led by " + string.Join(", ", detail.Leaders.Select(person => person.Name))));
        if (Uri.TryCreate(detail.WebsiteUrl, UriKind.Absolute, out var website) && website.Scheme == Uri.UriSchemeHttps)
            body.Children.Add(Ui.QuietAction("Club website", async (_, _) => await Browser.Default.OpenAsync(website, BrowserLaunchMode.SystemPreferred)));
        if (detail.Membership is null || detail.Membership.Status == "declined")
            body.Children.Add(Ui.Action(detail.MembershipMode == "open" ? "Join club" : "Request to join", async (_, _) =>
            {
                try { await Api.JoinClub(detail.Id); await Navigation.PopModalAsync(); await Reload(); }
                catch (Exception error) { await ShowError("Club", error.Message); }
            }));
        else if (detail.Membership.Role != "leader")
            body.Children.Add(Ui.QuietAction(detail.Membership.Status == "pending" ? "Cancel request" : "Leave club", async (_, _) =>
            {
                try { await Api.LeaveClub(detail.Id); await Navigation.PopModalAsync(); await Reload(); }
                catch (Exception error) { await ShowError("Club", error.Message); }
            }));
        if (detail.Membership is { Role: "leader", Status: "active" })
            body.Children.Add(Ui.QuietAction("Manage roster", async (_, _) => await OpenRoster(detail)));
        body.Children.Add(Ui.QuietAction("Close", async (_, _) => await Navigation.PopModalAsync()));
        await Navigation.PushModalAsync(page);
    }

    private async Task OpenRoster(Club club)
    {
        var members = await Api.ClubRoster(club.Id);
        var page = new ContentPage { Title = "Club roster", Padding = new Thickness(22, 28) };
        page.SetDynamicResource(BackgroundColorProperty, "Page");
        var body = new VerticalStackLayout { Spacing = 8, Children = { Ui.PageHeader(club.Name, "Membership requests and leaders") } };
        foreach (var member in members)
        {
            var card = Ui.Card(Ui.Label(member.Name), Ui.Detail($"{member.Status} · {member.Role}"));
            if (member.Status == "pending")
            {
                card.Content = new VerticalStackLayout { Spacing = 8, Children =
                {
                    Ui.Label(member.Name), Ui.Detail("Pending approval"),
                    Ui.QuietAction("Approve", async (_, _) => await UpdateMember(club, member, "active", "member")),
                    Ui.QuietAction("Decline", async (_, _) => await UpdateMember(club, member, "declined", "member"))
                } };
            }
            body.Children.Add(card);
        }
        body.Children.Add(Ui.QuietAction("Done", async (_, _) => await Navigation.PopModalAsync()));
        page.Content = new ScrollView { Content = body };
        await Navigation.PushModalAsync(page);
    }

    private async Task UpdateMember(Club club, ClubMember member, string status, string role)
    {
        try
        {
            await Api.ManageClubMember(club.Id, member.Id, status, role);
            await Navigation.PopModalAsync();
            await OpenRoster(club);
        }
        catch (Exception error) { await ShowError("Club roster", error.Message); }
    }
}

public sealed class ChatPage(WickCentralApi api, bool modal = false) : DataPage("Chat", api, modal: modal)
{
    private string? selectedCourseId;

    protected override async Task Render()
    {
        var courses = (await Api.Courses()).Where(course => course.ChatEnabled && course.Visibility != "hidden" && course.Visibility != "removed").ToList();
        Body.Children.Clear();
        SetPinnedHeader("Class chat", "Approved classes");
        if (courses.Count == 0)
        {
            Body.Children.Add(Ui.Empty("No class chats yet", "When your school approves a current class, its conversation will appear here."));
            return;
        }
        if (!courses.Any(course => course.Id == selectedCourseId)) selectedCourseId = courses[0].Id;
        var selector = new HorizontalStackLayout { Spacing = 8 };
        foreach (var course in courses)
        {
            var button = Ui.QuietAction(course.Name, async (_, _) => { selectedCourseId = course.Id; await Reload(); });
            button.SetDynamicResource(Button.BackgroundColorProperty, selectedCourseId == course.Id ? "Accent" : "AccentSoft");
            button.SetDynamicResource(Button.TextColorProperty, selectedCourseId == course.Id ? "OnAccent" : "Accent");
            selector.Children.Add(button);
        }
        Body.Children.Add(new ScrollView { Orientation = ScrollOrientation.Horizontal, Content = selector, HorizontalScrollBarVisibility = ScrollBarVisibility.Never });
        var selected = courses.Single(course => course.Id == selectedCourseId);
        var thread = await Api.Chat(selected.Id);
        Body.Children.Add(Ui.Heading(selected.Name));
        var messages = new VerticalStackLayout { Spacing = 8 };
        foreach (var message in thread.Messages)
        {
            var card = Ui.Card(Ui.Eyebrow(message.Mine ? "You" : message.Author), Ui.Label(message.Body), Ui.Detail(DateTimeOffset.FromUnixTimeMilliseconds(message.CreatedAt).ToLocalTime().ToString("MMM d, h:mm tt")));
            card.HorizontalOptions = message.Mine ? LayoutOptions.End : LayoutOptions.Start;
            card.MaximumWidthRequest = 640;
            if (message.Mine) card.SetDynamicResource(Border.BackgroundColorProperty, "AccentSoft");
            messages.Children.Add(card);
        }
        if (thread.Messages.Count == 0) messages.Children.Add(Ui.Empty("No messages yet", "Start the conversation with your class."));
        Body.Children.Add(messages);
        var compose = Ui.Input($"Message {selected.Name}");
        compose.MaxLength = 1000;
        var send = Ui.Action("Send", async (_, _) =>
        {
            if (string.IsNullOrWhiteSpace(compose.Text)) return;
            try { await Api.SendChat(selected.Id, compose.Text.Trim()); compose.Text = ""; await Reload(); }
            catch (Exception error) { await ShowError("Class chat", error.Message); }
        });
        Body.Children.Add(Ui.Card(compose, send, Ui.Detail("Display names only. Membership is checked when you read or send.")));
    }
}

public sealed class LunchPage : DataPage
{
    private DateOnly date = SchoolClock.Today();
    private DateOnly lastShownDate = SchoolClock.Today();
    private string view = "day";
    private List<LunchMenu> menuSnapshot = [];
    private DateOnly menuStart;
    private int menuDays;
    private DateTimeOffset menuExpiresAt;
    private readonly Dictionary<DateOnly, List<Announcement>> noticesByDate = new();
    private VerticalStackLayout? noticesContent;
    private readonly SchedulePinnedBar pinnedBar;
    private readonly Grid menuHost = new();
    private View? activeMenuView;

    public LunchPage(WickCentralApi api) : base("Lunch", api, inlineRefresh: true)
    {
        pinnedBar = new SchedulePinnedBar(
            fixedEyebrow: "Lunch",
            initialView: view,
            onOpenDatePicker: ChooseDate,
            onChangeView: async key =>
            {
                view = key;
                if (view != "day") date = Ui.Weekday(date);
                await ShowSelection(animateDirection: 0);
            },
            onJumpToday: async () =>
            {
                var prev = date;
                date = SchoolClock.Today();
                view = "day";
                await ShowSelection(animateDirection: date.CompareTo(prev));
            },
            onMoveWeek: async step =>
            {
                date = view == "month" ? Ui.Weekday(date.AddMonths(step)) : date.AddDays(7 * step);
                await ShowSelection(animateDirection: step);
            },
            onChooseDay: async on =>
            {
                var dir = on.CompareTo(date);
                date = on;
                await ShowSelection(animateDirection: dir);
            },
            refreshButton: CreateRefreshCircleButton(),
            includeHeroSlot: false);

        PinnedHeader.Children.Clear();
        PinnedHeader.Children.Add(pinnedBar.Container);
        pinnedBar.Update(date, view);

        AttachHorizontalSwipe(async step =>
        {
            var next = Ui.StepDate(date, view, step, skipWeekendsOnDay: false);
            if (next == date) return;
            date = next;
            await ShowSelection(animateDirection: step);
        }, PhoneDaybook.Enabled ? async step =>
        {
            date = view == "month" ? date.AddMonths(step) : date.AddDays(7 * step);
            await ShowSelection(animateDirection: step);
        } : null);
    }

    private Task ChooseDate() => Ui.ShowDatePickerModal(
        Navigation,
        date,
        "Choose a day",
        "Jump to a date on the lunch menu.",
        "Show menu",
        async chosen =>
        {
            var dir = chosen.CompareTo(date);
            date = chosen;
            view = "day";
            await ShowSelection(dir);
        });

    protected override bool RenderFromCache()
    {
        var (visibleDates, start, days) = VisibleMenuRange();
        if (!Api.TryCachedLunch(start, days, out var cached, out _)) return false;
        if (Api.TryCachedAnnouncements(date, out var cachedNotices, out _)) noticesByDate[date] = cachedNotices;
        DrawMenus(cached, noticesByDate.GetValueOrDefault(date) ?? [], visibleDates, start, animateDirection: null);
        return true;
    }

    protected override async Task Render()
    {
        var selectedDate = date;
        pinnedBar.Update(selectedDate, view);
        var (visibleDates, start, days) = VisibleMenuRange();
        if (Api.TryCachedLunch(start, days, out var cached, out var expired) && !expired)
        {
            if (Body.Children.Count == 0)
                DrawMenus(cached, noticesByDate.GetValueOrDefault(selectedDate) ?? [], visibleDates, start, animateDirection: null);
            if (!noticesByDate.ContainsKey(selectedDate)) _ = LoadNotices(selectedDate);
            return;
        }
        menuSnapshot = await Api.Lunch(start, days);
        menuStart = start;
        menuDays = days;
        menuExpiresAt = DateTimeOffset.UtcNow.AddMinutes(5);
        if (selectedDate == date) DrawMenus(menuSnapshot, noticesByDate.GetValueOrDefault(selectedDate) ?? [], visibleDates, start, animateDirection: null);
        else Dispatcher.Dispatch(() => _ = ShowSelection(0));
        if (!noticesByDate.ContainsKey(selectedDate)) _ = LoadNotices(selectedDate);
    }

    private (IReadOnlyList<DateOnly> VisibleDates, DateOnly Start, int Days) VisibleMenuRange()
    {
        var visibleDates = view == "month" ? Ui.MonthDates(date) :
            Enumerable.Range(0, 7).Select(offset => Ui.WeekMonday(date).AddDays(offset)).ToList();
        var start = view == "day" ? date : visibleDates[0];
        var days = view == "day" ? 1 : visibleDates[^1].DayNumber - start.DayNumber + 1;
        return (visibleDates, start, days);
    }

    private async Task ShowSelection(int? animateDirection = null)
    {
        pinnedBar.Update(date, view);
        var dir = animateDirection ?? date.CompareTo(lastShownDate);
        var (visibleDates, start, days) = VisibleMenuRange();
        List<LunchMenu> menus;
        bool expired;
        if (Api.TryCachedLunch(start, days, out var cached, out expired)) menus = cached;
        else if (menuDays > 0 && start >= menuStart && start.AddDays(days - 1) < menuStart.AddDays(menuDays))
        {
            menus = menuSnapshot.Where(menu => DateOnly.TryParse(menu.Date, out var on) && on >= start && on < start.AddDays(days)).ToList();
            expired = menuExpiresAt <= DateTimeOffset.UtcNow;
        }
        else { await Reload(showLoading: false); return; }
        DrawMenus(menus, noticesByDate.GetValueOrDefault(date) ?? [], visibleDates, start, dir);
        lastShownDate = date;
        if (expired) _ = Reload(false);
        else if (!noticesByDate.ContainsKey(date)) _ = LoadNotices(date);
    }

    private async Task LoadNotices(DateOnly selectedDate)
    {
        try { noticesByDate[selectedDate] = await Api.Announcements(selectedDate); }
        catch { noticesByDate[selectedDate] = []; }
        if (selectedDate == date && noticesContent is not null) FillNotices(noticesContent, noticesByDate[selectedDate]);
    }

    private static (string? Emoji, string Name) SplitLeadingEmoji(string text)
    {
        var trimmed = text.Trim();
        if (trimmed.Length == 0) return (null, "");
        var first = StringInfo.GetNextTextElement(trimmed, 0);
        var isEmoji = first.Length >= 2 || (first.Length == 1 && first[0] > 127 && !char.IsLetterOrDigit(first[0]));
        if (!isEmoji) return (null, trimmed);
        var rest = trimmed[first.Length..].TrimStart();
        return string.IsNullOrEmpty(rest) ? (null, trimmed) : (first, rest);
    }

    private static Border DiningHallCard(string campusName, LunchMenu? menu)
    {
        var phone = DeviceInfo.Current.Idiom == DeviceIdiom.Phone;
        var items = menu?.Items ?? [];

        var badge = new Border
        {
            WidthRequest = 32,
            HeightRequest = 32,
            StrokeThickness = 0,
            StrokeShape = new RoundRectangle { CornerRadius = new CornerRadius(9) },
            Content = Ui.Symbol("fork.knife", "lunch", 15, "Accent", bold: true)
        };
        badge.SetDynamicResource(Border.BackgroundColorProperty, "AccentSoft");

        var title = new Label
        {
            Text = campusName,
            FontFamily = "Georgia",
            FontSize = phone ? 17 : 20,
            FontAttributes = FontAttributes.Bold,
            VerticalTextAlignment = TextAlignment.Center,
            LineBreakMode = LineBreakMode.TailTruncation,
            MaxLines = 1
        };
        title.SetDynamicResource(Label.TextColorProperty, "Text");

        var countText = items.Count > 0 ? $"{items.Count} dishes" : menu is not null ? "Summary" : "No menu";
        var countLabel = new Label
        {
            Text = countText,
            FontSize = 11,
            FontAttributes = FontAttributes.Bold,
            VerticalTextAlignment = TextAlignment.Center
        };
        countLabel.SetDynamicResource(Label.TextColorProperty, items.Count > 0 ? "Accent" : "Muted");
        var countPill = new Border
        {
            HeightRequest = 24,
            Padding = new Thickness(9, 0),
            StrokeThickness = 0,
            StrokeShape = new RoundRectangle { CornerRadius = new CornerRadius(12) },
            VerticalOptions = LayoutOptions.Center,
            Content = countLabel
        };
        countPill.SetDynamicResource(Border.BackgroundColorProperty, items.Count > 0 ? "AccentSoft" : "SurfaceAlt");

        var headerRow = new Grid
        {
            ColumnDefinitions = new ColumnDefinitionCollection { new(32), new(GridLength.Star), new(GridLength.Auto) },
            ColumnSpacing = 10
        };
        headerRow.Children.Add(badge);
        Grid.SetColumn(title, 1);
        headerRow.Children.Add(title);
        Grid.SetColumn(countPill, 2);
        headerRow.Children.Add(countPill);

        var body = new VerticalStackLayout { Spacing = 0, Children = { headerRow } };

        var topRule = new Border { HeightRequest = 1, StrokeThickness = 0, Opacity = 0.45, Margin = new Thickness(0, 10, 0, 4) };
        topRule.SetDynamicResource(Border.BackgroundColorProperty, "Outline");
        body.Children.Add(topRule);

        if (menu is null)
        {
            var empty = Ui.Detail("No menu posted for this day.");
            empty.Margin = new Thickness(0, 8, 0, 4);
            body.Children.Add(empty);
        }
        else if (items.Count > 0)
        {
            for (var i = 0; i < items.Count; i++)
            {
                if (i > 0)
                {
                    var sep = new Border { HeightRequest = 1, StrokeThickness = 0, Opacity = 0.35, Margin = new Thickness(38, 0, 0, 0) };
                    sep.SetDynamicResource(Border.BackgroundColorProperty, "Outline");
                    body.Children.Add(sep);
                }
                var (emoji, dish) = SplitLeadingEmoji(items[i]);
                View leading;
                if (emoji is not null)
                {
                    var em = new Label
                    {
                        Text = emoji,
                        FontSize = 15,
                        HorizontalTextAlignment = TextAlignment.Center,
                        VerticalTextAlignment = TextAlignment.Center
                    };
                    var tile = new Border
                    {
                        WidthRequest = 28,
                        HeightRequest = 28,
                        StrokeThickness = 0,
                        StrokeShape = new RoundRectangle { CornerRadius = new CornerRadius(8) },
                        Content = em,
                        VerticalOptions = LayoutOptions.Center
                    };
                    tile.SetDynamicResource(Border.BackgroundColorProperty, "SurfaceAlt");
                    leading = tile;
                }
                else
                {
                    var dot = new Border
                    {
                        WidthRequest = 6,
                        HeightRequest = 6,
                        StrokeThickness = 0,
                        StrokeShape = new RoundRectangle { CornerRadius = new CornerRadius(3) },
                        HorizontalOptions = LayoutOptions.Center,
                        VerticalOptions = LayoutOptions.Center
                    };
                    dot.SetDynamicResource(Border.BackgroundColorProperty, "Accent");
                    leading = dot;
                }

                var dishLabel = Ui.Label(dish);
                dishLabel.FontSize = phone ? 14 : 15;
                dishLabel.VerticalTextAlignment = TextAlignment.Center;

                var itemRow = new Grid
                {
                    ColumnDefinitions = new ColumnDefinitionCollection { new(28), new(GridLength.Star) },
                    ColumnSpacing = 10,
                    Padding = new Thickness(0, 8)
                };
                itemRow.Children.Add(leading);
                Grid.SetColumn(dishLabel, 1);
                itemRow.Children.Add(dishLabel);
                body.Children.Add(itemRow);
            }
        }
        else
        {
            var summary = Ui.Detail(menu.Summary);
            summary.Margin = new Thickness(0, 6, 0, 4);
            body.Children.Add(summary);
        }

        var card = new Border
        {
            StrokeThickness = 1,
            StrokeShape = new RoundRectangle { CornerRadius = new CornerRadius(17) },
            Padding = phone ? new Thickness(14, 13) : new Thickness(18, 16),
            Margin = new Thickness(0, 0, 0, 4),
            Content = body
        };
        card.SetDynamicResource(Border.BackgroundColorProperty, "Surface");
        card.SetDynamicResource(Border.StrokeProperty, "OutlineBrush");
        return card;
    }

    private void DrawMenus(IReadOnlyList<LunchMenu> lunch, IReadOnlyList<Announcement> notices, IReadOnlyList<DateOnly> visibleDates, DateOnly start, int? animateDirection)
    {
        pinnedBar.Update(date, view);
        var container = new VerticalStackLayout { Spacing = Body.Spacing };

        if (view != "day")
        {
            var cards = new List<View>();
            foreach (var on in visibleDates)
            {
                var north = lunch.FirstOrDefault(item => item.Date == on.ToString("yyyy-MM-dd") && item.School == "north");
                var south = lunch.FirstOrDefault(item => item.Date == on.ToString("yyyy-MM-dd") && item.School == "south");
                Border card;
                if (view == "week")
                {
                    var head = new Grid { ColumnDefinitions = new ColumnDefinitionCollection { new(GridLength.Star), new(GridLength.Auto) } };
                    var title = Ui.Label(on.ToString("ddd · MMM d"));
                    title.FontAttributes = FontAttributes.Bold;
                    title.FontSize = 15;
                    head.Children.Add(title);
                    var chev = Ui.Symbol("chevron.right", "info", 12, "Muted", bold: true);
                    Grid.SetColumn(chev, 1);
                    head.Children.Add(chev);

                    var content = new VerticalStackLayout { Spacing = 8, Children = { head } };
                    foreach (var (menu, school) in new[] { (north, "North"), (south, "South") })
                    {
                        content.Children.Add(Ui.Eyebrow(school));
                        var preview = menu?.Items is { Count: > 0 } items
                            ? string.Join(" · ", items.Take(3)) + (items.Count > 3 ? $" (+{items.Count - 3})" : "")
                            : menu?.Summary ?? "No menu posted";
                        var summary = Ui.Detail(preview);
                        summary.MaxLines = 3;
                        summary.LineBreakMode = LineBreakMode.TailTruncation;
                        content.Children.Add(summary);
                    }
                    card = Ui.Card(content);
                    card.Padding = new Thickness(14, 12);
                    if (on == date) card.SetDynamicResource(Border.StrokeProperty, "AccentBrush");
                }
                else
                {
                    var phone = DeviceInfo.Current.Idiom == DeviceIdiom.Phone;
                    var northLine = Ui.Detail(phone ? $"N {north?.Items?.Count.ToString() ?? "–"}" : $"North {north?.Items?.Count.ToString() ?? "–"}");
                    var southLine = Ui.Detail(phone ? $"S {south?.Items?.Count.ToString() ?? "–"}" : $"South {south?.Items?.Count.ToString() ?? "–"}");
                    northLine.MaxLines = southLine.MaxLines = 1;
                    northLine.LineBreakMode = southLine.LineBreakMode = LineBreakMode.TailTruncation;
                    if (phone) northLine.FontSize = southLine.FontSize = 10;
                    card = Ui.CompactDay(on, date, on.Month == date.Month, phone, northLine, southLine);
                    if (!phone) card.WidthRequest = 146;
                }
                card.GestureRecognizers.Add(new TapGestureRecognizer { Command = new Command(async () => { date = on; if (view == "week") view = "day"; await ShowSelection(); }) });
                cards.Add(card);
            }
            container.Children.Add(view == "week" ? Ui.WeekBoard(cards) : Ui.CalendarWithDetail(Ui.MonthBoard(cards), MonthMenuDetail(lunch)));
        }
        else
        {
            var dailyCards = new List<View>
            {
                DiningHallCard("North", lunch.FirstOrDefault(item => item.Date == date.ToString("yyyy-MM-dd") && item.School == "north")),
                DiningHallCard("South Campus", lunch.FirstOrDefault(item => item.Date == date.ToString("yyyy-MM-dd") && item.School == "south"))
            };
            container.Children.Add(Ui.CardGrid(dailyCards));
        }

        noticesContent = new VerticalStackLayout { Spacing = 7 };
        FillNotices(noticesContent, notices);
        container.Children.Add(noticesContent);

        var disclaimer = Ui.Detail("Menus can change. Confirm allergens directly with each dining team.");
        disclaimer.FontSize = 11;
        disclaimer.Opacity = 0.7;
        disclaimer.Margin = new Thickness(4, 2, 4, 0);
        container.Children.Add(disclaimer);

        if (!Body.Children.Contains(menuHost))
        {
            Body.Children.Clear();
            Body.Children.Add(menuHost);
        }
        var previous = activeMenuView;
        activeMenuView = container;
        menuHost.Children.Add(container);
        if (animateDirection is { } dir && previous is not null)
        {
            Ui.AnimateCrossSlide(previous, container, dir, () => menuHost.Children.Remove(previous));
        }
        else
        {
            if (previous is not null) menuHost.Children.Remove(previous);
            if (animateDirection is { } d) Ui.AnimateSwap(container, d);
        }
    }

    private static void FillNotices(VerticalStackLayout content, IReadOnlyList<Announcement> notices)
    {
        content.Children.Clear();
        if (notices.Count == 0) return;
        content.Children.Add(Ui.Heading("School notices"));
        foreach (var notice in notices) content.Children.Add(Ui.Card(Ui.Eyebrow("Notice"), Ui.Label(notice.Title), Ui.Detail(notice.Body)));
    }

    private View MonthMenuDetail(IReadOnlyList<LunchMenu> lunch)
    {
        var title = Ui.Label(date.ToString("dddd, MMMM d"));
        title.FontFamily = "Georgia";
        title.FontSize = 24;
        var content = new VerticalStackLayout { Spacing = 10, Children = { Ui.Eyebrow("Selected lunch"), title } };
        foreach (var (school, name) in new[] { ("north", "North"), ("south", "South Campus") })
        {
            content.Children.Add(Ui.Eyebrow(name));
            var menu = lunch.FirstOrDefault(item => item.Date == date.ToString("yyyy-MM-dd") && item.School == school);
            if (menu is null) content.Children.Add(Ui.Detail("No menu published"));
            else if (menu.Items is { Count: > 0 })
            {
                foreach (var item in menu.Items.Take(4)) content.Children.Add(Ui.Detail(item));
                if (menu.Items.Count > 4) content.Children.Add(Ui.Detail($"+{menu.Items.Count - 4} more"));
            }
            else content.Children.Add(Ui.Detail(menu.Summary));
        }
        content.Children.Add(Ui.QuietAction("Open day", async (_, _) => { view = "day"; await ShowSelection(); }));
        return Ui.Card(content);
    }
}

public sealed class AlertsPage(WickCentralApi api, NativeNotifications notifications, bool modal = false) : DataPage("Alerts", api, modal: modal)
{
    protected override async Task Render()
    {
        var items = await notifications.SyncedInbox();
        Body.Children.Clear();
        SetPinnedHeader("Alerts", "School updates");
        if (items.Count == 0)
        {
            Body.Children.Add(Ui.Empty("All caught up", "New school updates will appear here."));
            return;
        }
        var notices = items.Where(item => item.Kind == "School notice").ToList();
        var upcoming = items.Where(item => item.Kind != "School notice").ToList();
        var noticesColumn = new VerticalStackLayout { Spacing = 8 };
        var upcomingColumn = new VerticalStackLayout { Spacing = 8 };
        noticesColumn.Children.Add(Ui.Heading("School notices"));
        foreach (var item in notices) noticesColumn.Children.Add(Ui.Card(Ui.Eyebrow(item.Kind), Ui.Label(item.Title), Ui.Detail(item.Body)));
        if (notices.Count == 0) noticesColumn.Children.Add(Ui.Empty("No new notices", "School updates will appear when posted."));
        upcomingColumn.Children.Add(Ui.Heading("Coming up"));
        foreach (var item in upcoming) upcomingColumn.Children.Add(Ui.Card(Ui.Eyebrow(item.Kind), Ui.Label(item.Title), Ui.Detail(item.Body)));
        if (upcoming.Count == 0) upcomingColumn.Children.Add(Ui.Empty("Nothing due soon", "Your next reminders will appear here."));
        Body.Children.Add(Ui.Columns(upcomingColumn, noticesColumn));
    }
}

public sealed class SettingsPage(WickCentralApi api, NativeNotifications notifications, NativeUpdater updater, Action signOut) : DataPage("Settings", api)
{
    private Profile? savedProfile;
    private NotificationPreferences? savedPreferences;
    private ScheduleSettings? savedSchedule;

    protected override bool RenderFromCache()
    {
        if (!Api.TryCachedProfile(out var profile, out _) ||
            !Api.TryCachedNotifications(out var preferences, out _) ||
            !Api.TryCachedScheduleSettings(out var schedule, out _))
            return false;
        savedProfile = profile;
        savedPreferences = preferences;
        savedSchedule = schedule;
        DrawSettings(profile, preferences, schedule);
        return true;
    }

    protected override async Task Render()
    {
        var hasFreshProfile = Api.TryCachedProfile(out var p, out var expP) && !expP;
        var hasFreshPrefs = Api.TryCachedNotifications(out var n, out var expN) && !expN;
        var hasFreshSchedule = Api.TryCachedScheduleSettings(out var s, out var expS) && !expS;
        if (hasFreshProfile && hasFreshPrefs && hasFreshSchedule && savedProfile is not null && Body.Children.Count > 0)
            return;

        var pTask = hasFreshProfile ? Task.FromResult(p) : Api.Profile();
        var nTask = hasFreshPrefs ? Task.FromResult(n) : Api.Notifications();
        var sTask = hasFreshSchedule ? Task.FromResult(s) : Api.GetScheduleSettings();
        await Task.WhenAll(pTask, nTask, sTask);
        savedProfile = await pTask;
        savedPreferences = await nTask;
        savedSchedule = await sTask;
        DrawSettings(savedProfile, savedPreferences, savedSchedule);
    }

    private void DrawSettings(Profile profile, NotificationPreferences preferences, ScheduleSettings schedule)
    {
        Body.Children.Clear();
        SetPinnedHeader("Settings");
        var appearanceColumn = new VerticalStackLayout { Spacing = 8 };
        var accountColumn = new VerticalStackLayout { Spacing = 8 };
        appearanceColumn.Children.Add(Ui.Heading("Appearance"));
        appearanceColumn.Children.Add(Ui.Card(
            Ui.Eyebrow("Display mode"),
            Ui.Detail("Follow your device or choose a fixed appearance."),
            Choices(new[] { (Appearance.System, "System"), (Appearance.Light, "Light"), (Appearance.Dark, "Dark") }, () => Theme.Mode, Theme.SetAppearance),
            Ui.Eyebrow("Color theme"),
            Choices(new[] { (ColorTheme.Evergreen, "Evergreen"), (ColorTheme.RoseSage, "Rose & Sage"), (ColorTheme.DuskGold, "Dusk & Gold") }, () => Theme.Palette, Theme.SetColor)));

        var scheduleHead = new Grid
        {
            ColumnDefinitions = new ColumnDefinitionCollection { new(GridLength.Star), new(GridLength.Auto) },
            Margin = new Thickness(0, 4, 0, 2)
        };
        scheduleHead.Children.Add(Ui.Heading("Schedule labels"));
        var editAllBtn = Ui.ActionPill("Edit all", "pencil", "edit", () => OpenAllBlocksEditor(schedule), compact: true);
        editAllBtn.VerticalOptions = LayoutOptions.Center;
        Grid.SetColumn(editAllBtn, 1);
        scheduleHead.Children.Add(editAllBtn);
        appearanceColumn.Children.Add(scheduleHead);

        var blocksStack = new VerticalStackLayout { Spacing = 0 };
        var letters = "ABCDEFG";
        for (var idx = 0; idx < letters.Length; idx++)
        {
            var block = letters[idx].ToString();
            if (idx > 0)
            {
                var sep = new Border { HeightRequest = 1, StrokeThickness = 0, Opacity = 0.38, Margin = new Thickness(44, 0, 0, 0) };
                sep.SetDynamicResource(Border.BackgroundColorProperty, "Outline");
                blocksStack.Children.Add(sep);
            }
            var currentName = schedule.BlockNames?.GetValueOrDefault(block);
            var currentRoom = schedule.Rooms?.GetValueOrDefault(block);

            var badgeLabel = new Label
            {
                Text = block,
                FontSize = 14,
                FontAttributes = FontAttributes.Bold,
                HorizontalTextAlignment = TextAlignment.Center,
                VerticalTextAlignment = TextAlignment.Center
            };
            badgeLabel.SetDynamicResource(Label.TextColorProperty, "Accent");
            var badge = new Border
            {
                WidthRequest = 34,
                HeightRequest = 34,
                StrokeThickness = 0,
                StrokeShape = new RoundRectangle { CornerRadius = new CornerRadius(10) },
                VerticalOptions = LayoutOptions.Center,
                Content = badgeLabel
            };
            badge.SetDynamicResource(Border.BackgroundColorProperty, "AccentSoft");

            var nameLbl = Ui.Label(string.IsNullOrWhiteSpace(currentName) ? $"Block {block}" : currentName);
            nameLbl.FontSize = 14.5;
            nameLbl.FontAttributes = FontAttributes.Bold;
            if (string.IsNullOrWhiteSpace(currentName)) nameLbl.Opacity = 0.65;
            nameLbl.LineBreakMode = LineBreakMode.TailTruncation;
            nameLbl.MaxLines = 1;

            var subText = !string.IsNullOrWhiteSpace(currentRoom)
                ? (currentRoom.StartsWith("Lab", StringComparison.OrdinalIgnoreCase) ? currentRoom : $"Room {currentRoom}")
                : (string.IsNullOrWhiteSpace(currentName) ? "Tap to set class & room" : "Tap to add room");
            var roomLbl = Ui.Detail(subText);
            roomLbl.FontSize = 12;
            roomLbl.LineBreakMode = LineBreakMode.TailTruncation;
            roomLbl.MaxLines = 1;

            var rowGrid = new Grid
            {
                ColumnDefinitions = new ColumnDefinitionCollection { new(34), new(GridLength.Star), new(GridLength.Auto) },
                ColumnSpacing = 11,
                Padding = new Thickness(2, 9)
            };
            rowGrid.Children.Add(badge);
            var info = new VerticalStackLayout { Spacing = 1, VerticalOptions = LayoutOptions.Center, Children = { nameLbl, roomLbl } };
            Grid.SetColumn(info, 1);
            rowGrid.Children.Add(info);
            var chev = Ui.Symbol("chevron.right", "info", 12, "Muted", bold: true);
            Grid.SetColumn(chev, 2);
            rowGrid.Children.Add(chev);

            var rowHit = new Border { StrokeThickness = 0, BackgroundColor = Colors.Transparent, Content = rowGrid };
            rowHit.GestureRecognizers.Add(new TapGestureRecognizer
            {
                Command = new Command(async () =>
                {
                    _ = Ui.AnimateTap(rowHit);
                    await OpenBlockEditor(block, schedule);
                })
            });
            blocksStack.Children.Add(rowHit);
        }
        var blocksCard = new Border
        {
            StrokeThickness = 1,
            StrokeShape = new RoundRectangle { CornerRadius = new CornerRadius(16) },
            Padding = new Thickness(12, 4),
            Margin = new Thickness(0, 0, 0, 4),
            Content = blocksStack
        };
        blocksCard.SetDynamicResource(Border.BackgroundColorProperty, "Surface");
        blocksCard.SetDynamicResource(Border.StrokeProperty, "OutlineBrush");
        appearanceColumn.Children.Add(blocksCard);
        accountColumn.Children.Add(Ui.Heading("Account"));
        accountColumn.Children.Add(Ui.Card(Ui.Eyebrow("Connected account"), Ui.Label(profile.Name), Ui.Detail(profile.Email), Ui.Detail($"Classroom sync: {profile.BridgeState}")));
        accountColumn.Children.Add(Ui.ActionPill("Manage school connections", "arrow.up.right", "external", () => Browser.Default.OpenAsync(new Uri(WickCentralApi.ProductionOrigin, "#settings"), BrowserLaunchMode.External)));
        if (!string.IsNullOrWhiteSpace(profile.SyncError)) accountColumn.Children.Add(Ui.Card(Ui.Label(profile.SyncError)));
        accountColumn.Children.Add(Ui.Heading("Classmate matching"));
        var discoverable = new Switch { IsToggled = schedule.Discoverable };
        discoverable.SetDynamicResource(Switch.OnColorProperty, "Accent");
        discoverable.Toggled += async (_, args) =>
        {
            try { schedule = await Api.UpdateScheduleSettings(new { discoverable = args.Value }); }
            catch (Exception error) { discoverable.IsToggled = schedule.Discoverable; await ShowError("Classmate matching", error.Message); }
        };
        accountColumn.Children.Add(Ui.Card(Ui.Label("Show me to classmates"), Ui.Detail("Only verified students in the exact same imported course can appear. Hide individual classes in Classes."), discoverable));
        accountColumn.Children.Add(Ui.Heading("Reminder preferences"));
        foreach (var (label, current, update) in new (string, bool, Func<bool, NotificationPreferences>)[]
        {
            ("Assignments", preferences.Assignments, value => preferences with { Assignments = value }),
            ("Announcements", preferences.Announcements, value => preferences with { Announcements = value }),
            ("Lunch", preferences.Lunch, value => preferences with { Lunch = value })
        })
        {
            var toggle = new Switch { IsToggled = current };
            var reverting = false;
            toggle.Toggled += async (_, args) =>
            {
                if (reverting) return;
                try { preferences = await Api.SetNotifications(update(args.Value)); await notifications.Sync(); await Reload(); }
                catch (Exception error) { reverting = true; toggle.IsToggled = current; reverting = false; await ShowError("Preferences", error.Message); }
            };
            toggle.SetDynamicResource(Switch.OnColorProperty, "Accent");
            var row = new Grid { ColumnDefinitions = new ColumnDefinitionCollection { new(GridLength.Star), new(GridLength.Auto) }, ColumnSpacing = 12 };
            var text = Ui.Label(label);
            text.VerticalOptions = LayoutOptions.Center;
            Grid.SetColumn(toggle, 1);
            row.Children.Add(text);
            row.Children.Add(toggle);
            accountColumn.Children.Add(Ui.Card(row));
        }
        accountColumn.Children.Add(Ui.Heading("Device alerts"));
        accountColumn.Children.Add(Ui.Detail("Get scheduled reminders for work and lunch after you close the app. Open Next Block to refresh the schedule."));
        var deviceAlerts = new Switch { IsToggled = notifications.DeviceAlertsEnabled };
        deviceAlerts.SetDynamicResource(Switch.OnColorProperty, "Accent");
        deviceAlerts.Toggled += async (_, args) =>
        {
            try
            {
                if (args.Value)
                {
                    if (!await notifications.EnableDeviceAlerts())
                    {
                        deviceAlerts.IsToggled = false;
                        await ShowError("Device alerts", "Allow notifications for Next Block in your device settings.");
                    }
                }
                else await notifications.DisableDeviceAlerts();
            }
            catch (Exception error) { deviceAlerts.IsToggled = false; await ShowError("Device alerts", error.Message); }
        };
        var deviceRow = new Grid { ColumnDefinitions = new ColumnDefinitionCollection { new(GridLength.Star), new(GridLength.Auto) } };
        deviceRow.Children.Add(Ui.Label("Show device alerts"));
        Grid.SetColumn(deviceAlerts, 1);
        deviceRow.Children.Add(deviceAlerts);
        accountColumn.Children.Add(Ui.Card(deviceRow));
#if WICKCENTRAL_FCM || WICKCENTRAL_WNS
        accountColumn.Children.Add(Ui.Detail("Device alerts include school announcements when you sign in with Next Block and your school enables push."));
#else
        accountColumn.Children.Add(Ui.Detail("School notices appear in the inbox. New notices cannot trigger a device alert until native push is configured."));
#endif
        accountColumn.Children.Add(Ui.Heading("App updates"));
        accountColumn.Children.Add(Ui.Card(
            Ui.Label($"Next Block {updater.CurrentVersion}"),
            Ui.Detail("Check for a new version and install it on this device."),
            Ui.QuietAction("Check for updates", async (_, _) => await Navigation.PushModalAsync(new UpdatePage(updater)))));
        accountColumn.Children.Add(Ui.Heading("More tools"));
        var alerts = Ui.ActionPill("Alerts inbox", "bell", "alerts", () => Navigation.PushModalAsync(new AlertsPage(Api, notifications, modal: true)));
        accountColumn.Children.Add(Ui.Card(alerts));
        var web = Ui.ActionPill("Open all Next Block tools", "globe", "globe", () => Browser.Default.OpenAsync(WickCentralApi.ProductionOrigin, BrowserLaunchMode.External));
        accountColumn.Children.Add(web);
        accountColumn.Children.Add(Ui.QuietAction("Disconnect this device", (_, _) => signOut()));
        Body.Children.Add(Ui.Columns(appearanceColumn, accountColumn));
    }

    private static Grid Choices<T>(IReadOnlyList<(T Value, string Label)> options, Func<T> selected, Action<T> set) where T : struct, Enum
    {
        var grid = new Grid { ColumnSpacing = 8, Margin = new Thickness(0, 4, 0, 8) };
        var buttons = new List<(T Value, Button Button)>();
        for (var index = 0; index < options.Count; index++)
        {
            grid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Star });
            var option = options[index];
            var button = new Button { Text = option.Label, CornerRadius = 12, FontSize = 13, Padding = new Thickness(5, 10), MinimumHeightRequest = 44 };
            Grid.SetColumn(button, index);
            grid.Children.Add(button);
            buttons.Add((option.Value, button));
            button.Clicked += (_, _) => { set(option.Value); Paint(); };
        }
        Paint();
        return grid;

        void Paint()
        {
            foreach (var (value, button) in buttons)
            {
                var active = EqualityComparer<T>.Default.Equals(value, selected());
                button.SetDynamicResource(Button.BackgroundColorProperty, active ? "Accent" : "SurfaceAlt");
                button.SetDynamicResource(Button.TextColorProperty, active ? "OnAccent" : "Text");
                button.FontAttributes = active ? FontAttributes.Bold : FontAttributes.None;
            }
        }
    }

    private async Task OpenBlockEditor(string block, ScheduleSettings schedule)
    {
        var page = new ContentPage { Title = $"Block {block}" };
        page.SetDynamicResource(ContentPage.BackgroundColorProperty, "Page");
        var nameInput = Ui.Input("Class name (e.g. Hon Biology or Free)");
        nameInput.Text = schedule.BlockNames?.GetValueOrDefault(block);
        nameInput.ClearButtonVisibility = ClearButtonVisibility.WhileEditing;

        var roomInput = Ui.Input("Room (e.g. B-54 or Lab S-12)");
        roomInput.Text = schedule.Rooms?.GetValueOrDefault(block);
        roomInput.ClearButtonVisibility = ClearButtonVisibility.WhileEditing;

        var closeBtn = Ui.IconCircleButton("xmark", "info", () => Navigation.PopModalAsync(), "Close", size: 36, tintKey: "Text");
        var header = new Grid { ColumnDefinitions = new ColumnDefinitionCollection { new(GridLength.Star), new(GridLength.Auto) }, ColumnSpacing = 12 };
        var title = new Label { Text = $"Edit Block {block}", FontFamily = "Georgia", FontSize = 26, FontAttributes = FontAttributes.Bold, VerticalTextAlignment = TextAlignment.Center };
        title.SetDynamicResource(Label.TextColorProperty, "Text");
        header.Children.Add(title);
        Grid.SetColumn(closeBtn, 1);
        header.Children.Add(closeBtn);

        var save = Ui.Action("Save block", async (_, _) =>
        {
            Ui.HapticClick();
            try
            {
                var names = new Dictionary<string, string>(schedule.BlockNames ?? []);
                var rooms = new Dictionary<string, string>(schedule.Rooms ?? []);
                names[block] = nameInput.Text?.Trim() ?? "";
                rooms[block] = roomInput.Text?.Trim() ?? "";
                savedSchedule = await Api.UpdateScheduleSettings(new { blockNames = names, rooms });
                LiveActivityService.SyncFromCache(Api, force: true);
                await Navigation.PopModalAsync();
                if (savedProfile is not null && savedPreferences is not null)
                    DrawSettings(savedProfile, savedPreferences, savedSchedule);
            }
            catch (Exception error) { await ShowError("Schedule labels", error.Message); }
        });
        save.HeightRequest = 50;

        var clear = Ui.QuietAction("Clear block", async (_, _) =>
        {
            Ui.HapticClick();
            try
            {
                var names = new Dictionary<string, string>(schedule.BlockNames ?? []);
                var rooms = new Dictionary<string, string>(schedule.Rooms ?? []);
                names[block] = "";
                rooms[block] = "";
                savedSchedule = await Api.UpdateScheduleSettings(new { blockNames = names, rooms });
                LiveActivityService.SyncFromCache(Api, force: true);
                await Navigation.PopModalAsync();
                if (savedProfile is not null && savedPreferences is not null)
                    DrawSettings(savedProfile, savedPreferences, savedSchedule);
            }
            catch (Exception error) { await ShowError("Schedule labels", error.Message); }
        });
        clear.HeightRequest = 46;

        page.Content = new ScrollView
        {
            Content = new VerticalStackLayout
            {
                Spacing = 14,
                Padding = new Thickness(20, 18, 20, 32),
                Children =
                {
                    header,
                    Ui.Detail("Leave blank to use your imported Canvas or Classroom course name."),
                    Ui.Card(Ui.Eyebrow("Class name"), nameInput, Ui.Eyebrow("Room"), roomInput),
                    save,
                    clear
                }
            }
        };
        await Navigation.PushModalAsync(page);
    }

    private async Task OpenAllBlocksEditor(ScheduleSettings schedule)
    {
        var page = new ContentPage { Title = "Edit schedule" };
        page.SetDynamicResource(ContentPage.BackgroundColorProperty, "Page");
        var closeBtn = Ui.IconCircleButton("xmark", "info", () => Navigation.PopModalAsync(), "Close", size: 36, tintKey: "Text");
        var topBar = new Grid
        {
            ColumnDefinitions = new ColumnDefinitionCollection { new(GridLength.Star), new(GridLength.Auto) },
            ColumnSpacing = 12,
            Padding = new Thickness(18, 14, 18, 12)
        };
        var title = new Label { Text = "Edit all blocks", FontFamily = "Georgia", FontSize = 24, FontAttributes = FontAttributes.Bold, VerticalTextAlignment = TextAlignment.Center };
        title.SetDynamicResource(Label.TextColorProperty, "Text");
        topBar.Children.Add(title);
        Grid.SetColumn(closeBtn, 1);
        topBar.Children.Add(closeBtn);

        var topRule = new Border { HeightRequest = 1, StrokeThickness = 0, Opacity = 0.5 };
        topRule.SetDynamicResource(Border.BackgroundColorProperty, "Outline");

        var entries = new Dictionary<string, (Entry Name, Entry Room)>();
        var list = new VerticalStackLayout { Spacing = 10, Padding = new Thickness(18, 14, 18, 24) };
        foreach (var letter in "ABCDEFG")
        {
            var block = letter.ToString();
            var name = Ui.Input($"Block {block} class");
            name.Text = schedule.BlockNames?.GetValueOrDefault(block);
            name.ClearButtonVisibility = ClearButtonVisibility.WhileEditing;

            var room = Ui.Input("Room");
            room.Text = schedule.Rooms?.GetValueOrDefault(block);
            room.WidthRequest = 104;

            entries[block] = (name, room);

            var badgeLbl = new Label { Text = block, FontSize = 14, FontAttributes = FontAttributes.Bold, HorizontalTextAlignment = TextAlignment.Center, VerticalTextAlignment = TextAlignment.Center };
            badgeLbl.SetDynamicResource(Label.TextColorProperty, "Accent");
            var badge = new Border
            {
                WidthRequest = 34,
                HeightRequest = 34,
                StrokeThickness = 0,
                StrokeShape = new RoundRectangle { CornerRadius = new CornerRadius(10) },
                VerticalOptions = LayoutOptions.Center,
                Content = badgeLbl
            };
            badge.SetDynamicResource(Border.BackgroundColorProperty, "AccentSoft");

            var row = new Grid
            {
                ColumnDefinitions = new ColumnDefinitionCollection { new(34), new(GridLength.Star), new(104) },
                ColumnSpacing = 8
            };
            row.Children.Add(badge);
            Grid.SetColumn(name, 1);
            row.Children.Add(name);
            Grid.SetColumn(room, 2);
            row.Children.Add(room);

            var card = new Border
            {
                StrokeThickness = 1,
                StrokeShape = new RoundRectangle { CornerRadius = new CornerRadius(14) },
                Padding = new Thickness(10, 8),
                Content = row
            };
            card.SetDynamicResource(Border.BackgroundColorProperty, "Surface");
            card.SetDynamicResource(Border.StrokeProperty, "OutlineBrush");
            list.Children.Add(card);
        }

        var saveAll = Ui.Action("Save all blocks", async (_, _) =>
        {
            Ui.HapticClick();
            try
            {
                var names = new Dictionary<string, string>(schedule.BlockNames ?? []);
                var rooms = new Dictionary<string, string>(schedule.Rooms ?? []);
                foreach (var (block, pair) in entries)
                {
                    names[block] = pair.Name.Text?.Trim() ?? "";
                    rooms[block] = pair.Room.Text?.Trim() ?? "";
                }
                savedSchedule = await Api.UpdateScheduleSettings(new { blockNames = names, rooms });
                LiveActivityService.SyncFromCache(Api, force: true);
                await Navigation.PopModalAsync();
                if (savedProfile is not null && savedPreferences is not null)
                    DrawSettings(savedProfile, savedPreferences, savedSchedule);
            }
            catch (Exception error) { await ShowError("Schedule labels", error.Message); }
        });
        saveAll.HeightRequest = 50;

        var footer = new Border
        {
            StrokeThickness = 0,
            Padding = new Thickness(18, 10, 18, 18),
            Content = saveAll
        };
        footer.SetDynamicResource(Border.BackgroundColorProperty, "Page");

        var root = new Grid
        {
            RowDefinitions = new RowDefinitionCollection { new(GridLength.Auto), new(GridLength.Auto), new(GridLength.Star), new(GridLength.Auto) },
            RowSpacing = 0
        };
        root.Children.Add(topBar);
        Grid.SetRow(topRule, 1);
        root.Children.Add(topRule);
        var scroller = new ScrollView { Content = list };
        Grid.SetRow(scroller, 2);
        root.Children.Add(scroller);
        Grid.SetRow(footer, 3);
        root.Children.Add(footer);

        page.Content = root;
        await Navigation.PushModalAsync(page);
    }
}
