import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

export function readEnvFile(file: URL) {
  try {
    return parseEnv(readFileSync(file, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
}

function siteApiOrigin() {
  return readEnvFile(new URL("../me-prompt-tec/apps/site/.env", import.meta.url)).COMPANY_API_ORIGIN?.trim();
}

export function companyApiAddress(preferSiteConfig = false) {
  const environmentOrigin = process.env.COMPANY_API_ORIGIN?.trim();
  const origin = process.env.ME_PROMPT_ADMIN_DEV_API_ORIGIN
    || (preferSiteConfig ? siteApiOrigin() || environmentOrigin : environmentOrigin || siteApiOrigin())
    || "http://127.0.0.1:4319";
  const address = URL.parse(origin);
  if (!address || !["http:", "https:"].includes(address.protocol)
    || address.username || address.password || address.pathname !== "/"
    || address.search || address.hash || address.port === "0") {
    throw new Error("COMPANY_API_ORIGIN ต้องเป็น HTTP หรือ HTTPS origin เช่น http://127.0.0.1:4319");
  }
  return address;
}
