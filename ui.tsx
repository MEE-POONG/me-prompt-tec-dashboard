import { Search, RotateCw } from "lucide-react";

export function Avatar({ name, email }: { name: string; email: string }) {
  const words = (name.trim() || email.split("@")[0]).split(/\s+/);
  const initial = (word: string) => word.match(/[ก-ฮ]/u)?.[0] ?? Array.from(word)[0] ?? "";
  const initials = (initial(words[0]) + (words.length > 1 ? initial(words.at(-1)!) : "")).toLocaleUpperCase();
  return <span className="avatar" aria-hidden="true">{initials}</span>;
}

export function SearchBox({ label, value, onChange }: {
  label: string; value: string; onChange: (value: string) => void;
}) {
  return <label className="search-box">
    <Search size={18} aria-hidden />
    <input aria-label={label} type="search" placeholder={label} value={value}
      onChange={event => onChange(event.target.value)} />
  </label>;
}

export function Retry({ message, reload }: { message: string; reload: () => void }) {
  return <div role="alert" className="error">
    {message}
    <button type="button" onClick={reload}><RotateCw size={16} />ลองอีกครั้ง</button>
  </div>;
}

export function Skeleton({ kind = "table" }: { kind?: "table" | "login" | "list" }) {
  return <div role="status" aria-live="polite">
    <span className="sr-only">{kind === "login" ? "กำลังตรวจสอบเซสชัน" : "กำลังโหลดข้อมูล"}</span>
    <div className={"skeleton " + kind + "-skeleton"} aria-hidden="true">
      {Array.from({ length: kind === "list" ? 3 : 6 }, (_, i) =>
        <div key={i}><i />{kind === "table" && <><i /><i /><i /></>}</div>)}
    </div>
  </div>;
}
