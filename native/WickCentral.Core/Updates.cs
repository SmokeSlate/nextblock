using System.Security.Cryptography;
using System.Text.Json;

namespace WickCentral.Core;

public sealed record UpdateArtifact(string Url, string Sha256, long Size);
public sealed record UpdateRelease(string Version, int Build, string Notes,
    Dictionary<string, UpdateArtifact> Platforms);
public sealed record UpdateEnvelope(string Payload, string Signature);

public sealed class UpdateClient(HttpClient http, Uri feed, string? trustedPublicKey = null)
{
    private const string PublicKey = """
        -----BEGIN PUBLIC KEY-----
        MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEyixvBshCxPxWatI7HGFrGb9balgh
        flbTtjKrhWWN+fOFAJwXZv6HTXgwGzfPFH0GiAypuRm+eFFmmYbtehHtGw==
        -----END PUBLIC KEY-----
        """;

    public async Task<UpdateRelease?> Check(string platform, string currentVersion, int currentBuild, CancellationToken cancellation = default)
    {
        using var response = await http.GetAsync(feed, HttpCompletionOption.ResponseHeadersRead, cancellation);
        if (response.StatusCode == System.Net.HttpStatusCode.NotFound) throw new InvalidOperationException("No app update channel is published yet.");
        response.EnsureSuccessStatusCode();
        if (response.Content.Headers.ContentLength is > 65536) throw new InvalidDataException("Update feed is too large.");
        await using var feedStream = await response.Content.ReadAsStreamAsync(cancellation);
        using var bounded = new MemoryStream();
        var chunk = new byte[8192];
        int read;
        while ((read = await feedStream.ReadAsync(chunk, cancellation)) > 0)
        {
            if (bounded.Length + read > 65536) throw new InvalidDataException("Update feed is too large.");
            bounded.Write(chunk, 0, read);
        }
        var body = bounded.ToArray();
        var envelope = JsonSerializer.Deserialize<UpdateEnvelope>(body, new JsonSerializerOptions
        {
            PropertyNameCaseInsensitive = true,
            MaxDepth = 8
        }) ?? throw new InvalidDataException("Update feed is empty.");
        byte[] payload, signature;
        try { payload = Convert.FromBase64String(envelope.Payload); signature = Convert.FromBase64String(envelope.Signature); }
        catch (FormatException error) { throw new InvalidDataException("Update feed signature is malformed.", error); }
        using var verifier = ECDsa.Create();
        verifier.ImportFromPem(trustedPublicKey ?? PublicKey);
        if (!verifier.VerifyData(payload, signature, HashAlgorithmName.SHA256, DSASignatureFormat.Rfc3279DerSequence))
            throw new InvalidDataException("Update feed signature is invalid.");
        var release = JsonSerializer.Deserialize<UpdateRelease>(payload, new JsonSerializerOptions { PropertyNameCaseInsensitive = true, MaxDepth = 8 })
            ?? throw new InvalidDataException("Update feed has no release.");
        if (release.Build < 1 || string.IsNullOrWhiteSpace(release.Notes) || release.Notes.Length > 4000 || release.Platforms is null)
            throw new InvalidDataException("Update feed has invalid release details.");
        if (!release.Platforms.TryGetValue(platform, out var artifact)) return null;
        if (artifact is null) throw new InvalidDataException("Update feed has no installer details.");
        if (!Version.TryParse(release.Version, out var next) || !Version.TryParse(currentVersion, out var current))
            throw new InvalidDataException("Update feed has an invalid version.");
        if (DisplayVersion(next) < DisplayVersion(current) || release.Build <= currentBuild) return null;
        if (!Uri.TryCreate(artifact.Url, UriKind.Absolute, out var url) || url.Scheme != Uri.UriSchemeHttps || url.Host != feed.Host)
            throw new InvalidDataException("Update download must use the Next Block release host.");
        var extension = platform switch { "windows" => ".exe", "macos" => ".pkg", "android" => ".apk", _ => "" };
        if (extension == "" || !url.AbsolutePath.EndsWith(extension, StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException("Update feed has the wrong installer type.");
        if (artifact.Size is < 1 or > 2_000_000_000 || artifact.Sha256.Length != 64 || !artifact.Sha256.All(Uri.IsHexDigit))
            throw new InvalidDataException("Update feed has invalid download metadata.");
        return release;
    }

    private static Version DisplayVersion(Version version) => new(version.Major, version.Minor, Math.Max(version.Build, 0));

    public async Task<string> Download(UpdateArtifact artifact, string destination, IProgress<double>? progress = null, CancellationToken cancellation = default)
    {
        if (!Uri.TryCreate(artifact.Url, UriKind.Absolute, out var url) || url.Scheme != Uri.UriSchemeHttps || url.Host != feed.Host)
            throw new InvalidDataException("Update download must use the Next Block release host.");
        var temporary = destination + ".part";
        try
        {
            using var response = await http.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, cancellation);
            response.EnsureSuccessStatusCode();
            if (response.Content.Headers.ContentLength is long length && length != artifact.Size)
                throw new InvalidDataException("Update download size changed.");
            await using var source = await response.Content.ReadAsStreamAsync(cancellation);
            await using var target = new FileStream(temporary, FileMode.Create, FileAccess.Write, FileShare.None, 65536, true);
            using var hasher = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
            var buffer = new byte[65536];
            long received = 0;
            int count;
            while ((count = await source.ReadAsync(buffer, cancellation)) > 0)
            {
                received += count;
                if (received > artifact.Size) throw new InvalidDataException("Update download exceeds the advertised size.");
                hasher.AppendData(buffer, 0, count);
                await target.WriteAsync(buffer.AsMemory(0, count), cancellation);
                progress?.Report((double)received / artifact.Size);
            }
            await target.FlushAsync(cancellation);
            if (received != artifact.Size || !Convert.ToHexString(hasher.GetHashAndReset()).Equals(artifact.Sha256, StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException("Update download failed verification.");
            await target.DisposeAsync();
            File.Move(temporary, destination, true);
            return destination;
        }
        catch
        {
            if (File.Exists(temporary)) File.Delete(temporary);
            throw;
        }
    }
}
