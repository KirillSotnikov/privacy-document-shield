import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Content-Security-Policy for the production build (vite build / vite preview).
 *
 * - connect-src 'self': the page and its workers may only fetch same-origin
 *   resources (OCR worker/core/traineddata, PDF.js worker/fonts/wasm).
 * - 'wasm-unsafe-eval': required to compile the Tesseract and PDF.js WebAssembly.
 *   No 'unsafe-eval' is granted.
 * - The dev server is excluded because Vite's HMR/React Refresh preamble needs
 *   inline scripts and a WebSocket; network tests therefore run against the
 *   production build.
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self'",
  "connect-src 'self'",
  "img-src 'self' blob: data:",
  "style-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-src 'none'",
].join('; ');

function cspPlugin(): Plugin {
  return {
    name: 'pds-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(
        '<meta charset="UTF-8" />',
        `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CONTENT_SECURITY_POLICY}" />`,
      );
    },
  };
}

export default defineConfig({
  plugins: [react(), cspPlugin()],
  // Loopback only: the app is never exposed on a LAN interface by default.
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true },
  build: { target: 'es2022', sourcemap: false },
});
