using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal sealed class DesktopWindow : Form {
    readonly WebView2 view;
    readonly Label status;
    readonly string url, profile;
    readonly Action<string> external;
    bool recording, working, fullScreen;
    FormWindowState restoreState;

    [DllImport("dwmapi.dll")]
    static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);

    internal DesktopWindow(string address, string home, Icon icon, Action<string> openExternal) {
        url = address;
        profile = Path.Combine(home, "WebView2");
        external = openExternal;
        Text = "DevCast";
        Icon = icon;
        BackColor = Color.FromArgb(16, 17, 18);
        StartPosition = FormStartPosition.CenterScreen;
        var area = Screen.FromPoint(Cursor.Position).WorkingArea;
        Size = new Size(Math.Min(1440, area.Width * 9 / 10), Math.Min(920, area.Height * 9 / 10));
        MinimumSize = new Size(Math.Min(area.Width, 760), Math.Min(area.Height, 500));
        status = new Label {
            Dock = DockStyle.Fill, ForeColor = Color.FromArgb(188, 250, 88),
            Text = "正在打开 DevCast…", TextAlign = ContentAlignment.MiddleCenter
        };
        view = new WebView2 {
            Dock = DockStyle.Fill, DefaultBackgroundColor = BackColor, AllowExternalDrop = false
        };
        Controls.Add(status);
        Controls.Add(view);
        status.BringToFront();
    }

    protected override void OnHandleCreated(EventArgs e) {
        base.OnHandleCreated(e);
        int dark = 1;
        if (DwmSetWindowAttribute(Handle, 20, ref dark, sizeof(int)) != 0)
            DwmSetWindowAttribute(Handle, 19, ref dark, sizeof(int));
    }

    // Run once, on the WinForms UI thread. The profile stays outside the install tree.
    internal async void Start(string loader) {
        try {
            CoreWebView2Environment.SetLoaderDllFolderPath(loader);
            var environment = await CoreWebView2Environment.CreateAsync(null, profile);
            if (IsDisposed) return;
            await view.EnsureCoreWebView2Async(environment);
            if (IsDisposed) return;
            var core = view.CoreWebView2;
            core.Settings.AreHostObjectsAllowed = false;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.AreBrowserAcceleratorKeysEnabled = false;
            core.Settings.IsPasswordAutosaveEnabled = false;
            core.Settings.IsGeneralAutofillEnabled = false;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.IsSwipeNavigationEnabled = false;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.NavigationStarting += (sender, e) => { e.Cancel = e.Uri != url; };
            core.LaunchingExternalUriScheme += (sender, e) => { e.Cancel = true; };
            core.NewWindowRequested += (sender, e) => {
                e.Handled = true;
                if (e.IsUserInitiated && IsLogin(e.Uri)) external(e.Uri);
            };
            core.WebMessageReceived += (sender, e) => {
                if (e.Source != url) return;
                string message;
                try { message = e.TryGetWebMessageAsString(); }
                catch (ArgumentException) { return; }
                if (message == "recording" || message == "working" || message == "idle") {
                    recording = message == "recording";
                    working = message == "working";
                } else if (IsLogin(message)) external(message);
            };
            // Let WebView2 ask the user for microphone access. The game runs in
            // a sandboxed frame and cannot request devices on the studio's behalf.
            core.PermissionRequested += (sender, e) => {
                if (e.Uri != url || (e.PermissionKind != CoreWebView2PermissionKind.Microphone &&
                    e.PermissionKind != CoreWebView2PermissionKind.ClipboardRead))
                    e.State = CoreWebView2PermissionState.Deny;
            };
            core.DocumentTitleChanged += delegate {
                if (!String.IsNullOrEmpty(core.DocumentTitle)) Text = core.DocumentTitle;
            };
            core.ContainsFullScreenElementChanged += delegate {
                SetFullScreen(core.ContainsFullScreenElement);
            };
            core.NavigationCompleted += (sender, e) => {
                if (e.IsSuccess) { status.Hide(); view.Focus(); }
                else if (e.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled)
                    Failed("工作台加载失败，请重新启动 DevCast。");
            };
            core.ProcessFailed += (sender, e) => {
                if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited ||
                    e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited)
                    Failed("桌面窗口已停止响应，请重新启动 DevCast。");
            };
            core.Navigate(url);
        } catch (WebView2RuntimeNotFoundException) {
            Failed("缺少 Microsoft Edge WebView2 运行时。请联网后重新运行 DevCast 安装包。");
        } catch (Exception e) {
            Failed("无法打开桌面窗口。请检查 WebView2 和工作区权限，并重启 DevCast。\n" + e.Message);
        }
    }

    internal static bool IsLogin(string value) {
        Uri uri;
        return Uri.TryCreate(value, UriKind.Absolute, out uri) && uri.Scheme == Uri.UriSchemeHttps &&
            uri.Host == "auth.openai.com" && uri.IsDefaultPort && uri.UserInfo.Length == 0 &&
            value.StartsWith("https://auth.openai.com/", StringComparison.OrdinalIgnoreCase) &&
            value.IndexOfAny(new [] { '\r', '\n', '"', '\\' }) < 0;
    }

    void Failed(string message) {
        if (IsDisposed) return;
        status.Text = message;
        status.ForeColor = Color.White;
        status.Show();
        status.BringToFront();
    }

    void SetFullScreen(bool value) {
        if (fullScreen == value) return;
        fullScreen = value;
        if (value) restoreState = WindowState;
        WindowState = FormWindowState.Normal;
        FormBorderStyle = value ? FormBorderStyle.None : FormBorderStyle.Sizable;
        WindowState = value ? FormWindowState.Maximized : restoreState;
    }

    internal void Present() {
        if (!Visible) Show();
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Activate();
        view.Focus();
    }

    internal void ToTray() {
        if (recording) {
            Present();
            MessageBox.Show(this, "请先结束试玩，再隐藏窗口。", "DevCast");
            return;
        }
        Hide();
    }

    protected override void OnFormClosing(FormClosingEventArgs e) {
        if ((recording || working) && (e.CloseReason == CloseReason.UserClosing ||
            e.CloseReason == CloseReason.ApplicationExitCall)) {
            Present();
            string warning = recording ? "试玩还没有结束，退出可能丢失录音。" : "Codex 仍在工作，退出会中断当前任务。";
            if (MessageBox.Show(this, warning + "\n确定退出 DevCast 吗？", "DevCast",
                MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) != DialogResult.Yes)
                e.Cancel = true;
        }
        base.OnFormClosing(e);
    }
}
