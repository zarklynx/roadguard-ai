// Runs the photo validation check inside `npm run dev`, so there is no second program to start.
//
// 1. In vite.config.js add:   import photoCheck from "./photo-check-plugin.mjs";
//                             ...and put photoCheck() in the plugins list: plugins: [react(), photoCheck()]
// 2. In the web app's .env add:   GEMINI_API_KEY=your-key
//                                 VITE_AI_API_URL=http://localhost:5173     (same address as your dev site)
// 3. Restart `npm run dev`.
// (FIREBASE_API_KEY is taken from VITE_FIREBASE_API_KEY automatically. GEMINI_API_KEY has no VITE_ prefix,
//  so it is never sent to the browser.)  This is for development; for a live site deploy the /server folder.
import path from "node:path";

export default function photoCheck() {
  return {
    name: "roadguard-photo-check",
    async configureServer(devServer) {
      const server = await import("./server/index.js");
      const root = devServer.config.root || process.cwd();
      for (const f of [".env.local", ".env", ".env.development.local", ".env.development"]) {
        server.loadEnvFile(path.join(root, f));
      }
      process.env.FIREBASE_API_KEY ||= process.env.VITE_FIREBASE_API_KEY;
      server.reloadConfig();
      const { handler } = server;
      devServer.middlewares.use((req, res, next) => {
        const url = (req.url || "").split("?")[0];
        if (url === "/api/validate-photo" || url === "/health-photo-check") {
          if (url === "/health-photo-check") req.url = "/health";
          return handler(req, res);
        }
        next();
      });
      console.log("  RoadGuard photo check active at /api/validate-photo" + (process.env.GEMINI_API_KEY ? "" : "  (GEMINI_API_KEY missing in .env!)"));
    },
  };
}
