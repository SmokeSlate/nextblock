using System.Text.RegularExpressions;

namespace WickCentral.Core;

public static class AssignmentLinks
{
    private static readonly Regex UrlPattern = new(@"(?<![\w@])(?:https?://|www\.)[^\s<>""']+", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    public static IEnumerable<(string Text, Uri? Url)> Parse(string description)
    {
        var cursor = 0;
        foreach (Match match in UrlPattern.Matches(description))
        {
            var link = match.Value.TrimEnd('.', ',', '!', '?', ';', ':');
            while (link.EndsWith(')') && link.Count(c => c == ')') > link.Count(c => c == '('))
                link = link[..^1];
            var address = link.StartsWith("www.", StringComparison.OrdinalIgnoreCase) ? "https://" + link : link;
            if (!Uri.TryCreate(address, UriKind.Absolute, out var url) ||
                url.Scheme is not ("http" or "https") || !string.IsNullOrEmpty(url.UserInfo))
                continue;
            if (match.Index > cursor) yield return (description[cursor..match.Index], null);
            yield return (link, url);
            cursor = match.Index + link.Length;
        }
        if (cursor < description.Length) yield return (description[cursor..], null);
    }
}
