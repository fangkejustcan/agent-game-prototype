using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

static class Launcher {
    const string Name = @"Local\DevCastStudio";
    static readonly string App = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "app");
    static readonly string Runtime = Path.Combine(App, "runtime");
    static readonly string Home = Environment.GetEnvironmentVariable("DEVCAST_HOME") ??
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "DevCast", "Workspace");
    static readonly string PortFile = Path.Combine(Home, "port");
    static string url;
    static IntPtr job;
    static Process server, voice;
    static NotifyIcon tray;
    static bool background, normalExit;
    static Updates updates;
    static DesktopWindow window;
    static readonly string WebView = Path.Combine(Runtime, "webview2");

    static Assembly LoadWebView(object sender, ResolveEventArgs args) {
        var name = new AssemblyName(args.Name).Name;
        if (name != "Microsoft.Web.WebView2.Core" && name != "Microsoft.Web.WebView2.WinForms") return null;
        return Assembly.LoadFrom(Path.Combine(WebView, name + ".dll"));
    }

    // Closing the launcher also tears down its CLI, reference browser and voice workers.
    [DllImport("kernel32.dll")] static extern IntPtr CreateJobObject(IntPtr security, string name);
    [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr h, int type, IntPtr data, uint size);
    [DllImport("kernel32.dll")] static extern bool AssignProcessToJobObject(IntPtr h, IntPtr process);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);

    static void CreateJob() {
        job = CreateJobObject(IntPtr.Zero, null);
        // JOBOBJECT_EXTENDED_LIMIT_INFORMATION on x64, KILL_ON_JOB_CLOSE.
        var info = new byte[144];
        BitConverter.GetBytes(0x2000).CopyTo(info, 16);
        var ptr = Marshal.AllocHGlobal(info.Length);
        try {
            Marshal.Copy(info, 0, ptr, info.Length);
            if (job == IntPtr.Zero || !SetInformationJobObject(job, 9, ptr, (uint)info.Length))
                throw new Exception("无法创建后台任务。");
        } finally { Marshal.FreeHGlobal(ptr); }
    }

    static Process Start(string executable, string args) {
        var start = new ProcessStartInfo(Path.Combine(Runtime, executable), args) {
            UseShellExecute = false, WorkingDirectory = App, CreateNoWindow = true
        };
        var p = Process.Start(start);
        if (!AssignProcessToJobObject(job, p.Handle)) {
            if (!p.HasExited) p.Kill();
            throw new Exception("无法启动 " + executable);
        }
        return p;
    }

    static int Port(int first) {
        for (int n = first; n < first + 100; n++) {
            var t = new TcpListener(IPAddress.Loopback, n);
            try { t.Start(); return n; }
            catch (SocketException) {}
            finally { t.Stop(); }
        }
        throw new Exception("本地端口不可用，请关闭闲置的本地服务后重试。");
    }

    static void Open() {
        if (window == null) {
            window = new DesktopWindow(url, Home, tray.Icon, OpenLogin);
            window.FormClosed += delegate { Application.ExitThread(); };
            window.Show();
            window.Start(WebView);
            return;
        }
        window.Present();
    }

    static void OpenLogin(string login) {
        try { Process.Start(new ProcessStartInfo(login) { UseShellExecute = true }); }
        catch { MessageBox.Show(window, "无法打开授权网页，请检查系统默认浏览器。", "DevCast"); }
    }

    static void Set(string key, string value) { Environment.SetEnvironmentVariable(key, value); }

    static void Run(EventWaitHandle reopen, EventWaitHandle quit) {
        Directory.CreateDirectory(Home);
        CreateJob();
        int first;
        if (!File.Exists(PortFile) || !Int32.TryParse(File.ReadAllText(PortFile), out first) ||
            first < 1024 || first > 65000) first = 5188;
        int port = Port(first);
        int audio = Port(4318);
        if (audio == port) audio = Port(audio+1);
        url = "http://127.0.0.1:" + port + "/";
        Set("PORT", port.ToString());
        Set("DEVCAST_HOME", Home);
        Set("DEVCAST_VOICE_HOME", Path.Combine(Home,"voice"));
        Set("DEVCAST_VOICE_PORT", audio.ToString());
        Set("DEVCAST_GIT", Path.Combine(Runtime, @"git\cmd\git.exe"));
        Set("DEVCAST_CODEX", Path.Combine(Runtime, @"codex\bin\codex.exe"));
        Set("PATH", Path.Combine(Runtime, @"git\cmd") + ";" + Path.Combine(Runtime, "node") +
            ";" + Path.Combine(Runtime, @"codex\bin") + ";" + Path.Combine(Runtime, @"codex\codex-path") +
            ";" + Environment.GetEnvironmentVariable("PATH"));
        Set("NODE_OPTIONS", null);
        Set("NODE_PATH", null);
        Set("HF_HUB_OFFLINE", "1");
        string edge = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
            @"Microsoft\Edge\Application\msedge.exe");
        if (!File.Exists(edge)) Set("BROWSER_CHANNEL", "chrome");

        using (tray = new NotifyIcon()) {
            var menu = new ContextMenu();
            var open = menu.MenuItems.Add("打开 DevCast", delegate { Open(); });
            var hide = menu.MenuItems.Add("隐藏到托盘", delegate { if (window != null) window.ToTray(); });
            menu.Popup += delegate { hide.Enabled = window != null && window.Visible; };
            try { updates = new Updates(Home, menu, tray); }
            catch (Exception) { /* A read-only update cache must not block local work. */ }
            menu.MenuItems.Add("退出 DevCast", delegate { Application.Exit(); });
            tray.ContextMenu = menu;
            tray.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            tray.Text = "DevCast 正在启动";
            tray.Visible = !background;
            open.Enabled = false;
            server = Start(@"node\node.exe", "server/index.mjs --built");
            voice = Start(@"python\python.exe", @"-B scripts\transcription_server.py --model runtime\whisper --port " + audio);
            var timer = new System.Windows.Forms.Timer { Interval = 300 };
            var started = Stopwatch.StartNew();
            bool ready = false, warned = false;
            timer.Tick += delegate {
                if (quit.WaitOne(0)) { Application.Exit(); return; }
                if (server.HasExited || (!ready && started.Elapsed.TotalSeconds > 60)) {
                    timer.Stop();
                    Report("工作台启动失败或已停止。请检查磁盘空间和工作区权限，再重新启动。\n" + Home);
                    Application.Exit();
                    return;
                }
                if (!ready) {
                    var request = (HttpWebRequest)WebRequest.Create(url + "api/state");
                    request.Proxy = null;
                    request.Timeout = 400;
                    request.AllowAutoRedirect = false;
                    try {
                        using (var r = (HttpWebResponse)request.GetResponse())
                            if (r.StatusCode != HttpStatusCode.OK) return;
                    } catch (WebException) { return; }
                    ready = open.Enabled = true;
                    File.WriteAllText(PortFile, port.ToString());
                    tray.Text = "DevCast · 双击打开，右键退出";
                    tray.DoubleClick += delegate { Open(); };
                    if (!background) Open();
                }
                if (updates != null) updates.Tick();
                if (reopen.WaitOne(0)) { tray.Visible = true; Open(); }
                if (!warned && voice.HasExited) {
                    warned = true;
                    tray.ShowBalloonTip(5000, "本机语音转录不可用", "仍可录音、回听和填写文字反馈。", ToolTipIcon.Warning);
                }
            };
            timer.Start();
            Application.Run();
            normalExit = ready && !server.HasExited;
            timer.Dispose();
            if (window != null) window.Dispose();
        }
    }

    static void Report(string message) {
        Environment.ExitCode = 1;
        if (!background) MessageBox.Show(message, "DevCast", MessageBoxButtons.OK, MessageBoxIcon.Error);
    }

    [STAThread]
    static void Main(string[] args) {
        AppDomain.CurrentDomain.AssemblyResolve += LoadWebView;
        Application.EnableVisualStyles();
        ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
        // A user can reopen the shortcut while a silent update is extracting.
        for (int i = 0; i < 600; i++) {
            Mutex installing;
            if (!Mutex.TryOpenExisting(@"Local\DevCastInstalling", out installing)) break;
            installing.Dispose();
            Thread.Sleep(500);
        }
        bool first;
        background = Array.IndexOf(args, "--background") >= 0;
        using (var mutex = new Mutex(true, Name, out first))
        using (var reopen = new EventWaitHandle(false, EventResetMode.AutoReset, Name + "Open"))
        using (var quit = new EventWaitHandle(false, EventResetMode.AutoReset, Name + "Quit")) {
            if (Array.IndexOf(args, "--exit") >= 0) { if (!first) quit.Set(); return; }
            if (!first) { if (!background) reopen.Set(); return; }
            try { Run(reopen, quit); }
            catch (Exception e) { Report("启动失败，请重新安装 DevCast。\n" + e.Message); }
            finally { if (job != IntPtr.Zero) CloseHandle(job); }
        }
        // Release the single-instance mutex and running workers before NSIS checks them.
        if (normalExit && updates != null) updates.OnExit();
    }
}
