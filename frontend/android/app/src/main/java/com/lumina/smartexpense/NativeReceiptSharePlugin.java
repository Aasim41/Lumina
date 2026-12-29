package com.lumina.smartexpense;

import android.content.Context;
import android.content.SharedPreferences;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Iterator;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Buffers UPI payment receipts shared silently via ShareReceiverActivity in persistent
 * SharedPreferences so receipts logged with the app closed never get lost and duplicates
 * (same receipt or same UTR) are rejected immediately.
 */
@CapacitorPlugin(name = "NativeReceiptShare")
public class NativeReceiptSharePlugin extends Plugin {
    public static final String PREFS_NAME = "LuminaShareBuffer";
    private static final String KEY_PENDING_JSON = "pending_receipts";
    private static final String KEY_RECENT_KEYS_JSON = "recent_share_keys";
    private static final int MAX_BUFFERED_ITEMS = 50;
    private static final long DEDUP_TTL_MS = 24L * 60L * 60L * 1000L; // 24 hours native dedup memory

    private static final Pattern UTR_PATTERN = Pattern.compile(
        "(?:upi\\s*(?:transaction|txn)\\s*id|utr(?:\\s*no\\.?)?|upi\\s*ref(?:\\s*no\\.?)?|ref(?:erence)?\\s*(?:no\\.?|id)|refno)[:\\s#-]*\\n?\\s*([0-9]{10,16}|[A-Za-z][A-Za-z0-9]{9,24})",
        Pattern.CASE_INSENSITIVE
    );

    private static NativeReceiptSharePlugin instance;

    @Override
    public void load() {
        super.load();
        instance = this;
    }

    private static String extractUtrKey(String combined) {
        if (combined == null) return "";
        Matcher m = UTR_PATTERN.matcher(combined);
        if (m.find() && m.group(1) != null) {
            return "utr_" + m.group(1).trim().toUpperCase();
        }
        return "";
    }

    public static synchronized boolean enqueueSharePayload(
        Context context,
        String ocrText,
        String sharedText,
        String signature,
        long timestamp
    ) {
        if (context == null) return false;
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String combined = ((ocrText != null ? ocrText : "") + "\n" + (sharedText != null ? sharedText : "")).trim();
            if (combined.isEmpty()) return false;

            String shareHash = Integer.toHexString((signature != null ? signature : combined).hashCode());
            String utrKey = extractUtrKey(combined);
            String dedupKey = !utrKey.isEmpty() ? utrKey : ("hash_" + shareHash);

            // Prune & check 24-hour native deduplication map so re-sharing same screenshot or UTR is ignored immediately
            JSONObject recentMap = new JSONObject(prefs.getString(KEY_RECENT_KEYS_JSON, "{}"));
            long now = System.currentTimeMillis();
            Iterator<String> keys = recentMap.keys();
            while (keys.hasNext()) {
                String k = keys.next();
                if ((now - recentMap.optLong(k, 0L)) > DEDUP_TTL_MS) {
                    keys.remove();
                }
            }
            if (recentMap.has(dedupKey)) {
                prefs.edit().putString(KEY_RECENT_KEYS_JSON, recentMap.toString()).apply();
                return false;
            }
            recentMap.put(dedupKey, now);

            JSONObject item = new JSONObject();
            item.put("ocrText", ocrText != null ? ocrText : "");
            item.put("sharedText", sharedText != null ? sharedText : "");
            item.put("shareHash", shareHash);
            item.put("timestamp", timestamp);

            JSONArray arr = new JSONArray(prefs.getString(KEY_PENDING_JSON, "[]"));
            arr.put(item);
            if (arr.length() > MAX_BUFFERED_ITEMS) {
                JSONArray trimmed = new JSONArray();
                for (int i = arr.length() - MAX_BUFFERED_ITEMS; i < arr.length(); i++) {
                    trimmed.put(arr.get(i));
                }
                arr = trimmed;
            }

            prefs.edit()
                .putString(KEY_RECENT_KEYS_JSON, recentMap.toString())
                .putString(KEY_PENDING_JSON, arr.toString())
                .apply();

            if (instance != null) {
                JSObject ret = new JSObject();
                ret.put("ocrText", ocrText != null ? ocrText : "");
                ret.put("sharedText", sharedText != null ? sharedText : "");
                ret.put("shareHash", shareHash);
                ret.put("timestamp", timestamp);
                instance.notifyListeners("receiptShared", ret);
            }
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    public static synchronized JSONArray drainAllPending(Context context) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String raw = prefs.getString(KEY_PENDING_JSON, "[]");
            prefs.edit().remove(KEY_PENDING_JSON).apply();
            return new JSONArray(raw);
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    @PluginMethod
    public void drainPendingReceipts(PluginCall call) {
        JSONArray pending = drainAllPending(getContext());
        JSArray out = new JSArray();
        for (int i = 0; i < pending.length(); i++) {
            Object item = pending.opt(i);
            if (item != null) {
                out.put(item);
            }
        }
        JSObject ret = new JSObject();
        ret.put("receipts", out);
        call.resolve(ret);
    }

    @PluginMethod
    public void drainPendingReceipt(PluginCall call) {
        JSONArray pending = drainAllPending(getContext());
        JSObject ret = new JSObject();
        if (pending.length() > 0) {
            ret.put("receipt", pending.opt(0));
        } else {
            ret.put("receipt", JSObject.NULL);
        }
        call.resolve(ret);
    }
}
