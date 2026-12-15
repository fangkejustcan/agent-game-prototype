using System;
using System.Globalization;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

// The signature binds the product, architecture, version, exact size and hash.
// URLs and command lines never come from the manifest.
internal sealed class UpdatePackage {
    internal const string Feed = "https://github.com/fangkejustcan/agent-game-prototype/releases/";
    internal const string Manifest = "DevCast-update.txt";
    internal readonly Version Version;
    internal readonly long Size;
    internal readonly string Digest;
    internal string Filename { get { return "DevCast-" + Version + "-Setup-x64.exe"; } }
    internal string Url { get { return Feed + "download/v" + Version + "/" + Filename; } }
    string Payload {
        get {
            return "DevCast-Windows-x64\n" + Version + "\n" +
                Size.ToString(CultureInfo.InvariantCulture) + "\n" + Digest + "\n";
        }
    }

    internal UpdatePackage(string version, long size, string digest) {
        if (!Regex.IsMatch(version, @"^(0|[1-9]\d{0,4})(\.(0|[1-9]\d{0,4})){2}$") ||
            size <= 0 || size > 1800000000 || !Regex.IsMatch(digest, "^[0-9a-f]{64}$"))
            throw new InvalidDataException();
        Version = new Version(version);
        Size = size;
        Digest = digest;
    }

    internal static string Hash(Stream input) {
        using (var sha = SHA256.Create())
            return BitConverter.ToString(sha.ComputeHash(input)).Replace("-", "").ToLowerInvariant();
    }

    internal string Sign(RSACryptoServiceProvider key) {
        return Payload + Convert.ToBase64String(key.SignData(Encoding.ASCII.GetBytes(Payload), "SHA256")) + "\n";
    }

    internal static UpdatePackage Verify(string text, string publicKey) {
        if (text.Length > 4096) throw new InvalidDataException();
        var fields = text.Replace("\r\n", "\n").TrimEnd('\n').Split('\n');
        if (fields.Length != 5) throw new InvalidDataException();
        var package = new UpdatePackage(fields[1], Int64.Parse(fields[2],CultureInfo.InvariantCulture), fields[3]);
        var payload = String.Join("\n", fields, 0, 4) + "\n";
        using (var rsa = new RSACryptoServiceProvider(new CspParameters(24))) {
            rsa.PersistKeyInCsp = false;
            rsa.FromXmlString(publicKey);
            if (payload != package.Payload || !rsa.VerifyData(Encoding.ASCII.GetBytes(payload), "SHA256",
                    Convert.FromBase64String(fields[4]))) throw new InvalidDataException();
        }
        return package;
    }
}
