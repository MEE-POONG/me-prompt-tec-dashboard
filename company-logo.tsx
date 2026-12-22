import { useEffect, useRef, useState } from "react";
import { Image, UploadCloud } from "lucide-react";

const publicPrefix = "/api/public/company/logo/";
const maxSize = 5 * 1024 * 1024;

function LogoPreview({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  return <div className="company-logo-preview">
    {src && !failed ? <img src={src} alt="ตัวอย่างโลโก้บริษัท" onError={() => setFailed(true)} />
      : src ? <small>เปิดรูปไม่ได้</small> : <Image size={26} aria-hidden="true" />}
  </div>;
}

export function CompanyLogo({ url, file, pending, readOnly, onFile, onUrl }: {
  url: string;
  file?: File;
  pending: boolean;
  readOnly?: boolean;
  onFile: (file?: File) => void;
  onUrl: (url: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState("");
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const managed = url.startsWith(publicPrefix);
  const imageUrl = managed ? url.replace(publicPrefix, "/api/admin/company/logo/")
    : /^https?:\/\//i.test(url) ? url : "";
  const src = file ? preview : imageUrl;

  useEffect(() => {
    if (!file) { setPreview(""); return; }
    const objectUrl = URL.createObjectURL(file);
    setPreview(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);

  function choose(files: FileList | null) {
    if (!files?.length || pending || readOnly) return;
    if (files.length !== 1) { setError("เลือกโลโก้ได้ครั้งละ 1 ไฟล์"); return; }
    const selected = files[0];
    const accepted = ["image/png", "image/gif"].includes(selected.type)
      || (!selected.type && /\.(png|gif)$/i.test(selected.name));
    if (!accepted) { setError("กรุณาเลือกไฟล์ PNG หรือ GIF"); return; }
    if (!selected.size || selected.size > maxSize) { setError("ไฟล์ต้องมีขนาดมากกว่า 0 และไม่เกิน 5 MB"); return; }
    setError("");
    onFile(selected);
  }

  return <section className="company-logo" aria-labelledby="company-logo-title">
    <h3 id="company-logo-title">โลโก้บริษัท</h3>
    <div className="company-logo-row">
      <LogoPreview key={src} src={src} />
      {readOnly ? <p className="muted">{src ? "โลโก้บนเว็บไซต์" : "ยังไม่มีโลโก้บริษัท"}</p> : <>
        <input ref={input} type="file" hidden accept="image/png,image/gif,.png,.gif"
          onChange={event => { choose(event.currentTarget.files); event.currentTarget.value = ""; }} />
        <button className="company-logo-drop" type="button" data-dragging={dragging}
          disabled={pending} aria-labelledby="company-logo-action" aria-describedby="company-logo-formats"
          onClick={() => input.current?.click()}
          onDragOver={event => {
            if (!event.dataTransfer.types.includes("Files")) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = pending ? "none" : "copy";
            if (!pending) setDragging(true);
          }}
          onDragLeave={event => {
            if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false);
          }}
          onDrop={event => {
            if (!event.dataTransfer.files.length) return;
            event.preventDefault();
            setDragging(false);
            choose(event.dataTransfer.files);
          }}>
          <span className="company-logo-icon"><UploadCloud size={22} aria-hidden="true" /></span>
          <span className="company-logo-instructions">
            <strong id="company-logo-action">{src ? "เปลี่ยนไฟล์โลโก้" : "เลือกไฟล์โลโก้"}</strong>
            <small id="company-logo-formats">หรือลากมาวาง · PNG, GIF สูงสุด 5 MB</small>
          </span>
        </button>
      </>}
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    {!readOnly && <div className="company-logo-options">
      {file ? <>
        <p role="status"><strong>{file.name}</strong><small>จะอัปโหลดเมื่อบันทึกข้อมูลบริษัท</small></p>
        <button type="button" className="secondary" onClick={() => { onFile(); setError(""); }}>ยกเลิกไฟล์ที่เลือก</button>
      </> : <>
        <details>
          <summary>ใช้ URL รูปภาพ</summary>
          <label className="editor-field">URL โลโก้
            <input type="url" value={managed ? "" : url} placeholder="https://…" maxLength={2000}
              onInvalid={event => { const details = event.currentTarget.closest("details"); if (details) details.open = true; }}
              onChange={event => { setError(""); onUrl(event.target.value); }} />
          </label>
        </details>
        {url && <button type="button" className="secondary" onClick={() => { onUrl(""); setError(""); }}>เอาโลโก้ออก</button>}
      </>}
    </div>}
  </section>;
}
