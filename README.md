# PolyEdge Bot

Worker 24h de paper trading para CS2. Ele não executa apostas reais.

## Funcionamento

- Recebe snapshots do feed (GRID quando a credencial for aprovada).
- Rejeita spread alto, feed atrasado, mercado suspenso e EV líquido insuficiente.
- Simula stake fixa de US$ 100.
- Envia o sinal ao Telegram e registra a mesma entrada no dashboard.
- Atualiza green/red, taxas, P&L e markout após a liquidação.

## Railway

O comando de inicialização é `npm start`. Configure as variáveis diretamente no painel do Railway, nunca em arquivos públicos:

- `DRY_RUN=true`
- `RUN_REPLAY_ON_START=false`
- `PAPER_STAKE_USD=100`
- `MIN_NET_EDGE=0.04`
- `MAX_SPREAD=0.03`
- `MAX_DATA_AGE_MS=2000`
- `SLIPPAGE_BUFFER=0.01`
- `TELEGRAM_BOT_TOKEN`
- `TELEGRAM_CHAT_ID`
- `DASHBOARD_INGEST_URL`
- `SITES_BYPASS_TOKEN`
- `GRID_API_KEY`

O motor de probabilidade atual é apenas um protótipo técnico para replay e não demonstra vantagem futura.
