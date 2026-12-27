import { Eye, EyeOff, LockKeyhole, Mail } from "lucide-react";
import { useState, type FormEvent } from "react";
import { api, ApiError, errorMessage } from "./api.ts";

type Mode = "login" | "register" | "reset" | "confirm";
export function initialToken() {
  return new URLSearchParams(location.hash.slice(1)).get("account_token");
}
export function Login({
  token,
  onLogin,
  onConfirmed,
}: {
  token: string | null;
  onLogin: () => void;
  onConfirmed: () => void;
}) {
  const [selectedMode, setMode] = useState<Mode>("login"),
    [message, setMessage] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [visible, setVisible] = useState(false);
  const mode: Mode = token ? "confirm" : selectedMode;
  function select(next: Mode) {
    setMode(next);
    setVisible(false);
    setError("");
    setMessage("");
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    setError("");
    setMessage("");
    setBusy(true);
    try {
      if (mode === "login") {
        await api("auth/password", {
          method: "POST",
          data: { email: form.get("email"), password: form.get("password") },
        });
        onLogin();
      } else if (mode === "confirm") {
        if (form.get("password") !== form.get("repeat")) {
          setError("รหัสผ่านทั้งสองช่องไม่ตรงกัน");
          return;
        }
        await api("auth/confirm", {
          method: "POST",
          data: { token, password: form.get("password") },
        });
        onConfirmed();
        setMode("login");
        setMessage("ตั้งรหัสผ่านแล้ว เข้าสู่ระบบด้วยรหัสใหม่ได้เลย");
      } else {
        await api("auth/" + mode, {
          method: "POST",
          data: { email: form.get("email") },
        });
        setMessage(
          "หากอีเมลนี้ใช้ทำรายการได้ ระบบจะส่งลิงก์ให้ภายในไม่กี่นาที ลิงก์ใช้ได้ 30 นาที",
        );
      }
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 401
          ? "อีเมลหรือรหัสผ่านไม่ถูกต้อง"
          : err instanceof ApiError && mode === "confirm" && err.status === 400
            ? "ลิงก์หมดอายุหรือใช้แล้ว กรุณาขอลิงก์ใหม่"
            : errorMessage(err),
      );
    } finally {
      setBusy(false);
    }
  }
  const title = {
    login: "เข้าสู่ระบบหลังบ้าน",
    register: "สมัครสมาชิก",
    reset: "ลืมรหัสผ่าน",
    confirm: "ตั้งรหัสผ่านใหม่",
  }[mode];
  return (
    <>
      <h1>{title}</h1>
      {mode === "login" && (
        <><a className="secondary google-login" href="/api/admin/auth/google">
          <span className="google-mark" aria-hidden>G</span>เข้าสู่ระบบด้วย Google
        </a><div className="or">หรือ</div></>
      )}
      {mode === "register" && (
        <p>ยืนยันอีเมลและตั้งรหัสผ่าน จากนั้นรอแอดมินสูงสุดอนุมัติสิทธิ์</p>
      )}
      {mode === "reset" && <p>กรอกอีเมลสมาชิกเพื่อรับลิงก์ตั้งรหัสผ่านของเว็บใหม่</p>}
      {new URLSearchParams(location.search).has("login") &&
        mode === "login" && (
          <p className="error" role="alert">
            ยืนยันบัญชี Google ไม่สำเร็จ กรุณาลองอีกครั้ง
          </p>
        )}
      <form key={mode} onSubmit={submit}>
        {mode !== "confirm" && (
          <label>
            อีเมล
            <span className="input-wrap"><Mail size={18} /><input placeholder="กรอกอีเมล"
              name="email"
              type="email"
              autoComplete="email"
              required
              maxLength={254}
            /></span>
          </label>
        )}
        {(mode === "login" || mode === "confirm") && (
          <div className="password-field">
            <label htmlFor="login-password">{mode === "confirm" ? "รหัสผ่านใหม่ (อย่างน้อย 12 ตัวอักษร)" : "รหัสผ่าน"}</label>
            <span className="input-wrap"><LockKeyhole size={18} /><input
              id="login-password" placeholder="กรอกรหัสผ่าน"
              name="password"
              type={visible ? "text" : "password"}
              autoComplete={
                mode === "confirm" ? "new-password" : "current-password"
              }
              minLength={mode === "confirm" ? 12 : 1}
              required
              maxLength={256}
            />
            <button className="plain" type="button" aria-label={visible ? "ซ่อนรหัสผ่าน" : "แสดงรหัสผ่าน"}
              onClick={() => setVisible(v => !v)}>{visible ? <EyeOff size={19} /> : <Eye size={19} />}</button>
            </span>
          </div>
        )}
        {mode === "confirm" && (
          <label>
            ยืนยันรหัสผ่านใหม่
            <input
              name="repeat"
              type="password"
              autoComplete="new-password"
              required
            />
          </label>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {message && (
          <p className="status-line" role="status">
            {message}
          </p>
        )}
        <button className="primary" disabled={busy}>
          {busy
            ? "กำลังดำเนินการ…"
            : {
                login: "เข้าสู่ระบบด้วยรหัสผ่าน",
                register: "ส่งลิงก์ยืนยันอีเมล",
                reset: "ส่งลิงก์ตั้งรหัสผ่านใหม่",
                confirm: "ยืนยันรหัสผ่านใหม่",
              }[mode]}
        </button>
      </form>
      <div className="login-links">
        {mode === "login" ? (
          <>
            <button disabled={busy} onClick={() => select("reset")}>ลืมรหัสผ่าน</button>
            <button disabled={busy} onClick={() => select("register")}>สมัครสมาชิก</button>
          </>
        ) : (
          <button
            disabled={busy}
            onClick={() => {
              onConfirmed();
              select("login");
            }}
          >
            กลับไปเข้าสู่ระบบ
          </button>
        )}
      </div>
    </>
  );
}
