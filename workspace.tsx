import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Login, initialToken } from "./login.tsx";
import { LogOut, Plus, Layers, TextCursorInput, UsersRound, UserRound, Menu, X, ChevronRight } from "lucide-react";
import logo from "./assets/me-logo.webp";
import { api, dateTime, errorMessage, useLoad } from "./api.ts";
import { sections, type ContentSectionKey } from "./collections.ts";
import type { ContentRow, Person } from "./types.ts";
import { Drawer, Editor } from "./editor.tsx";
import { adminImageSrc, ProjectContentPreview } from "./project-content.tsx";
import { DeleteDialog } from "./dialogs.tsx";
import { Edges, Inbox } from "./operations.tsx";
import { Members, Roles } from "./access-ui.tsx";
import { Avatar, SearchBox, Skeleton, Retry } from "./ui.tsx";
import { Profile } from "./profile.tsx";
import { pages, permission, type Session } from "./permissions.ts";
import { CompanyWork, isCompanyWork } from "./company-work.tsx";
import { WebsiteContentPanel } from "./website-content.tsx";
import { WebsiteTypographyPanel } from "./website-typography.tsx";

function Brand() {
  return (
    <div className="brand">
      <img src={logo} alt="" width="59" height="24" />
      <strong>ME PROMPT TEC</strong>
    </div>
  );
}
function ContentPanel({
  section,
  session,
  onSessionExpired,
}: {
  section: Exclude<ContentSectionKey, "company">;
  session: Session;
  onSessionExpired: () => void;
}) {
  const config = sections[section],
    can = (a: "create" | "edit" | "delete") => permission(session, section, a);
  const result = useLoad<ContentRow[]>(section, onSessionExpired);
  const [editor, setEditor] = useState<{ item: ContentRow | null } | null>(
      null,
    ),
    [del, setDel] = useState<ContentRow | null>(null),
    [detail, setDetail] = useState<ContentRow | null>(null);
  const [people, setPeople] = useState<Person[]>([]),
    [error, setError] = useState(""),
    [query, setQuery] = useState("");
  const rows = result.data ?? [];
  const name = (row: ContentRow) => String(row[config.name ?? "name"] ?? "");
  const [opening, setOpening] = useState<string | null>(null);
  async function open(item: ContentRow | null) {
    if (opening !== null) return;
    setOpening(item?.id ?? "new");
    setError("");
    try {
      if (config.members)
        setPeople((await api<Person[]>(section + "/people-options")) ?? []);
      setEditor({ item });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setOpening(null);
    }
  }
  const matching = rows.filter((r) =>
    name(r).toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <>
      <div className="toolbar">
        <SearchBox label="ค้นหาตามชื่อ" value={query} onChange={setQuery} />
        {can("create") && (
          <button className="primary" onClick={() => void open(null)} disabled={result.loading || !!result.error || opening !== null}>
            <Plus size={18} />{opening === "new" ? "กำลังเปิด…" : "เพิ่ม" + config.singular}
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {result.error && <Retry message={result.error} reload={result.reload} />}
      {result.loading && !result.data ? <Skeleton /> : result.error && !result.data ? null : matching.length ? (
        <div className="table-shell">
          <table>
            <thead>
              <tr>
                <th>ชื่อ{config.singular}</th>
                <th>สถานะ</th>
                <th>อัปเดตล่าสุด</th>
                <th>จัดการ</th>
              </tr>
            </thead>
            <tbody>
              {matching.map((row) => (
                <tr key={row.id}>
                  <th scope="row">
                    <button className="row-link" onClick={() => setDetail(row)}>
                      {name(row)}
                    </button>
                  </th>
                  <td data-label="สถานะ">
                    <span className={row.published_at ? "status published" : "status"}>
                      {row.published_at ? "เผยแพร่" : "ฉบับร่าง"}
                    </span>
                  </td>
                  <td data-label="อัปเดตล่าสุด">{dateTime(row.updated_at)}</td>
                  <td>
                    <div className="row-actions">
                      {can("edit") && (
                        <button
                          className="secondary"
                          disabled={opening !== null}
                          onClick={() => void open(row)}
                        >
                          {opening === row.id ? "กำลังเปิด…" : "แก้ไข"}
                        </button>
                      )}
                      {can("delete") && (
                        <button
                          className="secondary"
                          onClick={() => setDel(row)}
                        >
                          ลบ
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="empty collection-empty" role="status">
          {query ? "ไม่พบรายการตามชื่อที่ค้นหา" : "ยังไม่มีรายการ" + config.singular}
        </p>
      )}
      {detail && (
        <Drawer title={name(detail)} onClose={() => setDetail(null)}>
          <div className="editor-fields">
            <dl>
              {config.fields.map((f) => (
                <div className="detail-field" key={f.key}>
                  <dt>{section === "projects" && f.key === "cover_url" ? "ภาพหน้าปกโปรเจกต์" : f.label}</dt>
                  <dd>{section === "projects" && f.key === "cover_url" && detail.cover_url
                    ? <img className="editor-image-preview" src={adminImageSrc(String(detail.cover_url))} alt={String(detail.cover_alt || "")} />
                    : String(detail[f.key] ?? "—")}</dd>
                </div>
              ))}
            </dl>
            {section === "projects" && <ProjectContentPreview blocks={detail.content_blocks ?? []} />}
            {Object.entries(detail.english ?? {})
              .filter(([, v]) => v)
              .map(([k, v]) => (
                <p key={k}>
                  {config.fields.find((f) => f.key === k)?.label} (EN) · {v}
                </p>
              ))}
            {config.members && (
              <p>
                {config.memberLabel} · {detail[config.members]?.length ?? 0} คน
              </p>
            )}
          </div>
        </Drawer>
      )}
      {editor && can(editor.item ? "edit" : "create") && (
        <Editor
          section={section}
          config={config}
          item={editor.item}
          people={people}
          onClose={() => setEditor(null)}
          onSaved={() => {
            setEditor(null);
            result.reload();
          }}
        />
      )}
      {del && can("delete") && (
        <DeleteDialog
          path={section + "/" + del.id}
          name={name(del)}
          onClose={() => setDel(null)}
          onSaved={result.reload}
          note={
            ["people", "projects", "cohorts", "network-nodes"].includes(section)
              ? "ความสัมพันธ์ของรายการนี้จะถูกนำออกด้วย"
              : undefined
          }
        />
      )}
      {section === "network-nodes" && result.data && (
        <Edges
          nodes={rows}
          session={session}
          onSessionExpired={onSessionExpired}
        />
      )}
    </>
  );
}

const navigation = {
  ...sections,
  "website-typography": { label: "ฟอนต์เว็บไซต์", icon: TextCursorInput },
  members: { label: "สมาชิกและการอนุมัติ", icon: UsersRound },
  roles: { label: "แผนกและตำแหน่ง", icon: Layers },
  profile: { label: "โปรไฟล์ของฉัน", icon: UserRound },
};
type Screen = keyof typeof navigation;
const currentHash = () => location.hash.replace(/^#\/?/, "");
function AccessCard({ children }: { children: ReactNode }) {
  return <main className="auth-screen">
    <div className="login panel">
      <div className="mountains" aria-hidden />
      <div className="login-body"><Brand />{children}</div>
    </div>
  </main>;
}

export function Admin() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [error, setError] = useState("");
  const [screen, setScreen] = useState(currentHash);
  const [token, setToken] = useState(initialToken);
  const [collapsed, setCollapsed] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const mobileMenu = useRef<HTMLDialogElement>(null);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => {
    const wide = window.matchMedia("(min-width: 1001px)");
    const closeMenu = () => mobileMenu.current?.close();
    wide.addEventListener("change", closeMenu);
    return () => wide.removeEventListener("change", closeMenu);
  }, []);
  useEffect(() => {
    function receiveLink() {
      const next = initialToken();
      if (next) setToken(next);
      else setScreen(currentHash());
      mobileMenu.current?.close();
      window.scrollTo(0, 0);
    }
    window.addEventListener("hashchange", receiveLink);
    return () => window.removeEventListener("hashchange", receiveLink);
  }, []);
  useEffect(() => {
    if (token && location.hash) {
      history.replaceState(null, "", location.pathname + location.search);
      setScreen("");
    }
  }, [token]);
  const expired = useCallback(() => {
    pending.current?.abort();
    setSession(null);
    setError("");
  }, []);
  const refresh = useCallback(async () => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    try {
      const next = await api<Session>("session?optional=1", { signal: controller.signal });
      if (controller.signal.aborted) return;
      setSession(next);
      setError("");
    } catch (err) {
      if (!controller.signal.aborted) setError(errorMessage(err));
    }
  }, []);
  useEffect(() => {
    void refresh();
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener("focus", refresh);
    return () => {
      pending.current?.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [refresh]);
  async function logout() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await api("session", { method: "DELETE" });
      expired();
      history.replaceState(null, "", location.pathname);
      setScreen("");
    } catch (err) {
      setError(errorMessage(err));
      mobileMenu.current?.close();
      void refresh();
    } finally {
      setSigningOut(false);
    }
  }
  const alert = error && <Retry message={error} reload={refresh} />;
  if (session === undefined) return <AccessCard>{alert || <Skeleton kind="login" />}</AccessCard>;
  if (!session || token) return <AccessCard>
    {alert}
    <Login token={token} onConfirmed={() => { setToken(null); void refresh(); }} onLogin={refresh} />
  </AccessCard>;

  const { member, rank } = session;
  const signout = <button className="logout" disabled={signingOut} onClick={logout}>
    <LogOut size={19} />{signingOut ? "กำลังออกจากระบบ…" : "ออกจากระบบ"}
  </button>;
  if (!member.root && member.status !== "approved") return <AccessCard>
    <h1>{member.status === "pending" ? "รอแอดมินสูงสุดอนุมัติ" : "บัญชีถูกระงับ"}</h1>
    <p>{member.email}</p>
    <button className="secondary" onClick={refresh}>ตรวจสอบสิทธิ์อีกครั้ง</button>
    {signout}{alert}
  </AccessCard>;

  const websitePages: Screen[] = pages.filter(page => permission(session, page, "view"));
  if (websitePages.length) {
    const companyIndex = websitePages.indexOf("company");
    const contentIndex = websitePages.indexOf("website-content");
    websitePages.splice(Math.max(companyIndex, contentIndex) + 1, 0, "website-typography");
  }
  const groups: { label: string; items: Screen[] }[] = [
    { label: "จัดการเว็บไซต์", items: websitePages },
    { label: "จัดการผู้ใช้", items: member.root ? ["members", "roles"] : rank && rank <= 2 ? ["members"] : [] },
    { label: "บัญชีของฉัน", items: ["profile"] },
  ];
  const current = groups.flatMap(g => g.items).find(p => p === (isCompanyWork(screen) ? "company" : screen)) ?? "profile";
  const label = (key: Screen) => key === "members"
    ? member.root ? "รายชื่อแอดมิน" : "สมาชิกในแผนก"
    : navigation[key].label;
  const sidebar = (mobile: boolean) => <div className="sidebar">
    <div className="sidebar-head"><Brand />{mobile && <button aria-label="ปิดเมนู" className="plain"
      onClick={() => mobileMenu.current?.close()}><X /></button>}</div>
    <nav aria-label="เมนูหลังบ้าน">
      {groups.map(group => group.items.length > 0 && <section key={group.label}>
        <h2>{group.label}</h2>
        {group.items.map(p => {
          const Icon = navigation[p].icon;
          return <a key={p} aria-current={current === p ? "page" : undefined}
            href={"#/" + p} onClick={() => mobileMenu.current?.close()}>
            <Icon size={21} aria-hidden />{label(p)}
          </a>;
        })}
      </section>)}
    </nav>
    {signout}
  </div>;
  return <div className={"admin-layout" + (collapsed ? " collapsed" : "")}>
    <aside>{sidebar(false)}</aside>
    <dialog ref={mobileMenu} className="mobile-menu" aria-label="เมนูหลังบ้าน"
      onClick={event => { if (event.target === event.currentTarget) mobileMenu.current?.close(); }}>
      {sidebar(true)}
    </dialog>
    <div className="workspace">
      <header className="topbar">
        <button className="plain desktop-toggle" aria-label={collapsed ? "เปิดเมนู" : "ย่อเมนู"}
          aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}><Menu /></button>
        <button className="plain mobile-toggle" aria-label="เปิดเมนู" onClick={() => mobileMenu.current?.showModal()}><Menu /></button>
        <span className="crumb">{groups.find(g => g.items.includes(current))?.label}<ChevronRight size={17} /></span>
        <span className="current-page">{label(current)}</span>
        <a className="user-link" href="#/profile" aria-label="เปิดโปรไฟล์ของฉัน">
          <Avatar {...member} /><span>{member.name || member.email}</span>
        </a>
      </header>
      <main key={member.id} className="page">
        <h1>{label(current)}</h1>
        {alert}
        {current === "profile" ? <Profile session={session} onSessionExpired={expired} onSaved={name => {
          pending.current?.abort();
          setSession(prev => prev?.member.id === member.id ? { ...prev, member: { ...prev.member, name } } : prev);
          void refresh();
        }} /> : current === "members" ?
          <Members key={[member.roleId, rank, session.role?.department, member.root].join(":")}
            session={session} onSessionExpired={expired} /> :
          current === "roles" ? <Roles onSessionExpired={expired} /> :
          current === "internship-applications" ? <Inbox session={session} onSessionExpired={expired} /> :
          current === "company" ? <CompanyWork route={screen} session={session} onSessionExpired={expired} /> :
          current === "website-content" ? <WebsiteContentPanel session={session} onSessionExpired={expired} /> :
          current === "website-typography" ? <WebsiteTypographyPanel session={session} onSessionExpired={expired} /> :
          <ContentPanel key={current} section={current} session={session} onSessionExpired={expired} />}
      </main>
    </div>
  </div>;
}
