package cn.moon.pet;

import android.content.ContentResolver;
import android.database.Cursor;
import android.net.Uri;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.json.*;

final class MemoryFile {
    private static final String FORMAT = "columbina.memory";
    private static final int MAX_BYTES = 4_000_000;

    private static void validate(String text) throws IOException {
        if (Moon.stripWhitespace(text).isEmpty() || text.length() > 400)
            throw new IOException("无效的记忆文本");
    }

    static void exportFile(ContentResolver resolver, Uri uri) throws Exception {
        JSONArray items = new JSONArray();
        try (Cursor rows = Moon.db.rawQuery("select body,pin from entries where kind='fact' order by id", null)) {
            while (rows.moveToNext()) {
                String text = rows.getString(0);
                validate(text);
                items.put(new JSONObject().put("text", text).put("pin", rows.getInt(1) != 0));
            }
        }
        byte[] bytes = new JSONObject().put("format", FORMAT).put("version", 1)
            .put("items", items).toString().getBytes(StandardCharsets.UTF_8);
        if (bytes.length > MAX_BYTES) throw new IOException("记忆文件超过 4 MB");
        try (OutputStream out = resolver.openOutputStream(uri, "wt")) {
            if (out == null) throw new IOException("文件无法写入");
            out.write(bytes);
        }
    }

    static LinkedHashMap<String, Boolean> readFile(ContentResolver resolver, Uri uri) throws Exception {
        String json = Moon.read(resolver.openInputStream(uri));
        JSONObject data = new JSONObject(json.startsWith("\uFEFF") ? json.substring(1) : json);
        if (!FORMAT.equals(data.opt("format")) || !(data.opt("version") instanceof Number)
                || data.getDouble("version") != 1) throw new IOException("无法识别记忆文件版本");
        JSONArray items = data.getJSONArray("items");
        LinkedHashMap<String, Boolean> pins = new LinkedHashMap<>();
        for (int i = 0; i < items.length(); i++) {
            JSONObject item = items.getJSONObject(i);
            if (!(item.opt("text") instanceof String) || !(item.opt("pin") instanceof Boolean))
                throw new IOException("无效的记忆条目");
            String text = item.getString("text");
            validate(text);
            pins.put(text, item.getBoolean("pin") || Boolean.TRUE.equals(pins.get(text)));
        }
        return pins;
    }

    static void merge(Map<String, Boolean> incoming) {
        Moon.db.beginTransaction();
        try {
            Set<String> existing = new HashSet<>();
            try (Cursor rows = Moon.db.rawQuery("select body from entries where kind='fact'", null)) {
                while (rows.moveToNext()) existing.add(rows.getString(0));
            }
            for (Map.Entry<String, Boolean> item : incoming.entrySet()) {
                if (!existing.contains(item.getKey())) {
                    Moon.db.execSQL("insert into entries(kind,body,stamp,pin,face) values('fact',?,?,?,-1)",
                        new Object[]{item.getKey(), System.currentTimeMillis(), item.getValue() ? 1 : 0});
                } else if (item.getValue()) {
                    Moon.db.execSQL("update entries set pin=1 where kind='fact' and body=? and pin=0",
                        new Object[]{item.getKey()});
                }
            }
            Moon.db.setTransactionSuccessful();
        } finally {
            Moon.db.endTransaction();
        }
    }
}
