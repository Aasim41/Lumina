package com.lumina.smartexpense;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.widget.RemoteViews;

public class LuminaWidget extends AppWidgetProvider {

    static void updateAppWidget(Context context, AppWidgetManager appWidgetManager, int appWidgetId) {
        // Capacitor Preferences plugin saves values to a shared preference file named "CapacitorStorage"
        SharedPreferences prefs = context.getSharedPreferences("CapacitorStorage", Context.MODE_PRIVATE);
        String remainingStr = prefs.getString("remaining_budget", "0");
        String streakStr = prefs.getString("current_streak", "0");
        
        float amount = 0;
        try {
            amount = Float.parseFloat(remainingStr);
        } catch (NumberFormatException e) {
            amount = 0;
        }

        int streak = 0;
        try {
            streak = Integer.parseInt(streakStr);
        } catch (NumberFormatException e) {
            streak = 0;
        }
        
        String displayAmount = "₹" + Math.round(amount);
        String displayStreak = "🔥 " + streak + (streak == 1 ? " day" : " days");

        // Construct the RemoteViews object
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.lumina_widget);
        views.setTextViewText(R.id.widget_budget_text, displayAmount);
        views.setTextViewText(R.id.widget_streak_text, displayStreak);

        // Intent to launch the app directly into the "Add Expense" modal
        views.setOnClickPendingIntent(R.id.widget_add_button, createShortcutIntent(context, "https://localhost/?action=add", 0));
        views.setOnClickPendingIntent(R.id.widget_quick_20_button, createShortcutIntent(context, "https://localhost/?action=add&amount=20", 2));
        views.setOnClickPendingIntent(R.id.widget_quick_50_button, createShortcutIntent(context, "https://localhost/?action=add&amount=50", 3));

        // Tapping the widget background opens the app home screen
        Intent mainIntent = new Intent(context, MainActivity.class);
        mainIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent mainPendingIntent = PendingIntent.getActivity(
            context,
            1,
            mainIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        views.setOnClickPendingIntent(R.id.widget_root, mainPendingIntent);

        // Instruct the widget manager to update the widget
        appWidgetManager.updateAppWidget(appWidgetId, views);
    }

    private static PendingIntent createShortcutIntent(Context context, String uriStr, int requestCode) {
        Intent intent = new Intent(context, MainActivity.class);
        intent.setAction(Intent.ACTION_VIEW);
        intent.setData(Uri.parse(uriStr));
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int appWidgetId : appWidgetIds) {
            updateAppWidget(context, appWidgetManager, appWidgetId);
        }
    }
}
