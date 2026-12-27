import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

function readAdminOrigin(file: URL) {
  try {
    return parseEnv(readFileSync(file, "utf8")).ADMIN_ORIGIN;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

export default defineConfig(({ command }) => {
  const plugins = [react()];
  if (command === "build") return { plugins };

  // Match the API's precedence: shell, API .env, Admin .env.
  const origin = process.env.ADMIN_ORIGIN
    ?? readAdminOrigin(new URL("../me-prompt-tec/.env", import.meta.url))
    ?? readAdminOrigin(new URL(".env", import.meta.url))
    ?? "http://127.0.0.1:4318";
  const address = URL.parse(origin);
  if (!address || address.protocol !== "http:"
    || !["127.0.0.1", "localhost"].includes(address.hostname)
    || address.port === "0" || address.origin !== origin.replace(/\/$/, "")) {
    throw new Error("ADMIN_ORIGIN สำหรับ Vite ต้องเป็น HTTP origin ในเครื่อง เช่น http://127.0.0.1:4318");
  }

  const local = {
    host: address.hostname,
    port: Number(address.port || 80),
    strictPort: true,
    proxy: { "/api/admin": process.env.COMPANY_API_ORIGIN ?? "http://127.0.0.1:4319" },
  };
  return { plugins, server: local, preview: local };
});
