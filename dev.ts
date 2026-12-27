import { fork } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { companyApiAddress } from "./dev-env.ts";

async function localApiRunning(origin: string) {
  let response: Response;
  try {
    response = await fetch(origin + "/api/admin/session?optional=1", {
      signal: AbortSignal.timeout(3000),
      redirect: "error",
    });
  } catch (error) {
    const cause = error instanceof Error ? error.cause : null;
    const failures = cause instanceof AggregateError ? cause.errors : [cause];
    if (failures.length && failures.every(failure =>
      failure instanceof Error && "code" in failure && failure.code === "ECONNREFUSED")) return false;
    throw new Error(`ติดต่อ Admin API ที่ ${origin} ไม่ได้`, { cause: error });
  }
  if (response.status === 200 && (await response.json().catch(() => undefined)) === null) return true;
  throw new Error(`${origin} ไม่ตอบตามรูปแบบของ Admin API ตรวจสอบ ${origin}/health และโปรเซสที่ใช้พอร์ตนี้`);
}

async function startLocalApi({ hostname, port }: URL) {
  const cwd = new URL("../me-prompt-tec/", import.meta.url);
  if (!existsSync(new URL("apps/api/server.ts", cwd))) {
    throw new Error("ไม่พบ ../me-prompt-tec ให้เปิด API แยกหรือกำหนด COMPANY_API_ORIGIN");
  }
  const api = fork("apps/api/server.ts", ["--admin-dev"], {
    cwd,
    execArgv: ["--env-file-if-exists=.env"],
    env: { ...process.env, HOST: hostname, PORT: port || "80" },
  });
  api.once("exit", (code, signal) => {
    console.error("Admin API หยุดทำงาน", signal ?? code);
    process.exit(code || 1);
  });
  // The child closes its database on IPC disconnect, including when Vite quits.
  const [message] = await once(api, "message", { signal: AbortSignal.timeout(45000) });
  if (message !== "ready") throw new Error("Admin API ยังไม่พร้อม");
}

async function dev() {
  const infoOnly = process.argv.slice(2).some(arg => ["--help", "-h", "--version", "-v"].includes(arg));
  if (!infoOnly) {
    const address = companyApiAddress();
    const { origin } = address;
    // Vite also reads this value when its config is reloaded during development.
    process.env.ME_PROMPT_ADMIN_DEV_API_ORIGIN = origin;
    if (address.protocol === "http:" && ["127.0.0.1", "localhost"].includes(address.hostname)) {
      if (!(await localApiRunning(origin))) await startLocalApi(address);
      const response = await fetch(origin + "/health", {
        signal: AbortSignal.timeout(5000),
        redirect: "error",
      }).catch(() => undefined);
      if (!response?.ok) throw new Error(`Admin API ยังไม่พร้อม ตรวจสอบ ${origin}/health`);
      console.log(`Admin API พร้อมที่ ${origin}`);
    }
  }

  // Keep the normal Vite CLI, including command-line overrides and shortcuts.
  await import(new URL("./node_modules/vite/bin/vite.js", import.meta.url).href);
}

if (import.meta.main) await dev();
