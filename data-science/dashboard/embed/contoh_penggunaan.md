# Contoh pemakaian di admin web

**Backend (Node, contoh)** menerbitkan token pendek. `branch_id` WAJIB diambil dari sesi admin yang sudah login, bukan dari parameter request:
```js
import jwt from "jsonwebtoken";
app.post("/admin/dashboard-token", requireAdmin, (req, res) => {
  const klaim = { role: req.user.role, ...(req.user.role === "branch_admin" && { branch_id: req.user.branchId }) };
  const token = jwt.sign(klaim, process.env.DASH_JWT_SECRET, { algorithm: "HS256", expiresIn: "10m" });
  res.json({ token });
});
```
Rahasia yang sama (`DASH_JWT_SECRET`) diatur di Streamlit (Secrets). Nilai `branch_id` harus sama dengan isi kolom `cabang_id` pada data.

**Frontend (React):**
```tsx
const { data, refetch } = useQuery(["dash-token"], () => api.post("/admin/dashboard-token"), { staleTime: 0 });
const DASH = import.meta.env.VITE_DASHBOARD_URL;   // mis. https://nama-app.streamlit.app
return data ? (
  <DashboardEmbed src={`${DASH}/?embed=true&token=${data.token}`} urlTabBaru={DASH} onCobaLagi={() => refetch()} />
) : null;
```
