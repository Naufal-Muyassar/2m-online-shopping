// Measures the intent model and the router's gates (docs/design/ds-ae-router.md, section 10) on the routing
// golden set and on test_beku, then rewrites the routing section of services/ml-api/eval/intent_report.md.
// Run it again after every retraining of the intent model, with ml-api running:
//   pnpm --filter api eval:routing
// Reads ML_API_URL and ML_API_KEY; variables already set in the shell win over .env.
import { readFileSync, writeFileSync } from "node:fs";
import type { AssistantIntent } from "@2m/shared";
import { mlConfigured, mlIntent, type MlIntentResponse } from "../src/modules/ai-gateway/client";
import { maskPii } from "../src/modules/ai-gateway/mask";
import { decide, INTENT_MODEL_VERSION, type Channel } from "../src/modules/ai-gateway/router";

// app/train.py keeps everything from this line on when it rewrites the report.
const MARKER = "<!-- routing-eval -->";
const INTENTS: AssistantIntent[] = [
  "cek_pesanan",
  "tanya_produk",
  "tanya_ongkir",
  "komplain",
  "info_umum",
  "di_luar_konteks",
];
const TEMPLATE_INTENTS = INTENTS.slice(0, 4);

const root = new URL("../../../", import.meta.url);
const reportUrl = new URL("services/ml-api/eval/intent_report.md", root);

interface Row {
  text: string;
  intent: AssistantIntent;
}

// Quoted fields may hold commas and doubled quotes; the dataset has no line breaks inside a field.
function parseCsv(source: string): Record<string, string>[] {
  const [header, ...rows] = source
    .trim()
    .split(/\r?\n/)
    .map((line) =>
      [...line.matchAll(/(?:^|,)("(?:[^"]|"")*"|[^,]*)/g)].map(([, field = ""]) =>
        field.startsWith('"') ? field.slice(1, -1).replaceAll('""', '"') : field,
      ),
    );
  return rows.map((row) => Object.fromEntries(header!.map((name, i) => [name, row[i] ?? ""])));
}

async function score(rows: Row[]) {
  const out: (Row & { masked: string; scored: MlIntentResponse })[] = [];
  for (const row of rows) {
    const masked = maskPii(row.text);
    const scored = await mlIntent(masked);
    if (scored.model_version !== INTENT_MODEL_VERSION) {
      throw new Error(
        `ml-api serves ${scored.model_version}, but the gates were measured on ${INTENT_MODEL_VERSION}. ` +
          "Calibrate them first, then update INTENT_MODEL_VERSION.",
      );
    }
    out.push({ ...row, masked, scored });
  }
  return out;
}

type Scored = Awaited<ReturnType<typeof score>>;

const ratio = (n: number, d: number) => (d ? (n / d).toFixed(3) : "–");

function classification(rows: Scored): string[] {
  let f1Sum = 0;
  const perClass = INTENTS.map((c) => {
    const support = rows.filter((r) => r.intent === c).length;
    const predicted = rows.filter((r) => r.scored.intent === c).length;
    const hit = rows.filter((r) => r.intent === c && r.scored.intent === c).length;
    const f1 = support + predicted ? (2 * hit) / (support + predicted) : 0;
    f1Sum += f1;
    return `| \`${c}\` | ${ratio(hit, predicted)} | ${ratio(hit, support)} | ${f1.toFixed(3)} | ${support} |`;
  });
  const correct = rows.filter((r) => r.intent === r.scored.intent).length;
  return [
    `Akurasi **${ratio(correct, rows.length)}** (${correct}/${rows.length}), macro-F1 **${(f1Sum / INTENTS.length).toFixed(3)}**.`,
    "",
    "| Kelas | Presisi | Recall | F1 | Jumlah |",
    "|---|---|---|---|---|",
    ...perClass,
    "",
    "Matriks konfusi (baris = label asli, kolom = prediksi):",
    "",
    `| | ${INTENTS.map((c) => `\`${c}\``).join(" | ")} |`,
    `|${"---|".repeat(INTENTS.length + 1)}`,
    ...INTENTS.map((actual) => {
      const cells = INTENTS.map((p) => rows.filter((r) => r.intent === actual && r.scored.intent === p).length);
      return `| \`${actual}\` | ${cells.join(" | ")} |`;
    }),
  ];
}

// What the router does with these scores. It does not run the handlers: a product or shipping question can still
// fall to chat afterwards (no branch, no matching product).
function policy(rows: Scored, channel: Channel): string[] {
  const decided = rows.map((r) => ({ ...r, d: decide(r.scored, channel, r.masked) }));
  const templated = decided.filter((r) => r.d.handler);
  const right = templated.filter((r) => r.d.handler === r.intent).length;
  const wrong = new Map<string, number>();
  for (const r of templated) {
    if (r.d.handler === r.intent) continue;
    const key = `\`${r.intent}\` → \`${r.d.handler}\``;
    wrong.set(key, (wrong.get(key) ?? 0) + 1);
  }
  return [
    `Kanal \`${channel}\`: ${templated.length} dari ${rows.length} pesan ke penangan template, ${right} benar ` +
      `(presisi ${ratio(right, templated.length)}); ${rows.length - templated.length} ke chat.`,
    "",
    "| Penangan | Presisi (benar/terpilih) | Pesan intent ini yang sampai | Jatuh ke chat |",
    "|---|---|---|---|",
    ...TEMPLATE_INTENTS.map((c) => {
      const chosen = decided.filter((r) => r.d.handler === c);
      const own = decided.filter((r) => r.intent === c);
      const hit = chosen.filter((r) => r.intent === c).length;
      const toChat = own.filter((r) => !r.d.handler).length;
      return `| \`${c}\` | ${hit}/${chosen.length} | ${hit}/${own.length} | ${toChat}/${own.length} |`;
    }),
    "",
    `Salah penangan: ${[...wrong].map(([k, n]) => `${k} (${n})`).join(", ") || "tidak ada"}.`,
  ];
}

if (!mlConfigured()) {
  console.error("Set ML_API_URL and ML_API_KEY first.");
  process.exit(1);
}

const golden: Row[] = readFileSync(new URL("services/ml-api/eval/golden_set/routing.jsonl", root), "utf8")
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line));
const frozen = parseCsv(readFileSync(new URL("data-science/datasets/intent_v1.csv", root), "utf8"))
  .filter((r) => r.split === "test_beku")
  .map((r) => ({ text: r.text!, intent: r.intent as AssistantIntent }));

const sets = [
  { title: "Golden set routing", rows: await score(golden) },
  { title: "`test_beku`", rows: await score(frozen) },
];

const oos = sets.map(({ title, rows }) => {
  const confidences = rows.filter((r) => r.scored.intent === "di_luar_konteks").map((r) => r.scored.confidence);
  return `${title} ${confidences.length ? Math.max(...confidences).toFixed(2) : "–"}`;
});

const section = [
  MARKER,
  "## Evaluasi routing",
  "",
  `Dibuat oleh \`pnpm --filter api eval:routing\` pada ${new Date().toISOString().slice(0, 10)}; jangan diubah dengan tangan. ` +
    `Model \`${INTENT_MODEL_VERSION}\`, teks disamarkan seperti di runtime, ambang dari \`ai-gateway/router.ts\`.`,
  "",
  "**Keterbatasan: semua data di bawah sintetis.** `test_beku` berasal dari dataset DS " +
    "buatan, dan golden set routing (`golden_set/routing.jsonl`) ditulis oleh Claude, di luar dataset latih, " +
    "tanpa melihat prediksi model, dan belum ditinjau tim. Tidak ada pesan pelanggan asli, jadi angka ini bukan " +
    "perkiraan akurasi di produksi.",
  ...sets.flatMap(({ title, rows }) => [
    "",
    `### ${title} (${rows.length} pesan)`,
    "",
    ...classification(rows),
    "",
    ...policy(rows, "app"),
    "",
    ...policy(rows, "telegram"),
  ]),
  "",
  "### Catatan",
  "",
  `Confidence \`di_luar_konteks\` tertinggi: ${oos.join(", ")}. Bandingkan dengan \`DEFAULT_T_OOS\` di ` +
    "`app/services/rag.py`: bila ambang itu lebih tinggi, penolakan berbasis intent di `/v1/chat` tidak pernah terpakai.",
];

const before = readFileSync(reportUrl, "utf8").replaceAll("\r\n", "\n").split(MARKER)[0]!.trimEnd();
writeFileSync(reportUrl, `${before}\n\n${section.join("\n")}\n`);
console.log(section.join("\n"));
