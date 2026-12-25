package app.reelmancer;

import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.UriPermission;
import android.content.res.AssetFileDescriptor;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.ImageDecoder;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.webkit.MimeTypeMap;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

/** Verbindet den Server mit Android: Dateiauswahl, Galerie, Stimme und Teilen. */
final class AndroidHost implements Host {
    static final int PICK = 71;
    private final MainActivity app;
    private final ContentResolver content;
    private volatile CompletableFuture<List<String>> picking;
    private TextToSpeech tts;
    private CompletableFuture<Boolean> ttsReady;

    AndroidHost(MainActivity app) {
        this.app = app;
        this.content = app.getContentResolver();
    }

    @Override
    public File files() {
        return app.getFilesDir();
    }

    @Override
    public Asset asset(String path) throws IOException {
        try { // die großen Sprachmodelle liegen unverpackt in der APK und müssen nicht in den Speicher
            AssetFileDescriptor fd = app.getAssets().openFd(path);
            return new Asset(fd.createInputStream(), fd.getLength());
        } catch (FileNotFoundException packed) {
            // gepackt oder nicht vorhanden, das klärt open()
        }
        try (InputStream in = app.getAssets().open(path)) {
            ByteArrayOutputStream all = new ByteArrayOutputStream(Math.max(1024, in.available()));
            byte[] part = new byte[65536];
            for (int n; (n = in.read(part)) > 0; ) all.write(part, 0, n);
            return new Asset(new ByteArrayInputStream(all.toByteArray()), all.size());
        } catch (FileNotFoundException e) {
            return null;
        }
    }

    // ---------- Dateien des Nutzers ----------

    @Override
    public Media media(String address) throws IOException {
        if (!address.startsWith("content://")) return null;
        Uri uri = Uri.parse(address);
        String type, found = null;
        try {
            type = content.getType(uri);
            try (Cursor c = content.query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                if (c != null && c.moveToFirst()) found = c.getString(0);
            }
            // Ohne Zugriff oder nach dem Löschen gibt es die Datei für die App nicht mehr
            ParcelFileDescriptor probe = content.openFileDescriptor(uri, "r");
            if (probe == null) return null;
            probe.close();
        } catch (SecurityException | FileNotFoundException | IllegalArgumentException | UnsupportedOperationException e) {
            return null;
        }
        boolean heic = "image/heic".equals(type) || "image/heif".equals(type);
        String name = found == null ? "Datei" : found;
        String end = heic ? "jpg" : type == null ? null : MimeTypeMap.getSingleton().getExtensionFromMimeType(type);
        if (heic || (name.lastIndexOf('.') < 1 && end != null)) name = name.replaceFirst("(?i)\\.hei[cf]$", "") + "." + end;
        String shown = name, kind = heic ? "image/jpeg" : type;
        return new Media() {
            @Override
            public String name() {
                return shown;
            }

            @Override
            public String type() {
                return kind;
            }

            @Override
            public FileChannel open() throws IOException {
                if (heic) return new FileInputStream(copy(uri, true)).getChannel();
                try {
                    ParcelFileDescriptor fd = content.openFileDescriptor(uri, "r");
                    if (fd == null) throw new FileNotFoundException(shown);
                    FileChannel c = new ParcelFileDescriptor.AutoCloseInputStream(fd).getChannel();
                    // Manche Anbieter liefern nur einen Datenstrom ohne Sprünge; der wird einmal kopiert
                    if (fd.getStatSize() > 0) return c;
                    c.close();
                    return new FileInputStream(copy(uri, false)).getChannel();
                } catch (SecurityException e) {
                    throw new FileNotFoundException(shown);
                }
            }
        };
    }

    /** Kopie im Zwischenspeicher, je Adresse genau eine. */
    private synchronized File copy(Uri uri, boolean jpeg) throws IOException {
        StringBuilder id = new StringBuilder();
        try {
            for (byte b : MessageDigest.getInstance("SHA-256").digest(uri.toString().getBytes(StandardCharsets.UTF_8))) id.append(String.format("%02x", b));
        } catch (java.security.NoSuchAlgorithmException e) {
            throw new IOException(e);
        }
        File dir = new File(app.getCacheDir(), "import"), f = new File(dir, id.toString()), part = new File(dir, id + ".part");
        if (f.isFile()) return f;
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("Zwischenspeicher");
        try (OutputStream out = new FileOutputStream(part)) {
            if (jpeg) {
                Bitmap b = ImageDecoder.decodeBitmap(ImageDecoder.createSource(content, uri), (d, i, s) -> d.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE));
                b.compress(Bitmap.CompressFormat.JPEG, 94, out);
                b.recycle();
            } else {
                try (InputStream in = content.openInputStream(uri)) {
                    if (in == null) throw new FileNotFoundException();
                    byte[] block = new byte[1 << 16];
                    for (int n; (n = in.read(block)) > 0; ) out.write(block, 0, n);
                }
            }
        }
        if (!part.renameTo(f)) throw new IOException("Zwischenspeicher");
        return f;
    }

    @Override
    public List<String> pick(String kind) throws Exception {
        CompletableFuture<List<String>> answer = new CompletableFuture<>();
        CompletableFuture<List<String>> old = picking;
        if (old != null) old.complete(Collections.emptyList());
        picking = answer;
        boolean media = kind.equals("media");
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        if (media) i.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"video/*", "image/*", "audio/*", "application/ogg"}).putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        app.runOnUiThread(() -> {
            try {
                app.startActivityForResult(i, PICK);
            } catch (RuntimeException e) {
                answer.completeExceptionally(new Exception("Auf diesem Gerät fehlt die Dateiauswahl."));
            }
        });
        try {
            return answer.get();
        } catch (java.util.concurrent.ExecutionException e) {
            throw new Exception(e.getCause().getMessage());
        }
    }

    void picked(Intent data) {
        CompletableFuture<List<String>> answer = picking;
        picking = null;
        if (answer == null) return;
        List<String> list = new ArrayList<>();
        if (data != null) {
            ClipData many = data.getClipData();
            if (many != null) for (int i = 0; i < many.getItemCount(); i++) keep(many.getItemAt(i).getUri(), list);
            else keep(data.getData(), list);
        }
        answer.complete(list);
    }

    /** Merkt den Zugriff über Neustarts hinweg. Android erlaubt nur eine begrenzte Zahl, die ältesten weichen. */
    private void keep(Uri uri, List<String> list) {
        if (uri == null) return;
        list.add(uri.toString());
        try {
            List<UriPermission> held = new ArrayList<>(content.getPersistedUriPermissions());
            int most = android.os.Build.VERSION.SDK_INT >= 30 ? 500 : 120;
            if (held.size() >= most) {
                held.sort((a, b) -> Long.compare(a.getPersistedTime(), b.getPersistedTime()));
                content.releasePersistableUriPermission(held.get(0).getUri(), Intent.FLAG_GRANT_READ_URI_PERMISSION);
            }
            content.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } catch (SecurityException e) {
            // Dieser Anbieter erlaubt den Zugriff nur bis zum Schließen der App
        }
    }

    // ---------- Ausgabe in Galerie und Musik ----------

    @Override
    public Out publish(String name, String extension, String type) throws IOException {
        Uri where;
        String folder;
        if (type.startsWith("video/")) {
            where = MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
            folder = Environment.DIRECTORY_MOVIES;
        } else if (type.startsWith("image/")) {
            where = MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
            folder = Environment.DIRECTORY_PICTURES;
        } else if (type.startsWith("audio/")) {
            where = MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
            folder = Environment.DIRECTORY_MUSIC;
        } else {
            where = MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
            folder = Environment.DIRECTORY_DOWNLOADS;
        }
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, name + "." + extension);
        v.put(MediaStore.MediaColumns.MIME_TYPE, type);
        v.put(MediaStore.MediaColumns.RELATIVE_PATH, folder + "/Reelmancer");
        v.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri uri = content.insert(where, v);
        if (uri == null) throw new IOException("Android hat die Datei nicht angelegt.");
        String shown = name + "." + extension;
        try (Cursor c = content.query(uri, new String[]{MediaStore.MediaColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst() && c.getString(0) != null) shown = c.getString(0);
        }
        ParcelFileDescriptor fd = content.openFileDescriptor(uri, "rw");
        if (fd == null) {
            content.delete(uri, null, null);
            throw new IOException("Android hat die Datei nicht geöffnet.");
        }
        FileChannel channel = new ParcelFileDescriptor.AutoCloseOutputStream(fd).getChannel();
        String label = folder + "/Reelmancer/" + shown;
        return new Out() {
            @Override
            public String label() {
                return label;
            }

            @Override
            public FileChannel channel() {
                return channel;
            }

            @Override
            public String finish(boolean ok) throws IOException {
                try {
                    channel.close();
                } catch (IOException e) {
                    content.delete(uri, null, null);
                    throw e;
                }
                if (!ok) {
                    content.delete(uri, null, null);
                    return null;
                }
                ContentValues done = new ContentValues();
                done.put(MediaStore.MediaColumns.IS_PENDING, 0);
                content.update(uri, done, null, null);
                return uri.toString();
            }
        };
    }

    // ---------- Stimme ----------

    private synchronized TextToSpeech speech() throws Exception {
        if (tts == null) {
            CompletableFuture<Boolean> ready = new CompletableFuture<>();
            ttsReady = ready;
            tts = new TextToSpeech(app.getApplicationContext(), s -> ready.complete(s == TextToSpeech.SUCCESS));
        }
        boolean good;
        try {
            good = ttsReady.get(15, TimeUnit.SECONDS);
        } catch (TimeoutException e) {
            good = false;
        }
        if (good) return tts;
        tts.shutdown();
        tts = null;
        throw new Exception("Auf diesem Handy ist keine Sprachausgabe eingerichtet.");
    }

    @Override
    public List<Map<String, Object>> voices() throws Exception {
        List<Voice> all = new ArrayList<>();
        java.util.Set<Voice> given = speech().getVoices();
        String own = Locale.getDefault().getLanguage();
        if (given != null) for (Voice v : given) if (!v.isNetworkConnectionRequired() && !v.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) all.add(v);
        all.sort((a, b) -> {
            int first = Boolean.compare(b.getLocale().getLanguage().equals(own), a.getLocale().getLanguage().equals(own));
            int lang = first != 0 ? first : a.getLocale().getDisplayName().compareTo(b.getLocale().getDisplayName());
            return lang != 0 ? lang : a.getName().compareTo(b.getName());
        });
        List<Map<String, Object>> list = new ArrayList<>();
        Map<String, Integer> count = new HashMap<>();
        for (Voice v : all) {
            String lang = v.getLocale().getDisplayName();
            int n = count.merge(lang, 1, Integer::sum);
            Map<String, Object> m = new HashMap<>();
            m.put("id", v.getName());
            m.put("name", lang + " " + n);
            m.put("lang", v.getLocale().toLanguageTag());
            list.add(m);
        }
        return list;
    }

    @Override
    public synchronized void speak(String text, String voice, float rate, File target) throws Exception {
        if (text.trim().isEmpty()) throw new Exception("Schreib zuerst einen Text.");
        if (text.length() > TextToSpeech.getMaxSpeechInputLength()) throw new Exception("Der Text ist zu lang. Teile ihn in mehrere Stücke.");
        TextToSpeech t = speech();
        java.util.Set<Voice> given = t.getVoices();
        if (given != null) for (Voice v : given) if (v.getName().equals(voice)) t.setVoice(v);
        t.setSpeechRate(Math.max(0.3f, Math.min(3f, rate)));
        CompletableFuture<Boolean> done = new CompletableFuture<>();
        t.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override
            public void onStart(String id) {}

            @Override
            public void onDone(String id) {
                done.complete(true);
            }

            @Override
            public void onError(String id) {
                done.complete(false);
            }

            @Override
            public void onError(String id, int code) {
                done.complete(false);
            }
        });
        boolean good = t.synthesizeToFile(text, new Bundle(), target, "text") == TextToSpeech.SUCCESS;
        try {
            good = good && done.get(120, TimeUnit.SECONDS);
        } catch (TimeoutException e) {
            t.stop();
            good = false;
        }
        if (good) return;
        if (target.exists() && !target.delete()) target.deleteOnExit();
        throw new Exception("Diese Stimme konnte den Text nicht sprechen.");
    }

    // ---------- Übriges ----------

    @Override
    public void openPage(String url) {
        app.runOnUiThread(() -> app.leave(new Intent(Intent.ACTION_VIEW, Uri.parse(url))));
    }

    @Override
    public void share(String address, String type) throws Exception {
        if (!address.startsWith("content://media/")) throw new Exception("Diese Datei lässt sich nicht teilen.");
        Uri uri = Uri.parse(address);
        Intent i = new Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        i.setClipData(ClipData.newRawUri(null, uri));
        app.runOnUiThread(() -> app.leave(Intent.createChooser(i, null)));
    }

    @Override
    public void look(String color, boolean dark) {
        app.runOnUiThread(() -> app.look(color, dark));
    }

    @Override
    public void awake(boolean on) {
        app.runOnUiThread(() -> app.awake(on));
    }

    @Override
    public void quit() {
        app.runOnUiThread(app::finish);
    }

    @Override
    public Map<String, Object> info() {
        return Collections.singletonMap("name", android.os.Build.MODEL);
    }

    void close() {
        CompletableFuture<List<String>> answer = picking;
        if (answer != null) answer.complete(Collections.emptyList());
        TextToSpeech t = tts;
        if (t != null) t.shutdown();
    }
}
