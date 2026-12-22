import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: { "/api/admin": process.env.COMPANY_API_ORIGIN ?? "http://127.0.0.1:4318" },
  },
  preview: {
    proxy: { "/api/admin": process.env.COMPANY_API_ORIGIN ?? "http://127.0.0.1:4318" },
  },
});
