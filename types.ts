import type { applicationLabels } from "./collections.ts";

export interface Member {
  person_id: string;
  role: string;
  role_en?: string;
}

export interface ContentRow {
  [field: string]: unknown;
  id: string;
  title?: string;
  name?: string;
  display_name?: string;
  published_at?: string | null;
  updated_at: string;
  english?: Record<string, string>;
  content_blocks?: ProjectBlock[] | null;
  contributors?: Member[];
  members?: Member[];
}

export type ProjectBlock =
  | { type: "text"; text: string; text_en: string }
  | { type: "image"; url: string; alt: string; alt_en: string };

export interface Person {
  id: string;
  display_name: string;
  is_staff: boolean;
}

export interface Application {
  id: string;
  status: keyof typeof applicationLabels;
  applicant_name: string;
  email: string;
  school: string;
  interest_area: string;
  portfolio_url: string | null;
  submitted_at: string;
}

export interface NetworkEdge {
  source_id: string;
  target_id: string;
  label: string;
  label_en: string;
}
