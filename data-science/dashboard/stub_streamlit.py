"""Infrastruktur STUB Streamlit tiruan (dipakai test_app_stub.py dan verifikasi_harapan.py).
Uji asap app.py memakai STUB Streamlit tiruan (Streamlit asli tidak terpasang di lingkungan pengembang ini).

YANG DIUJI : seluruh alur kode app.py (impor, auth, muat data, filter, KPI, tab, unggahan) berjalan tanpa NameError/TypeError dan
             menghasilkan angka yang benar untuk setiap skenario.
YANG TIDAK : perilaku nyata Streamlit (rendering, widget, cache, iframe). Itu HARUS dicoba manual: streamlit run dashboard/app.py
"""
import io
import os
import runpy
import sys
import types
from pathlib import Path
from unittest.mock import MagicMock

import pandas as pd

DASH = Path(__file__).resolve().parent
sys.path.insert(0, str(DASH))


class Rec:
    """Objek serbaguna: context manager, mencatat metric, apa pun lainnya no-op."""
    def __init__(self, log):
        self._log = log
    def __enter__(self): return self
    def __exit__(self, *a): return False
    def metric(self, label, value, **k): self._log["metric"].append((label, value))
    def __getattr__(self, n):
        return lambda *a, **k: self._log["lain"].append((n, a[:1]))


class FakeSt:
    class _Stop(BaseException):
        pass

    def __init__(self, uploads=None, query=None, secrets=None, multis=None, tanggal=None, html_mode="baru"):
        self.log = dict(metric=[], error=[], warning=[], info=[], tabs=[], lain=[], html=[], download=[], via=[], caption=[], opsi={}, tabel=[], grafik=[])
        self.uploads, self.query_params, self.secrets, self.multis, self.tanggal = uploads or {}, query or {}, secrets or {}, multis or {}, tanggal
        self.html_mode = html_mode
        self.sidebar = Rec(self.log); self.session_state = {}
    def set_page_config(self, **k): pass
    def cache_data(self, *a, **k): return a[0] if a and callable(a[0]) else (lambda f: f)
    def columns(self, spec, **k): n = spec if isinstance(spec, int) else len(spec); return [Rec(self.log) for _ in range(n)]
    def tabs(self, labels): self.log["tabs"] = list(labels); return [Rec(self.log) for _ in labels]
    def expander(self, *a, **k): return Rec(self.log)
    def multiselect(self, label, options=(), default=None, **k):
        self.log["opsi"][label] = list(options)          # opsi dropdown yang ditampilkan ke pengguna (untuk uji 'NAN' dsb.)
        if label in self.multis: return self.multis[label]
        return list(default) if default is not None else []
    def date_input(self, label, value=None, **k): return self.tanggal if self.tanggal else value
    def number_input(self, label, value=0, **k): return value
    def file_uploader(self, label, **k): return self.uploads.get(k.get("key"))
    def download_button(self, *a, **k): self.log["download"].append(a[0] if a else "")
    def error(self, m, *a, **k): self.log["error"].append(str(m))
    def warning(self, m, *a, **k): self.log["warning"].append(str(m))
    def info(self, m, *a, **k): self.log["info"].append(str(m))
    def stop(self): raise FakeSt._Stop()
    def caption(self, m, *a, **k): self.log["caption"].append(str(m))
    def dataframe(self, data=None, *a, **k): self.log["tabel"].append(data)
    def bar_chart(self, data=None, *a, **k): self.log["grafik"].append(("bar", data))
    def line_chart(self, data=None, *a, **k): self.log["grafik"].append(("line", data))
    def html(self, body, **k):
        """Meniru st.html: 'baru' = punya unsafe_allow_javascript; 'lama' = TypeError (versi lama); 'rusak' = galat apa pun."""
        if self.html_mode == "lama" and "unsafe_allow_javascript" in k: raise TypeError("unexpected keyword argument 'unsafe_allow_javascript'")
        if self.html_mode == "rusak": raise RuntimeError("st.html rusak")
        self.log["html"].append(body); self.log["via"].append("st.html")
    def __getattr__(self, n): return lambda *a, **k: self.log["lain"].append((n, a[:1]))


class Upload(io.BytesIO):
    def getvalue(self): return super().getvalue()


def jalankan(**kw):
    app_dir = Path(kw.pop("app_dir", DASH)); comp_rusak = kw.pop("comp_rusak", False)
    fs = FakeSt(**{k: v for k, v in kw.items() if k != "env"})
    comp = types.ModuleType("streamlit.components.v1")
    def _html(sx, **k):
        if comp_rusak: raise AttributeError("components.html sudah dihapus")
        fs.log["html"].append(sx); fs.log["via"].append("components.html")
    comp.html = _html
    sys.path.insert(0, str(app_dir))
    pkg = types.ModuleType("streamlit.components"); pkg.v1 = comp
    fs.components = pkg
    for m in ("logic", "auth", "app"): sys.modules.pop(m, None)
    sys.modules.update({"streamlit": fs, "streamlit.components": pkg, "streamlit.components.v1": comp})
    for k_, v_ in (kw.get("env") or {}).items(): os.environ[k_] = v_
    try:
        runpy.run_path(str(app_dir / "app.py"), run_name="__main__")
        berhenti = False
    except FakeSt._Stop:
        berhenti = True
    finally:
        sys.path.remove(str(app_dir))
        for k_ in (kw.get("env") or {}): os.environ.pop(k_, None)
    return fs, berhenti


