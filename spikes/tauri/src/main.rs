// Opens one window of the system webview (WebView2, WKWebView, WebKitGTK) on KILN_URL. The
// init script waits for the game (`window.kiln`), runs it to KILN_TICK and sends what the page
// says (hash, isolation, WebGPU) to the same server, which measure.ts runs. KILN_HIDDEN=1 keeps
// the window off screen.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use tauri::{WebviewUrl, WebviewWindowBuilder};

const PROBE: &str = r#"
(() => {
  if (window.top !== window) return;
  const tick = __TICK__;
  const wait = async () => {
    const until = Date.now() + 60000;
    while (!window.kiln) { if (Date.now() > until) throw new Error('the page did not start in 60 s'); await new Promise((r) => setTimeout(r, 20)); }
  };
  (async () => {
    const out = { engine: 'tauri' };
    try {
      await wait();
      out.readyMs = Math.round(performance.now());
      const gpu = !!navigator.gpu;
      let adapter = null;
      if (gpu) try { const a = await navigator.gpu.requestAdapter(); adapter = a ? { fallback: !!a.isFallbackAdapter, vendor: a.info?.vendor ?? '', architecture: a.info?.architecture ?? '' } : null; } catch {}
      Object.assign(out, { isolated: self.crossOriginIsolated === true, sab: typeof SharedArrayBuffer === 'function', gpu, adapter, ua: navigator.userAgent });
      out.hash = kiln.runTo(tick);
      out.tick = kiln.world.tick;
    } catch (e) { out.error = String(e && e.message || e); }
    await fetch('/__report', { method: 'POST', body: JSON.stringify(out) });
  })();
})();
"#;

fn main() {
    let url = std::env::var("KILN_URL").expect("KILN_URL");
    let tick = std::env::var("KILN_TICK").unwrap_or_else(|_| "0".into());
    let hidden = std::env::var("KILN_HIDDEN").map(|v| v == "1").unwrap_or(false);
    tauri::Builder::default()
        .setup(move |app| {
            WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url.parse().expect("url")))
                .title("kiln")
                .inner_size(960.0, 640.0)
                .visible(!hidden)
                .initialization_script(&PROBE.replace("__TICK__", &tick))
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("tauri");
}
