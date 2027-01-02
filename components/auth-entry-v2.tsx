"use client";

import { useState, type ReactNode } from "react";
import type { DeskTheme } from "../lib/theme-preference";
import styles from "./auth-entry-v2.module.css";

const pageLinks = [
  ["How it works", "#how-it-works"],
  ["Your desk", "#your-desk"],
  ["Sign-in help", "#sign-in-help"],
] as const;

export function TelegramAuthPageV2({
  children,
  theme,
  onThemeChange,
  onBack,
}: {
  children: ReactNode;
  theme: DeskTheme;
  onThemeChange: () => void;
  onBack: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <main className={styles.preview} data-theme={theme} id="top">
      <a className={styles.skip} href="#main">Skip to content</a>
      <header className={styles.header}>
        <a className={styles.wordmark} href="#top" aria-label="TradeMemo home">
          <img src="/brand/tradepulse-cube-logo.png" alt="" width={30} height={30} />
          <span>TradeMemo</span>
        </a>
        <nav className={styles.navigation} aria-label="Page">
          {pageLinks.map(([label, href]) => <a key={href} href={href}>{label}</a>)}
        </nav>
        <div className={styles.headerActions}>
          <button
            className={styles.themeButton}
            type="button"
            onClick={onThemeChange}
            aria-label={"Switch to " + (theme === "light" ? "dark" : "light") + " mode"}
          >
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              {theme === "light" ? (
                <path d="M20.2 15.4A8.5 8.5 0 0 1 8.6 3.8 8.5 8.5 0 1 0 20.2 15.4Z" />
              ) : (
                <>
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
                </>
              )}
            </svg>
            <span>{theme === "light" ? "Dark mode" : "Light mode"}</span>
          </button>
          <button className={styles.backButton} type="button" onClick={onBack}>Back to Control Room</button>
          <a className={styles.enterLink} href="#sign-in">Enter TradeMemo</a>
          <button
            className={styles.menuButton}
            type="button"
            onClick={() => setMenuOpen((open) => !open)}
            aria-expanded={menuOpen}
            aria-controls="handoff-v2-navigation"
            aria-label={menuOpen ? "Close navigation" : "Open navigation"}
          >
            {menuOpen ? (
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
            ) : (
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
            )}
          </button>
        </div>
        {menuOpen && (
          <nav className={styles.mobileNavigation} id="handoff-v2-navigation" aria-label="Page">
            {pageLinks.map(([label, href]) => (
              <a key={href} href={href} onClick={() => setMenuOpen(false)}>{label}</a>
            ))}
            <a href="#sign-in" onClick={() => setMenuOpen(false)}>Enter TradeMemo</a>
            <button type="button" onClick={() => { setMenuOpen(false); onBack(); }}>Back to Control Room</button>
          </nav>
        )}
      </header>

      <div id="main" className={styles.content}>
        <section className={styles.hero} aria-labelledby="handoff-v2-title">
          <div className={styles.heroCopy}>
            <p className={styles.eyebrow}><span />TRADEMEMO / TELEGRAM CONFIRMED ACCESS</p>
            <h1 id="handoff-v2-title">Your trading day starts at one secure door.</h1>
            <p className={styles.lede}>
              Sign in to your TradeMemo account and reach your wallet, bot controls, Memecoin and Synthetic desks, and support in one place.
            </p>
            <div className={styles.heroActions}>
              <a href="#sign-in">Connect this browser <span aria-hidden="true">↗</span></a>
              <span>Confirm the request in Telegram. No password needed.</span>
            </div>
            <p className={styles.safetyNote}>
              Confirm sign-in requests only in your TradeMemo bot. Never share a password, recovery phrase, or one-time code.
            </p>
          </div>

          <section className={styles.signIn} id="sign-in" aria-labelledby="sign-in-title">
            <div className={styles.signInHeading}>
              <span className={styles.signInIndex}>01 / ACCESS</span>
              <span className={styles.signInMark} aria-hidden="true"><i /><i /><i /></span>
            </div>
            <h2 id="sign-in-title">Confirm this browser.</h2>
            <p className={styles.signInIntro}>Use the secure link below, then approve this request in Telegram.</p>
            <div className={styles.handoff}>{children}</div>
            <p className={styles.signInSafety}>TradeMemo will never ask you to share your password, recovery phrase, or one-time code.</p>
          </section>
        </section>

        <section className={styles.steps} id="how-it-works" aria-labelledby="steps-title">
          <div className={styles.sectionHeading}>
            <p className={styles.eyebrow}>A SHORT, SECURE HANDOFF</p>
            <h2 id="steps-title">Your browser stays here while Telegram confirms it is you.</h2>
          </div>
          <ol>
            <li><span>01</span><h3>Prepare the link</h3><p>TradeMemo creates a secure sign-in request for this browser.</p></li>
            <li><span>02</span><h3>Confirm in Telegram</h3><p>Open the request and confirm it in your TradeMemo bot.</p></li>
            <li><span>03</span><h3>Return to your desk</h3><p>This browser opens your account after confirmation.</p></li>
          </ol>
        </section>

        <section className={styles.desk} id="your-desk" aria-labelledby="desk-title">
          <div className={styles.sectionHeading}>
            <p className={styles.eyebrow}>ONE ACCOUNT / CLEAR DESTINATIONS</p>
            <h2 id="desk-title">Your TradeMemo desk.</h2>
            <p>Review account state and manage your product activity from the same signed-in account.</p>
          </div>
          <div className={styles.deskList}>
            <article><span>01</span><div><h3>Wallet</h3><p>Review balances, deposits, withdrawals, and activity.</p></div></article>
            <article><span>02</span><div><h3>Bots</h3><p>Manage bot allocations, strategies, and active positions.</p></div></article>
            <article><span>03</span><div><h3>Memecoin &amp; Synthetic</h3><p>Open each market workspace and review its positions.</p></div></article>
            <article><span>04</span><div><h3>Account &amp; support</h3><p>Manage account settings and reach the support team.</p></div></article>
          </div>
        </section>

        <section className={styles.security} id="security" aria-labelledby="security-title">
          <div className={styles.securityIndex}><span>TRADEMEMO ACCESS</span><b>TELEGRAM CONFIRMED</b></div>
          <div>
            <p className={styles.eyebrow}>KEEP CONTROL OF YOUR SIGN-IN</p>
            <h2 id="security-title">Only confirm a request you started.</h2>
            <p>Telegram confirms the browser. Your TradeMemo desk opens here after the request is approved.</p>
          </div>
        </section>

        <section className={styles.help} id="sign-in-help" aria-labelledby="help-title">
          <div className={styles.sectionHeading}>
            <p className={styles.eyebrow}>SIGN-IN HELP</p>
            <h2 id="help-title">Straight answers.</h2>
          </div>
          <div className={styles.helpList}>
            <details><summary>How do I sign in?</summary><p>Scan the code or continue with Telegram. Confirm the request in your TradeMemo bot and this browser will finish signing in.</p></details>
            <details><summary>Can I sign in with email and a password?</summary><p>Telegram confirmation is the sign-in method available on this page.</p></details>
            <details><summary>What if the link expires?</summary><p>This page prepares a fresh secure link automatically.</p></details>
            <details><summary>Does Telegram receive my password?</summary><p>No. Sign-in confirms this browser through Telegram. Do not share passwords, recovery phrases, or one-time codes in chat.</p></details>
          </div>
        </section>

        <footer className={styles.footer}>
          <a className={styles.wordmark} href="#top" aria-label="TradeMemo home">
            <img src="/brand/tradepulse-cube-logo.png" alt="" width={24} height={24} />
            <span>TradeMemo</span>
          </a>
          <span>Trading involves risk. Confirm sign-in requests only in Telegram.</span>
        </footer>
      </div>
    </main>
  );
}
