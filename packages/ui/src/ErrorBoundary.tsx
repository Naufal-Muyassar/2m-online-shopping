import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  children: ReactNode;
  // What the reader can do about a crash; the default speaks to an admin.
  detail?: string;
  // A new value clears the error without remounting a healthy page, for example the address.
  resetKey?: string;
}

interface State {
  error: Error | null;
}

// The page's own file did not arrive: offline, or a deploy replaced it (see `lazyPage`).
const isLoadError = (e: Error) => /dynamically imported module|importing a module script|module script failed|preload css/i.test(e.message);

// Keeps a render error inside one page: without this, React unmounts the whole app and leaves an empty screen.
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidUpdate(before: Props) {
    if (this.state.error && before.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Page crashed", error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const notLoaded = isLoadError(error);
    const {
      detail = "Data dari server tidak sesuai dengan aplikasi. Pastikan API sudah versi terbaru, lalu coba lagi.",
    } = this.props;
    return (
      <div className="p-4 md:p-6">
        <div className="empty-state bg-surface" role="alert">
          <p className="t-title text-foreground">Halaman ini gagal ditampilkan</p>
          <p className="max-w-md text-sm">{notLoaded ? "Koneksi terputus saat membuka halaman ini. Periksa internet Anda, lalu coba lagi." : detail}</p>
          {/* React keeps a failed page file as failed, so only a fresh start asks for it again. */}
          <button type="button" className="btn btn-primary mt-2" onClick={() => (notLoaded ? window.location.reload() : this.setState({ error: null }))}>
            Coba lagi
          </button>
        </div>
      </div>
    );
  }
}
