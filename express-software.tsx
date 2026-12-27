import { useState } from "react";
import { Plus, ScanSearch } from "lucide-react";
import { api, dateTime, useLoad } from "./api.ts";
import { DeleteDialog } from "./dialogs.tsx";
import { Drawer } from "./editor.tsx";
import { expressPath, softwareStatuses, useExpressAction, type PanelProps, type Software, type VersionReview } from "./express-admin.ts";
import { permission } from "./permissions.ts";
import { Retry, SearchBox, Skeleton } from "./ui.tsx";

const path = expressPath + "/software";
const blank = {
  title: "", repo: "", sourceUrl: "", version: "", detail: "",
  status: "pending" as keyof typeof softwareStatuses, note: "", published: false,
};
const statusClass = { pending: "pending", reviewing: "", reviewed: "approved", risk: "suspended" };
const versionLabel = (version: string) => /^[a-f0-9]{40}$/i.test(version) ? version.slice(0, 10) : version || "ยังไม่ระบุ";

function ReviewStatus({ status }: { status: keyof typeof softwareStatuses }) {
  return <span className={"status " + statusClass[status]}>{softwareStatuses[status]}</span>;
}

function ReviewFields({ status, note, onChange }: {
  status: VersionReview["status"];
  note: string;
  onChange: (review: Pick<VersionReview, "status" | "note">) => void;
}) {
  return <>
    <label className="editor-field">ผลตรวจ
      <select aria-label="ผลตรวจ" value={status} onChange={e => onChange({ status: e.target.value as VersionReview["status"], note })}>
        {Object.entries(softwareStatuses).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
      </select>
    </label>
    <label className="editor-field">สรุปผลตรวจสำหรับหน้าบ้าน
      <textarea rows={3} maxLength={1200} value={note} required={status === "reviewed" || status === "risk"}
        onChange={e => onChange({ status, note: e.target.value })} />
    </label>
  </>;
}

function ScanReport({ item }: { item: Software }) {
  const report = item.report;
  if (!report) return null;
  return <details className="express-review">
    <summary>ผลคัดกรองซอร์ส</summary>
    <p>{report.ref} · {report.sha.slice(0, 10)}</p>
    <p>อ่าน {report.files.length} จาก {report.candidates} ไฟล์ · เปิดไม่ได้ {report.failed} ไฟล์{report.truncated ? " · รายชื่อไฟล์มาไม่ครบ" : ""}</p>
    <p className="muted">ใช้ประกอบการพิจารณาของทีมงาน ครอบคลุมไฟล์ข้อความที่แสดงในรายงาน</p>
    <ul>{report.flags.map(({ path, line, reason }) => <li key={path + ":" + line + ":" + reason}>
      <a target="_blank" rel="noreferrer" href={item.repo + "/blob/" + report.sha + "/" + path.split("/").map(encodeURIComponent).join("/") + "#L" + line}>
        {path} บรรทัด {line}
      </a>{" "}{reason}
    </li>)}</ul>
  </details>;
}

function SoftwareEditor({ item, readOnly, onClose, onSaved, onSessionExpired }: {
  item: Software | null;
  readOnly: boolean;
  onClose: () => void;
  onSaved: () => void;
  onSessionExpired: () => void;
}) {
  const [base, setBase] = useState(item);
  const [fields, setFields] = useState(() => item ? { ...item, sourceUrl: item.sourceUrl ?? "" } : blank);
  const [history, setHistory] = useState<VersionReview | null>(null);
  const [notice, setNotice] = useState("");
  const { busy, error, run } = useExpressAction(onSessionExpired);
  const changedRelease = !!base && (base.version !== fields.version.trim() || base.repo.toLowerCase() !== fields.repo.trim().toLowerCase());
  const dirty = base && Object.keys(blank).some(key => {
    const field = key as keyof typeof blank;
    return fields[field] !== (base[field] ?? "");
  });
  function update<K extends keyof typeof blank>(key: K, value: typeof blank[K]) {
    setFields(current => ({ ...current, [key]: value }));
  }
  function save() {
    void run("save", async () => {
      const { title, repo, sourceUrl, version, detail, status, note, published } = fields;
      await api(path + (base ? "/" + base.id : ""), {
        method: base ? "PUT" : "POST",
        data: {
          title, repo, sourceUrl: sourceUrl.trim() || null, version, detail, published,
          status: changedRelease ? "pending" : status, note: changedRelease ? "" : note, revision: base?.revision,
        },
      });
      onSaved();
      onClose();
    });
  }
  function scan() {
    if (!base || dirty || (base.reviewedAt && !window.confirm("สแกนซอร์สใหม่และเปลี่ยนรุ่นปัจจุบันเป็นกำลังตรวจสอบหรือไม่?"))) return;
    void run("scan", async () => {
      const saved = await api<Software>(path + "/" + base.id + "/scan", { method: "PATCH", data: { revision: base.revision } });
      if (saved) {
        setBase(saved);
        setFields({ ...saved, sourceUrl: saved.sourceUrl ?? "" });
        setNotice("คัดกรองซอร์สแล้ว เปิดรายงานเพื่อบันทึกผลตรวจของทีมงาน");
        onSaved();
      }
    });
  }
  function saveHistory() {
    if (!base || !history) return;
    void run("history", async () => {
      const saved = await api<Software>(path + "/" + base.id + "/versions/" + encodeURIComponent(history.version), {
        method: "PUT", data: { revision: base.revision, status: history.status, note: history.note },
      });
      if (saved) {
        setBase(saved);
        setHistory(null);
        setNotice("บันทึกผลตรวจรุ่นก่อนหน้าแล้ว");
        onSaved();
      }
    });
  }
  return <Drawer title={readOnly ? "รายละเอียดซอฟต์แวร์" : item ? "ตรวจและแก้ไขซอฟต์แวร์" : "เพิ่มซอฟต์แวร์"}
    onClose={() => { if (!busy) onClose(); }}>
    <div className="editor-fields express-drawer">
      {base?.email && <p className="muted">ผู้เสนอ {base.email}{base.submittedAt && " · " + dateTime(base.submittedAt)}</p>}
      {notice && <p className="status-line" role="status">{notice}</p>}
      <form className="express-form" onSubmit={e => { e.preventDefault(); save(); }}>
        <fieldset className="express-fields" disabled={readOnly || !!busy}>
          <label className="editor-field">ชื่อซอฟต์แวร์<input required maxLength={100} value={fields.title} onChange={e => update("title", e.target.value)} /></label>
          <label className="editor-field">ลิงก์ GitHub<input type="url" required value={fields.repo} onChange={e => update("repo", e.target.value)} /></label>
          <label className="editor-field">แท็กหรือคอมมิตปัจจุบัน<input maxLength={64} value={fields.version}
            onChange={e => update("version", e.target.value)} placeholder="เช่น v2.0.0" /></label>
          <label className="editor-field">รายละเอียด<textarea maxLength={700} rows={3} value={fields.detail} onChange={e => update("detail", e.target.value)} /></label>
          <label className="editor-field">ลิงก์อ้างอิง<input type="url" maxLength={1024} value={fields.sourceUrl}
            onChange={e => update("sourceUrl", e.target.value)} placeholder="https://…" /></label>
          {changedRelease ? <p className="muted">
            {base?.history.some(entry => entry.version === fields.version.trim())
              ? "เมื่อบันทึก ระบบจะนำผลตรวจของรุ่นนี้จากประวัติกลับมาแสดง"
              : "เมื่อบันทึก รุ่นใหม่จะรอตรวจสอบ และผลตรวจของรุ่นเดิมจะอยู่ในประวัติ"}
          </p> : <ReviewFields status={fields.status} note={fields.note} onChange={review => setFields({ ...fields, ...review })} />}
          <label className="check-row"><input type="checkbox" checked={fields.published} onChange={e => update("published", e.target.checked)} />แสดงในคลังซอฟต์แวร์หน้าบ้าน</label>
        </fieldset>
        {!readOnly && <div className="express-actions">
          <button className="primary" disabled={!!busy}>{busy === "save" ? "กำลังบันทึก…" : "บันทึกซอฟต์แวร์"}</button>
          {base && <button type="button" className="secondary" disabled={!!busy || !!dirty || !base.version} onClick={scan}>
            <ScanSearch size={17} />{busy === "scan" ? "กำลังสแกน…" : "คัดกรองซอร์สรุ่นปัจจุบัน"}
          </button>}
        </div>}
      </form>
      {base && <ScanReport item={base} />}
      {base && base.history.length > 0 && <section className="express-review" aria-labelledby="software-history">
        <h3 id="software-history">ผลตรวจรุ่นก่อนหน้า</h3>
        <ul className="express-history">
          {base.history.map(entry => <li key={entry.version}>
            <div className="express-actions"><strong>{entry.version}</strong><ReviewStatus status={entry.status} />
              {!readOnly && <button type="button" className="secondary" disabled={!!busy}
                onClick={() => setHistory(entry)}>แก้ผลตรวจ {versionLabel(entry.version)}</button>}
            </div>
            {entry.note && <p>{entry.note}</p>}
            {entry.reviewedAt && <small className="muted">ตรวจเมื่อ {dateTime(entry.reviewedAt)}</small>}
            {entry.sha && <p><a href={base.repo + "/tree/" + entry.sha} target="_blank" rel="noreferrer">ซอร์สที่ตรวจ {entry.sha.slice(0, 10)}</a></p>}
            {history?.version === entry.version && <form className="express-form" onSubmit={e => { e.preventDefault(); saveHistory(); }}>
              <fieldset className="express-fields" disabled={!!busy}>
                <ReviewFields status={history.status} note={history.note} onChange={next => setHistory({ ...history, ...next })} />
              </fieldset>
              <div className="express-actions">
                <button className="primary" disabled={!!busy}>{busy === "history" ? "กำลังบันทึก…" : "บันทึกผลตรวจรุ่นนี้"}</button>
                <button type="button" className="secondary" disabled={!!busy} onClick={() => setHistory(null)}>ยกเลิก</button>
              </div>
            </form>}
          </li>)}
        </ul>
      </section>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  </Drawer>;
}

export function ExpressSoftware({ session, onSessionExpired }: PanelProps) {
  const { data, loading, error, reload } = useLoad<Software[]>(path, onSessionExpired);
  const [filter, setFilter] = useState("");
  const [query, setQuery] = useState("");
  const [editor, setEditor] = useState<Software | "new" | null>(null);
  const [remove, setRemove] = useState<Software | null>(null);
  const rows = (data ?? []).filter(item => (!filter || (filter === "queue"
    ? item.submittedAt && !item.published && !item.reviewedAt
    : item.status === filter)) &&
    [item.title, item.repo, item.version, ...item.history.map(entry => entry.version)].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const canEdit = permission(session, "company", "edit");
  return <section className="express-section" aria-labelledby="express-software">
    <h2 id="express-software">คลังซอฟต์แวร์ฟรี</h2>
    <div className="toolbar">
      <SearchBox label="ค้นหาซอฟต์แวร์หรือเวอร์ชัน" value={query} onChange={setQuery} />
      <select aria-label="กรองซอฟต์แวร์" value={filter} onChange={e => setFilter(e.target.value)}>
        <option value="">ทุกรายการ</option>
        <option value="queue">คิวข้อเสนอจากผู้ใช้</option>
        {Object.entries(softwareStatuses).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
      </select>
      {permission(session, "company", "create") && <button className="primary" disabled={!data} onClick={() => setEditor("new")}>
        <Plus size={18} />เพิ่มซอฟต์แวร์
      </button>}
    </div>
    {error && <Retry message={error} reload={reload} />}
    {loading && !data ? <Skeleton /> : data && (rows.length ? <div className="table-shell express-table"><table>
      <thead><tr><th>ซอฟต์แวร์</th><th>รุ่นปัจจุบัน</th><th>ผลตรวจ</th><th>การเผยแพร่</th><th>จัดการ</th></tr></thead>
      <tbody>{rows.map(item => <tr key={item.id}>
        <th scope="row"><button className="row-link" onClick={() => setEditor(item)}>{item.title}</button>
          <small className="muted">{item.submittedAt ? "ผู้ใช้เสนอ" : "ทีมงานเพิ่ม"}</small></th>
        <td data-label="รุ่นปัจจุบัน" title={item.version}>{versionLabel(item.version)}</td>
        <td data-label="ผลตรวจ"><ReviewStatus status={item.status} /></td>
        <td data-label="การเผยแพร่">{item.published ? "เผยแพร่แล้ว" : "คิวส่วนตัว"}</td>
        <td><div className="row-actions">
          <button className="secondary" onClick={() => setEditor(item)}>{canEdit ? "ตรวจและแก้ไข" : "เปิดดู"}</button>
          {permission(session, "company", "delete") && <button className="secondary" onClick={() => setRemove(item)}>ลบ</button>}
        </div></td>
      </tr>)}</tbody>
    </table></div> : <p className="empty">{data.length ? "ไม่พบซอฟต์แวร์ที่ตรงกับตัวกรอง" : "ยังไม่มีรายการซอฟต์แวร์"}</p>)}
    {editor && <SoftwareEditor item={editor === "new" ? null : editor} readOnly={editor !== "new" && !canEdit}
      onClose={() => setEditor(null)} onSaved={reload} onSessionExpired={onSessionExpired} />}
    {remove && <DeleteDialog name={remove.title} path={path + "/" + remove.id} data={{ revision: remove.revision }}
      note="รายการและประวัติผลตรวจของซอฟต์แวร์นี้จะถูกลบ" onClose={() => setRemove(null)} onSaved={reload} />}
  </section>;
}
