package com.lumina.smartexpense;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.BitmapFactory;
import android.os.Build;
import android.os.Bundle;
import android.provider.Telephony;
import android.telephony.SmsMessage;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;

public class SmsReceiver extends BroadcastReceiver {
    private static final String CHANNEL_ID = "lumina_transaction_alerts";
    public static final int TRANSACTION_NOTIFICATION_ID = 5001;
    private static final Pattern TRANSACTION_PATTERN = Pattern.compile("(?i)(debited|spent|credited|INR|rs\\.?\\s*\\d+)");

    // In-memory deduplication cache: hash -> timestamp (60-second window)
    private static final Map<Integer, Long> RECENT_SMS_HASHES = new ConcurrentHashMap<>();
    private static final long DEDUPLICATION_WINDOW_MS = 60_000L;

    private static boolean isDuplicate(String sender, String body) {
        long now = System.currentTimeMillis();
        // Prune stale hashes older than window
        RECENT_SMS_HASHES.entrySet().removeIf(entry -> (now - entry.getValue()) > DEDUPLICATION_WINDOW_MS);

        int hash = (sender != null ? sender.trim() : "").hashCode() * 31 + (body != null ? body.trim() : "").hashCode();
        Long previous = RECENT_SMS_HASHES.putIfAbsent(hash, now);
        if (previous != null && (now - previous) < DEDUPLICATION_WINDOW_MS) {
            return true; // Duplicate detected within 60-second window
        }
        RECENT_SMS_HASHES.put(hash, now);
        return false;
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if ("android.provider.Telephony.SMS_RECEIVED".equals(intent.getAction())) {
            try {
                SmsMessage[] messages = Telephony.Sms.Intents.getMessagesFromIntent(intent);
                if (messages != null && messages.length > 0) {
                    StringBuilder fullBody = new StringBuilder();
                    String sender = messages[0].getOriginatingAddress();
                    for (SmsMessage msg : messages) {
                        if (msg != null && msg.getMessageBody() != null) {
                            fullBody.append(msg.getMessageBody());
                        }
                    }
                    String messageBody = fullBody.toString();
                    if (TRANSACTION_PATTERN.matcher(messageBody).find()) {
                        // Prevent multi-part or duplicate broadcast triggers
                        if (isDuplicate(sender, messageBody)) {
                            return;
                        }

                        NativeSmsPlugin.onSmsReceived(messageBody, sender);

                        // Only show system tray notification if app is not actively open in foreground
                        if (!NativeSmsPlugin.isForeground()) {
                            sendNotification(context);
                        }
                    }
                }
            } catch (Exception e) {
                // Fallback for older legacy devices
                Bundle bundle = intent.getExtras();
                if (bundle != null) {
                    Object[] pdus = (Object[]) bundle.get("pdus");
                    if (pdus != null) {
                        for (Object pdu : pdus) {
                            SmsMessage smsMessage = SmsMessage.createFromPdu((byte[]) pdu);
                            if (smsMessage != null && smsMessage.getMessageBody() != null) {
                                String body = smsMessage.getMessageBody();
                                String sender = smsMessage.getOriginatingAddress();
                                if (TRANSACTION_PATTERN.matcher(body).find()) {
                                    if (isDuplicate(sender, body)) {
                                        return;
                                    }

                                    NativeSmsPlugin.onSmsReceived(body, sender);

                                    if (!NativeSmsPlugin.isForeground()) {
                                        sendNotification(context);
                                    }
                                    break;
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    private void sendNotification(Context context) {
        TransactionNotificationHelper.showTransactionLogged(
            context,
            TransactionNotificationHelper.SMS_NOTIFICATION_ID,
            "Transaction Tracked",
            "A new transaction was detected from your SMS."
        );
    }
}
