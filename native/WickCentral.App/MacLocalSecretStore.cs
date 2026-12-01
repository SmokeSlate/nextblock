#if MACCATALYST
using System.Security.Cryptography;
using System.Text;
using WickCentral.Core;

namespace WickCentral.App;

// An ad hoc Mac Catalyst build has no provisioned Keychain access group.
// Keep its credentials in the user's private app container instead.
public sealed class MacLocalSecretStore : ISecretStore
{
    private static readonly UnixFileMode OwnerDirectory = UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute;
    private static readonly UnixFileMode OwnerFile = UnixFileMode.UserRead | UnixFileMode.UserWrite;
    private readonly string directory = Path.Combine(FileSystem.AppDataDirectory, "Credentials");

    public async Task<string?> GetAsync(string key)
    {
        var path = PathFor(key);
        return File.Exists(path) ? await File.ReadAllTextAsync(path, Encoding.UTF8) : null;
    }

    public async Task SetAsync(string key, string value)
    {
        Directory.CreateDirectory(directory);
        File.SetUnixFileMode(directory, OwnerDirectory);
        var path = PathFor(key);
        var temporary = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            await using (var stream = new FileStream(temporary, new FileStreamOptions
            {
                Mode = FileMode.CreateNew,
                Access = FileAccess.Write,
                Share = FileShare.None,
                UnixCreateMode = OwnerFile
            }))
            {
                await stream.WriteAsync(Encoding.UTF8.GetBytes(value));
                await stream.FlushAsync();
            }
            File.Move(temporary, path, true);
        }
        finally { if (File.Exists(temporary)) File.Delete(temporary); }
    }

    public void Remove(string key)
    {
        var path = PathFor(key);
        if (File.Exists(path)) File.Delete(path);
    }

    private string PathFor(string key) => Path.Combine(directory,
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(key))) + ".dat");
}
#endif
