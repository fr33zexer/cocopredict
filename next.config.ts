import type { NextConfig } from "next";

// Addresses used before the site had a top navigation. Query strings are carried over.
const moved: Array<[source: string, destination: string]> = [
  ["/app", "/"],
  ["/app/predict", "/prediksi"],
  ["/app/data", "/data"],
  ["/app/models", "/model"],
  ["/app/methodology", "/metodologi"],
  ["/app/history", "/riwayat"],
  ["/login", "/masuk"],
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  serverExternalPackages: ["postgres"],
  // The methodology page reads data/provenance (metadata only) at request time.
  outputFileTracingIncludes: { "/metodologi": ["./data/provenance/cleaning_log.csv", "./data/provenance/data_dictionary.csv"] },
  async redirects() {
    return moved.map(([source, destination]) => ({ source, destination, permanent: true }));
  },
  // Fixed security headers. Content-Security-Policy needs a per-request nonce: see src/proxy.ts.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
