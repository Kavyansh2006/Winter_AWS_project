import { defineConfig } from "vite";
import { MAX_BODY_BYTES, extractBearerToken } from "./backend/http.ts";
import { api } from "./server.ts";

export default defineConfig({
  base: "./",
  plugins: [
    {
      name: "local-api",
      configureServer(server) {
        server.middlewares.use(async (req, res, next) => {
          if (!req.url?.startsWith("/api/")) return next();
          try {
            const chunks: Buffer[] = [];
            let totalBytes = 0;
            for await (const chunk of req) {
              const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
              totalBytes += buf.byteLength;
              if (totalBytes > MAX_BODY_BYTES) {
                res.writeHead(413, {
                  "content-type": "application/json; charset=utf-8",
                  "x-content-type-options": "nosniff",
                });
                res.end(
                  JSON.stringify({
                    error: `Request body exceeds ${MAX_BODY_BYTES} bytes.`,
                    code: "PAYLOAD_TOO_LARGE",
                  }),
                );
                return;
              }
              chunks.push(buf);
            }
            const body = Buffer.concat(chunks).toString("utf8");
            const token = extractBearerToken(req.headers);
            const clientKey = req.socket?.remoteAddress || "local";
            const r = await api(
              req.url,
              req.method || "GET",
              token,
              body,
              clientKey,
            );
            res.writeHead(r.statusCode, r.headers);
            res.end(r.body);
          } catch {
            res.writeHead(500, {
              "content-type": "application/json; charset=utf-8",
              "x-content-type-options": "nosniff",
            });
            res.end(
              JSON.stringify({
                error: "Local API middleware error",
                code: "INTERNAL_ERROR",
              }),
            );
          }
        });
      },
    },
  ],
});
