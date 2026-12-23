"use client";

import { useState } from "react";

export default function ContactForm() {
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setStatus("");
    try {
      const response = await fetch("/api/_site/contact", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: form.email.value,
          message: form.message.value,
          page: "/contact/",
        }),
      });
      const data = (await response.json()) as { ok?: boolean; error?: string };
      if (response.ok && data.ok) {
        setStatus("Your message was stored. It reaches the owner directly.");
        form.reset();
      } else {
        setStatus(`Your message was not stored${data.error ? ` (${data.error})` : ""}. Please try again.`);
      }
    } catch {
      setStatus("Your message was not stored — a network error. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="ps-contact-form" data-shipsite-contact onSubmit={onSubmit}>
      <div className="ps-field-wrap">
        <label htmlFor="contact-email">Your email (for the reply)</label>
        <input
          id="contact-email"
          className="ps-input"
          type="email"
          name="email"
          required
          autoComplete="email"
          placeholder="you@example.com"
        />
      </div>
      <div className="ps-field-wrap">
        <label htmlFor="contact-message">Message</label>
        <textarea
          id="contact-message"
          className="ps-well ps-contact-message"
          name="message"
          required
          rows={7}
          placeholder="What you pasted, what you expected, or what your question is."
        />
      </div>
      <div className="ps-actions">
        <button className="ps-btn ps-btn-primary" type="submit" disabled={busy} aria-busy={busy}>
          {busy ? "Sending…" : "Send message"}
        </button>
        <p className="ps-contact-status" data-shipsite-status role="status" aria-live="polite">
          {status}
        </p>
      </div>
    </form>
  );
}
