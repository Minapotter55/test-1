package com.masroofy.app;

import android.Manifest;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.Settings;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;

/** بيقرا رسايل البنوك والمحافظ من صندوق الوارد، وبيبعت أي رساله جديده للتطبيق وهو مفتوح */
@CapacitorPlugin(
    name = "SmsReader",
    permissions = {
        @Permission(alias = "sms", strings = { Manifest.permission.READ_SMS, Manifest.permission.RECEIVE_SMS })
    }
)
public class SmsReaderPlugin extends Plugin {
    static SmsReaderPlugin instance;

    @Override
    public void load() {
        instance = this;
    }

    @Override
    protected void handleOnDestroy() {
        if (instance == this) instance = null;
    }

    @PluginMethod
    public void read(PluginCall call) {
        if (getPermissionState("sms") != PermissionState.GRANTED) {
            call.reject("permission not granted", "PERMISSION");
            return;
        }
        // الأرقام الكبيره ممكن توصل Double من الجافاسكريبت، فبنقراها كده عشان الفلتر ميضيعش
        long since = (long) call.getData().optDouble("since", 0);
        int limit = (int) call.getData().optDouble("limit", 1000);
        JSArray list = new JSArray();
        int scanned = 0;
        long lastDate = since;
        Cursor c = null;
        try {
            // الأقدم الأول وعلى دفعات، عشان لو فيه رسايل كتير متتعداش القديمه.
            // LIMIT جوه الاستعلام نفسه، ولو الموبايل مش بيقبله نرجع للطريقه العاديه.
            try {
                c = query(since, "date ASC LIMIT " + limit);
            } catch (Exception e) {
                c = query(since, "date ASC");
            }
            while (c != null && c.moveToNext() && scanned < limit) {
                long date = c.getLong(3);
                if (date <= since) continue;
                scanned++;
                lastDate = Math.max(lastDate, date);
                String address = c.getString(1);
                // رسايل الناس العاديه (أرقام موبايل) مش بتطلع من الموبايل أصلاً
                if (address == null || PHONE.matcher(address.trim()).matches()) continue;
                JSObject o = new JSObject();
                o.put("id", c.getString(0));
                o.put("address", address);
                o.put("body", c.getString(2));
                o.put("date", date);
                list.put(o);
            }
        } catch (Exception e) {
            call.reject("could not read sms: " + e.getMessage());
            return;
        } finally {
            if (c != null) c.close();
        }
        JSObject ret = new JSObject();
        ret.put("messages", list);
        ret.put("scanned", scanned);
        ret.put("lastDate", lastDate);
        call.resolve(ret);
    }

    private static final java.util.regex.Pattern PHONE = java.util.regex.Pattern.compile("^\\+?\\d[\\d\\s-]{6,}$");

    private Cursor query(long since, String sortOrder) {
        return getContext().getContentResolver().query(
            Uri.parse("content://sms/inbox"),
            new String[] { "_id", "address", "body", "date" },
            "date > " + since,
            null,
            sortOrder
        );
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getContext().getPackageName(), null));
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
        call.resolve();
    }

    void onSms(String address, String body, long date) {
        JSObject o = new JSObject();
        o.put("address", address);
        o.put("body", body);
        o.put("date", date);
        notifyListeners("sms", o, true);
    }
}
