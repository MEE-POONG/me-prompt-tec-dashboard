import { BriefcaseBusiness, Building2, FolderKanban, GraduationCap, Handshake, LayoutTemplate, Mail, Network, UsersRound } from "lucide-react";

export interface FieldDefinition {
  key: string;
  label: string;
  type: "text" | "textarea" | "slug" | "number" | "url" | "checkbox" | "date" | "select" | "tel" | "email";
  required: boolean;
  placeholder?: string;
  defaultValue?: string;
  options?: [string, string][];
}

export interface ContentSection {
  label: string;
  icon: typeof Building2;
  fields: FieldDefinition[];
  singular?: string;
  name?: "title" | "display_name" | "name";
  members?: "contributors" | "members";
  memberLabel?: string;
}

const field = (key: string, label: string, type: FieldDefinition["type"] = "text", required = false): FieldDefinition => ({ key, label, type, required });
const slug = field("slug", "ชื่อใน URL (a–z, 0–9 และขีดกลาง)", "slug", true);
const order = field("display_order", "ลำดับแสดง", "number");
const name = field("name", "ชื่อ", "text", true);
const description = field("description", "รายละเอียด", "textarea");
const summary = field("summary", "สรุป", "textarea");
const logo = field("logo_url", "URL โลโก้", "url");
const logoAlt = field("logo_alt", "คำอธิบายโลโก้");
const website = field("website_url", "เว็บไซต์", "url");

export type ContentSectionKey = keyof typeof englishKeys;
type Sections = Record<ContentSectionKey, ContentSection> & {
  "internship-applications": Pick<ContentSection, "label" | "icon">;
  "website-content": Pick<ContentSection, "label" | "icon">;
};

export const sections: Sections = {
  company: { label: "ข้อมูลบริษัท", singular: "ข้อมูลบริษัท", icon: Building2, fields: [
    logo,
    name, field("headline", "หัวข้อหลัก"), field("headline_accent", "คำเน้นไล่สีในหัวข้อ"),
    { ...summary, required: true }, description, logoAlt,
    field("contact_email", "อีเมลติดต่อ (สาธารณะ)", "email"),
    field("contact_phone", "เบอร์โทรติดต่อ (สาธารณะ)", "tel"),
    field("contact_address", "ที่อยู่บริษัท (สาธารณะ)", "textarea"),
    field("contact_url", "ลิงก์ติดต่อเพิ่มเติม (สาธารณะ)", "url"),
  ] },
  "website-content": { label: "จัดการข้อมูลหน้าเว็บ", icon: LayoutTemplate },
  projects: { label: "ผลงาน", singular: "โปรเจกต์", icon: FolderKanban, name: "title", members: "contributors",
    memberLabel: "ผู้ร่วมพัฒนา", fields: [
      field("title", "ชื่อที่แสดงบนเว็บไซต์", "text", true), { ...slug, placeholder: "เช่น me-doc" },
      { ...summary, placeholder: "แนะนำโปรเจกต์สั้น ๆ สำหรับการ์ดผลงาน" },
      { ...description, placeholder: "อธิบายว่าโปรเจกต์นี้ช่วยใครและใช้งานอย่างไร" },
      field("cover_url", "URL ภาพหน้าปก", "url"), field("cover_alt", "คำอธิบายภาพหน้าปก"),
      { ...field("project_url", "เว็บไซต์โปรเจกต์", "url"), placeholder: "https://…" }, order, field("featured", "ปักไว้หน้าแรก", "checkbox"),
    ] },
  people: { label: "ทีมงาน", singular: "บุคลากร", icon: UsersRound, name: "display_name", fields: [
    field("display_name", "ชื่อที่แสดง", "text", true), slug, field("title", "ตำแหน่ง"),
    field("biography", "แนะนำตัว", "textarea"), field("photo_url", "URL รูปบุคคล", "url"),
    field("photo_alt", "คำอธิบายรูป"), order, field("is_staff", "แสดงในรายชื่อบุคลากร", "checkbox"),
  ] },
  cohorts: { label: "รุ่นฝึกงาน", singular: "รุ่นฝึกงาน", icon: GraduationCap, name: "name", members: "members",
    memberLabel: "สมาชิกรุ่น", fields: [name, slug, description,
      field("starts_on", "วันที่เริ่ม", "date", true), field("ends_on", "วันที่สิ้นสุด", "date")] },
  partners: { label: "พันธมิตร", singular: "พันธมิตร", icon: Handshake, name: "name",
    fields: [name, logo, logoAlt, website, description, order] },
  services: { label: "บริการ", singular: "บริการ", icon: BriefcaseBusiness, name: "name", fields: [
    name, description, website, order,
    { ...field("icon", "ไอคอน", "select"), defaultValue: "web", options: [
      ["web", "เว็บไซต์"], ["systems", "ระบบงาน"], ["integration", "เชื่อมต่อระบบ"], ["support", "การดูแล"],
    ] },
  ] },
  "network-nodes": { label: "โครงข่าย", singular: "จุดในโครงข่าย", icon: Network, name: "name",
    fields: [name, description, website, order] },
  "internship-applications": { label: "ใบสมัครฝึกงาน", icon: Mail },
};

export const applicationLabels = {
  received: "รับเรื่องแล้ว", reviewing: "กำลังตรวจ", accepted: "พิจารณาผ่าน", closed: "ปิดเรื่อง",
};

export const englishKeys = {
  company: ["name", "headline", "headline_accent", "summary", "description", "logo_alt", "contact_address"],
  projects: ["title", "summary", "description", "cover_alt"],
  people: ["display_name", "title", "biography", "photo_alt"],
  cohorts: ["name", "description"],
  partners: ["name", "description", "logo_alt"],
  services: ["name", "description"],
  "network-nodes": ["name", "description"],
};
