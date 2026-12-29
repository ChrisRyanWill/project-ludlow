// Packs an Android app folder into a signed APK with no Android SDK:
//   1. ARSCLib (Maven Central) turns AndroidManifest.xml + res/ into binary XML + resources.arsc.
//   2. The zip is rewritten with stored files 4-byte aligned (what zipalign does).
//   3. The APK is signed with APK Signature Scheme v2 (what apksigner does for minSdk 24+).
// Usage: java -cp ARSCLib.jar:. ApkPack <decoded-dir> <keystore.p12> <storepass> <alias> <out.apk>
import com.reandroid.apk.ApkModule;
import com.reandroid.apk.ApkModuleXmlEncoder;
import java.io.*;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.file.Files;
import java.security.*;
import java.security.cert.X509Certificate;
import java.util.*;
import java.util.zip.*;

public class ApkPack {
  public static void main(String[] a) throws Exception {
    File dir = new File(a[0]);
    File unsigned = File.createTempFile("hp-unsigned", ".apk");
    ApkModuleXmlEncoder enc = new ApkModuleXmlEncoder();
    enc.scanDirectory(dir);
    ApkModule module = enc.getApkModule();
    module.writeApk(unsigned);
    byte[] aligned = align(Files.readAllBytes(unsigned.toPath()));
    unsigned.delete();
    KeyStore ks = KeyStore.getInstance("PKCS12");
    try (FileInputStream in = new FileInputStream(a[1])) { ks.load(in, a[2].toCharArray()); }
    PrivateKey key = (PrivateKey) ks.getKey(a[3], a[2].toCharArray());
    X509Certificate cert = (X509Certificate) ks.getCertificate(a[3]);
    byte[] signed = signV2(aligned, key, cert);
    Files.write(new File(a[4]).toPath(), signed);
    System.out.println("wrote " + a[4] + " (" + signed.length + " bytes)");
  }

  static final Set<String> STORE_EXT = new HashSet<>(Arrays.asList(
      ".arsc", ".png", ".jpg", ".webp", ".mp3", ".ogg", ".wav", ".so"));

  static boolean stored(String name) {
    int dot = name.lastIndexOf('.');
    return dot >= 0 && STORE_EXT.contains(name.substring(dot).toLowerCase());
  }

  /** Rewrites the zip: stored entries aligned to 4 bytes (4096 for .so), others deflated. */
  static byte[] align(byte[] zip) throws IOException {
    List<String> names = new ArrayList<>();
    Map<String, byte[]> data = new LinkedHashMap<>();
    try (ZipInputStream zin = new ZipInputStream(new ByteArrayInputStream(zip))) {
      ZipEntry e;
      while ((e = zin.getNextEntry()) != null) {
        if (e.isDirectory() || e.getName().startsWith("META-INF/")) continue;
        data.put(e.getName(), zin.readAllBytes());
      }
    }
    names.addAll(data.keySet());
    // AndroidManifest.xml first, then resources.arsc, then the rest in original order.
    names.sort(Comparator.comparingInt(n -> n.equals("AndroidManifest.xml") ? 0 : n.equals("resources.arsc") ? 1 : 2));
    ByteArrayOutputStream bout = new ByteArrayOutputStream();
    CountingOut cout = new CountingOut(bout);
    ZipOutputStream zout = new ZipOutputStream(cout);
    zout.setLevel(9);
    long dosTime = 315532800000L + 86400000L; // fixed timestamp (1980-01-02) for reproducible builds
    for (String n : names) {
      byte[] b = data.get(n);
      ZipEntry ze = new ZipEntry(n);
      ze.setTime(dosTime);
      if (stored(n)) {
        CRC32 crc = new CRC32(); crc.update(b);
        ze.setMethod(ZipEntry.STORED); ze.setSize(b.length); ze.setCompressedSize(b.length); ze.setCrc(crc.getValue());
        int nameLen = n.getBytes("UTF-8").length;
        int alignTo = n.endsWith(".so") ? 4096 : 4;
        long base = cout.count + 30 + nameLen + 6;
        int pad = (int) ((alignTo - (base % alignTo)) % alignTo);
        byte[] extra = new byte[6 + pad];
        extra[0] = (byte) 0x35; extra[1] = (byte) 0xd9; // zipalign's alignment extra field id 0xd935
        extra[2] = (byte) ((2 + pad) & 0xff); extra[3] = (byte) (((2 + pad) >> 8) & 0xff);
        extra[4] = (byte) (alignTo & 0xff); extra[5] = (byte) ((alignTo >> 8) & 0xff);
        ze.setExtra(extra);
      } else {
        ze.setMethod(ZipEntry.DEFLATED);
      }
      zout.putNextEntry(ze);
      zout.write(b);
      zout.closeEntry();
    }
    zout.finish();
    return bout.toByteArray();
  }

  static class CountingOut extends FilterOutputStream {
    long count;
    CountingOut(OutputStream o) { super(o); }
    @Override public void write(int b) throws IOException { out.write(b); count++; }
    @Override public void write(byte[] b, int off, int len) throws IOException { out.write(b, off, len); count += len; }
  }

  // ---------- APK Signature Scheme v2 ----------
  static final int SIG_RSA_PKCS1_SHA256 = 0x0103;
  static final int SIG_ECDSA_SHA256 = 0x0201;
  static final int V2_BLOCK_ID = 0x7109871a;

  static byte[] signV2(byte[] apk, PrivateKey key, X509Certificate cert) throws Exception {
    int eocd = apk.length - 22;
    if (u32(apk, eocd) != 0x06054b50L) throw new IOException("zip comment not supported");
    int cdSize = (int) u32(apk, eocd + 12);
    int cdOff = (int) u32(apk, eocd + 16);
    byte[] s1 = Arrays.copyOfRange(apk, 0, cdOff);
    byte[] s3 = Arrays.copyOfRange(apk, cdOff, cdOff + cdSize);
    byte[] s4 = Arrays.copyOfRange(apk, eocd, apk.length);
    byte[] digest = contentDigest(new byte[][] {s1, s3, s4});
    boolean ec = key.getAlgorithm().equals("EC");
    int alg = ec ? SIG_ECDSA_SHA256 : SIG_RSA_PKCS1_SHA256;

    ByteArrayOutputStream digests = new ByteArrayOutputStream();
    digests.write(lp(concat(le32(alg), lp(digest))));
    ByteArrayOutputStream certs = new ByteArrayOutputStream();
    certs.write(lp(cert.getEncoded()));
    byte[] signedData = concat(lp(digests.toByteArray()), lp(certs.toByteArray()), lp(new byte[0]));

    Signature sig = Signature.getInstance(ec ? "SHA256withECDSA" : "SHA256withRSA");
    sig.initSign(key);
    sig.update(signedData);
    byte[] signature = sig.sign();
    byte[] sigs = lp(concat(le32(alg), lp(signature)));
    byte[] signer = concat(lp(signedData), lp(sigs), lp(cert.getPublicKey().getEncoded()));
    byte[] v2value = lp(lp(signer));

    // APK Signing Block: size, (len, id, value) pairs, size, magic.
    byte[] pair = concat(le64(4 + v2value.length), le32(V2_BLOCK_ID), v2value);
    long blockSize = pair.length + 8 + 16;
    byte[] block = concat(le64(blockSize), pair, le64(blockSize), "APK Sig Block 42".getBytes("US-ASCII"));

    byte[] newEocd = s4.clone();
    long newCdOff = cdOff + block.length;
    ByteBuffer.wrap(newEocd).order(ByteOrder.LITTLE_ENDIAN).putInt(16, (int) newCdOff);
    return concat(s1, block, s3, newEocd);
  }

  static byte[] contentDigest(byte[][] sections) throws Exception {
    final int CHUNK = 1 << 20;
    ByteArrayOutputStream chunkDigests = new ByteArrayOutputStream();
    int count = 0;
    for (byte[] s : sections) {
      for (int off = 0; off < s.length; off += CHUNK) {
        int len = Math.min(CHUNK, s.length - off);
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        md.update((byte) 0xa5); md.update(le32(len)); md.update(s, off, len);
        chunkDigests.write(md.digest());
        count++;
      }
    }
    MessageDigest top = MessageDigest.getInstance("SHA-256");
    top.update((byte) 0x5a); top.update(le32(count)); top.update(chunkDigests.toByteArray());
    return top.digest();
  }

  static long u32(byte[] b, int o) { return ByteBuffer.wrap(b, o, 4).order(ByteOrder.LITTLE_ENDIAN).getInt() & 0xffffffffL; }
  static byte[] le32(int v) { return ByteBuffer.allocate(4).order(ByteOrder.LITTLE_ENDIAN).putInt(v).array(); }
  static byte[] le64(long v) { return ByteBuffer.allocate(8).order(ByteOrder.LITTLE_ENDIAN).putLong(v).array(); }
  static byte[] lp(byte[] b) { return concat(le32(b.length), b); }
  static byte[] concat(byte[]... parts) {
    int n = 0; for (byte[] p : parts) n += p.length;
    byte[] r = new byte[n]; int o = 0;
    for (byte[] p : parts) { System.arraycopy(p, 0, r, o, p.length); o += p.length; }
    return r;
  }
}
