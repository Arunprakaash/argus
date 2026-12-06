/** @type {import('next').NextConfig} */
const nextConfig = {
  // Dev-only badge: keep it off the sidebar's collapse button (bottom-left).
  devIndicators: { position: "bottom-right" },
  // Route handlers run on the Node.js runtime (livekit-server-sdk needs Node APIs).
  experimental: {
    serverActions: { bodySizeLimit: "5mb" },
  },
};

export default nextConfig;
