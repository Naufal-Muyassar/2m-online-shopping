import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { REVIEW_COMMENT_MAX, type CreateReviewRequest, type CustomerReview } from "@2m/shared";
import { api, errorMessage } from "../../lib/api";
import { IconStar } from "../../components/Icons";

const STARS = [1, 2, 3, 4, 5];
const RATING_WORDS = ["", "Buruk", "Kurang", "Cukup", "Baik", "Sangat baik"];

const Star = ({ on }: { on: boolean }) => (
  <IconStar className={on ? "text-warning" : "text-muted-foreground"} fill={on ? "currentColor" : "none"} />
);

export function ReviewSection({ orderId, review }: { orderId: string; review: CustomerReview | null }) {
  const qc = useQueryClient();
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const send = useMutation({
    mutationFn: async () => {
      const body: CreateReviewRequest = { rating, comment: comment.trim() || undefined };
      await api.post(`/orders/${orderId}/review`, body);
    },
    // Also on failure: "already reviewed" means the page is behind.
    onSettled: () => qc.invalidateQueries({ queryKey: ["order", orderId] }),
  });

  if (review) {
    return (
      <section className="card animate-rise space-y-3 text-sm">
        <h2 className="t-title">Ulasan Anda</h2>
        <p className="flex items-center gap-2">
          <span className="flex gap-0.5 text-xl" role="img" aria-label={`${review.rating} dari 5 bintang`}>
            {STARS.map((n) => (
              <Star key={n} on={n <= review.rating} />
            ))}
          </span>
          <span className="font-semibold">{RATING_WORDS[review.rating]}</span>
        </p>
        {review.comment && <p className="whitespace-pre-line break-words text-muted-foreground">{review.comment}</p>}
      </section>
    );
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (rating) send.mutate();
  };

  return (
    <form onSubmit={submit} className="card animate-rise space-y-3 text-sm">
      <h2 className="t-title">Bagaimana pesanan Anda?</h2>
      <fieldset disabled={send.isPending}>
        <legend className="sr-only">Nilai 1 sampai 5 bintang</legend>
        <div className="flex flex-wrap items-center gap-1">
          {STARS.map((n) => (
            // The radio stays in the page for keyboards and screen readers; the label is the visible button.
            <label key={n} className="icon-btn cursor-pointer text-2xl focus-within:ring-2 focus-within:ring-ring">
              <input
                type="radio"
                name="rating"
                value={n}
                checked={rating === n}
                onChange={() => setRating(n)}
                aria-label={`${n} bintang, ${RATING_WORDS[n]}`}
                className="sr-only"
              />
              <Star on={n <= rating} />
            </label>
          ))}
          <span className="ml-2 font-semibold" aria-live="polite">
            {RATING_WORDS[rating]}
          </span>
        </div>
      </fieldset>
      <label className="field-label flex flex-col gap-1.5">
        Komentar (opsional)
        <textarea
          className="field min-h-20"
          maxLength={REVIEW_COMMENT_MAX}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="Barang, kemasan, atau pengantaran"
          disabled={send.isPending}
        />
      </label>
      <p className="t-label text-right tabular-nums">
        {comment.length}/{REVIEW_COMMENT_MAX}
      </p>
      {send.isError && (
        <p className="alert-box" role="alert">
          {errorMessage(send.error)}
        </p>
      )}
      <button type="submit" className="btn btn-primary w-full sm:w-auto" disabled={!rating || send.isPending}>
        {send.isPending ? "Mengirim…" : "Kirim ulasan"}
      </button>
    </form>
  );
}
