// Esc chiude il popup in primo piano, in tutta l'app.
// I popup sono overlay fissi a tutto schermo con onClick sullo sfondo che chiude:
// su Esc "clicchiamo" lo sfondo del popup più in alto. I popup che gestiscono già
// Esc da soli (useEscKey) non ne risentono: chiudere due volte lo stesso è innocuo.
function overlayInCima() {
  const vw = window.innerWidth, vh = window.innerHeight;
  let migliore = null, zMax = -Infinity;
  document.querySelectorAll('[style*="position: fixed"]').forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.width < vw - 2 || r.height < vh - 2 || r.left > 1 || r.top > 1) return;
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || cs.pointerEvents === "none") return;
    const bg = cs.backgroundColor;
    if (!bg || bg === "transparent" || bg === "rgba(0, 0, 0, 0)") return;
    if (!el.children.length) return;
    const z = parseInt(cs.zIndex, 10);
    const zz = Number.isNaN(z) ? 0 : z;
    if (zz < 40) return;
    if (zz >= zMax) { zMax = zz; migliore = el; }
  });
  return migliore;
}

if (typeof window !== "undefined" && !window.__asmEscPopup) {
  window.__asmEscPopup = true;
  window.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    const el = overlayInCima();
    if (el) el.click();
  });
}
