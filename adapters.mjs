function headers(config) {
  return {
    "content-type": "application/json",
    ...(config.sitesBypassToken ? { "OAI-Sites-Authorization": `Bearer ${config.sitesBypassToken}` } : {}),
  };
}

export async function saveSignal(signal, config) {
  if (!config.dashboardUrl || config.dryRun) return { skipped: true };
  const response = await fetch(config.dashboardUrl, { method: "POST", headers: headers(config), body: JSON.stringify(signal) });
  if (!response.ok && response.status !== 409) throw new Error(`dashboard POST: ${response.status}`);
  return { skipped: false, duplicate: response.status === 409 };
}

export async function resolveSignal(result, config) {
  if (!config.dashboardUrl || config.dryRun) return { skipped: true };
  const response = await fetch(config.dashboardUrl, { method: "PUT", headers: headers(config), body: JSON.stringify(result) });
  if (!response.ok) throw new Error(`dashboard PUT: ${response.status}`);
  return { skipped: false };
}

export function telegramText(signal, evPct) {
  const odds = (probability) => (1 / probability).toFixed(2);
  return [
    "🧪 SINAL PAPER PRÉ-LIVE — nenhuma aposta real",
    `🎾 ${signal.event}`,
    `🏆 ${signal.competition}`,
    `🎯 ${signal.selection}`,
    `🕐 ${signal.gameState}`,
    `💵 Odd de entrada: ${odds(signal.entryPrice)} (mínima aceitável: ${odds(signal.maxPrice)})`,
    `📊 Odd justa do modelo: ${odds(signal.fairProbability)} (${(signal.fairProbability * 100).toFixed(1)}%)`,
    `📈 EV líquido estimado: ${(evPct * 100).toFixed(1)}%`,
    ...(signal.referenceBooks ? [`📚 Referência: ${signal.referenceBooks} casas`] : []),
    ...(signal.liquidity ? [`💧 Liquidez Polymarket: US$ ${Math.round(signal.liquidity).toLocaleString("pt-BR")}`] : []),
    `🧾 Stake simulada: US$ ${signal.stake.toFixed(2)}`,
    `⚡ Processamento: ${signal.latencyMs} ms`,
    `🧠 ${signal.reason}`,
  ].join("\n");
}

export async function sendTelegram(text, config) {
  if (!config.telegramToken || !config.telegramChatId || config.dryRun) {
    console.log(`\n${text}\n`);
    return { skipped: true };
  }
  const url = `https://api.telegram.org/bot${config.telegramToken}/sendMessage`;
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: config.telegramChatId, text }),
  });
  if (!response.ok) throw new Error(`Telegram: ${response.status}`);
  return { skipped: false };
}
