import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // O caminho da proposta contém uma credencial de acesso por posse.
  logging: { incomingRequests: { ignore: [/\/proposta\//] } },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
