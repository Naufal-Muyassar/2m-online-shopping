import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { WakingNotice } from "@/components/WakingNotice";
import { Logo } from "@2m/brand";
import { FieldError, Form } from "@2m/ui";
import { useSession } from "./session";
import { errorMessage } from "@/lib/api";
import { FaSignInAlt } from "react-icons/fa";

export function LoginPage() {
  const { user, login } = useSession();
  const navigate = useNavigate();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(identifier.trim(), password);
      navigate("/", { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const inputClass = "field h-14 text-lg";

  return (
    <div className="app-shell-plain">
      <main className="flex flex-1 flex-col justify-center gap-4 px-4 py-8">
        <Form onSubmit={onSubmit} className="card flex animate-rise flex-col gap-4 p-6">
          <div className="mb-2">
            <Logo app="kurir" className="mb-5 size-20" />
            <h1 className="t-headline">2M Kurir</h1>
            <p className="mt-1.5 text-sm text-muted-foreground">{user ? `Sedang masuk sebagai ${user.name}.` : "Akun dibuat oleh admin cabang."}</p>
          </div>
          <label className="field-label flex flex-col gap-1.5">
            Nomor HP
            <input
              className={inputClass}
              inputMode="tel"
              name="identifier"
              autoComplete="username"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              required
            />
            <FieldError name="identifier" missing="Isi nomor HP Anda." />
          </label>
          <label className="field-label flex flex-col gap-1.5">
            Kata sandi
            <input
              className={inputClass}
              type="password"
              name="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <FieldError name="password" missing="Isi kata sandi Anda." />
          </label>
          {error && (
            <p role="alert" className="alert-box">
              {error}
            </p>
          )}
          {submitting && <WakingNotice />}
          <Button type="submit" loading={submitting}>
            <FaSignInAlt aria-hidden="true" />
            Masuk
          </Button>
        </Form>
        <p className="notice">
          Pasang aplikasi di iPhone: ketuk <strong>Bagikan → Tambah ke Layar Utama</strong>.
        </p>
      </main>
    </div>
  );
}
