/** @type {import('next').NextConfig} */
const nextConfig = {
  // Dev-only badge: keep it off the sidebar's collapse button (bottom-left).
  devIndicators: { position: "bottom-right" },
  // Route handlers run on the Node.js runtime (livekit-server-sdk needs Node APIs).
  // The PDF report reads font files at runtime, so ship them with the export route: ours, and
  // pdfkit's built-in standard fonts, which it loads by path on every document (react-pdf nests
  // its own pdfkit, hence the **). The file tracer can't see either.
  outputFileTracingIncludes: {
    "/api/sessions/[id]/export": ["./lib/fonts/*.ttf", "./node_modules/**/pdfkit/js/standard-fonts/**"],
  },
  serverExternalPackages: ["@react-pdf/renderer"],
  experimental: {
    serverActions: { bodySizeLimit: "5mb" },
  },
};

export default nextConfig;
