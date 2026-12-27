import { lazy, Suspense, useState, type FormEvent } from "react";
import { Building2, Heart, Layers, ListChecks } from "lucide-react";
import { api, useLoad } from "./api.ts";
import { CompanyPanel } from "./company.tsx";
import { ExpressSoftware } from "./express-software.tsx";
import { expressPath, useExpressAction, type PanelProps } from "./express-admin.ts";
import { permission } from "./permissions.ts";
import { Retry, Skeleton } from "./ui.tsx";

const ExpressPrompts = lazy(() => import("./express-prompts.tsx").then(module => ({ default: module.ExpressPrompts })));

const tabs = [
  ["company", "ข้อมูลบริษัท", Building2],
  ["company/software", "คลังซอฟต์แวร์ฟรี", Layers],
  ["company/prompts", "ตัวอย่าง Prompt", ListChecks],
  ["company/support", "สนับสนุน AI Express", Heart],
] as const;

export const isCompanyWork = (hash: string) => tabs.some(([route]) => route === hash);
const path = expressPath + "/donation";
type CompanyDonation = { bank: string; company: string; account: string };
const donationFields = [
  ["bank", "ธนาคาร", 100], ["company", "ชื่อบัญชีบริษัท", 140], ["account", "เลขบัญชี", 32],
] as const;

function ExpressDonation({ session, onSessionExpired }: PanelProps) {
  const { data, loading, error: loadError, reload, replaceData } = useLoad<CompanyDonation>(path, onSessionExpired);
  const [notice, setNotice] = useState("");
  const { busy, error, run } = useExpressAction(onSessionExpired);
  const canCreate = permission(session, "company", "create");
  const canEdit = permission(session, "company", "edit");
  const canDelete = permission(session, "company", "delete");
  const canSave = canEdit || (!data && canCreate);
  const canDisable = canDelete || canEdit;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!window.confirm("ยืนยันเผยแพร่บัญชีของบริษัทในส่วนสนับสนุน AI Express หรือไม่?")) return;
    const form = new FormData(event.currentTarget);
    const account = String(form.get("account"));
    const values = { bank: String(form.get("bank")).trim(), company: String(form.get("company")).trim(), account };
    const method = !data && canCreate ? "POST" : "PUT";
    setNotice("");
    void run("save", async () => {
      await api(path, { method, data: values });
      replaceData({ ...values, account: account.replace(/\D/g, "") });
      setNotice("เผยแพร่ข้อมูลบัญชีสนับสนุน AI Express แล้ว");
    });
  }
  function disable() {
    if (!window.confirm("ปิดการแสดงบัญชีสนับสนุน AI Express บนหน้าบ้านหรือไม่?")) return;
    setNotice("");
    void run("disable", async () => {
      await api(path, canDelete ? { method: "DELETE" } : { method: "PUT", data: { disable: true } });
      replaceData(null);
      setNotice("ปิดการแสดงบัญชีสนับสนุนแล้ว");
    });
  }
  return <section className="panel express-support" aria-labelledby="express-support">
    <h2 id="express-support">สนับสนุน AI Express</h2>
    {loadError && <Retry message={loadError} reload={reload} />}
    {loading && !data ? <div role="status">
      <span className="sr-only">กำลังโหลดบัญชีสนับสนุน</span>
      <div className="skeleton express-support-skeleton" aria-hidden="true">{donationFields.map(([key]) => <div key={key}>
        <i className="company-label-placeholder" /><i className="company-input-placeholder" />
      </div>)}</div>
    </div> : (!loadError || data) && <>
      <p className="muted">{data ? "บัญชีนี้แสดงในส่วนสนับสนุน AI Express บนหน้าบ้าน" : "ยังไม่เปิดแสดงบัญชีสนับสนุนบนหน้าบ้าน"}</p>
      {notice && <p className="status-line" role="status">{notice}</p>}
      {(canSave || data) && <form className="express-form" onSubmit={submit}
        key={JSON.stringify(data)} aria-label="บัญชีสนับสนุน AI Express">
        <fieldset className="express-fields" disabled={!canSave || !!busy}>
          {donationFields.map(([key, label, maxLength]) => <label className="editor-field" key={key}>{label}
            <input name={key} required defaultValue={data?.[key] ?? ""} maxLength={maxLength}
              inputMode={key === "account" ? "numeric" : undefined} />
          </label>)}
        </fieldset>
        {error && <p className="error" role="alert">{error}</p>}
        {(canSave || (data && canDisable)) && <div className="express-actions">
          {canSave && <button className="primary" disabled={!!busy}>{busy === "save" ? "กำลังบันทึก…" : "เผยแพร่บัญชีบริษัท"}</button>}
          {data && canDisable && <button type="button" className="secondary" onClick={disable} disabled={!!busy}>
            {busy === "disable" ? "กำลังปิด…" : "ปิดการแสดงบัญชี"}
          </button>}
        </div>}
      </form>}
    </>}
  </section>;
}

export function CompanyWork({ route, ...props }: PanelProps & { route: string }) {
  return <div className="company-work">
    <nav className="company-work-tabs panel" aria-label="หัวข้องานบริษัท">
      {tabs.map(([href, label, Icon]) => <a key={href} href={"#/" + href} aria-current={href === route ? "page" : undefined}>
        <Icon size={18} aria-hidden />{label}
      </a>)}
    </nav>
    {route === "company/software" ? <ExpressSoftware {...props} />
      : route === "company/prompts" ? <Suspense fallback={<section className="express-section">
          <h2>ตัวอย่าง Prompt</h2><Skeleton />
        </section>}><ExpressPrompts {...props} /></Suspense>
      : route === "company/support" ? <ExpressDonation {...props} />
      : <CompanyPanel {...props} />}
  </div>;
}
