import { Retry, Skeleton } from "./ui.tsx";
import { useState } from "react";
import type { Application, ContentRow, NetworkEdge } from "./types.ts";
import { dateTime, useLoad } from "./api.ts";
import { applicationLabels } from "./collections.ts";
import { Drawer } from "./editor.tsx";
import { DeleteDialog, FormDialog, mutate } from "./dialogs.tsx";
import { permission, type Session } from "./permissions.ts";
type Props = { session: Session; onSessionExpired: () => void };
const applicantFields = [
  ["applicant_name", "ชื่อผู้สมัคร", "text"],
  ["email", "อีเมล", "email"],
  ["school", "สถาบัน", "text"],
  ["interest_area", "สาขาที่สนใจ", "text"],
  ["portfolio_url", "ลิงก์ผลงาน", "url"],
] as const;
export function Inbox({ session, onSessionExpired }: Props) {
  const page = "internship-applications";
  const [filter, setFilter] = useState(""),
    [offset, setOffset] = useState(0),
    [editor, setEditor] = useState<{ row: Application | null } | null>(null);
  const [detail, setDetail] = useState<Application | null>(null),
    [del, setDel] = useState<Application | null>(null);
  const inbox = useLoad<{ items: Application[]; next_offset: number | null }>(
    page + "?offset=" + offset + (filter ? "&status=" + filter : ""),
    onSessionExpired,
  );
  const refresh = () => {
    setOffset(0);
    inbox.reload();
  };
  return (
    <>
      <div className="toolbar">
        <label>
          สถานะ{" "}
          <select
            value={filter}
            onChange={(e) => {
              setOffset(0);
              setFilter(e.target.value);
            }}
          >
            <option value="">ทั้งหมด</option>
            {Object.entries(applicationLabels).map(([s, l]) => (
              <option key={s} value={s}>
                {l}
              </option>
            ))}
          </select>
        </label>
        {permission(session, page, "create") && (
          <button className="primary" onClick={() => setEditor({ row: null })}>
            เพิ่มใบสมัคร
          </button>
        )}
      </div>
      {inbox.error && <Retry message={inbox.error} reload={inbox.reload} />}
      {inbox.loading && !inbox.data ? <Skeleton /> : inbox.error && !inbox.data ? null : inbox.data?.items.length ? (
        <div className="table-shell">
          <table>
            <thead>
              <tr>
                <th>ผู้สมัคร</th>
                <th>อีเมล</th>
                <th>สถานะ</th>
                <th>รับเมื่อ</th>
                <th>จัดการ</th>
              </tr>
            </thead>
            <tbody>
              {inbox.data.items.map((row) => (
                <tr key={row.id}>
                  <th>
                    <button className="row-link" onClick={() => setDetail(row)}>
                      {row.applicant_name}
                    </button>
                  </th>
                  <td data-label="อีเมล">{row.email}</td>
                  <td data-label="สถานะ">{applicationLabels[row.status]}</td>
                  <td data-label="รับเมื่อ">{dateTime(row.submitted_at)}</td>
                  <td>
                    {permission(session, page, "edit") && (
                      <button
                        className="secondary"
                        onClick={() => setEditor({ row })}
                      >
                        แก้ไข
                      </button>
                    )}{" "}
                    {permission(session, page, "delete") && (
                      <button className="secondary" onClick={() => setDel(row)}>
                        ลบ
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="empty">
          ยังไม่มีใบสมัครในสถานะนี้
        </p>
      )}
      <div className="pagination">
        {offset > 0 && (
          <button onClick={() => setOffset(Math.max(0, offset - 25))}>
            หน้าก่อน
          </button>
        )}
        {inbox.data?.next_offset != null && (
          <button onClick={() => setOffset(inbox.data!.next_offset!)}>
            หน้าถัดไป
          </button>
        )}
      </div>
      {detail && (
        <Drawer title={detail.applicant_name} onClose={() => setDetail(null)}>
          <div className="editor-fields">
            {applicantFields.map(([k, l]) => (
              <p key={k}>
                <strong>{l}</strong> ·{" "}
                {k === "portfolio_url" && detail[k] ? (
                  <a href={detail[k]} target="_blank" rel="noreferrer">
                    เปิดลิงก์ผลงาน
                  </a>
                ) : (
                  detail[k] || "—"
                )}
              </p>
            ))}
          </div>
        </Drawer>
      )}
      {editor && permission(session, page, editor.row ? "edit" : "create") && (
        <FormDialog
          title={editor.row ? "แก้ไขใบสมัคร" : "เพิ่มใบสมัคร"}
          onClose={() => setEditor(null)}
          onSave={(f) => {
            const fields = Object.fromEntries(
              applicantFields.map(([k]) => [k, f.get(k) || null]),
            );
            return editor.row
              ? mutate(
                  page + "/" + editor.row.id,
                  "PATCH",
                  { status: f.get("status"), fields },
                  refresh,
                )
              : mutate(
                  page,
                  "POST",
                  { ...fields, notice_acknowledged: f.has("notice") },
                  refresh,
                );
          }}
        >
          {applicantFields.map(([k, l, t]) => (
            <label className="editor-field" key={k}>
              {l}
              <input
                name={k}
                type={t}
                defaultValue={editor.row?.[k] ?? ""}
                required={k !== "portfolio_url"}
              />
            </label>
          ))}
          {editor.row ? (
            <label className="editor-field">
              สถานะ
              <select name="status" defaultValue={editor.row.status}>
                {Object.entries(applicationLabels).map(([s, l]) => (
                  <option key={s} value={s}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <label className="check-row">
              <input type="checkbox" required name="notice" />
              ผู้สมัครรับทราบประกาศข้อมูลส่วนบุคคลแล้ว
            </label>
          )}
        </FormDialog>
      )}
      {del && permission(session, page, "delete") && (
        <DeleteDialog
          name={del.applicant_name}
          path={page + "/" + del.id}
          onSaved={refresh}
          onClose={() => setDel(null)}
        />
      )}
    </>
  );
}
export function Edges({
  session,
  onSessionExpired,
  nodes,
}: Props & { nodes: ContentRow[] }) {
  const page = "network-nodes",
    path = "network-edges";
  const { data, error, reload, loading } = useLoad<NetworkEdge[]>(
    path,
    onSessionExpired,
  );
  const [editor, setEditor] = useState<{ row: NetworkEdge | null } | null>(
      null,
    ),
    [del, setDel] = useState<NetworkEdge | null>(null);
  const names = new Map(nodes.map((n) => [n.id, n.name]));
  const name = (edge: NetworkEdge) => names.get(edge.source_id) + " → " + names.get(edge.target_id);
  const edgePath = (edge: NetworkEdge) => path + "/" + edge.source_id + "/" + edge.target_id;
  return (
    <section className="edge-section">
      <div className="toolbar">
        <h2>เส้นเชื่อมโครงข่าย</h2>
        {permission(session, page, "create") && (
          <button
            className="primary"
            disabled={nodes.length < 2}
            onClick={() => setEditor({ row: null })}
          >
            เพิ่มเส้นเชื่อม
          </button>
        )}
      </div>
      {error && <Retry message={error} reload={reload} />}
      {loading && !data && <Skeleton kind="list" />}
      <ul className="edge-list">
        {data?.map((e) => (
          <li key={e.source_id + e.target_id}>
            <span>
              {name(e)} · {e.label} {e.label_en}
            </span>
            <div className="row-actions">
              {permission(session, page, "edit") && (
                <button
                  className="secondary"
                  onClick={() => setEditor({ row: e })}
                >
                  แก้ไข
                </button>
              )}
              {permission(session, page, "delete") && (
                <button className="secondary" onClick={() => setDel(e)}>
                  ลบ
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {data?.length === 0 && <p className="empty">ยังไม่มีเส้นเชื่อม</p>}
      {editor && permission(session, page, editor.row ? "edit" : "create") && (
        <FormDialog
          title={editor.row ? "แก้ไขเส้นเชื่อม" : "เพิ่มเส้นเชื่อม"}
          onClose={() => setEditor(null)}
          onSave={(f) =>
            mutate(
              editor.row ? edgePath(editor.row) : path,
              editor.row ? "PUT" : "POST",
              {
                source_id: f.get("source_id"),
                target_id: f.get("target_id"),
                label: f.get("label"),
                label_en: f.get("label_en"),
              },
              reload,
            )
          }
        >
          {(["source_id", "target_id"] as const).map((k, i) => (
            <label key={k} className="editor-field">
              {i ? "ปลายทาง" : "ต้นทาง"}
              <select
                name={k}
                defaultValue={editor.row?.[k] ?? ""}
                required
              >
                <option value="" disabled>
                  เลือกจุด
                </option>
                {nodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <label className="editor-field">
            คำอธิบายเส้น
            <input
              name="label"
              maxLength={160}
              defaultValue={editor.row?.label}
            />
          </label>
          <label className="editor-field">
            คำอธิบายเส้น (EN)
            <input
              name="label_en"
              maxLength={160}
              defaultValue={editor.row?.label_en}
            />
          </label>
        </FormDialog>
      )}
      {del && permission(session, page, "delete") && (
        <DeleteDialog
          name={name(del)}
          path={edgePath(del)}
          onSaved={reload}
          onClose={() => setDel(null)}
        />
      )}
    </section>
  );
}
