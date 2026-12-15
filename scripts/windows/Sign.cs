using System;
using System.IO;
using System.Security.Cryptography;
using System.Text;

// Build machine only. No private key or signing utility enters the installer.
static class Sign {
    static void Main(string[] args) {
        string folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "DevCastReleaseKeys");
        string secret = Path.Combine(folder, "release-v1.dpapi");
        string pub = @"scripts\windows\updates.pub";
        using (var key = new RSACryptoServiceProvider(3072, new CspParameters(24))) {
            key.PersistKeyInCsp = false;
            if (args[0] == "--init") {
                if (File.Exists(pub) || File.Exists(secret)) throw new Exception("Refusing to replace a signing key.");
                Directory.CreateDirectory(folder);
                File.WriteAllBytes(secret, ProtectedData.Protect(key.ExportCspBlob(true), null, DataProtectionScope.CurrentUser));
                File.WriteAllText(pub, key.ToXmlString(false) + "\n", Encoding.ASCII);
                return;
            }
            key.ImportCspBlob(ProtectedData.Unprotect(File.ReadAllBytes(secret),null,DataProtectionScope.CurrentUser));
            if (key.ToXmlString(false) != File.ReadAllText(pub).Trim()) throw new Exception("Signing key mismatch.");
            string file = Path.Combine("release","DevCast-" + args[0] + "-Setup-x64.exe");
            using (var stream = File.OpenRead(file)) {
                var manifest = new UpdatePackage(args[0], stream.Length, UpdatePackage.Hash(stream)).Sign(key);
                UpdatePackage.Verify(manifest, File.ReadAllText(pub));
                File.WriteAllText(Path.Combine("release",UpdatePackage.Manifest),manifest,Encoding.ASCII);
                Console.WriteLine("Verified signed update manifest for " + file);
            }
        }
    }
}
