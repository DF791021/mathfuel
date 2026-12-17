import { jsxLocPlugin } from "@builder.io/vite-plugin-jsx-loc";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import fs from "node:fs";
import path from "path";
import { defineConfig } from "vite";
import { isMathCoolEnabled } from "./shared/mathCoolRelease.js";
import { vitePluginManusRuntime } from "vite-plugin-manus-runtime";


const plugins = [react(), tailwindcss(), jsxLocPlugin(), vitePluginManusRuntime()];

export default defineConfig({
  define: { "import.meta.env.MF_ROVER_PREVIEW": JSON.stringify(isMathCoolEnabled(process.env)) },
  plugins: [
    ...plugins,
    process.env.VERCEL_ENV === "preview" && {
      name: "mathfuel-preview-campaign",
      transformIndexHtml(html: string) {
        const host = process.env.VERCEL_BRANCH_URL || process.env.VERCEL_URL;
        const title = "MathFuel · Ride with MathCool";
        const summary = "Take the wheel and teach a robot how to count. Try the rover mission, explore a family example or lead a five-minute class activity.";
        const tags = host && /^[a-z0-9-]+\.vercel\.app$/i.test(host)
          ? `<meta property="og:image" content="https://${host}/moon/ride.jpg" />
    <meta name="twitter:image" content="https://${host}/moon/ride.jpg" />
    <meta property="og:image:alt" content="A young explorer drives a rover with MathCool riding beside her." />`
          : "";
        return html
          .replace('<meta name="author" content="MathFuel" />', '<meta name="author" content="DBB Capital Ventures LLC" />')
          .replaceAll("MathFuel - Adaptive Math Practice for Young Learners", title)
          .replace(/(<meta (?:name="(?:twitter:)?description"|property="og:description") content=")[^"]*"/g, `$1${summary}"`)
          .replace("</head>", tags + "</head>");
      },
    },
    // Never emit a broken tracker URL when analytics is not configured.
    (!process.env.VITE_ANALYTICS_ENDPOINT || !process.env.VITE_ANALYTICS_WEBSITE_ID) && {
        name: "skip-unconfigured-preview-analytics",
        transformIndexHtml: {
          order: "pre",
          handler: (html: string) => html.replace(
            /<script\s+defer\s+src="%VITE_ANALYTICS_ENDPOINT%\/umami"\s+data-website-id="%VITE_ANALYTICS_WEBSITE_ID%"><\/script>/,
            ""
          ),
        },
      },
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "client", "src"),
      "@shared": path.resolve(import.meta.dirname, "shared"),
      "@assets": path.resolve(import.meta.dirname, "attached_assets"),
    },
  },
  envDir: path.resolve(import.meta.dirname),
  root: path.resolve(import.meta.dirname, "client"),
  publicDir: path.resolve(import.meta.dirname, "client", "public"),
  build: {
    outDir: path.resolve(import.meta.dirname, "dist/public"),
    emptyOutDir: true,
  },
  server: {
    host: true,
    allowedHosts: [
      ".manuspre.computer",
      ".manus.computer",
      ".manus-asia.computer",
      ".manuscomputer.ai",
      ".manusvm.computer",
      "localhost",
      "127.0.0.1",
    ],
    fs: {
      strict: true,
      deny: ["**/.*"],
    },
  },
});
