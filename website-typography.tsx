import { useId, useState, type FormEvent } from "react";
import { errorMessage } from "./api.ts";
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

export function WebsiteTypographyEditor({ catalog, section, canEdit, pending, onPublish }: {
  catalog: TypographyCatalog;
  section: TypographySection;
  canEdit: boolean;
  pending: boolean;
  onPublish: (settings: TypographySettings) => Promise<void>;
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
        return <fieldset key={role} disabled={!canEdit || pending}>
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
    {canEdit && <div className="website-type-actions">
      <button type="button" className="secondary" disabled={pending || !differs(settings, defaults)} onClick={() => {
        setDraft(defaults);
        setError("");
      }}>ใช้ค่าเริ่มต้น</button>
      <button type="submit" className="primary" disabled={pending || !changed}>{pending ? "กำลังบันทึก…" : "บันทึกและเผยแพร่"}</button>
    </div>}
  </form>;
}
