namespace WickCentral.Core;

public interface ISecretStore
{
    Task<string?> GetAsync(string key);
    Task SetAsync(string key, string value);
    void Remove(string key);
}

public sealed class CredentialStore(ISecretStore persistent)
{
    public Task<string?> GetAsync(string key) => persistent.GetAsync(key);
    public Task SetAsync(string key, string value) => persistent.SetAsync(key, value);
    public void Remove(string key) => persistent.Remove(key);
}
