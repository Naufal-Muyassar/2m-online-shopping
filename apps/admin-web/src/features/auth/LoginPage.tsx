import { useState, type FormEvent } from "react";
import { Glyph2M, Logo, SignFoot, SignPanel } from "@2m/brand";
import { FieldError, Form } from "@2m/ui";
import { useAuth } from "../../lib/auth";
import { errorMessage } from "../../lib/api";
import { WakingNotice } from "../../components/WakingNotice";

export function LoginPage() {
  const { login } = useAuth();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      await login(identifier, password);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <SignPanel as="aside" className="sticky top-2.5 m-2.5 mr-0 hidden h-[calc(100dvh-1.25rem)] lg:flex">
        <div className="flex flex-1 items-center justify-center p-12 xl:p-20">
          <Glyph2M className="w-full max-w-[34rem]" />
        </div>
        <SignFoot app="admin" />
      </SignPanel>
      <main className="mx-auto flex w-full max-w-[29rem] flex-col justify-center px-4 py-8 sm:px-6">
        <Form onSubmit={onSubmit} className="card flex animate-rise flex-col gap-4 p-6 sm:p-8">
          <div className="mb-2">
            <Logo app="admin" className="mb-5 size-16 lg:hidden" />
            <h1 className="t-headline">Masuk</h1>
            <p className="mt-1.5 text-sm text-muted-foreground">Akun dibuat oleh super admin 2M.</p>
          </div>
          <label className="flex flex-col gap-1.5">
            <span className="field-label">Email / No. HP</span>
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
            <FieldError name="identifier" missing="Isi email atau nomor HP Anda." />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="field-label">Password</span>
            <input
              type="password"
              className="field"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              name="password"
              autoComplete="current-password"
              required
            />
            <FieldError name="password" missing="Isi password Anda." />
          </label>
          {error && (
            <p className="alert-box" role="alert">
              {error}
            </p>
          )}
          {pending && <WakingNotice />}
          <button type="submit" disabled={pending} className="btn btn-primary btn-lg btn-block">
            {pending ? "Masuk…" : "Masuk"}
          </button>
        </Form>
      </main>
    </div>
  );
}
