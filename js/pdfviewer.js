/* =====================================================================
   AVALOS LAB — in-page PDF viewer (for iPad / tablets)
   Safari on iPad only shows page 1 of a PDF inside a page, so on those
   devices PDFs are drawn with PDF.js (Mozilla, Apache-2.0) instead: every
   page, scrollable, with zoom. Pages are only drawn when they're near the
   screen and released when far away, so long mark schemes don't use up
   the iPad's memory. PDF.js is loaded the first time it's needed.
   ===================================================================== */
(function () {
  "use strict";

  const BASE = "js/vendor/pdfjs/";
  let loading = null;

  function loadLib() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (loading) return loading;
    loading = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = BASE + "pdf.min.js";
      s.async = true;
      s.onload = () => {
        if (!window.pdfjsLib) { loading = null; reject(new Error("The PDF viewer didn't load.")); return; }
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = BASE + "pdf.worker.min.js";
        resolve(window.pdfjsLib);
      };
      s.onerror = () => { loading = null; reject(new Error("The PDF viewer didn't load.")); };
      document.head.appendChild(s);
    });
    return loading;
  }

  /* Draw the PDF at `url` inside `el` (a scrollable box). Returns { ready, destroy, zoom(delta) }. */
  function mount(el, url) {
    const st = { destroyed: false, doc: null, task: null, observer: null, pages: [], zoom: 1 };
    el.classList.add("pdfv");
    el.innerHTML = `<div class="pdfv-status">Loading the PDF…</div>`;

    function release(pg) {
      if (pg.canvas) { pg.canvas.width = 0; pg.canvas.height = 0; pg.canvas.remove(); pg.canvas = null; }
    }
    function render(pg) {
      if (pg.canvas || pg.rendering || st.destroyed) return;
      const cssWidth = pg.wrap.clientWidth;
      if (!cssWidth) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const viewport = pg.page.getViewport({ scale: (cssWidth / pg.width) * dpr });
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      pg.rendering = pg.page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise
        .then(() => {
          if (st.destroyed || !pg.visible) { canvas.width = 0; canvas.height = 0; return; }
          pg.wrap.appendChild(canvas);
          pg.canvas = canvas;
        })
        .catch(() => { /* a page that fails to draw stays blank */ })
        .finally(() => { pg.rendering = null; });
    }
    function observeAll() {
      if (st.observer) st.observer.disconnect();
      st.observer = new IntersectionObserver((entries) => {
        for (const e of entries) {
          const pg = st.pages[Number(e.target.dataset.n) - 1];
          pg.visible = e.isIntersecting;
          if (e.isIntersecting) render(pg); else release(pg);
        }
      }, { root: el, rootMargin: "900px 0px" });
      st.pages.forEach((pg) => st.observer.observe(pg.wrap));
    }

    const ready = (async () => {
      const lib = await loadLib();
      if (st.destroyed) return;
      st.task = lib.getDocument({ url, standardFontDataUrl: BASE + "standard_fonts/", isEvalSupported: false });
      st.doc = await st.task.promise;
      if (st.destroyed) { st.doc.destroy(); return; }
      el.innerHTML = "";
      for (let n = 1; n <= st.doc.numPages; n++) {
        const page = await st.doc.getPage(n);
        if (st.destroyed) return;
        const vp = page.getViewport({ scale: 1 });
        const wrap = document.createElement("div");
        wrap.className = "pdfv-page";
        wrap.dataset.n = n;
        wrap.style.aspectRatio = `${vp.width} / ${vp.height}`;
        wrap.setAttribute("aria-label", `Page ${n} of ${st.doc.numPages}`);
        el.appendChild(wrap);
        st.pages.push({ n, page, wrap, width: vp.width, canvas: null, rendering: null, visible: false });
      }
      observeAll();
      return st.doc.numPages;
    })();

    return {
      ready,
      zoom(delta) {
        st.zoom = Math.min(3, Math.max(1, Math.round((st.zoom + delta) * 4) / 4));
        el.style.setProperty("--pdfv-zoom", st.zoom);
        st.pages.forEach(release);
        observeAll(); // sizes changed: draw the visible pages again
        return st.zoom;
      },
      destroy() {
        st.destroyed = true;
        if (st.observer) st.observer.disconnect();
        st.pages.forEach(release);
        try { if (st.task) st.task.destroy(); } catch (e) { /* ignore */ }
        try { if (st.doc) st.doc.destroy(); } catch (e) { /* ignore */ }
      },
    };
  }

  window.AvalosPdf = { mount, loadLib };
})();
