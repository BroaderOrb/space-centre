import { serve } from "@hono/node-server";
import { createFullApp, createPublicApp } from "./app.js";
import { loadCommittedOpenApi } from "./openapi.js";

const PUBLIC_PORT = Number(process.env.PORT ?? 8080);
const FULL_PORT = Number(process.env.INTERNAL_PORT ?? 8081);

/** Dual listen in the Fly image / NODE_ENV=production. Local is one process. */
function dualListen(): boolean {
  if (process.env.SC_LISTEN === "dual") return true;
  if (process.env.SC_LISTEN === "local") return false;
  return Boolean(process.env.FLY_APP_NAME) || process.env.NODE_ENV === "production";
}

if (
  (Boolean(process.env.FLY_APP_NAME) || process.env.NODE_ENV === "production") &&
  !process.env.API_KEY_HASH_PEPPER
) {
  throw new Error("API_KEY_HASH_PEPPER is required in production");
}

const openapi = loadCommittedOpenApi();
const publicApp = createPublicApp(openapi);
const fullApp = createFullApp(openapi);

if (dualListen()) {
  // Prod: :8080 public-only (Anycast). :8081 full app via 6PN / fly proxy only.
  // Not published on Fly Proxy — public and Flycast IPs share one port map.
  // Bind :: so 6PN IPv6 reaches the process (0.0.0.0 is IPv4-only).
  serve({ fetch: publicApp.fetch, port: PUBLIC_PORT, hostname: "::" });
  serve({ fetch: fullApp.fetch, port: FULL_PORT, hostname: "::" });
  process.stdout.write(
    `${JSON.stringify({
      service: "api",
      msg: "listening",
      public: { port: PUBLIC_PORT, tree: "public" },
      internal: { port: FULL_PORT, tree: "full" },
    })}\n`,
  );
} else {
  serve({ fetch: fullApp.fetch, port: PUBLIC_PORT, hostname: "127.0.0.1" });
  process.stdout.write(
    `${JSON.stringify({
      service: "api",
      msg: "listening",
      bind: `127.0.0.1:${PUBLIC_PORT}`,
      tree: "full",
    })}\n`,
  );
}
