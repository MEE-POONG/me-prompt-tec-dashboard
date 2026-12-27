import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, ImagePlus, Plus, Trash2 } from "lucide-react";
import type { ProjectBlock } from "./types.ts";

const prefix = "/api/public/project-images/";
type DraftBlock = ProjectBlock & { key: string; file?: File };
export const draftBlocks = (blocks: ProjectBlock[]): DraftBlock[] => blocks.map(block => ({ ...block, key: crypto.randomUUID() }));

export function adminImageSrc(url: string) {
  return url.startsWith(prefix) ? url.replace(prefix, "/api/admin/projects/images/") : url;
}

export function ProjectContentPreview({ blocks }: { blocks: ProjectBlock[] }) {
  if (!blocks.length) return null;
  return <section className="project-content-editor"><h3>เนื้อหาในหน้าโปรเจกต์</h3>
    {blocks.map((block, index) => block.type === "text"
      ? <div key={index}><p>{block.text}</p>{block.text_en && <p lang="en">{block.text_en}</p>}</div>
      : <figure key={index}><img className="editor-image-preview" src={adminImageSrc(block.url)} alt={block.alt} />
        {block.alt && <figcaption>{block.alt}</figcaption>}{block.alt_en && <div lang="en">{block.alt_en}</div>}</figure>)}
  </section>;
}

export function ImagePicker({ label, url, file, required, onChange }: {
  label: string; url: string; file?: File; required?: boolean;
  onChange: (url: string, file?: File) => void;
}) {
  const [preview, setPreview] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    if (!file) { setPreview(""); return; }
    const objectUrl = URL.createObjectURL(file);
    setPreview(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);
  const managed = url.startsWith(prefix);
  const src = file ? preview : managed || /^https?:\/\//i.test(url) ? adminImageSrc(url) : "";

  return <div className="project-image-picker">
    <label className="editor-field">{label}
      <input type="file" accept="image/jpeg,image/png,image/webp" onChange={event => {
        const selected = event.target.files?.[0];
        event.target.value = "";
        if (!selected) return;
        if (selected.size > 5 * 1024 * 1024 || !["image/jpeg", "image/png", "image/webp"].includes(selected.type)) {
          setError("เลือกไฟล์ JPG, PNG หรือ WebP ขนาดไม่เกิน 5 MB"); return;
        }
        setError("");
        onChange(prefix + crypto.randomUUID(), selected);
      }} />
      <small>JPG, PNG หรือ WebP ไม่เกิน 5 MB ต่อรูป ระบบอัปโหลดเมื่อบันทึก</small>
    </label>
    {!managed && <label className="editor-field">หรือใช้ URL รูปภาพ
      <input type="url" placeholder="https://…" value={url} required={required} onChange={event => {
        setError(""); onChange(event.target.value);
      }} />
    </label>}
    {error && <p className="error" role="alert">{error}</p>}
    {src && <img className="editor-image-preview" src={src} alt="ตัวอย่างรูปที่เลือก" />}
    {url && (!required || managed) && <button type="button" className="secondary" onClick={() => { setError(""); onChange(""); }}>
      {required ? "เปลี่ยนไปใช้ URL รูปภาพ" : "เอารูปออก"}
    </button>}
  </div>;
}

export function ProjectContent({ blocks, onChange }: { blocks: DraftBlock[]; onChange: (value: DraftBlock[]) => void }) {
  const update = (next: DraftBlock) => onChange(blocks.map(block => block.key === next.key ? next : block));
  function move(index: number, step: number) {
    const next = blocks.slice();
    [next[index], next[index + step]] = [next[index + step], next[index]];
    onChange(next);
  }
  return <fieldset className="project-content-editor"><legend>เนื้อหาในหน้าโปรเจกต์</legend>
    <small>เพิ่มข้อความและรูปตามลำดับที่ต้องการให้แสดงต่อจากรายละเอียด</small>
    {blocks.map((block, index) => {
      const label = (block.type === "text" ? "ข้อความ" : "รูปภาพ") + " ส่วนที่ " + (index + 1);
      return <fieldset className="project-block" key={block.key}><legend>{label}</legend>
        {block.type === "text" ? <>
          <label className="editor-field">ข้อความ<textarea rows={4} required maxLength={10000} value={block.text}
            onChange={event => update({ ...block, text: event.target.value })} /></label>
          <details><summary>ข้อความภาษาอังกฤษ</summary><label className="editor-field">ข้อความ (EN)
            <textarea rows={3} maxLength={10000} value={block.text_en} onChange={event => update({ ...block, text_en: event.target.value })} /></label></details>
        </> : <>
          <ImagePicker label="เลือกไฟล์รูปภาพ" required url={block.url} file={block.file} onChange={(url, file) => update({ ...block, url, file })} />
          <label className="editor-field">คำอธิบายรูปภาพ<input maxLength={240} value={block.alt} onChange={event => update({ ...block, alt: event.target.value })} /></label>
          <details><summary>คำอธิบายภาษาอังกฤษ</summary><label className="editor-field">คำอธิบายรูปภาพ (EN)
            <input maxLength={240} value={block.alt_en} onChange={event => update({ ...block, alt_en: event.target.value })} /></label></details>
        </>}
        <div className="block-actions">
          <button type="button" className="icon-button" aria-label={`เลื่อน ${label} ขึ้น`} disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp size={16} /></button>
          <button type="button" className="icon-button" aria-label={`เลื่อน ${label} ลง`} disabled={index === blocks.length - 1} onClick={() => move(index, 1)}><ArrowDown size={16} /></button>
          <button type="button" className="secondary remove-block" aria-label={`ลบ ${label}`} onClick={() => onChange(blocks.filter(b => b.key !== block.key))}><Trash2 size={16} />{block.type === "text" ? "ลบข้อความ" : "ลบรูปภาพ"}</button>
        </div>
      </fieldset>;
    })}
    <div className="block-actions">
      <button type="button" className="secondary" disabled={blocks.length >= 32} onClick={() => onChange([...blocks, ...draftBlocks([{ type: "text", text: "", text_en: "" }])])}><Plus size={17} />เพิ่มข้อความ</button>
      <button type="button" className="secondary" disabled={blocks.length >= 32} onClick={() => onChange([...blocks, ...draftBlocks([{ type: "image", url: "", alt: "", alt_en: "" }])])}><ImagePlus size={17} />เพิ่มรูปภาพ</button>
    </div>
    {blocks.length >= 32 && <small>เพิ่มได้สูงสุด 32 ส่วนต่อโปรเจกต์</small>}
  </fieldset>;
}

export function encodeImage(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(new Error("อ่านไฟล์รูปไม่ได้ กรุณาเลือกไฟล์อีกครั้ง"));
    reader.readAsDataURL(file);
  });
}

export async function projectContentPayload(blocks: DraftBlock[], coverUrl: string, coverFile?: File) {
  const files = new Map<string, File>();
  if (coverFile) files.set(coverUrl, coverFile);
  const content_blocks = blocks.map(block => {
    if (block.type === "text") return { type: block.type, text: block.text.trim(), text_en: block.text_en.trim() };
    if (block.file) files.set(block.url, block.file);
    return { type: block.type, url: block.url.trim(), alt: block.alt.trim(), alt_en: block.alt_en.trim() };
  });
  if ([...files.values()].reduce((sum, file) => sum + file.size, 0) > 12 * 1024 * 1024) {
    throw new Error("ไฟล์รูปที่เพิ่มรวมกันเกิน 12 MB กรุณาแบ่งบันทึกหรือใช้ไฟล์ที่เล็กลง");
  }
  const image_uploads = await Promise.all([...files].map(async ([url, file]) => ({ id: url.slice(prefix.length), data: await encodeImage(file) })));
  return { content_blocks, image_uploads };
}
