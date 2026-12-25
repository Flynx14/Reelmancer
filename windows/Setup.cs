// Setup für Windows, ohne fremdes Installationsprogramm. Dieselbe Quelle ergibt zwei Programme:
// das Setup mit dem gepackten Programm darin und, mit ENTFERNEN übersetzt, das kleine Programm zum Deinstallieren.
// Schalter für Tests: /still /ziel=<Ordner> /links=<Ordner für Verknüpfungen> /name=<Name des Eintrags in Windows>
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("Reelmancer Setup")]
[assembly: AssemblyProduct("Reelmancer")]
[assembly: AssemblyVersion("1.0.0.0")]

static class Setup {
    const string App = "Reelmancer", Version = "1.0.0", List = "dateien.txt", Remover = "Uninstall.exe";
    static string target, links, entry = App;
    static bool silent;

    // Das Setup spricht Englisch, wie das Programm beim ersten Start
    static string L(string de, string en) { return en; }

    [STAThread]
    static int Main(string[] args) {
        foreach (string a in args) {
            if (a == "/still") silent = true;
            else if (a.StartsWith("/ziel=")) target = Path.GetFullPath(a.Substring(6));
            else if (a.StartsWith("/links=")) links = Path.GetFullPath(a.Substring(7));
            else if (a.StartsWith("/name=")) entry = a.Substring(6);
        }
        if (target == null) target = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", App);
        Application.EnableVisualStyles();
        try {
#if ENTFERNEN
            return Remove(args);
#else
            if (silent) { Install(delegate { }); return 0; }
            Application.Run(Window());
            return 0;
#endif
        } catch (Exception e) {
            if (silent) Console.Error.WriteLine(e.Message); else MessageBox.Show(e.Message, App, MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return 1;
        }
    }

    static IEnumerable<string> LinkFiles() {
        if (links != null) return new[] { Path.Combine(links, App + ".lnk") };
        return new[] { Environment.SpecialFolder.Programs, Environment.SpecialFolder.DesktopDirectory }.Select(f => Path.Combine(Environment.GetFolderPath(f), App + ".lnk"));
    }
    static string Key { get { return @"Software\Microsoft\Windows\CurrentVersion\Uninstall\" + entry; } }

    /// <summary>Läuft das Programm aus diesem Ordner, lassen sich seine Dateien nicht ersetzen.</summary>
    static void NotRunning() {
        string exe = Path.Combine(target, App + ".exe");
        if (!File.Exists(exe)) return;
        try { using (File.Open(exe, FileMode.Open, FileAccess.ReadWrite, FileShare.None)) { } }
        catch (IOException) { throw new Exception(L("Reelmancer läuft noch. Schließe es und versuche es dann noch einmal.", "Reelmancer is still running. Close it and try again.")); }
    }

    /// <summary>Entfernt nur Dateien, die das Setup selbst angelegt hat.</summary>
    static void Clear() {
        string list = Path.Combine(target, List), root = target.TrimEnd('\\') + "\\";
        if (!File.Exists(list)) return;
        var dirs = new HashSet<string>();
        foreach (string line in File.ReadAllLines(list, Encoding.UTF8)) {
            string f = Path.GetFullPath(Path.Combine(target, line));
            if (line == "" || !f.StartsWith(root, StringComparison.OrdinalIgnoreCase)) continue;
            File.Delete(f);
            for (string d = Path.GetDirectoryName(f); d.Length > root.Length; d = Path.GetDirectoryName(d)) dirs.Add(d);
        }
        File.Delete(list);
        foreach (string d in dirs.OrderByDescending(d => d.Length)) if (Directory.Exists(d) && !Directory.EnumerateFileSystemEntries(d).Any()) Directory.Delete(d);
        if (Directory.Exists(target) && !Directory.EnumerateFileSystemEntries(target).Any()) Directory.Delete(target);
    }

#if ENTFERNEN
    static int Remove(string[] args) {
        // Ein laufendes Programm kann sich nicht selbst löschen, deshalb arbeitet eine Kopie im Temp-Ordner weiter
        string self = Assembly.GetExecutingAssembly().Location;
        if (!args.Contains("/kopie")) {
            target = Path.GetDirectoryName(self);
            if (!silent && MessageBox.Show(L("Reelmancer entfernen? Deine Projekte und Videos bleiben erhalten.", "Remove Reelmancer? Your projects and videos are kept."), App, MessageBoxButtons.OKCancel, MessageBoxIcon.Question) != DialogResult.OK) return 0;
            string dir = Path.Combine(Path.GetTempPath(), "Reelmancer-" + Guid.NewGuid().ToString("N")), copy = Path.Combine(dir, Remover);
            Directory.CreateDirectory(dir); File.Copy(self, copy);
            var p = Process.Start(new ProcessStartInfo(copy, "/kopie \"/ziel=" + target + "\" \"/name=" + entry + "\"" + (links == null ? "" : " \"/links=" + links + "\"") + (silent ? " /still" : "")) { UseShellExecute = false });
            return p == null ? 1 : 0;
        }
        Thread.Sleep(1200);
        NotRunning(); Clear();
        foreach (string l in LinkFiles()) File.Delete(l);
        Registry.CurrentUser.DeleteSubKeyTree(Key, false);
        if (!silent) MessageBox.Show(L("Reelmancer wurde entfernt.", "Reelmancer has been removed."), App);
        return 0;
    }
#else
    static void Install(Action<int> progress) {
        NotRunning();
        if (Directory.Exists(target) && !File.Exists(Path.Combine(target, List)) && Directory.EnumerateFileSystemEntries(target).Any())
            throw new Exception(L("Im Zielordner liegen schon andere Dateien: ", "The target folder already contains other files: ") + target);
        // Erst vollständig entpacken, dann tauschen: Bricht etwas ab, bleibt die alte Version heil
        string fresh = target.TrimEnd('\\') + ".neu";
        if (Directory.Exists(fresh)) Directory.Delete(fresh, true);
        var names = new List<string>();
        try {
            using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("programm.zip"))
            using (var zip = new ZipArchive(s, ZipArchiveMode.Read)) {
                long all = zip.Entries.Sum(e => e.Length), done = 0;
                foreach (ZipArchiveEntry e in zip.Entries) {
                    if (e.Name == "") continue;
                    string name = e.FullName.Replace('/', '\\'), file = Path.Combine(fresh, name);
                    Directory.CreateDirectory(Path.GetDirectoryName(file));
                    e.ExtractToFile(file); names.Add(name); done += e.Length; progress((int)(done * 100 / all));
                }
            }
            using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("entfernen.exe"))
            using (Stream f = File.Create(Path.Combine(fresh, Remover))) s.CopyTo(f);
            names.Add(Remover);
            File.WriteAllLines(Path.Combine(fresh, List), names, new UTF8Encoding(false));
        } catch { if (Directory.Exists(fresh)) Directory.Delete(fresh, true); throw; }
        Clear();
        if (Directory.Exists(target)) { // eigene Dateien des Nutzers im Ordner bleiben liegen
            foreach (string f in Directory.GetFiles(fresh, "*", SearchOption.AllDirectories)) {
                string to = Path.Combine(target, f.Substring(fresh.Length + 1)); Directory.CreateDirectory(Path.GetDirectoryName(to));
                if (File.Exists(to)) File.Delete(to); File.Move(f, to);
            }
            Directory.Delete(fresh, true);
        } else { Directory.CreateDirectory(Path.GetDirectoryName(target)); Directory.Move(fresh, target); }

        string exe = Path.Combine(target, App + ".exe");
        dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        foreach (string l in LinkFiles()) { Directory.CreateDirectory(Path.GetDirectoryName(l)); dynamic link = shell.CreateShortcut(l); link.TargetPath = exe; link.WorkingDirectory = target; link.Save(); }
        using (RegistryKey k = Registry.CurrentUser.CreateSubKey(Key)) {
            string remove = "\"" + Path.Combine(target, Remover) + "\"";
            k.SetValue("DisplayName", App); k.SetValue("DisplayVersion", Version); k.SetValue("DisplayIcon", exe); k.SetValue("InstallLocation", target);
            k.SetValue("UninstallString", remove); k.SetValue("NoModify", 1); k.SetValue("NoRepair", 1);
            k.SetValue("EstimatedSize", (int)(names.Sum(n => new FileInfo(Path.Combine(target, n)).Length) / 1024));
        }
    }

    static Form Window() {
        var f = new Form { Text = App + " Setup", ClientSize = new Size(440, 214), FormBorderStyle = FormBorderStyle.FixedDialog, MaximizeBox = false, StartPosition = FormStartPosition.CenterScreen, Font = new Font("Segoe UI", 10), BackColor = Color.FromArgb(28, 28, 28), ForeColor = Color.White };
        var title = new Label { Text = App + " " + Version, Font = new Font("Segoe UI Semibold", 16), Location = new Point(20, 16), AutoSize = true };
        var text = new Label { Text = L("Der Videoeditor wird nur für dein Windows-Konto installiert, rund 490 MB. Projekte und Videos bleiben bei einem Update erhalten.", "The video editor is installed for your Windows account only, about 490 MB. Projects and videos are kept when you update."), Location = new Point(22, 56), Size = new Size(396, 72) };
        var bar = new ProgressBar { Location = new Point(22, 136), Size = new Size(396, 10), Visible = false };
        var go = new Button { Text = L("Installieren", "Install"), Location = new Point(278, 162), Size = new Size(140, 34), FlatStyle = FlatStyle.Flat, BackColor = Color.FromArgb(0, 193, 205), ForeColor = Color.Black };
        go.FlatAppearance.BorderSize = 0;
        bool busy = false, done = false;
        f.FormClosing += (s, e) => { if (busy) e.Cancel = true; };
        go.Click += (s, e) => {
            if (done) { Process.Start(Path.Combine(target, App + ".exe")); f.Close(); return; }
            busy = true; go.Enabled = false; bar.Value = 0; bar.Visible = true;
            new Thread(() => {
                Exception bad = null; int last = -1;
                try { Install(p => { if (p != last) { last = p; f.BeginInvoke((Action)(() => bar.Value = Math.Min(100, p))); } }); } catch (Exception x) { bad = x; }
                f.BeginInvoke((Action)(() => {
                    busy = false; go.Enabled = true;
                    if (bad != null) { bar.Visible = false; MessageBox.Show(f, bad.Message, App, MessageBoxButtons.OK, MessageBoxIcon.Warning); return; }
                    done = true; text.Text = L("Fertig. Reelmancer steht im Startmenü und auf dem Desktop.", "Done. Reelmancer is in the Start menu and on the desktop."); go.Text = L("Starten", "Start");
                }));
            }) { IsBackground = true }.Start();
        };
        f.Controls.AddRange(new Control[] { title, text, bar, go }); f.AcceptButton = go;
        return f;
    }
#endif
}
