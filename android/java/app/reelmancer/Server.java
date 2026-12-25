package app.reelmancer;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.net.URLDecoder;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.nio.file.StandardOpenOption;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Kleiner Webserver nur für die eigene Oberfläche. Er lauscht allein auf 127.0.0.1 und antwortet nur,
 * wenn der geheime Schlüssel als Cookie mitkommt; andere Apps auf dem Gerät bekommen nichts.
 */
public final class Server {
    private static final Map<String, String> TYPES = new HashMap<>();
    private static final Map<String, String> STATIC = new HashMap<>();

    static {
        String[] media = {
            "mp4 video/mp4", "m4v video/mp4", "mov video/quicktime", "webm video/webm", "mkv video/x-matroska", "3gp video/3gpp",
            "mp3 audio/mpeg", "wav audio/wav", "m4a audio/mp4", "aac audio/aac", "ogg audio/ogg", "opus audio/ogg", "flac audio/flac",
            "png image/png", "jpg image/jpeg", "jpeg image/jpeg", "webp image/webp", "gif image/gif", "bmp image/bmp", "avif image/avif",
            "cube text/plain", "srt text/plain", "schnitt application/json", "json application/json"};
        for (String m : media) TYPES.put(m.split(" ")[0], m.split(" ")[1]);
        String[] web = {"html text/html;charset=utf-8", "js text/javascript;charset=utf-8", "mjs text/javascript;charset=utf-8", "css text/css;charset=utf-8", "json application/json", "svg image/svg+xml", "wasm application/wasm", "onnx application/octet-stream", "tflite application/octet-stream"};
        for (String m : web) STATIC.put(m.split(" ")[0], m.split(" ")[1]);
    }

    private static final List<String> NET = Arrays.asList("www.myinstants.com", "image.pollinations.ai");
    private static final int BLOCK = 1 << 16;

    private final Host host;
    private final ServerSocket socket;
    private final ExecutorService pool = Executors.newCachedThreadPool(r -> {
        Thread t = new Thread(r, "seite");
        t.setDaemon(true);
        return t;
    });
    public final String key;
    private final Map<String, Entry> tokens = new ConcurrentHashMap<>();
    private final Map<String, String> byPath = new ConcurrentHashMap<>();
    private final Map<String, OpenFile> outs = new ConcurrentHashMap<>();

    public Server(Host host, int port) throws IOException {
        this.host = host;
        socket = new ServerSocket(port, 64, InetAddress.getByAddress(new byte[] {127, 0, 0, 1}));
        byte[] secret = new byte[32];
        new SecureRandom().nextBytes(secret);
        StringBuilder s = new StringBuilder();
        for (byte b : secret) s.append(String.format(Locale.ROOT, "%02x", b));
        key = s.toString();
        Thread t = new Thread(this::listen, "server");
        t.setDaemon(true);
        t.start();
    }

    public int port() {
        return socket.getLocalPort();
    }

    public String origin() {
        return "http://127.0.0.1:" + port();
    }

    public void stop() {
        try {
            socket.close();
        } catch (IOException ignored) {
            // schon zu
        }
    }

    private void listen() {
        while (!socket.isClosed()) {
            try {
                Socket s = socket.accept();
                pool.execute(() -> serve(s));
            } catch (IOException e) {
                if (socket.isClosed()) return;
            }
        }
    }

    // ---------- HTTP ----------

    /** Fehler mit einem Text, den der Nutzer lesen darf. */
    static final class Problem extends Exception {
        final int status;

        Problem(int status, String text) {
            super(text);
            this.status = status;
        }
    }

    private static final class Request {
        String method;
        String path;
        final Map<String, String> query = new HashMap<>();
        final Map<String, String> headers = new HashMap<>();
        Body body;

        String q(String name) throws Problem {
            String v = query.get(name);
            if (v == null) throw new Problem(400, "Angabe fehlt: " + name);
            return v;
        }
    }

    /** Liest höchstens so viel, wie angekündigt war. */
    private static final class Body extends InputStream {
        private final InputStream in;
        long left;

        Body(InputStream in, long left) {
            this.in = in;
            this.left = left;
        }

        @Override
        public int read() throws IOException {
            if (left <= 0) return -1;
            int b = in.read();
            if (b < 0) throw new EOFException();
            left--;
            return b;
        }

        @Override
        public int read(byte[] b, int off, int len) throws IOException {
            if (left <= 0) return -1;
            int n = in.read(b, off, (int) Math.min(len, left));
            if (n < 0) throw new EOFException();
            left -= n;
            return n;
        }

        byte[] all(int max) throws IOException, Problem {
            if (left > max) throw new Problem(413, "Die Datei ist zu groß.");
            ByteArrayOutputStream out = new ByteArrayOutputStream((int) Math.max(32, left));
            copy(this, out);
            return out.toByteArray();
        }
    }

    private static void copy(InputStream in, OutputStream out) throws IOException {
        byte[] b = new byte[BLOCK];
        for (int n; (n = in.read(b)) >= 0; ) out.write(b, 0, n);
    }

    private static String line(InputStream in) throws IOException, Problem {
        ByteArrayOutputStream out = new ByteArrayOutputStream(128);
        for (int c; (c = in.read()) >= 0; ) {
            if (c == '\n') {
                String s = out.toString("ISO-8859-1");
                return s.endsWith("\r") ? s.substring(0, s.length() - 1) : s;
            }
            out.write(c);
            if (out.size() > 32768) throw new Problem(431, "Anfrage zu lang");
        }
        return null;
    }

    private void serve(Socket s) {
        try (Socket client = s) {
            client.setTcpNoDelay(true);
            client.setSoTimeout(120000);
            InputStream in = new BufferedInputStream(client.getInputStream(), BLOCK);
            OutputStream out = new BufferedOutputStream(client.getOutputStream(), BLOCK);
            for (;;) {
                Request r = new Request();
                String first = line(in);
                if (first == null || first.isEmpty()) return;
                String[] parts = first.split(" ");
                if (parts.length != 3) return;
                r.method = parts[0];
                for (String h; (h = line(in)) != null && !h.isEmpty(); ) {
                    int c = h.indexOf(':');
                    if (c > 0) r.headers.put(h.substring(0, c).trim().toLowerCase(Locale.ROOT), h.substring(c + 1).trim());
                }
                if (r.headers.containsKey("transfer-encoding")) return;
                String length = r.headers.get("content-length");
                r.body = new Body(in, length == null ? 0 : Long.parseLong(length));
                int q = parts[1].indexOf('?');
                r.path = decode(q < 0 ? parts[1] : parts[1].substring(0, q), true);
                if (q >= 0) for (String p : parts[1].substring(q + 1).split("&")) {
                    int e = p.indexOf('=');
                    r.query.put(decode(e < 0 ? p : p.substring(0, e), false), e < 0 ? "" : decode(p.substring(e + 1), false));
                }
                try {
                    if (!allowed(r)) throw new Problem(403, "Nicht erlaubt");
                    route(r, out);
                } catch (Problem e) {
                    send(out, e.status, "text/plain;charset=utf-8", e.getMessage().getBytes(StandardCharsets.UTF_8), null);
                }
                // Rest eines nicht gelesenen Inhalts überspringen, sonst liest die nächste Anfrage Müll
                if (r.body.left > 0) {
                    if (r.body.left > 64L << 20) return;
                    copy(r.body, new OutputStream() {
                        @Override
                        public void write(int b) {}

                        @Override
                        public void write(byte[] b, int off, int len) {}
                    });
                }
                out.flush();
                if ("close".equalsIgnoreCase(r.headers.get("connection"))) return;
            }
        } catch (IOException | Problem | RuntimeException e) {
            // Verbindung abgebrochen: der Player springt oft mitten im Lesen weiter
        }
    }

    private static String decode(String s, boolean path) throws IOException {
        return URLDecoder.decode(path ? s.replace("+", "%2B") : s, "UTF-8");
    }

    private boolean allowed(Request r) {
        if (!("127.0.0.1:" + port()).equals(r.headers.get("host"))) return false;
        String origin = r.headers.get("origin");
        if (origin != null && !origin.equals(origin())) return false;
        String cookies = r.headers.get("cookie");
        if (cookies == null) return false;
        for (String c : cookies.split(";")) {
            c = c.trim();
            if (c.startsWith("k=") && MessageDigest.isEqual(c.substring(2).getBytes(StandardCharsets.US_ASCII), key.getBytes(StandardCharsets.US_ASCII))) return true;
        }
        return false;
    }

    private static void head(OutputStream out, int status, String type, long length, Map<String, String> more) throws IOException {
        StringBuilder h = new StringBuilder("HTTP/1.1 ").append(status).append(" X\r\n");
        h.append("Content-Type: ").append(type).append("\r\nContent-Length: ").append(length).append("\r\n");
        h.append("Cross-Origin-Opener-Policy: same-origin\r\nCross-Origin-Embedder-Policy: require-corp\r\nCross-Origin-Resource-Policy: same-origin\r\nX-Content-Type-Options: nosniff\r\n");
        if (more == null || !more.containsKey("Cache-Control")) h.append("Cache-Control: no-store\r\n");
        if (more != null) for (Map.Entry<String, String> e : more.entrySet()) h.append(e.getKey()).append(": ").append(e.getValue()).append("\r\n");
        out.write(h.append("\r\n").toString().getBytes(StandardCharsets.ISO_8859_1));
    }

    private static void send(OutputStream out, int status, String type, byte[] data, Map<String, String> more) throws IOException {
        head(out, status, type, data.length, more);
        out.write(data);
        out.flush();
    }

    private static void json(OutputStream out, Object value) throws IOException {
        send(out, 200, "application/json", Json.write(value).getBytes(StandardCharsets.UTF_8), null);
    }

    private void route(Request r, OutputStream out) throws IOException, Problem {
        if (r.path.startsWith("/api/")) {
            if (!"POST".equals(r.method)) throw new Problem(405, "Nur POST");
            api(r, out);
            return;
        }
        if (!"GET".equals(r.method)) throw new Problem(405, "Nur GET");
        if (r.path.startsWith("/media/")) {
            media(r, out);
            return;
        }
        String type = STATIC.get(extension(r.path));
        boolean known = r.path.startsWith("/src/") || r.path.startsWith("/ki/") || r.path.startsWith("/node_modules/mediabunny/dist/");
        if (!known || type == null || r.path.contains("..") || r.path.contains("\\")) throw new Problem(403, "Nicht erlaubt");
        Host.Asset a = host.asset(r.path.substring(1));
        if (a == null) throw new Problem(404, "Nicht gefunden");
        try (InputStream in = a.stream) {
            head(out, 200, type, a.size, null);
            copy(in, out);
            out.flush();
        }
    }

    // ---------- Medien ----------

    private final class Entry {
        final String path;
        final Host.Media media;
        final String type;
        private FileChannel channel;

        Entry(String path, Host.Media media, String type) {
            this.path = path;
            this.media = media;
            this.type = type;
        }

        synchronized FileChannel channel() throws IOException {
            if (channel == null || !channel.isOpen()) channel = media.open();
            return channel;
        }

        synchronized void close() {
            try {
                if (channel != null) channel.close();
            } catch (IOException ignored) {
                // egal
            }
            channel = null;
        }
    }

    static String extension(String name) {
        int dot = name.lastIndexOf('.');
        return dot < 0 ? "" : name.substring(dot + 1).toLowerCase(Locale.ROOT);
    }

    static String typeOf(String name) {
        return TYPES.get(extension(name));
    }

    /** Pfad im App-Ordner; alles, was hinausführt, ist verboten. */
    private File inside(String path) throws IOException, Problem {
        File root = host.files().getCanonicalFile(), f = new File(root, path).getCanonicalFile();
        if (path.isEmpty() || path.indexOf('\0') >= 0 || !f.getPath().startsWith(root.getPath() + File.separator)) throw new Problem(403, "Dieser Pfad liegt außerhalb der App.");
        return f;
    }

    private Object register(String path) throws IOException, Problem {
        String token = byPath.get(path);
        Entry e = token == null ? null : tokens.get(token);
        if (e == null) {
            Host.Media m;
            if (path.contains("://")) m = host.media(path);
            else {
                File f = inside(path);
                m = !f.isFile() ? null : new Host.Media() {
                    @Override
                    public String name() {
                        return f.getName();
                    }

                    @Override
                    public String type() {
                        return null;
                    }

                    @Override
                    public FileChannel open() throws IOException {
                        return FileChannel.open(f.toPath(), StandardOpenOption.READ);
                    }
                };
            }
            if (m == null) return null;
            String type = typeOf(m.name());
            if (type == null) type = m.type();
            if (type == null || !(type.startsWith("video/") || type.startsWith("audio/") || type.startsWith("image/") || TYPES.containsValue(type))) return null;
            e = new Entry(path, m, type);
            token = UUID.randomUUID().toString();
        } else e.close(); // frisch öffnen, die Datei kann inzwischen weg oder gewachsen sein
        long size;
        try {
            size = e.channel().size();
        } catch (IOException | SecurityException | IllegalArgumentException x) {
            return null;
        }
        tokens.put(token, e);
        byPath.put(path, token);
        trim(e);
        Map<String, Object> info = new LinkedHashMap<>();
        info.put("url", origin() + "/media/" + token);
        info.put("path", path);
        info.put("name", e.media.name());
        info.put("type", e.type);
        info.put("size", size);
        return info;
    }

    /** Hält nicht beliebig viele Dateien offen; bei Bedarf öffnet channel() sie wieder. */
    private void trim(Entry keep) {
        int open = 0;
        for (Entry e : tokens.values()) if (e.channel != null && e != keep && ++open > 60) e.close();
    }

    private void media(Request r, OutputStream out) throws IOException, Problem {
        Entry e = tokens.get(r.path.substring(7));
        if (e == null) throw new Problem(404, "Nicht gefunden");
        long size;
        try {
            size = e.channel().size();
        } catch (IOException | SecurityException x) {
            throw new Problem(404, "Die Datei ist nicht mehr da.");
        }
        long start = 0, end = size - 1;
        int status = 200;
        Map<String, String> more = new LinkedHashMap<>();
        more.put("Accept-Ranges", "bytes");
        String range = r.headers.get("range");
        if (range != null && range.matches("bytes=\\d*-\\d*") && range.length() > 7) {
            String[] p = range.substring(6).split("-", 2);
            if (!p[0].isEmpty()) {
                start = Long.parseLong(p[0]);
                if (!p[1].isEmpty()) end = Math.min(end, Long.parseLong(p[1]));
            } else start = Math.max(0, size - Long.parseLong(p[1]));
            if (start > end) {
                more.put("Content-Range", "bytes */" + size);
                send(out, 416, "text/plain", new byte[0], more);
                return;
            }
            status = 206;
            more.put("Content-Range", "bytes " + start + "-" + end + "/" + size);
        }
        head(out, status, e.type, size == 0 ? 0 : end - start + 1, more);
        byte[] raw = new byte[BLOCK];
        for (long at = start; at <= end; ) {
            ByteBuffer b = ByteBuffer.wrap(raw, 0, (int) Math.min(raw.length, end - at + 1));
            int n;
            try {
                n = e.channel().read(b, at);
            } catch (java.nio.channels.ClosedChannelException x) {
                continue; // von trim() geschlossen, channel() öffnet neu
            }
            if (n <= 0) throw new EOFException();
            out.write(raw, 0, n);
            at += n;
        }
        out.flush();
    }

    // ---------- Dienste für host.js ----------

    private static final class OpenFile {
        final FileChannel channel;
        final Host.Out out;
        final File part;
        final File target;

        OpenFile(FileChannel channel, Host.Out out, File part, File target) {
            this.channel = channel;
            this.out = out;
            this.part = part;
            this.target = target;
        }
    }

    private static void parent(File f) throws IOException {
        File p = f.getParentFile();
        if (!p.isDirectory() && !p.mkdirs() && !p.isDirectory()) throw new IOException("Ordner lässt sich nicht anlegen");
    }

    private static void rename(File from, File to) throws IOException {
        java.nio.file.Files.move(from.toPath(), to.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING);
    }

    private static Map<String, Object> map(Object... kv) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) m.put((String) kv[i], kv[i + 1]);
        return m;
    }

    private void api(Request r, OutputStream out) throws IOException, Problem {
        try {
            Object answer = call(r, out);
            if (answer != out) json(out, answer);
        } catch (Problem e) {
            throw e;
        } catch (java.net.SocketException e) {
            throw e;
        } catch (Exception e) {
            String text = e.getMessage();
            if (text != null && text.contains("ENOSPC")) text = "Der Speicher des Handys ist voll.";
            throw new Problem(500, text == null ? e.getClass().getSimpleName() : text);
        }
    }

    /** Liefert den Wert für die JSON-Antwort oder out, wenn schon geantwortet wurde. */
    private Object call(Request r, OutputStream out) throws Exception {
        switch (r.path.substring(5)) {
            case "info":
                return host.info();
            case "fs/read": {
                File f = inside(r.q("path"));
                if (!f.isFile()) throw new Problem(404, "Die Datei liegt nicht mehr an ihrem Ort.");
                try (InputStream in = new FileInputStream(f)) {
                    head(out, 200, "application/octet-stream", f.length(), null);
                    copy(in, out);
                    out.flush();
                }
                return out;
            }
            case "fs/write": {
                File f = inside(r.q("path")), tmp = new File(f.getPath() + "." + UUID.randomUUID() + ".tmp");
                parent(f);
                try {
                    try (FileOutputStream o = new FileOutputStream(tmp)) {
                        copy(r.body, o);
                        o.getFD().sync();
                    }
                    rename(tmp, f);
                } finally {
                    if (tmp.exists() && !tmp.delete()) tmp.deleteOnExit();
                }
                return true;
            }
            case "fs/create": {
                File f = inside(r.q("path"));
                parent(f);
                return f.createNewFile();
            }
            case "fs/list": {
                List<Object> list = new ArrayList<>();
                File[] files = inside(r.q("path")).listFiles();
                if (files != null) for (File f : files) if (f.isFile()) list.add(map("name", f.getName(), "size", f.length(), "date", f.lastModified()));
                return list;
            }
            case "fs/stat": {
                File f = inside(r.q("path"));
                return f.isFile() ? map("size", f.length(), "date", f.lastModified()) : null;
            }
            case "fs/copy": {
                File from = inside(r.q("from")), to = inside(r.q("to"));
                parent(to);
                java.nio.file.Files.copy(from.toPath(), to.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING);
                return true;
            }
            case "fs/delete": {
                File f = inside(r.q("path"));
                if (f.isDirectory()) throw new Problem(400, "Ordner werden nicht gelöscht.");
                return !f.exists() || f.delete();
            }
            case "media":
                return register(r.q("path"));
            case "pick": {
                List<Object> list = new ArrayList<>();
                for (String uri : host.pick(r.q("kind"))) {
                    Object info = register(uri);
                    if (info != null) list.add(info);
                }
                return list;
            }
            case "out/open": {
                String id = UUID.randomUUID().toString();
                if (r.query.containsKey("path")) {
                    File f = inside(r.q("path")), part = new File(f.getPath() + ".part");
                    parent(f);
                    outs.put(id, new OpenFile(FileChannel.open(part.toPath(), StandardOpenOption.CREATE, StandardOpenOption.TRUNCATE_EXISTING, StandardOpenOption.WRITE), null, part, f));
                    host.awake(true);
                    return map("id", id, "file", r.q("path"));
                }
                Host.Out o = host.publish(r.q("name"), r.q("ext"), r.q("type"));
                outs.put(id, new OpenFile(o.channel(), o, null, null));
                host.awake(true);
                return map("id", id, "file", o.label());
            }
            case "out/write": {
                OpenFile f = outs.get(r.q("id"));
                if (f == null) throw new Problem(404, "Export ist nicht offen");
                long at = Long.parseLong(r.q("pos"));
                byte[] b = new byte[BLOCK];
                for (int n; (n = r.body.read(b)) >= 0; ) {
                    ByteBuffer data = ByteBuffer.wrap(b, 0, n);
                    while (data.hasRemaining()) at += f.channel.write(data, at);
                }
                return true;
            }
            case "out/close": {
                OpenFile f = outs.remove(r.q("id"));
                if (f == null) return null;
                boolean ok = "true".equals(r.q("ok"));
                if (outs.isEmpty()) host.awake(false);
                if (f.out != null) return f.out.finish(ok);
                f.channel.close();
                if (ok) rename(f.part, f.target);
                else if (!f.part.delete()) f.part.deleteOnExit();
                return null;
            }
            case "voices":
                return host.voices();
            case "speak": {
                File f = inside(r.q("path"));
                parent(f);
                host.speak(new String(r.body.all(1 << 20), StandardCharsets.UTF_8), r.q("voice"), Float.parseFloat(r.q("rate")), f);
                return true;
            }
            case "net":
                return net(r.q("url"), out);
            case "gemini":
                host.openPage("https://gemini.google.com/app");
                return true;
            case "share":
                host.share(r.q("uri"), r.q("type"));
                return true;
            case "look":
                if (!r.q("color").matches("#[0-9a-fA-F]{6}")) throw new Problem(400, "Farbe");
                host.look(r.q("color"), "true".equals(r.q("dark")));
                return true;
            case "quit":
                host.quit();
                return true;
            default:
                throw new Problem(404, "Unbekannt");
        }
    }

    /** Holt eine Seite für die zwei Dienste, die ein Browser nicht direkt abfragen darf. */
    private Object net(String address, OutputStream out) throws Exception {
        URL url = new URL(address);
        for (int hop = 0; hop < 4; hop++) {
            if (!"https".equals(url.getProtocol()) || !NET.contains(url.getHost()) || (url.getPort() != -1 && url.getPort() != 443)) throw new Problem(403, "Diese Adresse ist nicht vorgesehen.");
            HttpURLConnection c = (HttpURLConnection) url.openConnection();
            try {
                c.setConnectTimeout(20000);
                c.setReadTimeout(120000);
                c.setInstanceFollowRedirects(false);
                c.setRequestProperty("User-Agent", "Mozilla/5.0 Reelmancer");
                int status;
                try {
                    status = c.getResponseCode();
                } catch (IOException e) {
                    throw new Problem(502, "Keine Verbindung");
                }
                if (status >= 300 && status < 400 && c.getHeaderField("Location") != null) {
                    url = new URL(url, c.getHeaderField("Location"));
                    continue;
                }
                InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream();
                ByteArrayOutputStream data = new ByteArrayOutputStream();
                if (in != null) try (InputStream i = in) {
                    byte[] b = new byte[BLOCK];
                    for (int n; (n = i.read(b)) >= 0; ) {
                        data.write(b, 0, n);
                        if (data.size() > 30_000_000) throw new Problem(413, "Die Datei ist zu groß.");
                    }
                }
                // Der Zustand des Dienstes kommt als Kopfzeile, damit eigene Fehler unterscheidbar bleiben
                Map<String, String> more = new LinkedHashMap<>();
                more.put("X-Status", String.valueOf(status));
                if (c.getHeaderField("Retry-After") != null) more.put("X-Retry-After", clean(c.getHeaderField("Retry-After")));
                String type = c.getContentType();
                send(out, 200, type == null ? "application/octet-stream" : clean(type), data.toByteArray(), more);
                return out;
            } finally {
                c.disconnect();
            }
        }
        throw new Problem(502, "Zu viele Weiterleitungen");
    }

    private static String clean(String header) {
        return header.replaceAll("[^\\x20-\\x7e]", "");
    }
}
