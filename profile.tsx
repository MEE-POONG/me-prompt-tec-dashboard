import { useEffect, useRef, useState, type FormEvent } from "react";
import { BriefcaseBusiness, Check, KeyRound, Mail, Minus, Pencil, ShieldCheck } from "lucide-react";
import { sections } from "./collections.ts";
import { FormDialog } from "./dialogs.tsx";
import { Drawer } from "./editor.tsx";
import { api, ApiError, errorMessage } from "./api.ts";
import { Avatar } from "./ui.tsx";
import { actionLabels, actions, pages, rankLabels, statuses,
  type Action, type Grants, type Page, type Session } from "./permissions.ts";

export function PermissionTable({ grants, root = false, toggle }: {
  grants: Grants;
  root?: boolean;
  toggle?: (page: Page, action: Action, checked: boolean) => void;
}) {
  const rows = pages.filter(p => toggle || root || grants[p]?.includes("view"));
  if (!rows.length) return <p className="muted">ยังไม่มีสิทธิ์จัดการเนื้อหาเว็บไซต์</p>;
  return <table className="matrix" aria-label="สิทธิ์ตามหน้า">
    <thead><tr>
      <th scope="col">หน้า</th>
      {actions.map(a => <th scope="col" key={a}>{actionLabels[a]}</th>)}
    </tr></thead>
    <tbody>{rows.map(p => {
      const { label, icon: Icon } = sections[p];
      return <tr key={p}>
        <th scope="row"><span className="permission-label"><Icon size={19} aria-hidden />{label}</span></th>
        {actions.map(a => {
          if (p === "website-content" && a === "create") return <td key={a}><span className="sr-only">มีรายการเริ่มต้นแล้ว</span><Minus className="dash" size={17} aria-hidden /></td>;
          const checked = root || !!grants[p]?.includes(a);
          return <td key={a}>{toggle ?
            <label className="grant-check"><input type="checkbox" aria-label={actionLabels[a] + " " + label}
              checked={checked} onChange={e => toggle(p, a, e.target.checked)} /></label>
            : <>
              <span className="sr-only">{checked ? "อนุญาต" : "ไม่มีสิทธิ์"}</span>
              {checked ? <Check className="tick" size={21} aria-hidden /> : <Minus className="dash" size={17} aria-hidden />}
            </>}
          </td>;
        })}
      </tr>;
    })}</tbody>
  </table>;
}

function PasswordReset({ email, onClose, onSessionExpired }: {
  email: string;
  onClose: () => void;
  onSessionExpired: () => void;
}) {
  const [step, setStep] = useState<"request" | "confirm">("request");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const otpRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (step === "confirm") otpRef.current?.focus();
  }, [step]);

  async function requestOtp() {
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await api("session/password-otp", { method: "POST" });
      setStep("confirm");
      setMessage("ส่งรหัส OTP ไปที่อีเมลของคุณแล้ว รหัสใช้ได้ 10 นาที");
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onSessionExpired();
      else setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password") ?? "");
    if (password !== String(form.get("repeat") ?? "")) {
      setError("รหัสผ่านใหม่ทั้งสองช่องไม่ตรงกัน");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api("session/password-confirm", {
        method: "POST",
        data: { otp: form.get("otp"), password },
      });
      onSessionExpired();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onSessionExpired();
      else if (err instanceof ApiError && err.status === 400) setError("รหัส OTP ไม่ถูกต้องหรือหมดอายุ กรุณาขอรหัสใหม่");
      else setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return <Drawer title="เปลี่ยนรหัสผ่าน" onClose={onClose}>
    {step === "request" ? <div className="password-reset-panel">
      <p>เราจะส่งรหัส OTP ไปที่อีเมลบัญชีของคุณเพื่อยืนยันก่อนตั้งรหัสผ่านใหม่</p>
      <p className="password-reset-email"><Mail size={18} aria-hidden />{email}</p>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary" type="button" disabled={busy} onClick={() => void requestOtp()}>
        {busy ? "กำลังส่ง OTP…" : "ส่งรหัส OTP"}
      </button>
    </div> : <form className="editor password-reset-form" onSubmit={confirm}>
      <div className="editor-fields">
        <p className="password-reset-email"><Mail size={18} aria-hidden />ส่งไปที่ {email}</p>
        {message && <p className="status-line" role="status">{message}</p>}
        <label className="editor-field" htmlFor="profile-otp">
          รหัส OTP
          <small id="profile-otp-hint">กรอกรหัส 6 หลักจากอีเมล</small>
          <input ref={otpRef} id="profile-otp" name="otp" type="text" inputMode="numeric"
            autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}
            aria-describedby="profile-otp-hint" required />
        </label>
        <label className="editor-field" htmlFor="profile-new-password">
          รหัสผ่านใหม่ (อย่างน้อย 12 ตัวอักษร)
          <input id="profile-new-password" name="password" type="password"
            autoComplete="new-password" minLength={12} maxLength={256} required />
        </label>
        <label className="editor-field" htmlFor="profile-repeat-password">
          ยืนยันรหัสผ่านใหม่
          <input id="profile-repeat-password" name="repeat" type="password"
            autoComplete="new-password" minLength={12} maxLength={256} required />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="plain password-reset-resend" type="button" disabled={busy} onClick={() => void requestOtp()}>
          ส่ง OTP ใหม่
        </button>
      </div>
      <div className="editor-actions">
        <button type="button" className="secondary" disabled={busy} onClick={onClose}>ยกเลิก</button>
        <button className="primary" disabled={busy}>{busy ? "กำลังยืนยัน…" : "ยืนยันและเปลี่ยนรหัสผ่าน"}</button>
      </div>
    </form>}
  </Drawer>;
}

export function Profile({ session, onSaved, onSessionExpired }: {
  session: Session; onSaved: (name: string) => void; onSessionExpired: () => void;
}) {
  const { member, role } = session;
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);
  const [passwordReset, setPasswordReset] = useState(false);
  async function save(form: FormData) {
    const name = String(form.get("name") ?? "").trim();
    if (!name) throw new Error("กรุณากรอกชื่อที่แสดง");
    try {
      await api("session/profile", { method: "PATCH", data: { name } });
      onSaved(name);
      setSaved(true);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onSessionExpired();
      else throw err;
    }
  }
  return <>
    <section className="profile-card panel" aria-label="ข้อมูลส่วนตัว">
      <div className="mountains" aria-hidden />
      <div className="profile-identity">
        <Avatar {...member} />
        <div className="profile-info">
          <div className="profile-name">
            <h2>{member.name || member.email.split("@")[0]}</h2>
            <span className="status approved"><Check size={15} className="tick" />{statuses[member.status]}</span>
          </div>
          <p><Mail size={19} aria-hidden />{member.email}</p>
          {saved && <small role="status">บันทึกโปรไฟล์แล้ว</small>}
        </div>
        <div className="profile-actions">
          <button className="primary" onClick={() => { setSaved(false); setEditing(true); }}>
            <Pencil size={18} />แก้ไขโปรไฟล์
          </button>
          <button className="secondary" onClick={() => setPasswordReset(true)}>
            <KeyRound size={18} />เปลี่ยนรหัสผ่าน
          </button>
        </div>
      </div>
    </section>
    <div className="profile-grid">
      <section className="panel">
        <h2><BriefcaseBusiness />ข้อมูลการทำงาน</h2>
        <dl className="job-list">
          <div><dt>แผนก</dt><dd>{member.root ? "ทุกแผนก" : role?.department || "ยังไม่กำหนด"}</dd></div>
          <div><dt>ตำแหน่ง</dt><dd>{member.root ? "แอดมินสูงสุด" : role?.position || "ยังไม่กำหนด"}</dd></div>
          <div><dt>ระดับสิทธิ์</dt><dd>{member.root ? "จัดการได้ทุกหน้า" : role ? rankLabels[role.rank] : "ยังไม่กำหนด"}</dd></div>
        </dl>
      </section>
      <section className="panel">
        <h2><ShieldCheck />สิทธิ์การใช้งาน</h2>
        <PermissionTable grants={session.grants} root={member.root} />
      </section>
    </div>
    <section className="panel profile-security">
      <div>
        <h2><KeyRound />ความปลอดภัยบัญชี</h2>
        <p>เปลี่ยนรหัสผ่านได้ทุกเมื่อ โดยระบบจะส่ง OTP ไปที่อีเมลบัญชีและออกจากระบบทุกอุปกรณ์หลังยืนยันสำเร็จ</p>
      </div>
      <button className="secondary" onClick={() => setPasswordReset(true)}>เปลี่ยนรหัสผ่านด้วย OTP</button>
    </section>
    {editing && <FormDialog title="แก้ไขโปรไฟล์" label="บันทึกการเปลี่ยนแปลง"
      onClose={() => setEditing(false)} onSave={save}>
      <label className="editor-field">ชื่อที่แสดง
        <input name="name" autoComplete="name" defaultValue={member.name} maxLength={160} required />
      </label>
      <label className="editor-field">อีเมล<input type="email" readOnly value={member.email} /></label>
    </FormDialog>}
    {passwordReset && <PasswordReset email={member.email} onClose={() => setPasswordReset(false)} onSessionExpired={onSessionExpired} />}
  </>;
}
