import type { NextConfig } from "next";

/**
 * STATIC_EXPORT=1 يبني نسخة ثابتة (GitHub Pages) دون مسار /api،
 * ويضبط basePath من NEXT_PUBLIC_BASE_PATH (مثل /arabic-doc-auditor).
 */
const isStatic = process.env.STATIC_EXPORT === "1";
const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";

const nextConfig: NextConfig = {
  ...(isStatic ? { output: "export" as const, trailingSlash: true, images: { unoptimized: true } } : {}),
  ...(basePath ? { basePath } : {}),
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
