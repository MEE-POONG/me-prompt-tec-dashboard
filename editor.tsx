import type { FormEvent, ReactNode } from "react";
import type { FieldDefinition, ContentSection, ContentSectionKey } from "./collections.ts";
import type { ContentRow, Member, Person } from "./types.ts";
import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, X } from "lucide-react";
import { api, ApiError, errorMessage } from "./api.ts";
import { englishKeys } from "./collections.ts";
import { draftBlocks, encodeImage, ImagePicker, ProjectContent, projectContentPayload } from "./project-content.tsx";
import { CompanyLogo } from "./company-logo.tsx";

type FieldValue = string | number | boolean;

function Field({ field, value, onChange, readOnly }: {
  field: FieldDefinition;
  value: FieldValue | undefined;
  onChange: (key: string, value: string | boolean) => void;
  readOnly?: boolean;
}) {
  const { label, type, key, required } = field;
  if (type === "select") return <label className="editor-field">{label}
    <select value={String(value ?? field.defaultValue ?? "")} onChange={(event) => onChange(key, event.target.value)}>
      {field.options?.map(([option, caption]) => <option key={option} value={option}>{caption}</option>)}
    </select>
  </label>;
  if (type === "checkbox") return <label className="check-row">
    <input type="checkbox" checked={Boolean(value)} onChange={(event) => onChange(key, event.target.checked)} />{label}
  </label>;
  return <label className="editor-field">{label}
    {type === "textarea"
      ? <textarea rows={3} required={required} readOnly={readOnly} placeholder={field.placeholder} value={String(value ?? "")} onChange={(event) => onChange(key, event.target.value)} />
      : <input type={type === "slug" ? "text" : type} pattern={type === "slug" ? "[a-z0-9]+(-[a-z0-9]+)*" : undefined}
        required={required} readOnly={readOnly} placeholder={field.placeholder} value={String(value ?? "")} onChange={(event) => onChange(key, event.target.value)} />}
  </label>;
}

function Members({ kind, people, value, onChange }: {
  kind: string;
  people: Person[];
  value: Member[];
  onChange: (value: Member[]) => void;
}) {
  const positions = new Map(value.map((item, index) => [item.person_id, index]));
  const [query, setQuery] = useState("");
  const search = query.trim().toLowerCase();
  const filtered = people.filter(person => person.display_name.toLowerCase().includes(search))
    .sort((a, b) => (positions.get(a.id) ?? value.length) - (positions.get(b.id) ?? value.length));

  function move(index: number, offset: -1 | 1) {
    const destination = index + offset;
    if (destination < 0 || destination >= value.length) return;
    const next = [...value];
    [next[index], next[destination]] = [next[destination], next[index]];
    onChange(next);
  }

  return <fieldset className="membership">
    <legend>{kind}</legend>
    {people.length ? <>
      <input type="search" aria-label={`ค้นหา${kind}`} value={query} onChange={event => setQuery(event.target.value)} placeholder="ค้นหาตามชื่อ" />
      <div className="member-options">
        {filtered.map(person => {
          const index = positions.get(person.id);
          return <div className="member-option" key={person.id}>
            <label className="check-row"><input type="checkbox" checked={index !== undefined}
              onChange={event => onChange(event.target.checked
                ? [...value, { person_id: person.id, role: "" }]
                : value.filter(item => item.person_id !== person.id))} />
              <span>{person.display_name}<small>{person.is_staff ? "บุคลากร" : "นักศึกษาฝึกงาน"}</small></span>
            </label>
            {index !== undefined && <>
              <div className="member-roles">
                {(["role", "role_en"] as const).map(name => {
                  const label = name === "role" ? "บทบาท" : "บทบาท (EN)";
                  return <input key={name} aria-label={`${label}ของ ${person.display_name}`} placeholder={label}
                    value={value[index][name] || ""} onChange={event => onChange(value.map((item, position) =>
                      position === index ? { ...item, [name]: event.target.value } : item))} />;
                })}
              </div>
              {value.length > 1 && <div className="row-actions">
                <small className="muted">ลำดับ {index + 1}</small>
                <button type="button" className="icon-button" disabled={index === 0}
                  aria-label={"เลื่อนขึ้น " + person.display_name} onClick={() => move(index, -1)}>
                  <ArrowUp size={16} aria-hidden />
                </button>
                <button type="button" className="icon-button" disabled={index === value.length - 1}
                  aria-label={"เลื่อนลง " + person.display_name} onClick={() => move(index, 1)}>
                  <ArrowDown size={16} aria-hidden />
                </button>
              </div>}
            </>}
          </div>;
        })}
        {!filtered.length && <p className="muted">ไม่พบตามชื่อที่ค้นหา</p>}
      </div>
    </> : <p className="muted">เพิ่มข้อมูลบุคคลจากเมนูทีมงานก่อน</p>}
  </fieldset>;
}

export function Drawer({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog className="drawer" ref={ref} aria-labelledby="drawer-title"
    onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <header><h2 id="drawer-title">{title}</h2><button className="icon-button" type="button" aria-label="ปิด" onClick={onClose}><X size={22} aria-hidden /></button></header>
    {children}
  </dialog>;
}

type EditorProps = {
  section: ContentSectionKey;
  config: ContentSection;
  item: ContentRow | null;
  people?: Person[];
  onSaved: (saved: ContentRow) => void;
  onClose?: () => void;
  onDelete?: () => void;
  onSessionExpired?: () => void;
  readOnly?: boolean;
  notice?: string;
};

export function Editor({ section, config, item, people = [], onSaved, onClose, onDelete, onSessionExpired, readOnly, notice }: EditorProps) {
  const company = section === "company";
  const [values, setValues] = useState<Record<string, FieldValue>>(() => {
    const initial: Record<string, FieldValue> = {};
    for (const { key } of config.fields) {
      const value = item?.[key];
      if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") initial[key] = value;
    }
    return initial;
  });
  const [members, setMembers] = useState<Member[]>(config.members ? item?.[config.members] ?? [] : []);
  const [english, setEnglish] = useState(item?.english || {});
  const [blocks, setBlocks] = useState(() => draftBlocks(item?.content_blocks ?? []));
  const [coverFile, setCoverFile] = useState<File>();
  const [logoFile, setLogoFile] = useState<File>();
  const englishFields = config.fields.filter(({ key }) => englishKeys[section]?.includes(key));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const isPublished = Boolean(item?.published_at && Date.parse(item.published_at) <= Date.now());
  const setValue = (key: string, value: FieldValue) => setValues((previous) => ({ ...previous, [key]: value }));
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || readOnly) return;
    setPending(true);
    setError("");
    const payload: Record<string, unknown> = Object.fromEntries(config.fields.map(({ key, type, defaultValue }) => {
      const value = values[key] ?? defaultValue;
      if (type === "number") return [key, Number(value || 0)];
      if (type === "checkbox") return [key, Boolean(value)];
      if (type === "url" || (type === "date" && key === "ends_on")) return [key, String(value ?? "").trim() || null];
      return [key, String(value ?? "").trim() || ""];
    }));
    if (!company) {
      const submitter = (event.nativeEvent as SubmitEvent).submitter;
      payload.published = submitter instanceof HTMLButtonElement && submitter.value === "published";
    }
    if (config.members) payload[config.members] = members;
    payload.english = Object.fromEntries(englishFields.map(({ key }) => [key, english[key]?.trim() || ""]));

    try {
      if (company && logoFile) payload.logo_upload = await encodeImage(logoFile);
      if (section === "projects") Object.assign(payload, await projectContentPayload(blocks, String(values.cover_url ?? ""), coverFile));
      const saved = await api<ContentRow>(item && !company ? `${section}/${item.id}` : section, {
        method: item ? "PUT" : "POST", data: payload,
      });
      if (!saved) throw new Error("ไม่ได้รับข้อมูลที่บันทึกจากเซิร์ฟเวอร์ กรุณาโหลดหน้าใหม่");
      if (company && logoFile) {
        setValue("logo_url", String(saved.logo_url ?? ""));
        setLogoFile(undefined);
      }
      onSaved(saved);
    } catch (err) {
      if (onSessionExpired && err instanceof ApiError && err.status === 401) onSessionExpired();
      else if (company && !item && err instanceof ApiError && err.status === 409) {
        setError("มีข้อมูลบริษัทอยู่แล้ว กรุณาโหลดหน้าใหม่เพื่อแก้ไขข้อมูลล่าสุด");
      } else setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  }

  const form = <form className="editor" onSubmit={save}>
    <div className="editor-fields"><fieldset className="editor-body" disabled={pending}>
      {config.fields.map((field) => {
        if (company && field.key === "logo_url") return <CompanyLogo key={field.key}
          url={String(values.logo_url ?? "")} file={logoFile} pending={pending} readOnly={readOnly}
          onFile={setLogoFile} onUrl={url => setValue("logo_url", url)} />;
        if (section === "projects" && field.key === "cover_url") return <ImagePicker key={field.key}
          label="ภาพหน้าปกโปรเจกต์" url={String(values.cover_url ?? "")} file={coverFile}
          onChange={(url, file) => { setValue("cover_url", url); setCoverFile(file); }} />;
        return <Field key={field.key} field={field} value={values[field.key]} onChange={setValue} readOnly={readOnly} />;
      })}
      {section === "projects" && <ProjectContent blocks={blocks} onChange={setBlocks} />}
      {englishFields.length > 0 && <fieldset className="english-fields">
        <legend>ข้อมูลภาษาอังกฤษ</legend>
        {englishFields.map((field) => <Field key={field.key} field={{ ...field, label: `${field.label} (EN)`, required: false, placeholder: undefined }}
          value={english[field.key]} readOnly={readOnly} onChange={(key, value) => setEnglish((previous) => ({ ...previous, [key]: String(value) }))} />)}
      </fieldset>}
      {config.members && <Members people={people} kind={config.memberLabel ?? ""} value={members}
        onChange={setMembers} />}
      {!company && error && <p className="error" role="alert">{error}</p>}
    </fieldset></div>
    {(!readOnly || onDelete || notice) && <div className="editor-actions">
      {company && error && <p className="error editor-message" role="alert">{error}</p>}
      {notice && !pending && !error && <p className="status-line editor-message" role="status">{notice}</p>}
      {company && pending && logoFile && <p className="status-line editor-message" role="status">กำลังอัปโหลดโลโก้และบันทึกข้อมูลบริษัท…</p>}
      {section === "projects" && pending && (coverFile || blocks.some(block => block.file)) &&
        <p className="status-line editor-message" role="status">กำลังอัปโหลดรูปและบันทึกผลงาน…</p>}
      {onDelete && <button className="secondary remove" type="button" disabled={pending} onClick={onDelete}>ลบข้อมูลบริษัท</button>}
      {!company && !isPublished && <button className="secondary" value="draft" disabled={pending}>บันทึกฉบับร่าง</button>}
      {!readOnly && <button className="primary" value="published" disabled={pending}>
        {pending ? "กำลังบันทึก…" : company ? item ? "อัปเดตข้อมูลบริษัท" : "เพิ่มข้อมูลบริษัท" : isPublished ? "บันทึกและเผยแพร่" : "เผยแพร่"}
      </button>}
      {!company && isPublished && <button className="secondary" value="draft" disabled={pending}>เลิกเผยแพร่</button>}
    </div>}
  </form>;
  if (company) return form;
  return <Drawer title={item ? `แก้ไข${config.singular}` : `เพิ่ม${config.singular}`} onClose={() => { if (!pending) onClose?.(); }}>{form}</Drawer>;
}
