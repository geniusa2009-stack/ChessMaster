// Content-Security-Policy, built per request. Next.js starts every page with inline scripts, so they need a nonce:
// with a bare "script-src 'self'" the browser blocks them and no page ever becomes interactive.
export function contentSecurityPolicy(nonce: string, supabaseUrl: string, dev = process.env.NODE_ENV !== "production"): string {
  let backend = "";
  try { const u = new URL(supabaseUrl); backend = ` ${u.origin} ${u.protocol === "https:" ? "wss" : "ws"}://${u.host}`; } catch { /* not configured */ }
  return [
    "default-src 'self'",
    // Stockfish runs as a Web Worker + wasm from /public.
    `script-src 'self' 'nonce-${nonce}' 'wasm-unsafe-eval'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "worker-src 'self' blob:",
    `connect-src 'self' https://*.supabase.co wss://*.supabase.co${backend}`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
}
