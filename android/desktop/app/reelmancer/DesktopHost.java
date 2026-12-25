package app.reelmancer;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.nio.channels.FileChannel;
import java.nio.file.Files;
import java.nio.file.StandardOpenOption;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Map;

/**
 * Nur zum Testen am PC: derselbe Server wie auf dem Handy, aber mit gewöhnlichen Ordnern statt Android.
 * Aufruf: java app.reelmancer.DesktopHost &lt;Oberfläche&gt; &lt;Datenordner&gt; [Auswahlordner]
 */
public final class DesktopHost implements Host {
    private final File web, home, files, open, choice;

    private DesktopHost(File web, File home, File choice) {
        this.web = web;
        this.home = home;
        this.files = new File(home, "app");
        this.open = new File(home, "oeffentlich");
        this.choice = choice;
    }

    public static void main(String[] a) throws Exception {
        DesktopHost host = new DesktopHost(new File(a[0]), new File(a[1]), new File(a.length > 2 ? a[2] : a[1]));
        if (!host.files.isDirectory() && !host.files.mkdirs()) throw new IOException("Datenordner");
        Server s = new Server(host, 0);
        System.out.println("BEREIT " + s.port() + " " + s.key);
        while (System.in.read() >= 0) {
            // läuft, bis der Test die Eingabe schließt
        }
    }

    @Override
    public File files() {
        return files;
    }

    @Override
    public Asset asset(String path) throws IOException {
        File f = new File(web, path);
        return f.isFile() ? new Asset(new FileInputStream(f), f.length()) : null;
    }

    @Override
    public Media media(String uri) {
        if (!uri.startsWith("content://test/")) return null;
        File f = new File(choice, uri.substring(15));
        if (!f.isFile()) return null;
        return new Media() {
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

    /** Statt eines Dialogs: alle passenden Dateien aus dem Auswahlordner. */
    @Override
    public List<String> pick(String kind) {
        List<String> ends = kind.equals("media") ? Arrays.asList("mp4", "wav", "png", "webm") : kind.equals("lut") ? Collections.singletonList("cube") : kind.equals("srt") ? Collections.singletonList("srt") : Arrays.asList("schnitt", "json");
        List<String> list = new ArrayList<>();
        File[] all = choice.listFiles();
        if (all != null) for (File f : all) if (ends.contains(Server.extension(f.getName()))) list.add("content://test/" + f.getName());
        return list;
    }

    @Override
    public Out publish(String name, String extension, String type) throws IOException {
        if (!open.isDirectory() && !open.mkdirs()) throw new IOException("Ordner");
        File f = new File(open, name + "." + extension);
        FileChannel c = FileChannel.open(f.toPath(), StandardOpenOption.CREATE, StandardOpenOption.TRUNCATE_EXISTING, StandardOpenOption.WRITE);
        return new Out() {
            @Override
            public String label() {
                return "Movies/Reelmancer/" + f.getName();
            }

            @Override
            public FileChannel channel() {
                return c;
            }

            @Override
            public String finish(boolean ok) throws IOException {
                c.close();
                if (!ok) Files.deleteIfExists(f.toPath());
                return ok ? "content://test-out/" + f.getName() : null;
            }
        };
    }

    @Override
    public List<Map<String, Object>> voices() {
        return Collections.emptyList();
    }

    @Override
    public void speak(String text, String voice, float rate, File target) throws Exception {
        throw new Exception("Am PC gibt es keine Android-Stimme.");
    }

    @Override
    public void openPage(String url) {}

    @Override
    public void share(String uri, String type) {
        System.out.println("TEILEN " + uri + " " + type);
    }

    @Override
    public void look(String color, boolean dark) {}

    @Override
    public void awake(boolean on) {}

    @Override
    public void quit() {
        System.out.println("ENDE");
    }

    @Override
    public Map<String, Object> info() {
        return Collections.singletonMap("name", "PC");
    }
}
