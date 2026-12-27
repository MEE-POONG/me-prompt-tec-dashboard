import { useId, useState, type FormEvent } from "react";
import { api, ApiError, errorMessage, useLoad } from "./api.ts";
import { FormDialog } from "./dialogs.tsx";
import { permission, type Session } from "./permissions.ts";
import { Retry } from "./ui.tsx";
import "./website-typography.css";

type Role = "heading" | "body";
type Choice = { preset: number | null; font: string | null };
export type TypographySettings = Record<Role, Choice>;
type Preset = { id: number; label: string; font: string; weight: number; leading: number; tracking: number };
type TypographySection = { key: string; label: string; settings: TypographySettings };
export type TypographyCatalog = {
  fonts: Record<string, { name: string; family: string }>;
  defaultFont: string;
  presets: Record<Role, Preset[]>;
  sections: TypographySection[];
};

const roles = ["heading", "body"] as const;
const roleLabels = { heading: "หัวข้อ", body: "เนื้อหา" };
const defaults: TypographySettings = {
  heading: { preset: null, font: null },
  body: { preset: null, font: null },
};
const samples = [
  { lang: "th", label: "ภาษาไทย", heading: "เทคโนโลยีเพื่อการทำงาน", body: "เราพัฒนาเครื่องมือที่ช่วยให้ทีมวางแผน แบ่งปันข้อมูล และทำงานร่วมกันได้ง่ายขึ้นในทุกวัน" },
  { lang: "en", label: "English", heading: "Technology for everyday work", body: "We build tools to help teams plan, share information, and collaborate throughout the workday." },
];

function differs(settings: TypographySettings, base: TypographySettings) {
  return roles.some(role => settings[role].preset !== base[role].preset || settings[role].font !== base[role].font);
}

function previewStyle(catalog: TypographyCatalog, role: Role, choice: Choice) {
  const preset = catalog.presets[role].find(option => option.id === choice.preset);
  return {
    fontFamily: catalog.fonts[choice.font ?? preset?.font ?? catalog.defaultFont].family,
    fontWeight: preset?.weight,
    lineHeight: preset?.leading,
    letterSpacing: preset && `${preset.tracking}em`,
  };
}

function WebsiteTypographyEditor({ catalog, section, canEdit, pending, onPublish, onReset }: {
  catalog: TypographyCatalog;
  section: TypographySection;
  canEdit: boolean;
  pending: boolean;
  onPublish: (settings: TypographySettings) => Promise<void>;
  onReset?: () => void;
}) {
  const [draft, setDraft] = useState<TypographySettings>();
  const [error, setError] = useState("");
  const fieldId = useId();
  const settings = draft ?? section.settings;
  const changed = differs(settings, section.settings);

  function update(role: Role, patch: Partial<Choice>) {
    setDraft(current => {
      const value = current ?? section.settings;
      return { ...value, [role]: { ...value[role], ...patch } };
    });
    setError("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canEdit || !changed || pending) return;
    setError("");
    try {
      await onPublish(settings);
      setDraft(undefined);
    } catch (error) {
      setError(errorMessage(error));
    }
  }

  return <form className="panel website-typography" onSubmit={submit} aria-busy={pending}>
    <div className="website-type-grid">
      {roles.map(role => {
        const choice = settings[role];
        const preset = catalog.presets[role].find(option => option.id === choice.preset);
        const suggested = catalog.fonts[preset?.font ?? catalog.defaultFont].name;
        const presetId = `${fieldId}-${role}-preset`;
        const fontId = `${fieldId}-${role}-font`;
        return <fieldset key={role} disabled={pending}>
          <legend>{roleLabels[role]}</legend>
          <div className="website-type-field">
            <label htmlFor={presetId}>แบบ{roleLabels[role]}</label>
            <select id={presetId} value={choice.preset ?? ""} onChange={event => update(role, { preset: Number(event.target.value) || null })}>
              <option value="">แบบเดิมของเว็บไซต์</option>
              {catalog.presets[role].map(option => <option key={option.id} value={option.id}>
                {`แบบที่ ${option.id} · ${option.label} (${catalog.fonts[option.font].name})`}
              </option>)}
            </select>
          </div>
          <div className="website-type-field">
            <label htmlFor={fontId}>ฟอนต์{roleLabels[role]}</label>
            <select id={fontId} value={choice.font ?? ""} onChange={event => update(role, { font: event.target.value || null })}>
              <option value="">ตามแบบ · {suggested}</option>
              {Object.entries(catalog.fonts).map(([key, font]) => <option key={key} value={key}>{font.name}</option>)}
            </select>
          </div>
        </fieldset>;
      })}
    </div>
    <section className="website-type-preview" aria-label="ตัวอย่างก่อนเผยแพร่">
      <h2>ตัวอย่างก่อนเผยแพร่</h2>
      <div className="website-type-grid">
        {samples.map(sample => <div className="website-type-sample" key={sample.lang} lang={sample.lang}>
          <small>{sample.label}</small>
          <h3 style={previewStyle(catalog, "heading", settings.heading)}>{sample.heading}</h3>
          <p style={previewStyle(catalog, "body", settings.body)}>{sample.body}</p>
        </div>)}
      </div>
    </section>
    {error && <p className="error" role="alert">{error}</p>}
    {(canEdit || onReset) && <div className="website-type-actions">
      {onReset ? <button type="button" className="secondary" disabled={pending} onClick={onReset}>คืนค่าฟอนต์เริ่มต้น</button>
        : canEdit && <button type="button" className="secondary" disabled={pending || !differs(settings, defaults)} onClick={() => {
          setDraft(defaults);
          setError("");
        }}>ใช้ค่าเริ่มต้น</button>}
      {canEdit && <button type="submit" className="primary" disabled={pending || !changed}>{pending ? "กำลังบันทึก…" : "บันทึกและเผยแพร่"}</button>}
    </div>}
  </form>;
}

function TypographySkeleton() {
  return <div className="website-content-page" role="status">
    <span className="sr-only">กำลังโหลดการตั้งค่าฟอนต์</span>
    <div className="website-toolbar skeleton panel" aria-hidden="true"><i /></div>
    <div className="panel website-typography" aria-hidden="true">
      <div className="website-type-grid">
        {roles.map(role => <fieldset key={role} className="skeleton website-type-skeleton"><i /><i /><i /></fieldset>)}
      </div>
      <div className="website-type-grid">
        {samples.map(sample => <div key={sample.lang} className="skeleton website-type-sample"><i /><i /><i /></div>)}
      </div>
    </div>
  </div>;
}

export function WebsiteTypographyPanel({ session, onSessionExpired }: { session: Session; onSessionExpired: () => void }) {
  const { data, error, loading, reload, replaceData } = useLoad<TypographyCatalog>("website-typography", onSessionExpired);
  const [category, setCategory] = useState("");
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");
  const [resetting, setResetting] = useState<TypographySection>();
  const categoryId = useId();
  const canView = permission(session, "website-content", "view");
  const canCreate = canView && permission(session, "website-content", "create");
  const canEdit = canView && permission(session, "website-content", "edit");
  const canDelete = canView && permission(session, "website-content", "delete");
  const selected = data?.sections.find(section => section.key === category) ?? data?.sections[0];
  const custom = !!selected && differs(selected.settings, defaults);
  const canSave = canEdit || (canCreate && !custom);

  async function publish(key: string, settings: TypographySettings, method: "POST" | "PUT" | "DELETE") {
    if (!data) return;
    setPending(true);
    setNotice("");
    try {
      await api(`website-content/typography/${key}`, { method, data: method === "DELETE" ? undefined : settings });
      replaceData({ ...data, sections: data.sections.map(section => section.key === key ? { ...section, settings } : section) });
      setNotice(method === "DELETE" ? "คืนค่าฟอนต์เริ่มต้นแล้ว" : "บันทึกฟอนต์และเผยแพร่แล้ว");
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onSessionExpired();
      throw err;
    } finally {
      setPending(false);
    }
  }

  if (!data && loading) return <TypographySkeleton />;
  if (!data) return error ? <Retry message={error} reload={reload} /> : <p className="empty">ยังไม่มีข้อมูลฟอนต์</p>;
  if (!selected) return <p className="empty">ยังไม่มีหมวดเว็บไซต์ให้ตั้งฟอนต์</p>;
  return <div className="website-content-page">
    <div className="website-toolbar panel">
      <div className="website-category">
        <label htmlFor={categoryId}>หมวดเว็บไซต์</label>
        <select id={categoryId} disabled={pending} value={selected.key} onChange={event => {
          setCategory(event.target.value);
          setNotice("");
        }}>
          {data.sections.map(section => <option key={section.key} value={section.key}>{section.label}</option>)}
        </select>
      </div>
    </div>
    {!canSave && <p className="muted">ลองเลือกแบบและฟอนต์เพื่อดูตัวอย่างได้ การเผยแพร่ใช้สิทธิ์เพิ่มหรือแก้ไขข้อมูลหน้าเว็บ</p>}
    {notice && <p className="status-line" role="status">{notice}</p>}
    {error && <Retry message={error} reload={reload} />}
    <WebsiteTypographyEditor key={selected.key + ":" + JSON.stringify(selected.settings)} catalog={data} section={selected} canEdit={canSave}
      pending={pending} onPublish={settings => publish(selected.key, settings, !custom && canCreate ? "POST" : "PUT")}
      onReset={custom && canDelete ? () => setResetting(selected) : undefined} />
    {resetting && canDelete && <FormDialog title="คืนค่าฟอนต์เริ่มต้น" label="ยืนยันคืนค่า" danger
      onClose={() => setResetting(undefined)} onSave={() => publish(resetting.key, defaults, "DELETE")}>
      <p>ให้หมวด <strong>{resetting.label}</strong> กลับไปใช้ฟอนต์เริ่มต้นหรือไม่?</p>
    </FormDialog>}
  </div>;
}
