import { Fragment, useState } from "react";
import { ChevronDown, Pencil, Plus, Trash2, UserPlus } from "lucide-react";
import { api, useLoad } from "./api.ts";
import { FormDialog, DeleteDialog, mutate } from "./dialogs.tsx";
import { Avatar, Retry, SearchBox, Skeleton } from "./ui.tsx";
import { PermissionTable } from "./profile.tsx";
import { pages, rankLabels, statuses, type Action, type Grants, type Role, type Page, type Session,
  type DepartmentRole, type Directory, type DirectoryMember } from "./permissions.ts";

function DepartmentFilter({ departments, value, onChange }: {
  departments: string[]; value: string; onChange: (value: string) => void;
}) {
  return <select aria-label="กรองแผนก" value={value} onChange={e => onChange(e.target.value)}>
    <option value="">ทุกแผนก</option>
    {departments.map(d => <option key={d}>{d}</option>)}
  </select>;
}

function Rank({ rank }: { rank: number }) {
  return <span className={"status rank-" + rank}>{rankLabels[rank]}</span>;
}

function matches(query: string, ...fields: (string | undefined)[]) {
  return fields.join(" ").toLowerCase().includes(query.trim().toLowerCase());
}

type Props = { onSessionExpired: () => void };
function RoleEditor({
  role,
  departments,
  onClose,
  reload,
}: {
  role: Role | null;
  departments: string[];
  onClose: () => void;
  reload: () => void;
}) {
  const [grants, setGrants] = useState<Grants>(role?.grants ?? {});
  function toggle(page: Page, action: Action, checked: boolean) {
    const current = new Set(grants[page]);
    if (checked) {
      current.add("view");
      current.add(action);
    } else if (action === "view") current.clear();
    else current.delete(action);
    setGrants({ ...grants, [page]: Array.from(current) });
  }
  return (
    <FormDialog
      title={role ? "แก้ไขสิทธิ์ตำแหน่ง" : "เพิ่มแผนกและตำแหน่ง"}
      onClose={onClose}
      onSave={(f) =>
        mutate(
          role ? "roles/" + role.id : "roles",
          role ? "PUT" : "POST",
          {
            department: f.get("department"),
            position: f.get("position"),
            rank: Number(f.get("rank")),
            grants,
          },
          reload,
        )
      }
    >
      <label className="editor-field">
        แผนก
        <input
          name="department"
          list="existing-departments"
          placeholder="เลือกหรือพิมพ์ชื่อแผนกใหม่"
          defaultValue={role?.department}
          required
          maxLength={120}
        />
        <datalist id="existing-departments">{departments.map(d => <option key={d} value={d} />)}</datalist>
      </label>
      <label className="editor-field">
        ตำแหน่ง
        <input
          name="position"
          defaultValue={role?.position}
          required
          maxLength={120}
        />
      </label>
      <label className="editor-field">
        ระดับสิทธิ์ในแผนก
        <select name="rank" defaultValue={role?.rank ?? 3}>
          {Object.entries(rankLabels).map(([n, label]) => <option key={n} value={n}>{n} · {label}</option>)}
        </select>
        <small>หัวหน้าและรองจัดการสมาชิกในแผนกที่ระดับเท่ากันหรือต่ำกว่า พนักงานแก้ชื่อของตัวเองได้</small>
      </label>
      <fieldset className="grant-fields">
        <legend>สิทธิ์ตามหน้า</legend>
        <PermissionTable grants={grants} toggle={toggle} />
      </fieldset>
    </FormDialog>
  );
}

export function Roles({ onSessionExpired }: Props) {
  const { data, reload, error, loading } = useLoad<Role[]>("roles", onSessionExpired);
  const [edit, setEdit] = useState<{ role: Role | null } | null>(null);
  const [del, setDel] = useState<Role | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const departments = [...new Set(data?.map(r => r.department))];
  const department = departments.includes(filter) ? filter : "";
  const rows = data?.filter(r => (!department || r.department === department) && matches(query, r.department, r.position));
  return <>
    <div className="toolbar">
      <SearchBox label="ค้นหาแผนกหรือตำแหน่ง" value={query} onChange={setQuery} />
      <DepartmentFilter departments={departments} value={department} onChange={setFilter} />
      <button className="primary" onClick={() => setEdit({ role: null })}><Plus size={19} />เพิ่มตำแหน่ง</button>
    </div>
    {error && <Retry message={error} reload={reload} />}
    {loading && !data && <Skeleton />}
    {rows && (rows.length ? <div className="table-shell">
      <table className="role-table">
        <thead><tr><th>แผนก</th><th>ตำแหน่ง</th><th>ระดับสิทธิ์</th><th>หน้าที่เปิดได้</th><th>จัดการ</th></tr></thead>
        <tbody>{rows.map(r => {
          const open = expanded === r.id;
          const count = pages.filter(p => r.grants[p]?.includes("view")).length;
          return <Fragment key={r.id}>
            <tr className={open ? "selected" : ""}>
              <th scope="row">{r.department}</th>
              <td data-label="ตำแหน่ง">{r.position}</td>
              <td data-label="ระดับสิทธิ์"><Rank rank={r.rank} /></td>
              <td data-label="หน้าที่เปิดได้">
                <button className="expand" aria-expanded={open} aria-label={"ดูสิทธิ์ " + r.department + " " + r.position}
                  onClick={() => setExpanded(open ? null : r.id)}>
                  {count} หน้า <ChevronDown size={17} />
                </button>
              </td>
              <td><div className="row-actions">
                <button aria-label={"แก้ไข " + r.department + " " + r.position} className="icon-button"
                  onClick={() => setEdit({ role: r })}><Pencil size={17} /></button>
                <button aria-label={"ลบ " + r.department + " " + r.position} className="icon-button remove"
                  onClick={() => setDel(r)}><Trash2 size={17} /></button>
              </div></td>
            </tr>
            {open && <tr className="grants-row"><td colSpan={5}>
              <PermissionTable grants={r.grants} />
            </td></tr>}
          </Fragment>;
        })}</tbody>
      </table>
    </div> : <p className="empty">{data?.length ? "ไม่พบตำแหน่งที่ตรงกับตัวกรอง" : "ยังไม่มีตำแหน่ง กดเพิ่มตำแหน่งเพื่อสร้างแผนกแรก"}</p>)}
    {edit && <RoleEditor role={edit.role} departments={departments} onClose={() => setEdit(null)}
      reload={() => { setFilter(""); setQuery(""); reload(); }} />}
    {del && <DeleteDialog path={"roles/" + del.id} name={del.department + " / " + del.position}
      onSaved={reload} onClose={() => setDel(null)} note="ตำแหน่งที่มีสมาชิกใช้อยู่ต้องย้ายสมาชิกก่อนลบ" />}
  </>;
}

function Assignment({ member, roles, root }: { member: DirectoryMember; roles: DepartmentRole[]; root: boolean }) {
  const [department, setDepartment] = useState(member.role?.department ?? "");
  const [roleId, setRoleId] = useState(member.roleId ?? "");
  const [status, setStatus] = useState(member.status);
  const departments = [...new Set(roles.map(r => r.department))];
  return <>
    <label className="editor-field">แผนก
      <select value={department} required={status === "approved"} disabled={!root}
        onChange={e => { setDepartment(e.target.value); setRoleId(""); }}>
        <option value="">ยังไม่กำหนด</option>
        {departments.map(d => <option key={d}>{d}</option>)}
      </select>
    </label>
    <label className="editor-field">ตำแหน่ง
      <select name="roleId" value={roleId} onChange={e => setRoleId(e.target.value)}
        required={status === "approved" || !!department} disabled={!department}>
        <option value="">เลือกตำแหน่ง</option>
        {roles.filter(r => r.department === department).map(r =>
          <option key={r.id} value={r.id}>{r.position} · {rankLabels[r.rank]}</option>)}
      </select>
      {root && !roles.length && <small>เพิ่มตำแหน่งในหน้าแผนกและตำแหน่งก่อนอนุมัติสมาชิก</small>}
    </label>
    <label className="editor-field">สถานะ
      <select name="status" value={status} onChange={e => setStatus(e.target.value)}>
        {Object.entries(statuses).map(([s, label]) => <option key={s} value={s}>{label}</option>)}
      </select>
    </label>
  </>;
}

export function Members({ session, onSessionExpired }: Props & { session: Session }) {
  const { data, reload, error, loading } = useLoad<Directory>("members/directory", onSessionExpired);
  const [edit, setEdit] = useState<DirectoryMember | null>(null);
  const [add, setAdd] = useState(false);
  const [del, setDel] = useState<DirectoryMember | null>(null);
  const [suspend, setSuspend] = useState<DirectoryMember | null>(null);
  const [passwordReset, setPasswordReset] = useState<DirectoryMember | null>(null);
  const [notice, setNotice] = useState<{ text: string; warning?: boolean } | null>(null);
  const [query, setQuery] = useState("");
  const [department, setDepartment] = useState("");
  const [status, setStatus] = useState("");
  const root = session.member.root;
  const departments = [...new Set(data?.roleOptions.map(r => r.department))];
  const rows = data?.members.filter(m => (!department || department === m.role?.department)
    && (!status || m.status === status) && matches(query, m.name, m.email, m.role?.position, m.role?.department));
  return <>
    <div className="toolbar">
      <SearchBox label="ค้นหาชื่อ อีเมล หรือตำแหน่ง" value={query} onChange={setQuery} />
      {root && <DepartmentFilter departments={departments} value={department} onChange={setDepartment} />}
      <select aria-label="กรองสถานะ" value={status} onChange={e => setStatus(e.target.value)}>
        <option value="">ทุกสถานะ</option>
        {Object.entries(statuses).map(([s, label]) => <option key={s} value={s}>{label}</option>)}
      </select>
      {root && <button className="primary" onClick={() => { setNotice(null); setAdd(true); }}><UserPlus size={18} />เพิ่มแอดมิน</button>}
    </div>
    {notice && <p className={notice.warning ? "error" : "status-line"} role={notice.warning ? "alert" : "status"}>{notice.text}</p>}
    {error && <Retry message={error} reload={reload} />}
    {loading && !data && <Skeleton />}
    {rows && (rows.length ? <div className="table-shell">
      <table className="member-table">
        <thead><tr><th>ลำดับ</th><th>สมาชิก</th><th>แผนก / ตำแหน่ง</th><th>สถานะ</th><th>จัดการ</th></tr></thead>
        <tbody>{rows.map(m => (
          <tr key={m.id}>
            <td data-label="ลำดับในแผนก">{m.sortOrder ?? "—"}</td>
            <th scope="row"><div className="member-person"><Avatar {...m} /><span>
              {m.name || m.email}{m.name && <small>{m.email}</small>}
            </span></div></th>
            <td data-label="แผนก / ตำแหน่ง">{m.root ? "แอดมินสูงสุด" : m.role ? <div>
              {m.role.department} / {m.role.position}<small className="member-rank">{rankLabels[m.role.rank]}</small>
            </div> : "ยังไม่กำหนด"}</td>
            <td data-label="สถานะ"><span className={"status " + m.status}>{statuses[m.status]}</span></td>
            <td><div className="row-actions">
              {m.id === session.member.id && <a className="secondary" href="#/profile">โปรไฟล์ของฉัน</a>}
              {m.canManage && <button className="secondary" onClick={() => setEdit(m)}>
                {m.status === "pending" ? "พิจารณา" : m.status === "suspended" ? "แก้ไข / ปลดล็อก" : "แก้ไข"}
              </button>}
              {root && !m.root && m.status === "approved" && <button className="secondary" onClick={() => { setNotice(null); setSuspend(m); }}>
                ระงับ
              </button>}
              {root && !m.root && <button className="secondary" onClick={() => { setNotice(null); setPasswordReset(m); }}>
                รีรหัส
              </button>}
              {root && !m.root && <button className="icon-button remove" aria-label={"ลบ " + m.email}
                onClick={() => setDel(m)}><Trash2 size={17} /></button>}
            </div></td>
          </tr>
        ))}</tbody>
      </table>
    </div> : <p className="empty">ไม่พบสมาชิกที่ตรงกับตัวกรอง</p>)}
    {add && root && <FormDialog title="เพิ่มแอดมิน" label="เพิ่มและส่งอีเมล"
      pendingLabel="กำลังเพิ่มบัญชีและส่งอีเมล…" onClose={() => setAdd(false)}
      onSave={async (form) => {
        const email = String(form.get("email")).trim().toLowerCase();
        const result = await api<{ emailAccepted: boolean }>("members", { method: "POST", data: { email } });
        setNotice(result?.emailAccepted
          ? { text: `เพิ่มบัญชีแล้ว เซิร์ฟเวอร์อีเมลรับข้อความสำหรับ ${email} แล้ว` }
          : { text: `เพิ่มบัญชี ${email} แล้ว แต่ยืนยันการส่งอีเมลไม่ได้ กด “รีรหัส” ที่รายชื่อเพื่อส่งรหัสใหม่`, warning: true });
        setDepartment("");
        setQuery("");
        setStatus("pending");
        reload();
      }}>
      <label className="editor-field">อีเมลสมาชิก<input type="email" required name="email" maxLength={254} /></label>
      <p>ระบบจะส่งรหัสผ่านสำหรับเข้าระบบครั้งแรกไปที่อีเมลนี้ บัญชีจะอยู่ในรายการรออนุมัติ</p>
    </FormDialog>}
    {edit && data && <FormDialog title="แก้ไขสมาชิกในแผนก" onClose={() => setEdit(null)}
      onSave={f => mutate("members/" + edit.id, "PUT", {
        name: f.get("name"), roleId: f.get("roleId") || null, status: f.get("status"),
        sortOrder: f.get("sortOrder") ? Number(f.get("sortOrder")) : null,
      }, reload)}>
      <p className="muted">{edit.email}</p>
      <label className="editor-field">ชื่อที่แสดง<input name="name" defaultValue={edit.name} maxLength={160} /></label>
      <Assignment member={edit} roles={data.roleOptions} root={root} />
      {edit.status === "suspended" && <p>เลือก “อนุมัติแล้ว” เพื่อปลดล็อกสมาชิกเมื่อบันทึก</p>}
      <label className="editor-field">ลำดับในแผนก
        <input type="number" min={1} max={99999} step={1} name="sortOrder" defaultValue={edit.sortOrder ?? ""} placeholder="เช่น 1, 2, 3" />
        <small>เลขน้อยแสดงก่อน เลขซ้ำเรียงตามชื่อ เว้นว่างเพื่อแสดงท้ายแผนก</small>
      </label>
    </FormDialog>}
    {suspend && root && <FormDialog title="ระงับบัญชีแอดมิน" label="ระงับบัญชี" danger
      onClose={() => setSuspend(null)}
      onSave={async () => {
        await mutate("members/" + suspend.id, "PUT", {
          name: suspend.name,
          roleId: suspend.roleId,
          status: "suspended",
          sortOrder: suspend.sortOrder,
        }, reload);
        setNotice({ text: `ระงับบัญชี ${suspend.email} แล้ว` });
      }}>
      <p>บัญชีนี้จะเข้าสู่ระบบและเรียกข้อมูลหลังบ้านไม่ได้จนกว่าจะปลดล็อกจากปุ่มแก้ไข</p>
      <p className="muted">{suspend.email}</p>
    </FormDialog>}
    {passwordReset && root && <FormDialog title="รีรหัสผ่านแอดมิน" label="ส่งรหัสผ่านสุ่มทางอีเมล"
      onClose={() => setPasswordReset(null)}
      onSave={async () => {
        await api("members/" + passwordReset.id + "/reset-password", { method: "POST" });
        setNotice({ text: `เซิร์ฟเวอร์อีเมลรับข้อความสำหรับ ${passwordReset.email} แล้ว ระบบถอนการเข้าสู่ระบบเดิมทั้งหมดแล้ว` });
        reload();
      }}>
      <p>ระบบจะสร้างรหัสผ่านสุ่มใหม่ บันทึกแบบเข้ารหัส และส่งให้พนักงานทางอีเมลที่ลงทะเบียนไว้</p>
      <p className="muted">{passwordReset.email}</p>
      <p className="muted">หากอีเมลส่งไม่สำเร็จ รหัสเดิมจะถูกคืนกลับให้โดยอัตโนมัติ</p>
    </FormDialog>}
    {del && root && <DeleteDialog name={del.email} path={"members/" + del.id} onSaved={reload} onClose={() => setDel(null)} />}
  </>;
}
