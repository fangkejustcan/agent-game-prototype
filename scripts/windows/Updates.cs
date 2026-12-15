using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Windows.Forms;

internal class UpdateStore {
    readonly string directory, key;
    internal readonly Version Current;
    internal string ManifestPath { get { return Path.Combine(directory, UpdatePackage.Manifest); } }
    internal string DisabledPath { get { return Path.Combine(directory, "disabled"); } }

    internal UpdateStore(string directory, Version current, string key) {
        this.directory = directory;
        Current = current;
        this.key = key;
        Directory.CreateDirectory(directory);
    }

    internal static UpdateStore Local(string home) {
        var assembly = Assembly.GetExecutingAssembly();
        using (var reader = new StreamReader(assembly.GetManifestResourceStream("updates.pub")))
            return new UpdateStore(Path.Combine(home, "updates"),
                new Version(assembly.GetName().Version.ToString(3)), reader.ReadToEnd());
    }

    protected virtual Stream Fetch(string url, long offset) {
        var request = (HttpWebRequest)WebRequest.Create(url);
        request.UserAgent = "DevCast-Windows/" + Current;
        request.Timeout = 20000;
        request.ReadWriteTimeout = 45000;
        request.MaximumAutomaticRedirections = 5;
        if (offset > 0) request.AddRange(offset);
        var response = (HttpWebResponse)request.GetResponse();
        if (response.ResponseUri.Scheme != Uri.UriSchemeHttps ||
            (offset > 0 && response.StatusCode != HttpStatusCode.PartialContent)) {
            response.Close();
            throw new InvalidDataException();
        }
        return response.GetResponseStream();
    }

    string Latest() {
        var bytes = new byte[4097];
        int count = 0;
        using (var input = Fetch(UpdatePackage.Feed + "latest/download/" + UpdatePackage.Manifest, 0)) {
            int read;
            while ((read = input.Read(bytes, count, bytes.Length-count)) > 0) {
                count += read;
                if (count == bytes.Length) throw new InvalidDataException();
            }
        }
        return Encoding.ASCII.GetString(bytes, 0, count);
    }

    static FileStream CheckedFile(UpdatePackage update, string file) {
        var stream = File.Open(file, FileMode.Open, FileAccess.Read, FileShare.Read);
        try {
            if (stream.Length != update.Size || UpdatePackage.Hash(stream) != update.Digest)
                throw new InvalidDataException();
            return stream;
        } catch { stream.Dispose(); throw; }
    }

    internal UpdatePackage Pending() {
        if (!File.Exists(ManifestPath)) return null;
        var update = UpdatePackage.Verify(File.ReadAllText(ManifestPath), key);
        var file = Path.Combine(directory, update.Filename);
        if (update.Version <= Current) {
            File.Delete(file);
            File.Delete(ManifestPath);
            return null;
        }
        using (CheckedFile(update,file)) return update;
    }

    internal UpdatePackage Check(Action<int> progress) {
        try {
            var saved = Pending();
            if (saved != null) return saved;
        } catch (IOException) { File.Delete(ManifestPath); }
        catch (FormatException) { File.Delete(ManifestPath); }
        catch (InvalidDataException) { File.Delete(ManifestPath); }
        var text = Latest();
        var update = UpdatePackage.Verify(text, key);
        if (update.Version <= Current) return null;
        var path = Path.Combine(directory, update.Filename);
        var partial = path + ".part";
        var temp = ManifestPath + ".tmp";
        try {
            var offset = File.Exists(partial) ? new FileInfo(partial).Length : 0;
            if (offset >= update.Size) { File.Delete(partial); offset = 0; }
            using (var input = Fetch(update.Url, offset))
            using (var output = new FileStream(partial, FileMode.Append, FileAccess.Write, FileShare.None)) {
                int count;
                var buffer = new byte[131072];
                while ((count = input.Read(buffer, 0, buffer.Length)) > 0) {
                    if (output.Position + count > update.Size) throw new InvalidDataException();
                    output.Write(buffer, 0, count);
                    progress((int)(100 * output.Position / update.Size));
                }
                if (output.Position != update.Size) throw new EndOfStreamException();
            }
            using (CheckedFile(update,partial)) {}
            File.Delete(path);
            File.Move(partial,path);
            File.WriteAllText(temp,text,Encoding.ASCII);
            File.Move(temp,ManifestPath);
            return update;
        } catch (InvalidDataException) {
            File.Delete(partial);
            throw;
        }
    }

    // Recheck the signature and hold the verified file open through process launch.
    internal void Install(string location) {
        var update = UpdatePackage.Verify(File.ReadAllText(ManifestPath), key);
        if (update.Version <= Current) return;
        var path = Path.Combine(directory, update.Filename);
        using (CheckedFile(update,path))
            Process.Start(new ProcessStartInfo(path, "/S /D=" + location.TrimEnd('\\')) {
                WorkingDirectory = directory, UseShellExecute = false, CreateNoWindow = true
            });
    }
}

internal sealed class Updates {
    readonly UpdateStore store;
    readonly MenuItem automatic, check;
    readonly NotifyIcon tray;
    readonly string defaultLabel;
    volatile string status;
    volatile UpdatePackage ready;
    volatile bool enabled, closed, manual;
    int checking;
    DateTime next = DateTime.UtcNow.AddSeconds(3);

    internal Updates(string home, ContextMenu menu, NotifyIcon tray) {
        this.tray = tray;
        store = UpdateStore.Local(home);
        enabled = !File.Exists(store.DisabledPath);
        defaultLabel = "检查更新 · v" + store.Current;
        check = menu.MenuItems.Add(defaultLabel, delegate {
            if (ready != null) { Application.Exit(); return; }
            Begin(true);
        });
        automatic = menu.MenuItems.Add("后台自动更新", delegate {
            try {
                if (enabled) File.WriteAllText(store.DisabledPath, "off");
                else File.Delete(store.DisabledPath);
                automatic.Checked = enabled = !enabled;
                if (!enabled) { ready = null; manual = false; }
                else next = DateTime.UtcNow;
            } catch (IOException) { status = "设置未保存，请检查磁盘"; }
        });
        automatic.Checked = enabled;
    }

    void Begin(bool requested) {
        if (Interlocked.Exchange(ref checking,1) != 0) return;
        next = DateTime.UtcNow.AddHours(6);
        manual = requested;
        status = "正在检查更新…";
        ThreadPool.QueueUserWorkItem(delegate {
            try {
                var package = store.Check(delegate(int percent) {
                    if (closed || (!enabled && !requested)) throw new OperationCanceledException();
                    status = "正在后台下载更新 · " + percent + "%";
                });
                if (requested || enabled) ready = package;
                status = package == null && requested ? "已是最新版本 · v" + store.Current : null;
            } catch (OperationCanceledException) { status = null; }
            catch (Exception) { status = "更新未完成 · 点击重试"; }
            finally { Interlocked.Exchange(ref checking,0); }
        });
    }

    internal void Tick() {
        if (enabled && ready == null && DateTime.UtcNow >= next) Begin(false);
        var update = ready;
        var text = update == null ? status ?? defaultLabel : "退出并更新至 v" + update.Version;
        if (check.Text != text) {
            check.Text = text;
            if (update != null) tray.ShowBalloonTip(5000, "DevCast v" + update.Version + " 已就绪",
                "关闭 DevCast 窗口或从托盘退出时会自动安装。",ToolTipIcon.Info);
        }
        check.Enabled = checking == 0;
    }

    internal void OnExit() {
        closed = true;
        if (ready == null || !(enabled || manual)) return;
        try { store.Install(AppDomain.CurrentDomain.BaseDirectory); }
        catch (Exception) { /* Leave the current installation intact and retry on next launch. */ }
    }
}
