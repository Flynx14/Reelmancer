package app.reelmancer;

import java.util.Map;

/** Schreibt einfache Werte als JSON. */
final class Json {
    private Json() {}

    static String write(Object v) {
        StringBuilder b = new StringBuilder();
        put(b, v);
        return b.toString();
    }

    private static void put(StringBuilder b, Object v) {
        if (v == null || v instanceof Number || v instanceof Boolean) b.append(v);
        else if (v instanceof Map) {
            String sep = "{";
            if (((Map<?, ?>) v).isEmpty()) b.append(sep);
            for (Map.Entry<?, ?> e : ((Map<?, ?>) v).entrySet()) {
                b.append(sep);
                text(b, String.valueOf(e.getKey()));
                b.append(':');
                put(b, e.getValue());
                sep = ",";
            }
            b.append('}');
        } else if (v instanceof Iterable) {
            b.append('[');
            String sep = "";
            for (Object x : (Iterable<?>) v) {
                b.append(sep);
                put(b, x);
                sep = ",";
            }
            b.append(']');
        } else text(b, v.toString());
    }

    private static void text(StringBuilder b, String s) {
        b.append('"');
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '"' || c == '\\') b.append('\\').append(c);
            else if (c < 0x20 || c == 0x2028 || c == 0x2029 || Character.isSurrogate(c)) b.append(String.format("\\u%04x", (int) c));
            else b.append(c);
        }
        b.append('"');
    }
}
