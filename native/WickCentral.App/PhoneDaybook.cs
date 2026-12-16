using Microsoft.Maui.Controls.Shapes;
using WickCentral.Core;

namespace WickCentral.App;

// Android phone layouts share measurements and colors.
internal static class PhoneDaybook
{
    public static bool Enabled => DeviceInfo.Current.Idiom == DeviceIdiom.Phone;

    public static Label Text(string value, double size, string color = "Text", bool bold = false)
    {
        var label = new Label
        {
            Text = value, FontSize = size, VerticalOptions = LayoutOptions.Center,
            FontAttributes = bold ? FontAttributes.Bold : FontAttributes.None
        };
        label.SetDynamicResource(Label.TextColorProperty, color);
        return label;
    }

    private static Border Tile(View content, string color, double radius, Thickness padding = default)
    {
        var tile = new Border
        {
            Content = content, StrokeThickness = 0, Padding = padding,
            StrokeShape = new RoundRectangle { CornerRadius = radius }
        };
        tile.SetDynamicResource(VisualElement.BackgroundColorProperty, color);
        return tile;
    }

    public static void Tap(View view, string description, Func<Task> action)
    {
        SemanticProperties.SetDescription(view, description);
        var running = false;
        view.GestureRecognizers.Add(new TapGestureRecognizer { Command = new Command(async () =>
        {
            if (running) return;
            running = true;
            try
            {
                Ui.HapticClick();
                await action();
            }
            finally { running = false; }
        }) });
    }

    private static string Time(string value) => TimeOnly.TryParse(value, out var time) ? time.ToString("h:mm") : value;
    private static string Tint(string? block) => block is { Length: 1 } && "ABCDEFG".Contains(block) ? $"Block{block}" : "AccentSoft";

    public static View Dates(DateOnly selected, Func<DateOnly, Task> choose)
    {
        var monday = Ui.WeekMonday(selected);
        var today = SchoolClock.Today();
        var grid = new Grid { ColumnSpacing = 3 };
        for (var i = 0; i < 7; i++)
        {
            grid.ColumnDefinitions.Add(new ColumnDefinition(GridLength.Star));
            var date = monday.AddDays(i);
            var active = date == selected;
            var weekday = Text(date.ToString("ddd"), 11, active ? "OnAccent" : "Muted");
            var number = Text(date.Day.ToString(), 17, active ? "OnAccent" : date == today ? "Accent" : "Text", true);
            weekday.HorizontalTextAlignment = number.HorizontalTextAlignment = TextAlignment.Center;
            var stack = new VerticalStackLayout { Spacing = 3, VerticalOptions = LayoutOptions.Center, Children = { weekday, number } };
            var tile = Tile(stack, active ? "Accent" : date == today ? "AccentSoft" : "Page", 14);
            tile.MinimumHeightRequest = 56;
            if (i >= 5 && !active && date != today) tile.Opacity = 0.64;
            Tap(tile, $"{date:dddd, MMMM d}" + (active ? ", selected" : ""), () => choose(date));
            grid.Add(tile, i);
        }
        return grid;
    }

    public static View NavigationRow(DateOnly selected, string view, Func<int, Task> step, Func<Task> jump)
    {
        var monday = Ui.WeekMonday(selected);
        var label = Text(view == "month" ? selected.ToString("yyyy") : $"{monday:MMM d} – {monday.AddDays(6):MMM d}", 14, "Muted");
        label.HorizontalTextAlignment = TextAlignment.Center;
        var grid = new Grid { ColumnDefinitions = new() { new(44), new(GridLength.Star), new(44), new(76) } };
        Button Link(string title, Func<Task> action, string hint)
        {
            var button = new Button { Text = title, FontSize = title == "Today" ? 14 : 24, BackgroundColor = Colors.Transparent, Padding = 0, MinimumHeightRequest = 44 };
            button.SetDynamicResource(Button.TextColorProperty, "Accent");
            SemanticProperties.SetDescription(button, hint);
            button.Clicked += async (_, _) => { Ui.HapticClick(); await action(); };
            return button;
        }
        grid.Add(Link("‹", () => step(-1), $"Previous {view}"), 0);
        grid.Add(label, 1);
        grid.Add(Link("›", () => step(1), $"Next {view}"), 2);
        grid.Add(Link("Today", jump, "Back to today"), 3);
        return grid;
    }

    public static Border Feature(string state, string title, string detail, string? countdown, out Label? timer, View? live = null)
    {
        var kicker = Text(state.ToUpperInvariant(), 11, "OnHeroMuted", true);
        kicker.CharacterSpacing = 1;
        var line = new HorizontalStackLayout { Spacing = 9, Children = { kicker } };
        timer = null;
        if (countdown is not null)
        {
            line.Children.Add(new BoxView { Color = Color.FromArgb("#F0B882"), WidthRequest = 6, HeightRequest = 6, CornerRadius = 3, VerticalOptions = LayoutOptions.Center });
            timer = Text(countdown, 12, "OnHero", true);
            line.Children.Add(timer);
        }
        var name = Text(title, title.Length > 22 ? 25 : title.Length > 12 ? 30 : 36, "OnHero");
        name.FontFamily = "NextBlockDisplay";
        name.LineBreakMode = LineBreakMode.WordWrap;
        name.CharacterSpacing = -0.6;
        var sub = Text(detail, 14, "OnHeroMuted");
        var copy = new VerticalStackLayout
        {
            Padding = new Thickness(19, 19, 0, 19), VerticalOptions = LayoutOptions.Center,
            Spacing = 8, Children = { line, name, sub }
        };
        if (live is not null) { live.HorizontalOptions = LayoutOptions.Start; copy.Children.Add(live); }
        var art = new Image
        {
            Source = "daybook_campus.png", Aspect = Aspect.AspectFit, InputTransparent = true,
            WidthRequest = 208, HeightRequest = 103, TranslationX = 36,
            HorizontalOptions = LayoutOptions.End, VerticalOptions = LayoutOptions.End
        };
        var layer = new Grid
        {
            MinimumHeightRequest = 154, IsClippedToBounds = true,
            ColumnDefinitions = new() { new(new GridLength(68, GridUnitType.Star)), new(new GridLength(32, GridUnitType.Star)) }
        };
        layer.Add(art);
        Grid.SetColumnSpan(art, 2);
        layer.Add(copy);
        return Tile(layer, "Hero", 22);
    }

    public static Border Period(ScheduleSlot slot, string name, string? room, bool current, bool past, out View? disclosure)
    {
        var lunch = slot.Type == "lunch" || slot.ContainsLunch;
        var start = Text(Time(slot.Start), 13, "Muted");
        var initials = Text(slot.Block ?? "", 16, "Text", true);
        initials.HorizontalTextAlignment = TextAlignment.Center;
        var kind = lunch ? "lunch" : slot.Type is "advisory" or "assembly" or "free" ? slot.Type : "other";
        var badge = Tile(lunch || string.IsNullOrEmpty(slot.Block) ? Ui.PeriodIcon(kind) : initials,
            lunch || string.IsNullOrEmpty(slot.Block) ? "Page" : Tint(slot.Block), 11);
        badge.HeightRequest = badge.WidthRequest = 35;
        badge.VerticalOptions = LayoutOptions.Center;
        var info = new VerticalStackLayout { VerticalOptions = LayoutOptions.Center, Spacing = 2, Children = { Text(name, 15, "Text", true) } };
        if (lunch) info.Children.Add(Text("Choose lunch order", 12, "Muted"));
        else if (current) info.Children.Add(Text($"Until {Ui.ClockTime(slot.End)}", 12, "Accent"));
        if (!string.IsNullOrEmpty(slot.Transition)) info.Children.Add(Text($"Change at {Ui.ClockTime(slot.Transition)}", 12, "Muted"));
        var right = new HorizontalStackLayout { Spacing = 6, VerticalOptions = LayoutOptions.Center };
        if (!string.IsNullOrWhiteSpace(room))
        {
            var location = Text(room, 12, "Muted");
            location.MaximumWidthRequest = 75;
            location.HorizontalTextAlignment = TextAlignment.End;
            right.Children.Add(location);
        }
        disclosure = null;
        if (lunch || !string.IsNullOrWhiteSpace(slot.Block))
        {
            var arrow = Text("›", 20, "Muted");
            if (lunch) disclosure = arrow;
            right.Children.Add(arrow);
        }
        var grid = new Grid
        {
            ColumnDefinitions = new() { new(42), new(35), new(GridLength.Star), new(GridLength.Auto) },
            ColumnSpacing = 10, MinimumHeightRequest = 59, Padding = new Thickness(0, 9)
        };
        grid.Add(start); grid.Add(badge, 1); grid.Add(info, 2); grid.Add(right, 3);
        var line = new BoxView { HeightRequest = 0.7, Margin = new Thickness(52, 0, 0, 0) };
        line.SetDynamicResource(BoxView.ColorProperty, "Outline");
        var row = Tile(new VerticalStackLayout { Children = { grid, line } }, "Page", 0);
        row.Opacity = past ? 0.68 : 1;
        SemanticProperties.SetDescription(row, $"{name}, {Ui.ClockRange(slot.Start, slot.End)} {room}");
        return row;
    }


    public static View Welcome()
    {
        var stack = new VerticalStackLayout { Spacing = 12, Padding = new Thickness(22, 28, 22, 0) };
        var brand = new Image { Source = "nextblock_cream.png", WidthRequest = 180, HeightRequest = 26 };
        brand.HorizontalOptions = LayoutOptions.Start;
        stack.Children.Add(brand);
        var title = Text("Your school day,\nin one place.", 33, "OnHero");
        title.FontFamily = "Georgia";
        stack.Children.Add(title);
        var art = new Image { Source = "daybook_campus.png", Aspect = Aspect.AspectFit, WidthRequest = 268, HeightRequest = 132, HorizontalOptions = LayoutOptions.End };
        return Tile(new VerticalStackLayout { Spacing = 0, Children = { stack, art } }, "Hero", 26);
    }

    public static async Task ShowPeriod(INavigation navigation, ScheduleSlot slot, string name, string? room,
        IReadOnlyList<Course> courses, IReadOnlyList<Assignment> assignments, WickCentralApi api,
        Func<Task> refresh, Func<string, string, Task> error)
    {
        var sheet = new ContentPage { Title = name };
        sheet.SetDynamicResource(VisualElement.BackgroundColorProperty, "Page");
        var dismiss = Ui.QuietAction("Done", async (_, _) => await navigation.PopModalAsync());
        dismiss.HorizontalOptions = LayoutOptions.End;
        var stack = new VerticalStackLayout { Padding = new Thickness(20, 18, 20, 50), Spacing = 10 };
        stack.Children.Add(dismiss);
        stack.Children.Add(Feature($"Block {slot.Block}", name, Ui.ClockRange(slot.Start, slot.End)
            + (string.IsNullOrWhiteSpace(room) ? "" : $"\n{room}"), null, out _));
        var related = courses.Where(c => c.Block == slot.Block && c.Visibility is not ("hidden" or "removed")).ToList();
        var work = assignments.Where(a => related.Any(c => c.Id == a.CourseId)).ToList();
        stack.Children.Add(Ui.Heading("Upcoming work"));
        if (work.Count == 0) stack.Children.Add(Ui.Detail("No upcoming assignments for this block."));
        foreach (var item in work)
            stack.Children.Add(AssignmentUi.Card(item, api, sheet.Navigation, refresh, error));
        foreach (var course in related)
            if (Uri.TryCreate(course.Url, UriKind.Absolute, out var uri) && uri.Scheme == Uri.UriSchemeHttps)
                stack.Children.Add(Ui.Action($"Open {course.Name}", async (_, _) => await Ui.OpenExternalAppOrBrowser(uri)));
        sheet.Content = new ScrollView { Content = stack };
        await navigation.PushModalAsync(sheet);
    }

    public static View Calendar(IReadOnlyList<SchoolDay> days, DateOnly selected,
        Func<DateOnly, int> due, Func<DateOnly, Task> choose)
    {
        var grid = new Grid { RowSpacing = 5, ColumnSpacing = 3 };
        grid.RowDefinitions.Add(new(GridLength.Auto));
        for (var i = 0; i < 7; i++)
        {
            grid.ColumnDefinitions.Add(new(GridLength.Star));
            var day = Text(Ui.WeekMonday(selected).AddDays(i).ToString("ddd"), 12, "Muted");
            day.HorizontalTextAlignment = TextAlignment.Center;
            grid.Add(day, i);
        }
        for (var i = 0; i < days.Count; i++)
        {
            if (i % 7 == 0) grid.RowDefinitions.Add(new(GridLength.Auto));
            var day = days[i];
            var on = DateOnly.Parse(day.Date);
            var active = on == selected;
            var number = Text(on.Day.ToString(), 16, active ? "OnAccent" : day.Open ? "Text" : "Muted", active || on == SchoolClock.Today());
            number.HorizontalTextAlignment = TextAlignment.Center;
            var count = due(on);
            var marker = new BoxView { HeightRequest = 5, WidthRequest = 5, CornerRadius = 3, Opacity = count > 0 ? 1 : 0, HorizontalOptions = LayoutOptions.Center };
            marker.SetDynamicResource(BoxView.ColorProperty, active ? "OnAccent" : "Accent");
            var tile = Tile(new VerticalStackLayout { Spacing = 4, VerticalOptions = LayoutOptions.Center, Children = { number, marker } },
                active ? "Accent" : on == SchoolClock.Today() ? "AccentSoft" : day.Open ? "Surface" : "Page", 13);
            tile.MinimumHeightRequest = 48;
            if (on.Month != selected.Month) tile.Opacity = 0.45;
            Tap(tile, $"{on:dddd, MMMM d}, {count} due", () => choose(on));
            grid.Add(tile, i % 7, 1 + i / 7);
        }
        return grid;
    }
}
