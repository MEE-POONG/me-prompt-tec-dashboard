import { useEffect, useId, useRef, useState } from "react";
import { Plus } from "lucide-react";
import Markdown from "react-markdown";
import { api, dateTime, useLoad } from "./api.ts";
import { DeleteDialog } from "./dialogs.tsx";
import { Drawer } from "./editor.tsx";
import { expressPath, promptStatuses, useExpressAction, type PanelProps, type PromptPost } from "./express-admin.ts";
import { permission } from "./permissions.ts";
import { encodeImage } from "./project-content.tsx";
import { Retry, SearchBox, Skeleton } from "./ui.tsx";

const path = expressPath + "/prompts";
const emptyAccount = { bank: "", holder: "", account: "" };
const blank = {
  title: "", category: "", author: "", email: "", prompt: "", result: "",
  resultUrl: "", status: "pending" as PromptPost["status"], reviewNote: "",
};
const imageTypes = ["image/jpeg", "image/png", "image/webp"];
const statusClass = { pending: "pending", approved: "approved", rejected: "suspended" };

function ResultEditor({ value, onChange, readOnly }: { value: string; onChange: (value: string) => void; readOnly: boolean }) {
  const id = useId();
  const input = useRef<HTMLTextAreaElement>(null);
  const [preview, setPreview] = useState(readOnly);
  function format(prefix: string, suffix = "") {
    const field = input.current;
    if (!field) return;
    const start = field.selectionStart;
    const end = field.selectionEnd;
    const selected = value.slice(start, end) || "ข้อความ";
    const next = value.slice(0, start) + prefix + selected + suffix + value.slice(end);
    if (next.length > 12000) return;
    onChange(next);
    field.focus();
    requestAnimationFrame(() => field.setSelectionRange(start + prefix.length, start + prefix.length + selected.length));
  }
  return <div className="express-fields">
    <label htmlFor={id}>ข้อความผลลัพธ์</label>
    {!readOnly && <div className="express-actions">
      <button type="button" className="secondary" disabled={preview} onClick={() => format("**", "**")}><strong>ตัวหนา</strong></button>
      <button type="button" className="secondary" disabled={preview} onClick={() => format("*", "*")}><i>ตัวเอียง</i></button>
      <button type="button" className="secondary" disabled={preview} onClick={() => format("\n\n### ")}>หัวข้อ</button>
      <button type="button" className="secondary" disabled={preview} onClick={() => format("\n\n- ")}>รายการ</button>
      <button type="button" className="secondary" aria-pressed={preview} onClick={() => setPreview(!preview)}>ดูตัวอย่าง</button>
    </div>}
    <textarea id={id} ref={input} value={value} hidden={preview} rows={6} maxLength={12000} onChange={e => onChange(e.target.value)} />
    {preview && <div className="express-markdown">
      {value.trim() ? <Markdown skipHtml disallowedElements={["img"]} urlTransform={value => {
        const url = URL.parse(value);
        return url?.protocol === "https:" && !url.username && !url.password ? url.href : undefined;
      }} components={{ a: ({ href, children }) => href ? <a href={href} target="_blank" rel="noreferrer">{children}</a> : <span>{children}</span> }}>
        {value}
      </Markdown> : <p className="muted">ยังไม่มีข้อความผลลัพธ์</p>}
    </div>}
  </div>;
}

function PromptEditor({ item, readOnly, onClose, onSaved, onSessionExpired }: {
  item: PromptPost | null;
  readOnly: boolean;
  onClose: () => void;
  onSaved: () => void;
  onSessionExpired: () => void;
}) {
  const [fields, setFields] = useState(() => item ? { ...item, resultUrl: item.resultUrl ?? "" } : blank);
  const [donation, setDonation] = useState(item?.donation ?? emptyAccount);
  const [showDonation, setShowDonation] = useState(!!item?.donation);
  const [image, setImage] = useState<File | null>(null);
  const [imageAlt, setImageAlt] = useState(item?.imageAlt ?? "");
  const [hasImage, setHasImage] = useState(!!item?.imageAlt);
  const [imagePreview, setImagePreview] = useState("");
  const [fileError, setFileError] = useState("");
  const { busy, error, run } = useExpressAction(onSessionExpired);
  useEffect(() => {
    if (!image) { setImagePreview(""); return; }
    const url = URL.createObjectURL(image);
    setImagePreview(url);
    return () => URL.revokeObjectURL(url);
  }, [image]);
  const imageSrc = image ? imagePreview : item?.imageAlt
    ? `/api/admin/${path}/${item.id}/image?v=${item.revision}` : "";
  function update<K extends keyof typeof blank>(key: K, value: typeof blank[K]) {
    setFields(current => ({ ...current, [key]: value }));
  }
  function save() {
    void run("save", async () => {
      const { title, category, author, email, prompt, result, resultUrl, status, reviewNote } = fields;
      await api(path + (item ? "/" + item.id : ""), {
        method: item ? "PUT" : "POST",
        data: {
          title, category, author, email: email.trim(), prompt, result, resultUrl: resultUrl.trim() || null, status, reviewNote,
          donation: showDonation ? donation : null, donationConsent: showDonation ? true : undefined,
          image: hasImage ? { alt: imageAlt, ...(image && { data: await encodeImage(image) }) } : null,
          revision: item?.revision,
        },
      });
      onSaved();
      onClose();
    });
  }
  return <Drawer title={readOnly ? "รายละเอียดกระทู้" : item ? "ตรวจและแก้ไขกระทู้" : "เพิ่มตัวอย่าง Prompt"}
    onClose={() => { if (!busy) onClose(); }}>
    <form className="editor-fields express-drawer" onSubmit={e => { e.preventDefault(); save(); }}>
      {item?.submittedAt && <p className="muted">รับเมื่อ {dateTime(item.submittedAt)}</p>}
      <fieldset className="express-fields" disabled={readOnly || !!busy}>
        <label className="editor-field">หัวข้อกระทู้<input required maxLength={120} value={fields.title} onChange={e => update("title", e.target.value)} /></label>
        <div className="express-field-grid">
          <label className="editor-field">ชื่อผู้เขียน<input required maxLength={100} value={fields.author} onChange={e => update("author", e.target.value)} /></label>
          <label className="editor-field">หมวดหมู่<input required maxLength={60} value={fields.category} onChange={e => update("category", e.target.value)} /></label>
        </div>
        <label className="editor-field">อีเมลติดต่อภายใน (ไม่บังคับ)<input type="email" maxLength={254} value={fields.email} onChange={e => update("email", e.target.value)} /></label>
        <label className="editor-field">Prompt ที่ใช้<textarea required rows={5} maxLength={8000} value={fields.prompt} onChange={e => update("prompt", e.target.value)} /></label>
        <ResultEditor value={fields.result} onChange={value => update("result", value)} readOnly={readOnly} />
        <label className="editor-field">ลิงก์ผลลัพธ์<input type="url" maxLength={1024} value={fields.resultUrl}
          onChange={e => update("resultUrl", e.target.value)} placeholder="https://…" /></label>
        {item?.resultUrl && fields.resultUrl === item.resultUrl && <a href={item.resultUrl} target="_blank" rel="noreferrer">เปิดลิงก์ผลลัพธ์เพื่อตรวจ</a>}
        {!readOnly && <label className="editor-field">ภาพประกอบ
          <input type="file" accept={imageTypes.join(",")} onChange={e => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            if (!imageTypes.includes(file.type) || file.size > 2 * 1024 * 1024) {
              setFileError("เลือก JPG, PNG หรือ WebP ขนาดไม่เกิน 2 MB");
              return;
            }
            setFileError("");
            setImage(file);
            setHasImage(true);
          }} />
          <small>ภาพนิ่ง JPG, PNG หรือ WebP สูงสุด 2 MB</small>
        </label>}
        {fileError && <p className="error" role="alert">{fileError}</p>}
        {hasImage && <>
          {imageSrc && <img className="editor-image-preview" src={imageSrc} alt={imageAlt || "ตัวอย่างภาพที่เลือก"} />}
          <label className="editor-field">คำอธิบายภาพ<input required maxLength={200} value={imageAlt} onChange={e => setImageAlt(e.target.value)} /></label>
          {!readOnly && <button type="button" className="secondary" onClick={() => { setHasImage(false); setImage(null); setImageAlt(""); }}>เอาภาพออก</button>}
        </>}
        <label className="check-row"><input type="checkbox" checked={showDonation} onChange={e => setShowDonation(e.target.checked)} />
          เจ้าของบัญชียินยอมให้แสดงบัญชีรับการสนับสนุนในกระทู้</label>
        {showDonation && <div className="express-review express-fields">
          {(["bank", "holder", "account"] as const).map((key, index) => <label className="editor-field" key={key}>
            {["ธนาคาร", "ชื่อเจ้าของบัญชี", "เลขบัญชี"][index]}
            <input required value={donation[key]} onChange={e => setDonation({ ...donation, [key]: e.target.value })}
              maxLength={[100, 140, 32][index]} inputMode={key === "account" ? "numeric" : undefined} />
          </label>)}
        </div>}
        <label className="editor-field">ผลคัดเลือก
          <select aria-label="ผลคัดเลือก" value={fields.status} onChange={e => update("status", e.target.value as PromptPost["status"])}>
            {Object.entries(promptStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="editor-field">บันทึกผลสำหรับทีมงาน<textarea rows={3} value={fields.reviewNote} maxLength={1200} onChange={e => update("reviewNote", e.target.value)} /></label>
      </fieldset>
      {error && <p className="error" role="alert">{error}</p>}
      {!readOnly && <div className="express-actions">
        <button className="primary" disabled={!!busy}>{busy ? "กำลังบันทึก…" : fields.status === "approved" ? "บันทึกและเผยแพร่" : "บันทึกกระทู้"}</button>
      </div>}
    </form>
  </Drawer>;
}

export function ExpressPrompts({ session, onSessionExpired }: PanelProps) {
  const { data, loading, error, reload } = useLoad<PromptPost[]>(path, onSessionExpired);
  const [filter, setFilter] = useState("");
  const [query, setQuery] = useState("");
  const [editor, setEditor] = useState<PromptPost | "new" | null>(null);
  const [remove, setRemove] = useState<PromptPost | null>(null);
  const rows = (data ?? []).filter(item => (!filter || item.status === filter) &&
    [item.title, item.category, item.author].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const canEdit = permission(session, "company", "edit");
  return <section className="express-section" aria-labelledby="express-prompts">
    <h2 id="express-prompts">ตัวอย่าง Prompt</h2>
    <div className="toolbar">
      <SearchBox label="ค้นหากระทู้หรือผู้เขียน" value={query} onChange={setQuery} />
      <select aria-label="กรองสถานะกระทู้" value={filter} onChange={e => setFilter(e.target.value)}>
        <option value="">ทุกสถานะ</option>
        {Object.entries(promptStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
      {permission(session, "company", "create") && <button className="primary" disabled={!data} onClick={() => setEditor("new")}>
        <Plus size={18} />เพิ่มตัวอย่าง Prompt
      </button>}
    </div>
    {error && <Retry message={error} reload={reload} />}
    {loading && !data ? <Skeleton /> : data && (rows.length ? <div className="table-shell express-table"><table>
      <thead><tr><th>กระทู้</th><th>ผู้เขียน</th><th>ผลคัดเลือก</th><th>จัดการ</th></tr></thead>
      <tbody>{rows.map(item => <tr key={item.id}>
        <th scope="row"><button className="row-link" onClick={() => setEditor(item)}>{item.title}</button><small className="muted">{item.category}</small></th>
        <td data-label="ผู้เขียน">{item.author}</td>
        <td data-label="ผลคัดเลือก"><span className={"status " + statusClass[item.status]}>{promptStatuses[item.status]}</span></td>
        <td><div className="row-actions">
          <button className="secondary" onClick={() => setEditor(item)}>{canEdit ? "ตรวจและแก้ไข" : "เปิดดู"}</button>
          {permission(session, "company", "delete") && <button className="secondary" onClick={() => setRemove(item)}>ลบ</button>}
        </div></td>
      </tr>)}</tbody>
    </table></div> : <p className="empty">{data.length ? "ไม่พบกระทู้ที่ตรงกับตัวกรอง" : "ยังไม่มีกระทู้"}</p>)}
    {editor && <PromptEditor item={editor === "new" ? null : editor} readOnly={editor !== "new" && !canEdit}
      onClose={() => setEditor(null)} onSaved={reload} onSessionExpired={onSessionExpired} />}
    {remove && <DeleteDialog name={remove.title} path={path + "/" + remove.id} data={{ revision: remove.revision }}
      onClose={() => setRemove(null)} onSaved={reload} />}
  </section>;
}
