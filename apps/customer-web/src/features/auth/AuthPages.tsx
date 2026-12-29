import { useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { Logo } from "@2m/brand";
import { FieldError, Form } from "@2m/ui";
import { useAuth } from "../../lib/auth";
import { errorMessage } from "../../lib/api";
import { WakingNotice } from "../../components/WakingNotice";

const fieldGroup = "flex flex-col gap-1.5";

// One card in the middle, the same on a phone and a wide screen.
function AuthShell({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[27rem] flex-col justify-center px-4 py-8">
      <div className="card animate-rise p-6 sm:p-8">
        <div className="mb-6 flex flex-col items-center text-center">
          <Logo className="size-20" />
          <h1 className="t-headline mt-4">{title}</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">{hint}</p>
        </div>
        {children}
      </div>
    </main>
  );
}

export function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from ?? "/";
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (user) return <Navigate to={from} replace />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      await login(identifier, password);
      navigate(from, { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <AuthShell title="Masuk ke 2M" hint="Sembako harian, diantar ke rumah">
      <Form onSubmit={onSubmit} className="flex flex-col gap-4">
        <label className={fieldGroup}>
          <span className="field-label">No. HP / Email</span>
          <input
            className="field"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            name="identifier"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
          />
          <FieldError name="identifier" missing="Isi nomor HP atau email Anda." />
        </label>
        <label className={fieldGroup}>
          <span className="field-label">Password</span>
          <input type="password" className="field" value={password} onChange={(e) => setPassword(e.target.value)} name="password" autoComplete="current-password" required />
          <FieldError name="password" missing="Isi password Anda." />
        </label>
        {error && (
          <p role="alert" className="alert-box">
            {error}
          </p>
        )}
        {pending && <WakingNotice />}
        <button type="submit" disabled={pending} className="btn btn-primary btn-lg btn-block">
          {pending ? "Masuk…" : "Masuk"}
        </button>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4 text-sm text-muted-foreground">
          Belum punya akun?
          <Link to="/register" state={{ from }} className="btn btn-soft btn-sm">
            Daftar
          </Link>
        </div>
      </Form>
    </AuthShell>
  );
}

export function RegisterPage() {
  const { user, register } = useAuth();
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from ?? "/";
  const [form, setForm] = useState({ name: "", phone: "", email: "", password: "" });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (user) return <Navigate to={from} replace />;

  const set = (k: keyof typeof form) => (e: ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      await register({ name: form.name, phone: form.phone, email: form.email || undefined, password: form.password });
      navigate(from, { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <AuthShell title="Daftar" hint="Satu akun untuk belanja di semua cabang 2M.">
      <Form onSubmit={onSubmit} className="flex flex-col gap-4">
        <label className={fieldGroup}>
          <span className="field-label">Nama</span>
          <input className="field" value={form.name} onChange={set("name")} name="name" autoComplete="name" required />
          <FieldError name="name" missing="Isi nama Anda." />
        </label>
        <label className={fieldGroup}>
          <span className="field-label">No. HP</span>
          <input className="field" value={form.phone} onChange={set("phone")} inputMode="tel" name="phone" autoComplete="tel" required />
          <FieldError name="phone" missing="Isi nomor HP Anda." />
        </label>
        <label className={fieldGroup}>
          <span className="field-label">Email (opsional)</span>
          <input type="email" className="field" value={form.email} onChange={set("email")} name="email" autoComplete="email" />
          <FieldError name="email" format="Tulis email lengkap, misalnya nama@gmail.com." />
        </label>
        <label className={fieldGroup}>
          <span className="field-label">Password (min. 8 karakter)</span>
          <input type="password" className="field" value={form.password} onChange={set("password")} minLength={8} name="password" autoComplete="new-password" required />
          <FieldError name="password" missing="Buat password Anda." short="Password minimal 8 karakter." />
        </label>
        {error && (
          <p role="alert" className="alert-box">
            {error}
          </p>
        )}
        {pending && <WakingNotice />}
        <button type="submit" disabled={pending} className="btn btn-primary btn-lg btn-block">
          {pending ? "Mendaftar…" : "Daftar"}
        </button>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4 text-sm text-muted-foreground">
          Sudah punya akun?
          <Link to="/login" state={{ from }} className="btn btn-soft btn-sm">
            Masuk
          </Link>
        </div>
      </Form>
    </AuthShell>
  );
}
