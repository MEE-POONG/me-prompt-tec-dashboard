import { useState } from "react";
import { ApiError, errorMessage } from "./api.ts";
import type { Session } from "./permissions.ts";

export const expressPath = "company/ai-express";
export type PanelProps = { session: Session; onSessionExpired: () => void };
export const softwareStatuses = {
  pending: "รอตรวจสอบ", reviewing: "กำลังตรวจสอบ",
  reviewed: "ตรวจแล้ว · ผ่าน", risk: "ไม่ผ่าน · พบความเสี่ยง",
};
export const promptStatuses = { pending: "รอตรวจสอบ", approved: "อนุมัติและเผยแพร่", rejected: "ไม่ผ่านการคัดเลือก" };

export type VersionReview = {
  version: string;
  status: keyof typeof softwareStatuses;
  note: string;
  reviewedAt: string | null;
  sha: string | null;
};
export type Software = Omit<VersionReview, "sha"> & {
  id: string;
  revision: string;
  title: string;
  repo: string;
  sourceUrl: string | null;
  detail: string;
  email: string;
  submittedAt?: string;
  published: boolean;
  history: VersionReview[];
  report: {
    sha: string;
    ref: string;
    at: string;
    truncated: boolean;
    files: string[];
    candidates: number;
    failed: number;
    flags: { path: string; line: number; reason: string }[];
  } | null;
};
export type PromptPost = {
  id: string;
  revision: string;
  title: string;
  category: string;
  author: string;
  email: string;
  prompt: string;
  result: string;
  resultUrl: string | null;
  imageAlt: string | null;
  donation: { bank: string; holder: string; account: string } | null;
  status: keyof typeof promptStatuses;
  reviewNote: string;
  submittedAt: string | null;
  reviewedAt: string | null;
};

export function useExpressAction(onSessionExpired: () => void) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  async function run(label: string, action: () => Promise<void>) {
    if (busy) return;
    setBusy(label);
    setError("");
    try {
      await action();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onSessionExpired();
      else setError(errorMessage(err));
    } finally {
      setBusy("");
    }
  }
  return { busy, error, run };
}
