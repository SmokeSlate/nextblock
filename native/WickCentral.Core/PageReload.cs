namespace WickCentral.Core;

// Called on the UI thread. A burst of refreshes needs one more render, not one per tap.
public sealed class PageReload
{
    private bool loading;
    private bool queued;

    public async Task Run(Func<Task> render)
    {
        if (loading) { queued = true; return; }
        loading = true;
        try
        {
            do
            {
                queued = false;
                try { await render(); }
                catch (CacheInvalidatedException) { queued = true; }
            } while (queued);
        }
        finally { loading = false; }
    }
}
