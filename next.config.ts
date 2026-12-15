import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    // Photos are stored already resized (in Cloudflare R2, or still on Cloudinary for old links: see the loader), so nothing is converted on Vercel.
    loader: "custom",
    loaderFile: "./src/lib/image-loader.ts",
    // Fewer sizes means fewer different versions of each photo are ever created.
    deviceSizes: [480, 640, 828, 1080, 1200, 1440, 1920],
    imageSizes: [96, 192, 256, 384],
    remotePatterns: [
      { protocol: "https", hostname: "res.cloudinary.com" },
      { protocol: "https", hostname: "images.unsplash.com" },
    ],
  },
  async headers() {
    // Icons and fixed photos rarely change. Letting browsers keep them for a day stops every page view asking for them again.
    const keep = [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }];
    return [
      ...["/favicon.ico", "/icon.png", "/apple-icon.png", "/logo.svg", "/gifting/:path*", "/story/:path*"].map((source) => ({ source, headers: keep })),
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          {
            key: "Permissions-Policy",
            value: 'camera=(), microphone=(), geolocation=(), payment=(self "https://checkout.razorpay.com" "https://api.razorpay.com")',
          },
        ],
      },
    ];
  },
};

export default nextConfig;
