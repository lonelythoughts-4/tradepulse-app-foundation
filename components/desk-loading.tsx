import styles from "./desk-loading.module.css";

/** Presentation only: the session request decides when this screen leaves. */
export function DeskLoading({
  status = "Opening your desk…",
  busy = true,
  onRetry,
}: {
  status?: string;
  busy?: boolean;
  onRetry?: () => void;
}) {
  return (
    <main className={styles.screen} aria-label="TradeMemo" aria-busy={busy}>
      <div className={styles.content}>
        <div className={`${styles.mark} ${busy ? styles.markBusy : styles.markIdle}`} aria-hidden="true">
          <img src="/brand/tradepulse-cube-logo.png" alt="" />
        </div>
        <h1 className={styles.name}>Trade<span>Memo</span></h1>
        <p className={styles.status} role="status">{status}</p>
        {onRetry && (
          <button type="button" className={styles.retry} onClick={onRetry}>
            Retry connection
          </button>
        )}
      </div>
    </main>
  );
}
