import { sections } from "./collections.ts";

export type Action = "view" | "create" | "edit" | "delete";
export type Page = keyof typeof sections;
export type Grants = Partial<Record<Page, Action[]>>;
export type Role = {
  id: string;
  department: string;
  position: string;
  rank: number;
  grants: Grants;
};
export type Member = {
  id: string;
  name: string;
  email: string;
  roleId: string | null;
  status: string;
  root: boolean;
  sortOrder: number | null;
};
export type DepartmentRole = Omit<Role, "grants">;
export type DirectoryMember = Member & { role: DepartmentRole | null; canManage: boolean };
export type Directory = { members: DirectoryMember[]; roleOptions: DepartmentRole[] };
export const rankLabels: Record<number, string> = { 1: "หัวหน้าแผนก", 2: "รองหัวหน้าแผนก", 3: "พนักงาน" };
export interface Session {
  member: Member;
  role: DepartmentRole | null;
  grants: Grants;
  rank: number | null;
}
export const actionLabels: Record<Action, string> = {
  view: "ดู",
  create: "เพิ่ม",
  edit: "แก้ไข",
  delete: "ลบ",
};
export const statuses: Record<string, string> = {
  pending: "รออนุมัติ",
  approved: "อนุมัติแล้ว",
  suspended: "ระงับสิทธิ์",
};
export const permission = (s: Session, page: Page, a: Action) =>
  s.member.root ||
  (s.member.status === "approved" && !!s.grants[page]?.includes(a));
export const pages = Object.keys(sections) as Page[];
export const actions = Object.keys(actionLabels) as Action[];
