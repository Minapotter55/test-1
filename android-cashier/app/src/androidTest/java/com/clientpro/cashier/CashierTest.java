package com.clientpro.cashier;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.database.Cursor;
import android.net.Uri;
import android.provider.MediaStore;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.InputStream;
import java.util.Scanner;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Runs the real app on an Android phone: sell, close, reopen, and open the camera. */
@RunWith(AndroidJUnit4.class)
public class CashierTest {
    private static String js(ActivityScenario<MainActivity> app, String code) throws Exception {
        String[] out = {null};
        CountDownLatch done = new CountDownLatch(1);
        app.onActivity(a -> a.web.evaluateJavascript(code, v -> { out[0] = v; done.countDown(); }));
        assertTrue("no answer from the page: " + code, done.await(20, TimeUnit.SECONDS));
        return out[0];
    }

    private static void waitFor(ActivityScenario<MainActivity> app, String code) throws Exception {
        String last = "";
        for (int i = 0; i < 120; i++) {
            last = js(app, code);
            if ("true".equals(last)) return;
            Thread.sleep(500);
        }
        throw new AssertionError("never true: " + code + " last=" + last + " screen=" + js(app, "document.body.innerText.slice(0, 600)"));
    }

    @Test
    public void sellsKeepsDataAndOpensCamera() throws Exception {
        InstrumentationRegistry.getInstrumentation().getUiAutomation().grantRuntimePermission("com.clientpro.cashier", Manifest.permission.CAMERA);
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            waitFor(app, "typeof demo === 'function' && !!android");
            js(app, "document.querySelector('[data-win=guest]').click();demo(); cart = newCart(); handleCode('20000001'); handleCode('CPO:BOX100'); finishSale()");
            assertEquals("9", js(app, "db.sales.length"));
            assertEquals("135", js(app, "saleTotal(db.sales[8])"));
            js(app, "window.inv = 0; invoiceCard(db.sales[8]).then(c => { inv = c.toDataURL().length; })");
            waitFor(app, "inv > 5000");
            js(app, "window.pic = 0; setPhoto(db.products[0].id, 'data:image/png;base64,iVBORw0KGgo=').then(() => { pic = 1; })");
            waitFor(app, "pic === 1");
            // An invoice left open comes back after the app is closed.
            js(app, "cart = newCart('credit'); handleCode('20000004'); render()");
        }
        assertTodayCopyHas9Sales();
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            waitFor(app, "typeof demo === 'function' && db.sales.length === 9");
            assertEquals("\"credit 1\"", js(app, "document.querySelector('[data-win=guest]')?.click(),jump('sell'), cart.type + ' ' + cart.lines.length"));
            waitFor(app, "!!photos[db.products[0].id]");
            js(app, "scanToSell()");
            waitFor(app, "!!document.querySelector('.scanner') && document.querySelector('.scanner video').videoWidth > 0 && document.querySelector('.scanner .msg').textContent.includes('وجّه')");
            assertEquals("true", js(app, "clientproBack()"));
            waitFor(app, "!document.querySelector('.scanner')");
            // The page process dying must not take the app or the data with it.
            app.onActivity(a -> a.web.loadUrl("chrome://crash"));
            Thread.sleep(3000);
            waitFor(app, "typeof demo === 'function' && db.sales.length === 9 && (document.querySelector('[data-win=guest]')?.click(),jump('sell'), cart.lines.length === 1)");
        }
    }

    /** The daily copy in Download/ClientPro is a complete backup. */
    private static void assertTodayCopyHas9Sales() throws Exception {
        ContentResolver resolver = InstrumentationRegistry.getInstrumentation().getTargetContext().getContentResolver();
        for (int i = 0; i < 40; i++) {
            try (Cursor c = resolver.query(MediaStore.Downloads.EXTERNAL_CONTENT_URI, new String[] {MediaStore.MediaColumns._ID}, MediaStore.MediaColumns.RELATIVE_PATH + " LIKE '%ClientPro%' AND " + MediaStore.MediaColumns.DISPLAY_NAME + " LIKE 'ClientPro-2%'", null, MediaStore.MediaColumns._ID + " DESC")) {
                if (c != null && c.moveToFirst()) {
                    Uri uri = ContentUris.withAppendedId(MediaStore.Downloads.EXTERNAL_CONTENT_URI, c.getLong(0));
                    try (InputStream in = resolver.openInputStream(uri); Scanner text = new Scanner(in, "UTF-8").useDelimiter("\\A")) {
                        String json = text.hasNext() ? text.next() : "";
                        if (!json.isEmpty()) {
                            assertEquals(9, new JSONObject(json).getJSONArray("sales").length());
                            return;
                        }
                    }
                }
            }
            Thread.sleep(500);
        }
        throw new AssertionError("no daily copy in Download/ClientPro");
    }
}
