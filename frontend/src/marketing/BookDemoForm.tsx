import { useState, type FormEvent } from "react";

const FIELDS = [
  {
    name: "lab_name",
    label: "Lab name",
    autoComplete: "organization",
    maxLength: 255,
  },
  {
    name: "contact_person",
    label: "Your name",
    autoComplete: "name",
    maxLength: 255,
  },
  {
    name: "whatsapp",
    label: "WhatsApp number",
    autoComplete: "tel",
    maxLength: 50,
    type: "tel",
  },
] as const;

const FAILED =
  "Your request was not sent. Please check your internet and try again.";

/** Sends the visitor's details to LabFlow; an operator calls them back. */
export function BookDemoForm(): JSX.Element {
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    setSending(true);
    setError(null);
    try {
      const response = await fetch("/api/v1/demo-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });
      if (response.ok) {
        setSent(true);
        return;
      }
      const problem = await response.json().catch(() => null);
      setError(
        response.status === 429
          ? "Too many requests from here. Please try again in an hour."
          : response.status === 422 && problem?.detail
            ? problem.detail
            : FAILED,
      );
    } catch {
      setError(FAILED);
    } finally {
      setSending(false);
    }
  };

  if (sent) {
    return (
      <p role="status" className="text-lg font-semibold">
        Thank you. We have your request and will contact you on WhatsApp to set
        up the demo.
      </p>
    );
  }

  const input =
    "w-full rounded-lg border border-[#0E6B3A]/30 bg-[#FAF9F6] px-3.5 py-2.5 text-base text-[#101613] focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0E6B3A] focus-visible:ring-[#FAF9F6]";

  return (
    <form
      onSubmit={(event) => void handleSubmit(event)}
      className="mx-auto flex max-w-md flex-col gap-4 text-left"
    >
      {FIELDS.map(({ name, label, ...rest }) => (
        <label key={name} className="flex flex-col gap-1.5 font-semibold">
          {label}
          <input type="text" name={name} required className={input} {...rest} />
        </label>
      ))}
      <label className="flex flex-col gap-1.5 font-semibold">
        <span>
          Message <span className="font-normal">(optional)</span>
        </span>
        <textarea name="message" rows={3} maxLength={2000} className={input} />
      </label>
      {error ? (
        <p
          role="alert"
          className="rounded-lg bg-[#FAF9F6] px-3.5 py-2.5 font-semibold text-[#93000a]"
        >
          {error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={sending}
        className="inline-flex items-center justify-center rounded-lg bg-[#FAF9F6] px-8 py-3.5 text-base font-semibold text-[#0E6B3A] shadow-sm transition-opacity hover:opacity-95 disabled:opacity-70"
      >
        {sending ? "Sending…" : "Book a Demo"}
      </button>
    </form>
  );
}
