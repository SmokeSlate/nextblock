using System.Text.Json;
using System.Text.Json.Nodes;

namespace WickCentral.Core;

public sealed partial class WickCentralApi
{
    public string? TaskDirectory { get; init; }
    public event Action? TaskChangesUpdated;
    public string? TaskSyncError { get; private set; }
    public int PendingTaskChanges { get { lock (dataCacheLock) return journal?.Changes.Count ?? 0; } }

    public sealed record RejectedTask(string Id, string Title, string Reason);
    private readonly Dictionary<string, RejectedTask> rejectedTasks = new();
    public RejectedTask[] RejectedTasks { get { lock (dataCacheLock) return [.. rejectedTasks.Values]; } }

    private sealed record Change(string Id, string Kind, Dictionary<string, object?> Fields);
    private sealed record Journal(List<PersonalTask> Rows, List<Change> Changes);
    private Journal? journal;
    private string? journalKey;
    private bool journalLoaded;
    private readonly SemaphoreSlim replay = new(1, 1);

    // Keep one atomic snapshot of visible rows and unacknowledged requests.
    // Both the old and new credential can locate it during OAuth rotation.
    private string FileFor(string key) => Path.Combine(TaskDirectory!, key + ".json");

    private void WriteAtomic<T>(string path, T value)
    {
        Directory.CreateDirectory(TaskDirectory!);
        using (var stream = File.Create(path + ".tmp"))
        {
            JsonSerializer.Serialize(stream, value, Json);
            stream.Flush(true);
        }
        File.Move(path + ".tmp", path, true);
    }

    private string? ReadKey(string name)
    {
        var path = FileFor(name);
        if (!File.Exists(path)) return null;
        return JsonSerializer.Deserialize<Guid>(File.ReadAllText(path)).ToString();
    }

    private void BindCredential(string prefix, string key) => WriteAtomic(FileFor(prefix), Guid.Parse(key));

    private string JournalKey()
    {
        if (journalKey != null) return journalKey;
        if (cachePrefix == null) throw new InvalidOperationException("Connect your account first.");
        var key = ReadKey(cachePrefix);
        if (key == null)
        {
            key = Guid.NewGuid().ToString();
            BindCredential(cachePrefix, key);
        }
        return journalKey = key;
    }

    private void BindAccount(string? id)
    {
        if (TaskDirectory == null || string.IsNullOrEmpty(id) || cachePrefix == null) return;
        var account = "account_" + PrefixFor(id);
        var key = ReadKey(account);
        if (key == null) WriteAtomic(FileFor(account), Guid.Parse(JournalKey()));
        else if (key != JournalKey())
        {
            LoadJournal();
            if (journal is { Changes.Count: > 0 })
                throw new InvalidOperationException("Sync pending tasks before switching task storage.");
            BindCredential(cachePrefix, key);
            journalKey = key;
            journal = null;
            rejectedTasks.Clear();
            journalLoaded = false;
            LoadJournal();
        }
    }

    private void LoadJournal()
    {
        if (TaskDirectory == null || cachePrefix == null || journalLoaded) return;
        var path = FileFor(JournalKey());
        if (!File.Exists(path))
        {
            journalLoaded = true;
            return;
        }
        journal = JsonSerializer.Deserialize<Journal>(File.ReadAllText(path), Json)
            ?? throw new InvalidDataException("Could not read saved task edits.");
        journalLoaded = true;
        StoreCache(session.Token, "tasks", journal.Rows, TimeSpan.Zero, persist: false);
    }

    private void SaveJournal(Journal next)
    {
        WriteAtomic(FileFor(JournalKey()), next);
        journal = next;
    }

    private static PersonalTask ApplyFields(PersonalTask row, Dictionary<string, object?> fields)
    {
        var node = JsonSerializer.SerializeToNode(row, Json)!.AsObject();
        foreach (var field in fields) node[field.Key] = JsonSerializer.SerializeToNode(field.Value, Json);
        return node.Deserialize<PersonalTask>(Json)!;
    }

    // Preserve server fields we did not edit. Missing rows still need a local copy for recovery.
    private static List<PersonalTask> OverlayChanges(List<PersonalTask> remote, Journal pending)
    {
        var changes = pending.Changes.ToLookup(edit => edit.Id);
        var rows = new List<PersonalTask>();
        var seen = new HashSet<string>();
        foreach (var task in remote)
        {
            seen.Add(task.Id);
            var edits = changes[task.Id];
            if (edits.Any(edit => edit.Kind == "delete")) continue;
            rows.Add(edits.Aggregate(task, (row, edit) => ApplyFields(row, edit.Fields)));
        }
        rows.AddRange(pending.Rows.Where(row => !seen.Contains(row.Id) && changes.Contains(row.Id)));
        return rows;
    }

    private async Task<PersonalTask> QueueChange(string id, string kind, Dictionary<string, object?> fields, CancellationToken ct)
    {
        var owner = SessionEnded;
        var result = await Task.Run(() =>
        {
            lock (dataCacheLock)
            {
                owner.ThrowIfCancellationRequested();
                ct.ThrowIfCancellationRequested();
                var rows = TryCachedTasks(out var cached, out _) ? cached.ToList() : [];
                var index = rows.FindIndex(row => row.Id == id);
                if (index < 0 && kind != "create") throw new InvalidOperationException("Refresh to find this task.");
                var row = index < 0 ? new PersonalTask(id, "", null, false) : rows[index];
                if (kind == "delete") rows.RemoveAt(index);
                else
                {
                    row = ApplyFields(row, fields);
                    if (index < 0) rows.Insert(0, row);
                    else rows[index] = row;
                }
                SaveJournal(new(rows, [.. journal?.Changes ?? [], new(id, kind, fields)]));
                rejectedTasks.Remove(id);
                StoreCache(owner, "tasks", rows, TimeSpan.Zero, persist: false);
                return row;
            }
        }, ct).ConfigureAwait(false);
        owner.ThrowIfCancellationRequested();
        _ = SyncTasks();
        return result;
    }

    private void DetachJournal()
    {
        if (journalKey != null && journal is { Changes.Count: 0 })
        {
            try { File.Delete(FileFor(journalKey)); }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
        journal = null;
        rejectedTasks.Clear();
        journalKey = null;
        journalLoaded = false;
        TaskSyncError = null;
    }

    // Refetch before dropping a rejected task. A failed read or newer edit leaves the queue intact.
    public async Task DiscardRejectedTask(RejectedTask rejected)
    {
        var owner = SessionEnded;
        await replay.WaitAsync(owner).ConfigureAwait(false);
        try
        {
            var remote = await AllWork<PersonalTask>("api/v1/tasks?limit=500", owner, owner).ConfigureAwait(false);
            lock (dataCacheLock)
            {
                owner.ThrowIfCancellationRequested();
                if (!ReferenceEquals(rejectedTasks.GetValueOrDefault(rejected.Id), rejected))
                    throw new InvalidOperationException("This task changed. Review the latest edit first.");
                var remaining = journal!.Changes.Where(edit => edit.Id != rejected.Id).ToList();
                var rows = OverlayChanges(remote, new(journal.Rows, remaining));
                SaveJournal(new(rows, remaining));
                rejectedTasks.Remove(rejected.Id);
                TaskSyncError = rejectedTasks.Values.FirstOrDefault()?.Reason;
                StoreCache(owner, "tasks", rows, TimeSpan.Zero, persist: false);
            }
        }
        finally { replay.Release(); }
        TaskChangesUpdated?.Invoke();
    }

    public async Task SyncTasks()
    {
        var owner = SessionEnded;
        if (TaskDirectory == null) return;
        await replay.WaitAsync().ConfigureAwait(false);
        var changed = false;
        try
        {
            HashSet<string> blocked = [];
            while (true)
            {
                Change? change;
                lock (dataCacheLock)
                {
                    owner.ThrowIfCancellationRequested();
                    LoadJournal();
                    change = journal?.Changes.FirstOrDefault(item => !blocked.Contains(item.Id));
                    if (change == null) break;
                    changed = true;
                }
                PersonalTask? saved;
                try { saved = await ReplayChange(change, owner).ConfigureAwait(false); }
                catch (WickCentralApiException error) when (error.StatusCode is 400 or 403 or 404 or 409 or 422)
                {
                    lock (dataCacheLock)
                    {
                        owner.ThrowIfCancellationRequested();
                        TaskSyncError = error.Message;
                        blocked.Add(change.Id);
                        var title = journal!.Rows.Find(row => row.Id == change.Id)?.Title ?? $"Deletion ({change.Id})";
                        rejectedTasks[change.Id] = new(change.Id, title, error.Message);
                    }
                    continue;
                }
                lock (dataCacheLock)
                {
                    owner.ThrowIfCancellationRequested();
                    var remaining = journal!.Changes.ToList();
                    remaining.Remove(change);
                    var rows = journal.Rows;
                    if (saved != null && !remaining.Any(item => item.Id == change.Id))
                        rows = rows.Select(row => row.Id == change.Id ? saved : row).ToList();
                    SaveJournal(new(rows, remaining));
                    rejectedTasks.Remove(change.Id);
                    StoreCache(owner, "tasks", rows, TimeSpan.Zero, persist: false);
                    if (remaining.Count == 0) TaskSyncError = null;
                }
            }
        }
        catch (Exception error)
        {
            lock (dataCacheLock)
                if (!owner.IsCancellationRequested)
                {
                    TaskSyncError = error is WickCentralApiException ? error.Message : "Sync paused. Refresh to retry.";
                    changed = true;
                }
        }
        finally
        {
            replay.Release();
            if (changed && !owner.IsCancellationRequested) TaskChangesUpdated?.Invoke();
        }
    }

    private async Task<PersonalTask?> ReplayChange(Change change, CancellationToken owner)
    {
        if (change.Kind == "delete")
        {
            try { await SendDelete(change.Id, owner, owner); }
            catch (WickCentralApiException error) when (error.StatusCode == 404) { }
            return null;
        }
        var create = change.Kind == "create";
        var path = create ? "api/v1/tasks" : $"api/v1/tasks/{Uri.EscapeDataString(change.Id)}";
        var result = await Send<Envelope<PersonalTask>>(create ? HttpMethod.Post : HttpMethod.Patch,
            path, change.Fields, owner, owner);
        if (result.Data.Id != change.Id) throw new InvalidDataException("Task ID changed during sync.");
        return result.Data;
    }
}
