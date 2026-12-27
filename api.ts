import { useEffect, useState } from "react";

export interface ApiOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  data?: unknown;
  signal?: AbortSignal;
}

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export async function api<T = unknown>(path: string, { method = "GET", data, signal }: ApiOptions = {}): Promise<T | null> {
  const response = await fetch(`/api/admin/${path}`, {
    method, signal, headers: data ? { "Content-Type": "application/json" } : {},
    body: data ? JSON.stringify(data) : undefined,
  });
  if (!response.ok) {
    if (path.startsWith("company/ai-express/") && [400, 409, 422, 502].includes(response.status)) {
      const detail: { error?: unknown; fields?: unknown } | null = await response.json().catch(() => null);
      if (typeof detail?.error === "string" && !detail.fields) throw new ApiError(response.status, detail.error);
    }
    if (path === "projects" || path.startsWith("projects/")) {
      const detail: { code?: unknown; reference?: unknown } | null = await response.json().catch(() => null);
      const messages: Record<string, string> = {
        RESOURCE_NOT_CONFIGURED: "ยังไม่ได้ตั้งค่า ME Resource สำหรับอัปโหลดรูป",
        RESOURCE_UPLOAD_UNAVAILABLE: "ME Resource ยังรับไฟล์ไม่ได้ กรุณาติดต่อผู้ดูแลหากยังเกิดซ้ำ",
        RESOURCE_UPLOAD_UNCONFIRMED: "ยังยืนยันผลอัปโหลดรูปกับ ME Resource ไม่ได้ กรุณาแจ้งผู้ดูแลให้ตรวจสอบก่อนลองใหม่",
        RESOURCE_IMAGE_REJECTED: "ME Resource ปฏิเสธไฟล์ กรุณาเลือกไฟล์รูปอีกครั้ง",
        RESOURCE_IMAGE_TOO_LARGE: "ไฟล์รูปมีขนาดเกินที่ ME Resource รองรับ กรุณาลดขนาดรูป",
      };
      if (typeof detail?.code === "string" && Object.hasOwn(messages, detail.code)) {
        const reference = typeof detail.reference === "string" && /^[a-f0-9-]{36}$/i.test(detail.reference)
          ? ` (เลขอ้างอิง ${detail.reference})` : "";
        throw new ApiError(response.status, messages[detail.code] + reference);
      }
    }
    const messages: Record<number, string> = {
      400: "กรุณาตรวจรูปแบบข้อมูลและช่องที่จำเป็น",
      401: "กรุณาเข้าสู่ระบบอีกครั้ง",
      502: "เชื่อมต่อ API ไม่ได้ กรุณาตรวจสอบว่าเซิร์ฟเวอร์เปิดอยู่",
      503: "บริการยังไม่พร้อม กรุณาลองใหม่อีกครั้ง",
      403: "บัญชีนี้ไม่มีสิทธิ์ทำรายการ หรือเปิดหลังบ้านผ่านที่อยู่ไม่ตรงกับที่ตั้งไว้",
      404: "ไม่พบข้อมูลรายการนี้",
      409: "บันทึกไม่ได้ ข้อมูลอาจซ้ำ มีการใช้งานอยู่ หรือรายการที่อ้างถึงเปลี่ยนไป",
      413: "ไฟล์รูปมีขนาดใหญ่เกินไป กรุณาลดขนาดหรือแบ่งบันทึก",
      422: path.startsWith("website-content/")
        ? "เปิดไฟล์รูปไม่ได้ กรุณาเลือกไฟล์ตามชนิดที่ระบุและมีขนาดไม่เกิน 4,096 × 4,096 พิกเซล หาก GIF มีหลายเฟรมให้ลดขนาดหรือจำนวนเฟรม"
        : path === "company"
        ? "อ่านโลโก้ไม่ได้ กรุณาใช้ PNG หรือ GIF ที่เปิดได้ ขนาดไม่เกิน 4,096 × 4,096 พิกเซล หาก GIF มีหลายเฟรมให้ลดขนาดหรือจำนวนเฟรม"
        : "อ่านรูปไม่ได้ กรุณาเลือก JPG, PNG หรือ WebP ที่เปิดดูได้และมีขนาดไม่เกิน 40 ล้านพิกเซล",
      429: "มีคำขอมากเกินไป กรุณารอสักครู่แล้วลองอีกครั้ง",
    };
    throw new ApiError(response.status, messages[response.status] || "โหลดหรือบันทึกข้อมูลไม่ได้ กรุณาลองอีกครั้ง");
  }
  return response.status === 204 ? null : response.json();
}

export function dateTime(value: string) {
  return new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok" }).format(new Date(value));
}

export function useLoad<T>(path: string, onSessionExpired: () => void) {
  const [result, setResult] = useState<{ path: string; data: T | null; error: string; loading: boolean }>({ path, data: null, error: "", loading: true });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setResult((previous) => ({ path, data: previous.path === path ? previous.data : null, error: "", loading: true }));
    api<T>(path, { signal: controller.signal }).then((data) => {
      if (!controller.signal.aborted) setResult({ path, data, error: "", loading: false });
    }).catch((err: unknown) => {
      if (controller.signal.aborted) return;
      if (err instanceof ApiError && err.status === 401) onSessionExpired();
      else {
        const transient = !(err instanceof ApiError) || err.status >= 500;
        setResult(previous => ({ path, data: transient && previous.path === path ? previous.data : null, error: errorMessage(err), loading: false }));
      }
    });
    return () => controller.abort();
  }, [path, revision, onSessionExpired]);
  const visible = result.path === path ? result : { data: null, error: "", loading: true };
  return {
    ...visible,
    reload: () => setRevision((value) => value + 1),
    replaceData: (data: T | null) => setResult({ path, data, error: "", loading: false }),
  };
}
