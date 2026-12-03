import assert from "node:assert/strict";
import test from "node:test";

import { localizeApiError, translateDesk, translateDeskPhrase } from "../lib/desk-i18n.ts";

test("desk navigation and account language strings follow the saved locale", () => {
  assert.equal(translateDesk("es", "nav.wallet"), "Cartera");
  assert.equal(translateDesk("ja", "account.language"), "言語");
  assert.equal(translateDesk("ru", "activation.completeError"), "Не удалось завершить активацию.");
  assert.equal(translateDesk("en", "activation.readyTitle"), "Your desk is ready");
  assert.match(translateDesk("es", "admin.environmentChanged"), /administración cambió/);
});

test("API errors are never surfaced as customer-facing copy", () => {
  assert.equal(localizeApiError("es", "English server detail", 403, "req-123"), "");
  assert.equal(localizeApiError("en", "Balance too low", 400), "");
});

test("Telegram sign-in fallback copy is localized", () => {
  const english = translateDesk("en", "telegram.bridgeFallback");
  assert.match(translateDesk("es", "telegram.bridgeFallback"), /Telegram/);
  assert.match(translateDesk("ja", "telegram.bridgeFallback"), /Telegram/);
  assert.notEqual(translateDesk("es", "telegram.bridgeFallback"), english);
});

test("workspace phrases and accessible labels use the selected language", () => {
  assert.equal(translateDeskPhrase("es", "Help center"), "Centro de ayuda");
  assert.equal(translateDeskPhrase("ja", "Your market context"), "市場の状況");
  assert.equal(translateDeskPhrase("ru", "  Notifications  "), "  Уведомления  ");
  assert.equal(translateDeskPhrase("it", "ALLOCATION"), "ALLOCAZIONE");
});

test("dynamic phrases are translated without changing their values", () => {
  assert.equal(
    translateDeskPhrase("es", "Daily limit reached: {limit}. Start a new withdrawal with a lower amount.", {
      limit: "$100.00",
    }),
    "Alcanzaste el límite diario: $100.00. Inicia un nuevo retiro por un importe menor.",
  );
  assert.equal(
    translateDeskPhrase("es", "Loading testnet deposit assets…"),
    "Cargando activos de depósito de testnet…",
  );
  assert.equal(translateDeskPhrase("es", "Confirming deposit"), "Confirmando el depósito");
  assert.equal(translateDeskPhrase("es", "Processing deposit"), "Depósito en proceso");
  assert.equal(translateDeskPhrase("ja", "Under review"), "確認中");
  assert.equal(translateDeskPhrase("es", "Retry QR code"), "Reintentar código QR");
  assert.equal(
    translateDeskPhrase("es", "Could not copy the deposit address. Select it to copy manually."),
    "No se pudo copiar la dirección de depósito. Selecciónala para copiarla manualmente.",
  );
  assert.equal(
    translateDeskPhrase("es", "We couldn't confirm monitoring is active yet. Your address is unchanged. If you already sent funds, don't send them again; please try again shortly."),
    "Aún no pudimos confirmar que la supervisión esté activa. Tu dirección no ha cambiado. Si ya enviaste fondos, no los envíes de nuevo; vuelve a intentarlo en breve.",
  );
  assert.equal(
    translateDeskPhrase("es", "The {network} watcher is starting for this address. It will check automatically; your balance updates after confirmation and sweep completion.", {
      network: "Ethereum",
    }),
    "Se inicia el monitor de Ethereum para esta dirección. Comprobará automáticamente; el saldo se actualizará tras la confirmación y el procesamiento de la transferencia.",
  );
  assert.equal(
    translateDeskPhrase("es", "The {network} watcher is already active for this address. It will keep checking automatically; your balance updates after confirmation and sweep completion.", {
      network: "Ethereum",
    }),
    "El monitor de Ethereum ya está activo para esta dirección. Seguirá comprobando automáticamente; el saldo se actualizará tras la confirmación y el procesamiento de la transferencia.",
  );
});

test("bot onboarding, demo, and notification copy follows the selected language", () => {
  const demoDepositTerms =
    "Virtual funds are separate from your wallet and cannot be withdrawn. Your first qualifying, verified mainnet deposit while the demo is active is credited to your wallet and ends the demo immediately. Only positive realized demo profit may create separate, capped, non-withdrawable trading credit, subject to the demo’s conversion limits. Unused virtual funds and any unconverted demo profit expire when the demo ends; locked positions and unrealized profit are not transferred. A qualifying deposit before the demo starts voids the unstarted offer; without an active demo, no demo credit is created.";

  assert.equal(translateDeskPhrase("es", "YOUR BOT FLEET"), "TUS BOTS");
  assert.equal(
    translateDeskPhrase("es", "Set up your first automation"),
    "Configura tu primera automatización",
  );
  assert.equal(translateDeskPhrase("es", "No bots are running yet."), "Todavía no hay bots en ejecución.");
  assert.equal(translateDeskPhrase("it", "Launch your first bot"), "Avvia il tuo primo bot");
  assert.equal(
    translateDeskPhrase("it", "Choose Memecoin or Synthetic Indices when at least $20 is available."),
    "Scegli Memecoin o Synthetic Indices quando hai almeno $20 disponibili.",
  );
  assert.equal(translateDeskPhrase("es", "Review shared virtual demo terms"), "Revisar las condiciones de la demo virtual compartida");
  assert.equal(translateDeskPhrase("es", "This demo uses "), "Esta demo usa ");
  assert.equal(translateDeskPhrase("es", "$2,000.00 shared virtual funds"), "$2,000.00 de fondos virtuales compartidos");
  assert.equal(
    translateDeskPhrase("es", ". They are not real money, cannot be withdrawn, and never touch your wallet."),
    ". No es dinero real, no se puede retirar y nunca afecta a tu cartera.",
  );
  assert.equal(translateDeskPhrase("es", "Start shared virtual demo"), "Iniciar la demo virtual compartida");
  assert.equal(translateDeskPhrase("es", "demo active"), "demo activa");
  assert.equal(
    translateDeskPhrase("ja", "The shared virtual demo runs automatically after activation. Choose its strategy controls below; manual demo orders are never placed and the pool remains separate from your wallet."),
    "共有バーチャルデモは有効化後に自動実行されます。下で戦略を設定してください。手動デモ注文は行われず、プールはウォレットと別管理です。",
  );
  const translatedDemoDepositTerms = translateDeskPhrase("es", demoDepositTerms);
  assert.match(translatedDemoDepositTerms, /se acredita en tu cartera/);
  assert.match(translatedDemoDepositTerms, /finaliza la demo de inmediato/);
  assert.match(translatedDemoDepositTerms, /sin una demo activa/);
  assert.equal(
    translateDeskPhrase("it", "Notifications could not be refreshed. Showing the latest saved notices and trying again automatically."),
    "Impossibile aggiornare le notifiche. Vengono mostrate le ultime salvate e il sistema riproverà automaticamente.",
  );
});

test("dynamic demo and notification translations preserve localized values", () => {
  assert.equal(
    translateDeskPhrase("es", "Virtual funds: {available} available · {locked} locked. Realized demo profit: {realised}.", {
      available: "$30.00",
      locked: "$10.00",
      realised: "$2.00",
    }),
    "Fondos virtuales: $30.00 disponibles · $10.00 bloqueados. Ganancia realizada de la demo: $2.00.",
  );
  assert.equal(
    translateDeskPhrase("es", "{label} notification {state}.", {
      label: translateDeskPhrase("es", "Deposits"),
      state: translateDeskPhrase("es", "enabled"),
    }),
    "Notificación de Depósitos activada.",
  );
  assert.equal(
    translateDeskPhrase("it", "Start the {amount} virtual demo", { amount: "$20.00" }),
    "Avvia la demo virtuale da $20.00",
  );
  assert.equal(translateDeskPhrase("es", "Demo ends in 24 hours"), "La demo termina en 24 horas");
  assert.equal(
    translateDeskPhrase("es", "Received 1.25 USDC. Minimum is $20.00; remaining $18.75. Send the remainder to the same active address using the same asset and network."),
    "Recibido: 1.25 USDC. El mínimo es $20.00; faltan $18.75. Envía el resto a la misma dirección activa con el mismo activo y la misma red.",
  );
  assert.equal(translateDeskPhrase("it", "Demo trading credit available"), "Credito demo per il trading disponibile");
  assert.equal(
    translateDeskPhrase("es", "$20.00 is non-withdrawable trading credit for eligible Memecoin and Synthetic orders. It is not cash or wallet balance."),
    "$20.00 es crédito de trading no retirable para órdenes elegibles de Memecoin y Synthetic. No es efectivo ni saldo de la cartera.",
  );
  assert.equal(
    translateDeskPhrase("it", "RC-123: Your case is queued for manual on-chain and custody review. No wallet credit or transfer has been made."),
    "RC-123: Il caso è in coda per una revisione manuale on-chain e di custodia. Non è stato effettuato alcun accredito o trasferimento.",
  );
});

test("account reset and identity copy translates dynamic values", () => {
  assert.equal(translateDeskPhrase("es", "Reset preferences"), "Restablecer preferencias");
  assert.match(
    translateDeskPhrase(
      "es",
      "This clears personal desk preferences and alerts only. It cannot change your balance, bots, deposits, withdrawals, security code, trial history, or demo trading credit.",
    ),
    /No cambia el saldo, los bots, los depósitos, los retiros/,
  );
  assert.equal(
    translateDeskPhrase(
      "es",
      "Your next identity change costs {fee} from your available mainnet wallet.",
      { fee: "$10.00" },
    ),
    "El próximo cambio de identidad cuesta $10.00 de tu saldo disponible en mainnet.",
  );
  assert.equal(
    translateDeskPhrase("it", "Pay {fee} & use {identity}", { fee: "$10.00", identity: "Orbit" }),
    "Paga $10.00 e usa Orbit",
  );
});

test("Synthetic final-review safeguards use concise localized copy", () => {
  assert.equal(
    translateDeskPhrase("es", "You can lose the full reserved margin. Prices may change during review."),
    "Puedes perder todo el margen reservado. El precio puede cambiar durante la revisión.",
  );
  assert.equal(
    translateDeskPhrase("ja", "Confirm signal approval"),
    "シグナルを承認",
  );
  assert.equal(
    translateDeskPhrase("ro", "Confirm {direction}", { direction: "LONG" }),
    "Confirmă LONG",
  );
});
