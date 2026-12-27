import { useState, type ReactNode, type FormEvent } from "react";
import { Drawer } from "./editor.tsx";
import { api, errorMessage, type ApiOptions } from "./api.ts";

export function FormDialog({
  title,
  children,
  label = "ยืนยันบันทึก",
  pendingLabel = "กำลังบันทึก…",
  onClose,
  onSave,
  danger = false,
}: {
  title: string;
  children: ReactNode;
  label?: string;
  pendingLabel?: string;
  onClose: () => void;
  onSave: (form: FormData) => Promise<void>;
  danger?: boolean;
}) {
  const [pending, setPending] = useState(false),
    [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError("");
    try {
      await onSave(form);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  }
  return (
    <Drawer
      title={title}
      onClose={() => {
        if (!pending) onClose();
      }}
    >
      <form className="editor" onSubmit={submit}>
        <div className="editor-fields">
          {children}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
        </div>
        <div className="editor-actions">
          <button
            type="button"
            className="secondary"
            autoFocus={danger}
            disabled={pending}
            onClick={onClose}
          >
            ยกเลิก
          </button>
          <button className={danger ? "danger" : "primary"} disabled={pending}>
            {pending ? pendingLabel : label}
          </button>
        </div>
      </form>
    </Drawer>
  );
}
export function DeleteDialog({
  name,
  path,
  onClose,
  onSaved,
  note,
  data,
}: {
  name: string;
  path: string;
  onClose: () => void;
  onSaved: () => void;
  note?: string;
  data?: unknown;
}) {
  return (
    <FormDialog
      title="ยืนยันการลบ"
      label="ยืนยันลบ"
      danger
      onClose={onClose}
      onSave={async () => {
        await api(path, { method: "DELETE", data });
        onSaved();
      }}
    >
      <p>
        ลบ <strong>{name}</strong> ออกจากระบบหรือไม่?
      </p>
      {note && <p>{note}</p>}
    </FormDialog>
  );
}
export async function mutate(
  path: string,
  method: ApiOptions["method"],
  data: unknown,
  done: () => void,
) {
  await api(path, { method, data });
  done();
}
