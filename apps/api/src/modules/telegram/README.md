# telegram

Kanal Telegram untuk Asisten 2M (WP-40, AE-S3). Webhook `POST /api/v1/webhooks/telegram`, dipasang sebelum `express.json()` seperti webhook Midtrans.

- Setiap panggilan wajib membawa header `X-Telegram-Bot-Api-Secret-Token` yang sama dengan `TELEGRAM_WEBHOOK_SECRET` (dibandingkan timing-safe). Tanpa token bot atau secret, endpoint menjawab 404.
- Webhook langsung menjawab 200; jawaban dikirim sesudahnya lewat `sendMessage`, karena Telegram menunggu webhook dan mengirim ulang bila lambat. `update_id` yang sama hanya diproses sekali (Redis, 24 jam).
- Hanya chat pribadi dan pesan teks. Grup diabaikan; stiker, foto, dan sejenisnya dijawab "kirim dalam bentuk teks". `/start`, `/help`, dan perintah lain dijawab salam pembuka tanpa memanggil ml-api.
- Pertanyaan diteruskan lewat `ai-gateway` (`askFromChat`): disamarkan dengan `mask.ts`, dicatat di `llm_usage` dengan `channel = 'telegram'`, `user_id` kosong, dan `thread_id` = HMAC dari chat id. Chat id dan isi pesan tidak pernah ditulis ke log.
- **Cek pesanan hanya di aplikasi.** Telegram tidak punya login, jadi intent `cek_pesanan` selalu dijawab "cek di menu Pesanan pada aplikasi 2M". Intent `komplain` mendapat tambahan arahan ke menu Chat admin di aplikasi.
- Batas: `TELEGRAM_MESSAGES_PER_MINUTE` per chat (Redis; bila Redis mati, batas ini dilewati dan batas harian tetap berlaku), `TELEGRAM_DAILY_LIMIT_PER_CHAT` per chat per hari WIB, dan `ASSISTANT_DAILY_LIMIT_GLOBAL` bersama aplikasi.

| Env | Default | Arti |
|---|---|---|
| `TELEGRAM_BOT_TOKEN` | kosong | Token dari @BotFather. Kosong berarti kanal mati |
| `TELEGRAM_WEBHOOK_SECRET` | kosong | 16–256 karakter `A-Z a-z 0-9 _ -`; juga kunci HMAC thread |
| `TELEGRAM_API_URL` | `https://api.telegram.org` | Diganti hanya untuk tes |
| `TELEGRAM_DAILY_LIMIT_PER_CHAT` | 20 | Pertanyaan per chat per hari |
| `TELEGRAM_MESSAGES_PER_MINUTE` | 6 | Pesan per chat per menit |

Memasang bot:

1. Buat bot di @BotFather (`/newbot`), salin tokennya ke `TELEGRAM_BOT_TOKEN`. Isi `TELEGRAM_WEBHOOK_SECRET` dengan string acak (mis. `openssl rand -hex 32`). Di Render keduanya diisi manual (`sync: false`).
2. Arahkan webhook ke URL publik API: `pnpm --filter api telegram:webhook set https://<host API>`. Cek dengan `… telegram:webhook info`, lepas dengan `… telegram:webhook delete`.

Mengganti `TELEGRAM_WEBHOOK_SECRET` berarti memasang ulang webhook, dan riwayat percakapan chat lama tidak tersambung lagi (thread baru).
