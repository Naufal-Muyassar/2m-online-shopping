import { useMetaConfig } from "../lib/queries";

export function DemoBanner() {
  const { data } = useMetaConfig();
  if (!data?.demo_mode) return null;
  return (
    <p role="status" className="notice text-center">
      {data.payment_provider === "mock"
        ? "Mode demo: pembayaran disimulasikan"
        : "Mode demo: pilih Simulasi untuk mencoba tanpa halaman pembayaran Midtrans"}
    </p>
  );
}
