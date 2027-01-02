"use client";

import { useEffect, useState } from "react";
import styles from "./page.module.css";

type ConfirmState = "ready" | "confirming" | "telegram" | "redirecting" | "invalid";

export default function EmailConfirmationPage() {
  const [token, setToken] = useState("");
  const [state, setState] = useState<ConfirmState>("ready");
  const [message, setMessage] = useState("Confirm your email to continue to TradeMemo.");

  useEffect(() => {
    const nextToken = new URLSearchParams(window.location.search).get("token") || "";
    setToken(nextToken);
    if (!nextToken || nextToken.length > 128) {
      setState("invalid");
      setMessage("This sign-in link has expired. Request a new one from TradeMemo.");
    }
  }, []);

  async function confirmEmail() {
    if (!token || state !== "ready") return;
    setState("confirming");
    setMessage("");
    try {
      const response = await fetch("/api/v1/auth/email/complete", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token }),
        credentials: "same-origin",
        cache: "no-store",
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (response.status === 410) {
          window.history.replaceState(null, "", "/auth/email/confirm");
          setState("invalid");
          setMessage("This sign-in link has expired. Request a new one from TradeMemo.");
        } else {
          setState("ready");
          setMessage("Could not complete sign-in. Try again.");
        }
        return;
      }
      window.history.replaceState(null, "", "/auth/email/confirm");
      if (result.status === "signed_in") {
        setState("redirecting");
        setMessage("Email confirmed. Opening your TradeMemo account.");
        window.location.replace("/");
        return;
      }
      if (result.status !== "telegram_required") throw new Error("invalid_link");
      setState("telegram");
      setMessage("Email confirmed. Sign in with Telegram to link this address to your account.");
    } catch {
      setState("ready");
      setMessage("Could not complete sign-in. Try again.");
    }
  }

  async function continueWithTelegram() {
    if (state !== "telegram") return;
    setState("redirecting");
    setMessage("Opening Telegram sign-in.");
    try {
      const response = await fetch("/api/v1/auth/logout", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!response.ok) throw new Error("signout_failed");
      window.location.replace("/?email-link=1");
    } catch {
      setState("telegram");
      setMessage("Could not open Telegram sign-in. Try again.");
    }
  }

  return (
    <main className={styles.page}>
      <section className={styles.card} aria-labelledby="email-confirm-title">
        <p className={styles.eyebrow}>TRADEMEMO ACCESS</p>
        <h1 id="email-confirm-title">Confirm your email</h1>
        <p className={styles.message} role="status" aria-live="polite">{message}</p>
        {state === "ready" && (
          <button className={styles.action} type="button" onClick={() => void confirmEmail()}>
            Confirm email
          </button>
        )}
        {state === "confirming" && <button className={styles.action} type="button" disabled aria-busy="true">Confirming…</button>}
        {state === "telegram" && (
          <button className={styles.action} type="button" onClick={() => void continueWithTelegram()}>
            Continue with Telegram
          </button>
        )}
        {state === "redirecting" && <span className={styles.redirectStatus}>Continuing…</span>}
        {state === "invalid" && <a className={styles.homeLink} href="/">Return to TradeMemo</a>}
      </section>
    </main>
  );
}
