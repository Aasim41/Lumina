package com.lumina.smartexpense;

import android.content.ClipData;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.widget.Toast;
import androidx.appcompat.app.AppCompatActivity;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Translucent, zero-obstruction Share target Activity.
 * Captures shared UPI receipt images/text via on-device ML Kit OCR, buffers them cleanly
 * with duplicate prevention, posts an instant notification + brief Toast over the UPI app,
 * and exits immediately without bringing MainActivity to the foreground.
 */
public class ShareReceiverActivity extends AppCompatActivity {
    private static final long OCR_TIMEOUT_MS = 5000L;

    private static final Pattern AMOUNT_EXPLICIT_PATTERN = Pattern.compile(
        "(?:₹|rs\\.?|re\\.?|inr\\.?)\\s*([0-9,]+(?:\\.[0-9]{1,2})?)",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern AMOUNT_KEYWORD_PATTERN = Pattern.compile(
        "(?:you\\s+paid|paid|sent|received|amount|total)\\s*[:=-]?\\s*(?:₹|rs\\.?|re\\.?|inr\\.?)?\\s*([0-9,]+(?:\\.[0-9]{1,2})?)\\b",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern AMOUNT_MISREAD_PREFIX_PATTERN = Pattern.compile(
        "^[₹?*•FfTtZz]\\s*([0-9]{1,6}(?:,[0-9]{2,3})*(?:\\.[0-9]{1,2})?)$"
    );
    private static final Pattern STANDALONE_NUMBER_PATTERN = Pattern.compile(
        "^([0-9]{1,6}(?:,[0-9]{2,3})*(?:\\.[0-9]{1,2})?)$"
    );
    private static final Pattern PAYEE_INLINE_PATTERN = Pattern.compile(
        "(?:paid\\s+to|sent\\s+to|transferred\\s+to|received\\s+from|banking\\s+name|verified\\s+name|to|from)\\s*[:=-]?\\s*\\n?\\s*([A-Za-z][A-Za-z0-9\\s.&'_-]{1,36})",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern RECEIPT_UPI_CONTEXT_PATTERN = Pattern.compile(
        "(?:upi|completed|paid|payment|successful|phonepe|google\\s*pay|gpay|paytm|bhim|utr|transaction\\s*id|@)",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern CREDIT_PATTERN = Pattern.compile(
        "\\b(?:received\\s+from|paid\\s+you|money\\s+received|credited\\s+to)\\b",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern FAILED_PATTERN = Pattern.compile(
        "\\b(?:payment\\s+failed|transaction\\s+failed|declined|unsuccessful|could\\s+not\\s+be\\s+completed|timed\\s+out)\\b",
        Pattern.CASE_INSENSITIVE
    );

    private final Handler timeoutHandler = new Handler(Looper.getMainLooper());
    private volatile boolean isFinished = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        overridePendingTransition(0, 0);
        handleShareIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        isFinished = false;
        handleShareIntent(intent);
    }

    private Uri extractImageUri(Intent intent) {
        Uri uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        if (uri != null) return uri;

        ArrayList<Uri> list = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
        if (list != null && !list.isEmpty()) return list.get(0);

        ClipData clip = intent.getClipData();
        if (clip != null && clip.getItemCount() > 0) {
            for (int i = 0; i < clip.getItemCount(); i++) {
                Uri itemUri = clip.getItemAt(i).getUri();
                if (itemUri != null) return itemUri;
            }
        }
        return intent.getData();
    }

    private Bitmap decodeScaledBitmap(Uri uri) {
        try {
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            try (InputStream s1 = getContentResolver().openInputStream(uri)) {
                if (s1 == null) return null;
                BitmapFactory.decodeStream(s1, null, bounds);
            }

            int maxDim = Math.max(bounds.outWidth, bounds.outHeight);
            int sampleSize = 1;
            while (maxDim / sampleSize > 1600) {
                sampleSize *= 2;
            }

            BitmapFactory.Options decodeOpts = new BitmapFactory.Options();
            decodeOpts.inSampleSize = sampleSize;
            try (InputStream s2 = getContentResolver().openInputStream(uri)) {
                if (s2 == null) return null;
                return BitmapFactory.decodeStream(s2, null, decodeOpts);
            }
        } catch (Exception ignored) {
            return null;
        }
    }

    private void handleShareIntent(Intent intent) {
        if (intent == null || (!Intent.ACTION_SEND.equals(intent.getAction()) && !Intent.ACTION_SEND_MULTIPLE.equals(intent.getAction()))) {
            finishSilently();
            return;
        }

        String mime = intent.getType();
        String sharedText = intent.getStringExtra(Intent.EXTRA_TEXT);
        String subjectText = intent.getStringExtra(Intent.EXTRA_SUBJECT);
        Uri streamUri = extractImageUri(intent);

        StringBuilder textBuilder = new StringBuilder();
        if (subjectText != null && !subjectText.trim().isEmpty()) {
            textBuilder.append(subjectText.trim()).append("\n");
        }
        if (sharedText != null && !sharedText.trim().isEmpty()) {
            textBuilder.append(sharedText.trim());
        }
        ClipData clip = intent.getClipData();
        if (clip != null) {
            for (int i = 0; i < clip.getItemCount(); i++) {
                CharSequence cs = clip.getItemAt(i).getText();
                if (cs != null && cs.length() > 0) {
                    String clipTxt = cs.toString().trim();
                    if (!textBuilder.toString().contains(clipTxt)) {
                        if (textBuilder.length() > 0) textBuilder.append("\n");
                        textBuilder.append(clipTxt);
                    }
                }
            }
        }

        final String combinedText = textBuilder.toString().trim();
        final long now = System.currentTimeMillis();

        // Clear action so Android never re-delivers this intent
        intent.setAction(Intent.ACTION_MAIN);

        boolean hasImage = streamUri != null && (mime == null || mime.startsWith("image/") || "application/octet-stream".equals(mime) || "*/*".equals(mime));
        if (hasImage) {
            // Decode synchronously while ContentProvider URI permission is guaranteed active
            Bitmap bmp = decodeScaledBitmap(streamUri);
            InputImage image = null;
            if (bmp != null) {
                image = InputImage.fromBitmap(bmp, 0);
            } else {
                try {
                    image = InputImage.fromFilePath(getApplicationContext(), streamUri);
                } catch (Exception ignored) {
                }
            }

            if (image != null) {
                final String fallbackSig = streamUri.toString() + "|" + combinedText;
                timeoutHandler.postDelayed(() -> {
                    if (!isFinished) {
                        finalizeShare("", combinedText, fallbackSig, now);
                    }
                }, OCR_TIMEOUT_MS);

                TextRecognizer recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
                recognizer.process(image)
                    .addOnSuccessListener(result -> {
                        timeoutHandler.removeCallbacksAndMessages(null);
                        if (isFinished) return;
                        String ocrText = result != null && result.getText() != null ? result.getText().trim() : "";
                        String sig = streamUri.toString() + "|" + ocrText + "|" + combinedText;
                        finalizeShare(ocrText, combinedText, sig, now);
                    })
                    .addOnFailureListener(err -> {
                        timeoutHandler.removeCallbacksAndMessages(null);
                        if (isFinished) return;
                        finalizeShare("", combinedText, fallbackSig, now);
                    });
                return;
            }
        }

        if (!combinedText.isEmpty()) {
            finalizeShare("", combinedText, combinedText, now);
        } else {
            finishSilently();
        }
    }

    private static final class ReceiptPreview {
        String amount;
        String payee;
        boolean isCredit;
        boolean isFailed;
    }

    private ReceiptPreview parsePreview(String text) {
        ReceiptPreview p = new ReceiptPreview();
        if (text == null || text.trim().isEmpty()) return p;

        p.isFailed = FAILED_PATTERN.matcher(text).find();
        p.isCredit = CREDIT_PATTERN.matcher(text).find() && !text.toLowerCase().contains("paid to");

        String cleanedForAmount = text
            .replaceAll("(?i)(?:avl\\.?|available|closing|updated)\\s*(?:a/c\\s*)?bal(?:ance)?[:\\s-]*(?:rs\\.?|inr\\.?|₹)?\\s*[0-9,]+(?:\\.[0-9]{1,2})?", " ")
            .replaceAll("(?i)\\b(?:win|upto|up\\s*to|cashback)\\s*(?:₹|rs\\.?)?\\s*[0-9,]+", " ")
            .replaceAll("(\\+?91[\\s-]?)?[6-9]\\d{4}[\\s-]?\\d{5}", " ");

        Matcher m = AMOUNT_EXPLICIT_PATTERN.matcher(cleanedForAmount);
        if (m.find() && m.group(1) != null) {
            p.amount = m.group(1);
        } else {
            Matcher km = AMOUNT_KEYWORD_PATTERN.matcher(cleanedForAmount);
            if (km.find() && km.group(1) != null) {
                p.amount = km.group(1);
            }
        }

        if (p.amount == null) {
            boolean hasUpiContext = RECEIPT_UPI_CONTEXT_PATTERN.matcher(text).find();
            String[] lines = cleanedForAmount.split("\\r?\\n");
            for (String rawLine : lines) {
                String line = rawLine.trim();
                if (line.isEmpty()) continue;
                Matcher misread = AMOUNT_MISREAD_PREFIX_PATTERN.matcher(line);
                if (misread.find() && misread.group(1) != null) {
                    p.amount = misread.group(1);
                    break;
                }
                if (hasUpiContext) {
                    Matcher num = STANDALONE_NUMBER_PATTERN.matcher(line);
                    if (num.find() && num.group(1) != null) {
                        try {
                            String plain = num.group(1).replace(",", "");
                            double val = Double.parseDouble(plain);
                            if (val > 0 && val < 500000 && !(plain.matches("\\d{4}") && val >= 2020 && val <= 2035)) {
                                p.amount = num.group(1);
                                break;
                            }
                        } catch (NumberFormatException ignored) {}
                    }
                }
            }
        }

        Matcher pm = PAYEE_INLINE_PATTERN.matcher(text);
        if (pm.find() && pm.group(1) != null) {
            String candidate = pm.group(1).split("\\r?\\n")[0].trim();
            if (candidate.length() >= 2 && !candidate.toLowerCase().contains("upi")) {
                p.payee = candidate;
            }
        }
        return p;
    }

    private void finalizeShare(String ocrText, String sharedText, String signature, long timestamp) {
        if (isFinished) return;
        isFinished = true;

        String combined = ((ocrText != null ? ocrText : "") + "\n" + (sharedText != null ? sharedText : "")).trim();
        ReceiptPreview previewInfo = parsePreview(combined);

        if (previewInfo.isFailed) {
            Toast.makeText(getApplicationContext(), "Failed payment — not logged in Lumina", Toast.LENGTH_SHORT).show();
            finishSilently();
            return;
        }

        boolean hasAmount = previewInfo.amount != null && !previewInfo.amount.isEmpty();
        String prep = previewInfo.isCredit ? "from " : "to ";
        String notifTitle = hasAmount ? (previewInfo.isCredit ? "Money Received Logged" : "Expense Logged") : "";
        String notifBody = hasAmount
            ? (previewInfo.payee != null
                ? "₹" + previewInfo.amount + " " + prep + previewInfo.payee + " logged via Share."
                : "₹" + previewInfo.amount + " logged via Share.")
            : "";

        boolean queued = NativeReceiptSharePlugin.enqueueSharePayload(
            getApplicationContext(),
            ocrText,
            sharedText,
            signature,
            timestamp,
            hasAmount,
            notifTitle,
            notifBody
        );

        String toastMsg;
        if (!queued) {
            toastMsg = "Already captured in Lumina";
        } else if (hasAmount) {
            toastMsg = previewInfo.payee != null
                ? "⚡ Logged ₹" + previewInfo.amount + " " + prep + previewInfo.payee + " in Lumina"
                : "⚡ Logged ₹" + previewInfo.amount + " receipt in Lumina";
        } else {
            toastMsg = "⚡ Receipt saved in Lumina";
        }

        Toast.makeText(getApplicationContext(), toastMsg, Toast.LENGTH_SHORT).show();
        finishSilently();
    }

    private void finishSilently() {
        isFinished = true;
        timeoutHandler.removeCallbacksAndMessages(null);
        finish();
        overridePendingTransition(0, 0);
    }

    @Override
    protected void onDestroy() {
        timeoutHandler.removeCallbacksAndMessages(null);
        super.onDestroy();
    }
}
