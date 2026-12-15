using System;
using System.IO;
using System.Security.Cryptography;
using System.Text;

class UpdatesTest : UpdateStore {
    string manifest;
    byte[] content;
    int downloads;
    long offset;
    const string version = "0.10.1";
    static readonly byte[] data = Encoding.ASCII.GetBytes("DevCast test asset");

    UpdatesTest(string dir, string key) : base(dir, new Version("0.9.0"), key) {}

    static void Assert(bool result) {
        if (!result) throw new Exception("Unexpected updater result");
    }
    static void Reject(Action action) {
        try { action(); }
        catch (InvalidDataException) { return; }
        throw new Exception("Expected rejection");
    }

    protected override Stream Fetch(string url, long start) {
        if (url == UpdatePackage.Feed + "latest/download/DevCast-update.txt")
            return new MemoryStream(Encoding.ASCII.GetBytes(manifest));
        Assert(url == UpdatePackage.Feed + "download/v0.10.1/DevCast-0.10.1-Setup-x64.exe");
        offset = start;
        downloads++;
        return new MemoryStream(content, (int)start, content.Length - (int)start);
    }

    internal static void Main(string[] args) {
        using (var rsa = new RSACryptoServiceProvider(2048, new CspParameters(24))) {
            rsa.PersistKeyInCsp = false;
            string key = rsa.ToXmlString(false);
            string hash = UpdatePackage.Hash(new MemoryStream(data));
            var test = new UpdatesTest(args[0],key);
            foreach (string old in new string[]{"0.9.0","0.8.999"}) {
                test.manifest = new UpdatePackage(old,data.Length,hash).Sign(rsa);
                Assert(test.Check(delegate{}) == null && test.downloads == 0);
            }
            var signed = new UpdatePackage(version,data.Length,hash).Sign(rsa);
            test.manifest = signed.Replace(version,"2.0.0");
            Reject(delegate { test.Check(delegate{}); });
            Assert(test.downloads == 0);
            test.manifest = signed;
            test.content = new byte[data.Length];
            Reject(delegate { test.Check(delegate{}); });
            Assert(test.Pending() == null);
            test.content = new byte[3];
            Array.Copy(data,test.content,3);
            try { test.Check(delegate{}); throw new Exception("truncated asset"); }
            catch (EndOfStreamException) {}
            Assert(test.Pending() == null);
            test.content = data;
            int progress = 0;
            var update = test.Check(delegate(int p){progress = p;});
            Assert(progress == 100 && test.offset == 3 && update.Version.ToString() == version);
            Assert(test.Check(delegate{}).Digest == hash && test.downloads == 3);
            var file = Path.Combine(args[0],update.Filename);
            File.WriteAllBytes(file, new byte[data.Length]);
            Reject(delegate { test.Pending(); });
            Reject(delegate { test.Install(args[0]); });
            test.Check(delegate{});
            var upgraded = new UpdateStore(args[0],new Version(version),key);
            Assert(upgraded.Pending() == null && !File.Exists(file) && !File.Exists(test.ManifestPath));
            Console.WriteLine("PASS versions, signature, bad hash, resume, cache, install-time verification and cleanup");
        }
    }
}
