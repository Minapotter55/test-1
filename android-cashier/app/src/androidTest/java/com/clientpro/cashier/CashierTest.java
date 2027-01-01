package com.clientpro.cashier;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.Manifest;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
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
            js(app, "demo(); cart = newCart(); handleCode('20000001'); handleCode('CPO:BOX100'); finishSale()");
            assertEquals("9", js(app, "db.sales.length"));
            assertEquals("135", js(app, "saleTotal(db.sales[8])"));
            js(app, "window.inv = 0; invoiceCard(db.sales[8]).then(c => { inv = c.toDataURL().length; })");
            waitFor(app, "inv > 5000");
        }
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            waitFor(app, "typeof demo === 'function' && db.sales.length === 9");
            js(app, "scanToSell()");
            waitFor(app, "!!document.querySelector('.scanner') && document.querySelector('.scanner video').videoWidth > 0 && document.querySelector('.scanner .msg').textContent.includes('وجّه')");
            assertEquals("true", js(app, "clientproBack()"));
            waitFor(app, "!document.querySelector('.scanner')");
        }
    }
}
