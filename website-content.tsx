import { useEffect, useId, useState } from "react";
import { Film, Image, Pencil, RotateCcw, TextCursorInput, Type } from "lucide-react";
import { api, ApiError, useLoad } from "./api.ts";
import { FormDialog } from "./dialogs.tsx";
import { permission, type Session } from "./permissions.ts";
import { encodeImage } from "./project-content.tsx";
import { Retry } from "./ui.tsx";
import { WebsiteTypographyEditor, type TypographyCatalog, type TypographySettings } from "./website-typography.tsx";

type TextEntry = { key: string; label: string; category: string; long: boolean; th: string; en: string; custom: boolean };
type MediaEntry = { key: string; label: string; type: "gif" | "still"; filename: string; url: string; custom: boolean };
type Catalog = { text: TextEntry[]; media: MediaEntry[]; typography?: TypographyCatalog };
const endpoint = "website-content";
const imageLimit = 5 * 1024 * 1024;

function MediaSettings({ entry }: { entry: MediaEntry }) {
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState("");
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!file) { setPreview(""); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const gif = entry.type === "gif";
  return <>
    <label className="editor-field">ไฟล์รูปใหม่
      <input name="image" type="file" required accept={gif ? "image/gif,.gif" : "image/png,image/webp,image/jpeg"}
        onChange={event => { setFile(event.currentTarget.files?.[0]); setPlaying(false); }} />
      <small>{gif ? "GIF" : "PNG, WebP หรือ JPG"} ขนาดไม่เกิน 5 MB</small>
    </label>
    {file && preview && (gif && !playing
      ? <button className="secondary" type="button" onClick={() => setPlaying(true)}><Film size={18} />เล่นตัวอย่าง GIF</button>
      : <div className="website-media-preview">
        <img src={preview} alt="ตัวอย่างไฟล์ที่เลือก" />
        {gif && <button type="button" className="secondary" onClick={() => setPlaying(false)}>หยุดตัวอย่าง GIF</button>}
      </div>)}
  </>;
}

function WebsiteSkeleton() {
  return <div className="website-content-page" role="status">
    <span className="sr-only">กำลังโหลดข้อมูลหน้าเว็บ</span>
    <div className="website-toolbar skeleton panel" aria-hidden="true"><i /><i /></div>
    <div className="website-grid" aria-hidden="true">
      {Array.from({ length: 4 }, (_, i) => <div key={i} className="website-entry panel skeleton"><i /><i /><i /></div>)}
    </div>
  </div>;
}

export function WebsiteContentPanel({ session, onSessionExpired }: { session: Session; onSessionExpired: () => void }) {
  const { data, error, loading, reload, replaceData } = useLoad<Catalog>(endpoint, onSessionExpired);
  const [tab, setTab] = useState<"text" | "media" | "typography">("text");
  const [category, setCategory] = useState("");
  const [fontSection, setFontSection] = useState("");
  const [publishing, setPublishing] = useState(false);
  const [editing, setEditing] = useState<TextEntry | MediaEntry>();
  const [resetting, setResetting] = useState<TextEntry | MediaEntry>();
  const [playing, setPlaying] = useState<string>();
  const [notice, setNotice] = useState("");
  const [version, setVersion] = useState(0);
  const categoryId = useId();
  const canEdit = permission(session, endpoint, "edit");
  const canReset = permission(session, endpoint, "delete");

  if (loading && !data) return <WebsiteSkeleton />;
  if (!data) return error ? <Retry message={error} reload={reload} /> : <p className="empty">ยังไม่มีข้อมูลหน้าเว็บ</p>;
  const categories = [...new Set(data.text.map(entry => entry.category))];
  const categoryValue = category || categories[0];
  const typography = data.typography;
  const selectedSection = typography?.sections.find(section => section.key === fontSection) ?? typography?.sections[0];

  async function publishTypography(settings: TypographySettings) {
    if (!data || !typography || !selectedSection) return;
    setPublishing(true);
    setNotice("");
    try {
      await api(`${endpoint}/typography/${selectedSection.key}`, { method: "PUT", data: settings });
      replaceData({ ...data, typography: { ...typography, sections: typography.sections.map(section =>
        section.key === selectedSection.key ? { ...section, settings } : section) } });
      setNotice("บันทึกฟอนต์และเผยแพร่แล้ว");
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onSessionExpired();
      throw err;
    } finally {
      setPublishing(false);
    }
  }

  function updated(message: string) {
    setNotice(message);
    setVersion(value => value + 1);
    reload();
  }

  async function save(entry: TextEntry | MediaEntry, form: FormData) {
    try {
      if ("th" in entry) {
        const th = String(form.get("th") ?? "");
        const en = String(form.get("en") ?? "");
        if (!th.trim() || !en.trim()) throw new Error("กรอกข้อความให้ครบทั้งสองภาษา");
        await api(`${endpoint}/${entry.key}`, { method: "PUT", data: { th, en } });
      } else {
        const file = form.get("image");
        if (!(file instanceof File) || !file.size || file.size > imageLimit)
          throw new Error("กรุณาเลือกไฟล์ขนาดไม่เกิน 5 MB");
        const types = entry.type === "gif" ? ["image/gif"] : ["image/png", "image/webp", "image/jpeg"];
        if (file.type && !types.includes(file.type)) throw new Error("กรุณาเลือกไฟล์ตามชนิดที่ระบุ");
        await api(`${endpoint}/${entry.key}`, { method: "PUT", data: { filename: file.name, data: await encodeImage(file) } });
      }
      updated("บันทึกและเผยแพร่แล้ว");
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onSessionExpired();
      throw err;
    }
  }

  const entries = tab === "media" ? data.media : data.text.filter(entry => entry.category === categoryValue);
  function selectTab(tab: "text" | "media" | "typography") {
    setTab(tab);
    setPlaying(undefined);
    setNotice("");
  }

  return <div className="website-content-page">
    <div className="website-toolbar panel">
      <div className="website-tabs" aria-label="ประเภทข้อมูล">
        <button type="button" aria-pressed={tab === "text"} disabled={publishing} onClick={() => selectTab("text")}>
          <Type size={18} aria-hidden />ข้อความ
        </button>
        <button type="button" aria-pressed={tab === "media"} disabled={publishing} onClick={() => selectTab("media")}>
          <Image size={18} aria-hidden />รูปและ GIF
        </button>
        <button type="button" aria-pressed={tab === "typography"} disabled={publishing} onClick={() => selectTab("typography")}>
          <TextCursorInput size={18} aria-hidden />ฟอนต์
        </button>
      </div>
      {tab === "text" && categories.length > 0 && <label htmlFor={categoryId} className="website-category">ส่วนของเว็บไซต์
        <select id={categoryId} value={categoryValue} onChange={event => { setCategory(event.target.value); setNotice(""); }}>
          {categories.map(option => <option key={option}>{option}</option>)}
        </select>
      </label>}
      {tab === "typography" && typography && selectedSection && <label htmlFor={categoryId} className="website-category">หมวดเว็บไซต์
        <select id={categoryId} disabled={publishing} value={selectedSection.key} onChange={event => {
          setFontSection(event.target.value);
          setNotice("");
        }}>
          {typography.sections.map(section => <option key={section.key} value={section.key}>{section.label}</option>)}
        </select>
      </label>}
    </div>
    {notice && <p className="status-line" role="status">{notice}</p>}
    {error && <Retry message={error} reload={reload} />}
    {tab === "typography" ? (typography && selectedSection
      ? <WebsiteTypographyEditor key={selectedSection.key} catalog={typography} section={selectedSection}
        canEdit={canEdit} pending={publishing} onPublish={publishTypography} />
      : <p className="empty">ยังไม่มีข้อมูลฟอนต์</p>) : entries.length ? <div className="website-grid">
      {entries.map(entry => {
        const media = "url" in entry;
        const gif = media && entry.type === "gif";
        const image = media && (gif && playing !== entry.key
          ? data.media.find(item => item.key === entry.key.replace("-gif", "-still")) : entry);
        return <article className="website-entry panel" key={entry.key}>
          {media && <div className="website-media-preview">
            {image && <img src={image.url + "?v=" + version} alt="" loading="lazy" />}
            {gif && <button type="button" className="secondary" aria-pressed={playing === entry.key}
              aria-label={(playing === entry.key ? "หยุด " : "เล่น ") + entry.label}
              onClick={() => setPlaying(playing === entry.key ? undefined : entry.key)}>
              <Film size={16} aria-hidden />{playing === entry.key ? "หยุด GIF" : "เล่น GIF"}
            </button>}
          </div>}
          <header><h2>{entry.label}</h2><small>{entry.custom ? "กำหนดเอง" : "ค่าเริ่มต้น"}</small></header>
          {media ? <p className="muted">{entry.filename}</p> :
            <dl className="website-language-copy">
              <div><dt>ไทย</dt><dd lang="th">{entry.th}</dd></div>
              <div><dt>EN</dt><dd lang="en">{entry.en}</dd></div>
            </dl>}
          {(canEdit || (canReset && entry.custom)) && <div className="website-entry-actions">
            {canReset && entry.custom && <button type="button" className="secondary" disabled={loading}
              aria-label={"คืนค่าเริ่มต้น " + entry.label} onClick={() => setResetting(entry)}>
              <RotateCcw size={16} aria-hidden />คืนค่าเริ่มต้น
            </button>}
            {canEdit && <button type="button" className="secondary" disabled={loading}
              aria-label={(media ? "เปลี่ยนไฟล์ " : "แก้ไข ") + entry.label} onClick={() => setEditing(entry)}>
              <Pencil size={16} aria-hidden />{media ? "เปลี่ยนไฟล์" : "แก้ไข"}
            </button>}
          </div>}
        </article>;
      })}
    </div> : <p className="empty">ยังไม่มีข้อมูลในส่วนนี้</p>}
    {editing && canEdit && <FormDialog title={editing.label} label="บันทึกและเผยแพร่" onClose={() => setEditing(undefined)}
      onSave={form => save(editing, form)}>
      {"url" in editing ? <MediaSettings entry={editing} /> :
        (["th", "en"] as const).map(lang => <label key={lang} className="editor-field">
          {lang === "th" ? "ข้อความภาษาไทย" : "ข้อความภาษาอังกฤษ"}
          {editing.long ? <textarea name={lang} rows={5} defaultValue={editing[lang]} required maxLength={4000} />
            : <input name={lang} defaultValue={editing[lang]} required maxLength={4000} />}
        </label>)}
      <p className="muted">เว็บไซต์จะแสดงข้อมูลใหม่หลังบันทึก</p>
    </FormDialog>}
    {resetting && canReset && <FormDialog title="คืนค่าเริ่มต้น" label="ยืนยันคืนค่า" danger onClose={() => setResetting(undefined)}
      onSave={async () => {
        try {
          await api(`${endpoint}/${resetting.key}`, { method: "DELETE" });
          updated("คืนค่าเริ่มต้นแล้ว");
        } catch (err) {
          if (err instanceof ApiError && err.status === 401) onSessionExpired();
          throw err;
        }
      }}>
      <p>ให้เว็บไซต์กลับไปใช้ค่าเริ่มต้นของ <strong>{resetting.label}</strong> หรือไม่?</p>
    </FormDialog>}
  </div>;
}
