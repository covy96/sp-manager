import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Elenco dei file della build (JS/CSS) per il service worker: li salva sul
// telefono così l'app si apre anche senza campo (vedi public/firebase-messaging-sw.js).
function offlineAssets() {
  return {
    name: "asm-offline-assets",
    apply: "build",
    generateBundle(_opts, bundle) {
      const files = Object.keys(bundle)
        .filter((f) => /\.(js|css)$/.test(f) && f.startsWith("assets/"))
        .map((f) => `/${f}`);
      this.emitFile({ type: "asset", fileName: "offline-assets.json", source: JSON.stringify(files) });
    },
  };
}

export default defineConfig({
  plugins: [react(), offlineAssets()],
  test: {
    // I test unitari girano in ambiente node (logica pura, niente DOM).
    environment: "node",
    include: ["src/**/*.test.{js,jsx}"],
  },
});
