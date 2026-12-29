package com.lumina.smartexpense;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.widget.Toast;
import androidx.appcompat.app.AppCompatActivity;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Translucent, zero-obstruction Share target Activity.
 * Captures shared UPI receipt images/text via on-device ML Kit OCR, buffers them cleanly
 * with duplicate prevention, confirms via a brief Toast over the active UPI app, and exits
 * immediately without ever bringing MainActivity to the foreground.
 */
public class ShareReceiverActivity extends AppCompatActivity {
    private static final Pattern AMOUNT_PREVIEW_PATTERN = Pattern.compile(
        "(?:₹|rs\\.?|inr\\.?)\\s*([0-9,]+(?:\\.[0-9]{1,2})?)",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern PAYEE_INLINE_PATTERN = Pattern.compile(
        "(?:paid\\s+to|sent\\s+to|banking\\s+name|to)\\s*[:=-]?\\s*\\n?\\s*([A-Za-z][A-Za-z0-9\\s.&'_-]{1,32})",
        Pattern.CASE_INSENSITIVE
    );

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        overridePendingTransition(0, 0);
        handleShareIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        handleShareIntent(intent);
    }

    private void handleShareIntent(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) {
            finishSilently();
            return;
        }

        String mime = intent.getType();
        String sharedText = intent.getStringExtra(Intent.EXTRA_TEXT);
        String subjectText = intent.getStringExtra(Intent.EXTRA_SUBJECT);
        Uri streamUri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        final String combinedText = ((subjectText != null ? subjectText : "") + "\n" + (sharedText != null ? sharedText : "")).trim();
        final long now = System.currentTimeMillis();

        // Clear action so Android never re-delivers this intent
        intent.setAction(Intent.ACTION_MAIN);

        if (mime != null && mime.startsWith("image/") && streamUri != null) {
            try {
                InputImage image = InputImage.fromFilePath(getApplicationContext(), streamUri);
                TextRecognizer recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
                recognizer.process(image)
                    .addOnSuccessListener(result -> {
                        String ocrText = result != null && result.getText() != null ? result.getText().trim() : "";
                        String sig = streamUri.toString() + "|" + ocrText + "|" + combinedText;
                        finalizeShare(ocrText, combinedText, sig, now);
                    })
                    .addOnFailureListener(err -> {
                        finalizeShare("", combinedText, streamUri.toString() + "|" + combinedText, now);
                    });
            } catch (Exception e) {
                finalizeShare("", combinedText, streamUri.toString() + "|" + combinedText, now);
            }
        } else if (!combinedText.isEmpty()) {
            finalizeShare("", combinedText, combinedText, now);
        } else {
            finishSilently();
        }
    }

    private void finalizeShare(String ocrText, String sharedText, String signature, long timestamp) {
        boolean queued = NativeReceiptSharePlugin.enqueueSharePayload(
            getApplicationContext(),
            ocrText,
            sharedText,
            signature,
            timestamp
        );

        String preview = buildToastMessage(ocrText + "\n" + sharedText, queued);
        Toast.makeText(getApplicationContext(), preview, Toast.LENGTH_SHORT).show();
        finishSilently();
    }

    private String buildToastMessage(String text, boolean isNew) {
        if (!isNew) {
            return "Already captured in Lumina";
        }
        String amt = null;
        String payee = null;
        if (text != null) {
            Matcher m = AMOUNT_PREVIEW_PATTERN.matcher(text);
            if (m.find() && m.group(1) != null) {
                amt = m.group(1);
            }
            Matcher pm = PAYEE_INLINE_PATTERN.matcher(text);
            if (pm.find() && pm.group(1) != null) {
                String candidate = pm.group(1).split("\\r?\\n")[0].trim();
                if (candidate.length() >= 2 && !candidate.toLowerCase().contains("upi")) {
                    payee = candidate;
                }
            }
        }
        if (amt != null && payee != null) {
            return "⚡ Logged ₹" + amt + " to " + payee + " in Lumina";
        }
        if (amt != null) {
            return "⚡ Logged ₹" + amt + " receipt in Lumina";
        }
        return "⚡ Receipt saved in Lumina";
    }

    private void finishSilently() {
        finish();
        overridePendingTransition(0, 0);
    }
}
