import { defineConfig } from "vite";
import { api } from "./server.ts";
export default defineConfig({
  plugins: [
    {
      name: "local-api",
      configureServer(server) {
        server.middlewares.use(async (req, res, next) => {
          if (!req.url?.startsWith("/api/")) return next();
          try {
            let body = "";
            for await (const chunk of req) body += chunk;
            const r = await api(
              req.url,
              req.method!,
              req.headers.authorization?.slice(7) || "",
              body,
            );
            res.writeHead(r.statusCode, r.headers);
            res.end(r.body);
          } catch {
            res.writeHead(500);
            res.end();
          }
        });
      },
    },
  ],
});
