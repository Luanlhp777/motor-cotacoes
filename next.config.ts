import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // O caminho da proposta contém uma credencial de acesso por posse.
  // Os argumentos das ações podem conter credenciais de provisionamento.
  logging: { serverFunctions: false, incomingRequests: { ignore: [/\/proposta\//] } },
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
