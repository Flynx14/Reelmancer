package app.reelmancer;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.channels.FileChannel;
import java.util.List;
import java.util.Map;

/** Was das Gerät beisteuert. Auf dem Handy macht das AndroidHost, zum Testen am PC DesktopHost. */
public interface Host {
    /** Ordner der App für Projekte, Aufnahmen und Zwischenspeicher. */
    File files();

    /** Eine mitgelieferte Datei der Oberfläche oder null. */
    Asset asset(String path) throws IOException;

    /** Eine Datei außerhalb des App-Ordners, etwa aus der Galerie, oder null. */
    Media media(String uri) throws IOException;

    /** Lässt den Nutzer Dateien wählen und wartet darauf. Liefert Adressen für media(). */
    List<String> pick(String kind) throws Exception;

    /** Legt eine Datei an, die der Nutzer in Galerie oder Musik findet. */
    Out publish(String name, String extension, String type) throws IOException;

    List<Map<String, Object>> voices() throws Exception;

    void speak(String text, String voice, float rate, File target) throws Exception;

    void openPage(String url) throws Exception;

    void share(String uri, String type) throws Exception;

    void look(String color, boolean dark);

    void awake(boolean on);

    void quit();

    Map<String, Object> info();

    final class Asset {
        public final InputStream stream;
        public final long size;

        public Asset(InputStream stream, long size) {
            this.stream = stream;
            this.size = size;
        }
    }

    interface Media {
        String name();

        /** MIME-Typ oder null, wenn er sich nur aus dem Namen ergibt. */
        String type();

        FileChannel open() throws IOException;
    }

    interface Out {
        /** Anzeige für den Nutzer, etwa Movies/Reelmancer/Film.mp4 */
        String label();

        FileChannel channel();

        /** Schließt ab. Bei ok = false bleibt nichts zurück. Liefert die Adresse zum Teilen oder null. */
        String finish(boolean ok) throws IOException;
    }
}
