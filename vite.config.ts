import { basename } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { companyApiAddress, readEnvFile } from "./dev-env.ts";

export default defineConfig(({ command }) => {
  const plugins = [react()];
  if (command === "build") return { plugins };

  // Match the API's precedence: shell, API .env, Admin .env.
  const origin = process.env.ADMIN_ORIGIN
    ?? readEnvFile(new URL("../me-prompt-tec/.env", import.meta.url)).ADMIN_ORIGIN
    ?? readEnvFile(new URL(".env", import.meta.url)).ADMIN_ORIGIN
    ?? "http://127.0.0.1:4318";
  const address = URL.parse(origin);
  if (!address || address.protocol !== "http:"
    || !["127.0.0.1", "localhost"].includes(address.hostname)
    || address.port === "0" || address.origin !== origin.replace(/\/$/, "")) {
    throw new Error("ADMIN_ORIGIN สำหรับ Vite ต้องเป็น HTTP origin ในเครื่อง เช่น http://127.0.0.1:4318");
  }

  // An already-running launcher may reload this config before it has the pinned API origin.
  const launchedFromAdmin = basename(process.argv[1] ?? "") === "dev.ts";
  const local = {
    host: address.hostname,
    port: Number(address.port || 80),
    strictPort: true,
    proxy: { "/api/admin": companyApiAddress(launchedFromAdmin).origin },
  };
  return { plugins, server: local, preview: local };
});
