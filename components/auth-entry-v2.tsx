"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { AccessibleDialog } from "./accessible-dialog";
import styles from "./auth-entry-v2.module.css";

type AccessMethod = "telegram" | "email";
type EmailIntent = "signin" | "signup";

function EmailMagicLink() {
  const [intent, setIntent] = useState<EmailIntent>("signin");
  const [email, setEmail] = useState("");
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setStatus("");
    try {
      const response = await fetch("/api/v1/auth/email/start", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: email.trim(), intent }),
        credentials: "same-origin",
      });
      const result: { error?: unknown } = await response.json().catch(() => ({}));
      if (!response.ok) {
        setStatus(result.error === "Email sign-in is not configured."
          ? "Email sign-in isn't ready yet."
          : "Could not send the link. Try again.");
        return;
      }
      setStatus(intent === "signin"
        ? "If this email can sign in, a secure TradeMemo link is on its way."
        : "If this email can be linked, a secure TradeMemo link is on its way.");
    } catch {
      setStatus("Could not send the link. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className={styles.emailPane}>
      <p className={styles.emailIntro}>
        Email access is linked to your Telegram account. If this address is new, verify it and confirm your Telegram account to finish setup.
      </p>
      <div className={styles.emailMode} aria-label="Email access type">
        <button type="button" aria-pressed={intent === "signin"} onClick={() => { setIntent("signin"); setStatus(""); }}>
          Sign in
        </button>
        <button type="button" aria-pressed={intent === "signup"} onClick={() => { setIntent("signup"); setStatus(""); }}>
          Sign up
        </button>
      </div>
      <form className={styles.emailForm} onSubmit={submit}>
        <label htmlFor="handoff-v2-email">Email address</label>
        <input
          id="handoff-v2-email"
          type="email"
          name="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={254}
          required
          value={email}
          onChange={(event) => { setEmail(event.target.value); setStatus(""); }}
        />
        <button className={styles.sendLink} type="submit" disabled={pending} aria-busy={pending}>
          {pending ? "Sending link…" : intent === "signin" ? "Send sign-in link" : "Send sign-up link"}
        </button>
        <p className={styles.emailStatus} role="status" aria-live="polite">{status}</p>
      </form>
    </div>
  );
}

export function TelegramAuthPageV2({
  children,
  onBack,
}: {
  children: ReactNode;
  onBack: () => void;
}) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [method, setMethod] = useState<AccessMethod>("telegram");

  useEffect(() => {
    const handleMessage = (event: MessageEvent<unknown>) => {
      if (event.origin !== window.location.origin || event.source !== frameRef.current?.contentWindow) return;
      if (typeof event.data !== "object" || event.data === null) return;
      const message = event.data as { type?: unknown; source?: unknown };
      if (message.type === "tradememo:session-check" && message.source === "handoff-v2") {
        frameRef.current?.contentWindow?.postMessage({
          type: "tradememo:session-status",
          source: "handoff-v2",
          authenticated: true,
        }, window.location.origin);
        return;
      }
      if (message.type !== "tradememo:open-auth" || message.source !== "handoff-v2") return;
      setMethod("telegram");
      setAuthOpen(true);
    };
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, []);

  return (
    <>
      <main className={styles.preview}>
        <iframe
          ref={frameRef}
          className={styles.pageFrame}
          title="TradeMemo landing page V2"
          src="/api/admin/handoff-v2/document"
          onLoad={() => frameRef.current?.contentWindow?.postMessage({
            type: "tradememo:session-status",
            source: "handoff-v2",
            authenticated: true,
          }, window.location.origin)}
        />
        <button className={styles.backButton} type="button" onClick={onBack}>
          Back to Control Room
        </button>
      </main>
      {authOpen && (
        <AccessibleDialog
          className={styles.authDialog}
          labelledBy="handoff-v2-auth-title"
          onClose={() => setAuthOpen(false)}
        >
          <div className={styles.dialogHeader}>
            <div>
              <p className={styles.dialogEyebrow}>TRADEMEMO ACCESS</p>
              <h2 id="handoff-v2-auth-title">Open your account</h2>
            </div>
            <button className={styles.closeButton} type="button" onClick={() => setAuthOpen(false)} data-dialog-initial-focus>
              Close
            </button>
          </div>
          <div className={styles.methodTabs} aria-label="Sign-in method">
            <button type="button" aria-pressed={method === "telegram"} onClick={() => setMethod("telegram")}>
              Telegram
            </button>
            <button type="button" aria-pressed={method === "email"} onClick={() => setMethod("email")}>
              Email
            </button>
          </div>
          {method === "telegram" ? <div className={styles.telegramPane}>{children}</div> : <EmailMagicLink />}
        </AccessibleDialog>
      )}
    </>
  );
}
