import { useState } from "react";
import { dateTime, useLoad } from "./api.ts";
import { englishKeys, sections, type FieldDefinition } from "./collections.ts";
import { DeleteDialog } from "./dialogs.tsx";
import { Editor } from "./editor.tsx";
import { permission, type Session } from "./permissions.ts";
import type { ContentRow } from "./types.ts";
import { Retry } from "./ui.tsx";

const config = sections.company;

function CompanySkeleton() {
  const field = ({ key, type }: FieldDefinition) => key === "logo_url" ? <div key={key} className="company-logo">
    <i className="company-label-placeholder" />
    <div className="company-logo-row">
      <i className="company-logo-preview" />
      <i className="company-logo-placeholder" />
    </div>
    <i className="company-label-placeholder" />
  </div> : <div className="editor-field" key={key}>
    <i className="company-label-placeholder" />
    <i className={type === "textarea" ? "company-textarea-placeholder" : "company-input-placeholder"} />
  </div>;
  return <div role="status" aria-live="polite">
    <span className="sr-only">กำลังโหลดข้อมูลบริษัท</span>
    <section className="company-editor panel skeleton" aria-hidden="true">
      <header className="company-heading"><i /></header>
      <section className="editor-fields">
        <div className="editor-body">
          {config.fields.map(field)}
          <fieldset className="english-fields">
            <legend><i /></legend>
            {config.fields.filter(({ key }) => englishKeys.company.includes(key)).map(field)}
          </fieldset>
        </div>
      </section>
    </section>
  </div>;
}

export function CompanyPanel({ session, onSessionExpired }: { session: Session; onSessionExpired: () => void }) {
  const { data: item, error, loading, reload, replaceData } = useLoad<ContentRow>("company", onSessionExpired);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [notice, setNotice] = useState("");

  if (!item && loading) return <CompanySkeleton />;
  if (!item && error) return <Retry message={error} reload={reload} />;

  const canSave = permission(session, "company", item ? "edit" : "create");
  const canDelete = item && permission(session, "company", "delete");
  if (!item && !canSave) return <>
    {notice && <p role="status" className="status-line">{notice}</p>}
    <p className="empty">ยังไม่มีข้อมูลบริษัท</p>
  </>;

  return <section className="company-editor panel" aria-labelledby="company-heading">
    <header className="company-heading">
      <h2 id="company-heading">{item ? canSave ? "แก้ไขข้อมูลบริษัท" : "ดูข้อมูลบริษัท" : "เพิ่มข้อมูลบริษัท"}</h2>
      {item?.updated_at && <p className="muted">อัปเดตล่าสุด <time dateTime={item.updated_at}>{dateTime(item.updated_at)}</time></p>}
    </header>
    <Editor key={item ? "existing" : "new"} section="company" config={config} item={item}
      readOnly={!canSave} notice={notice} onSessionExpired={onSessionExpired}
      onSaved={saved => {
        replaceData(saved);
        setNotice(item ? "อัปเดตข้อมูลบริษัทแล้ว" : "เพิ่มข้อมูลบริษัทแล้ว");
      }}
      onDelete={canDelete ? () => setConfirmDelete(true) : undefined} />
    {item && canDelete && confirmDelete && <DeleteDialog path="company" name={item.name ?? config.label}
      onClose={() => setConfirmDelete(false)} onSaved={() => {
        replaceData(null);
        setNotice("ลบข้อมูลบริษัทแล้ว");
      }} />}
  </section>;
}
