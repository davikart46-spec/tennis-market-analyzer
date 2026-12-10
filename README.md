# tennis-market-analyzer

Worker 24h de paper trading pré-live para tênis. Ele não executa apostas reais.

## Funcionamento

- Busca circuitos e partidas de tênis na The Odds API.
- Usa odds Home/Away de pelo menos três casas, retira a margem de cada par e calcula a mediana como referência.
- Localiza o mesmo jogo e o livro de ofertas na Polymarket.
- Rejeita jogo divergente, pouca liquidez, spread alto, dado atrasado e EV líquido insuficiente.
- Simula stake fixa de US$ 100.
- Envia o sinal ao Telegram e registra a mesma entrada no dashboard.
- Tenta atualizar green/red, taxas e P&L quando a Polymarket liquida o mercado.

## Railway

O comando de inicialização é `npm start`. Configure as variáveis diretamente no painel do Railway, nunca em arquivos públicos:

- `DRY_RUN=false` (ainda é paper; isto apenas habilita Telegram e dashboard)
- `RUN_REPLAY_ON_START=false`
- `PAPER_STAKE_USD=100`
- `MIN_NET_EDGE=0.04`
- `MAX_SPREAD=0.03`
- `MAX_DATA_AGE_MS=30000`
- `SLIPPAGE_BUFFER=0.01`
- `MIN_LIQUIDITY_USD=5000`
- `TENNIS_ENTRY_WINDOW_MIN=30`
- `TENNIS_ENTRY_WINDOW_MAX=180`
- `TENNIS_POLL_INTERVAL_MS=300000`
- `THE_ODDS_API_KEY`
- `TELEGRAM_BOT_TOKEN`
- `TELEGRAM_CHAT_ID`
- `DASHBOARD_INGEST_URL`
- `SITES_BYPASS_TOKEN`

`API_TENNIS_KEY` e `PANDASCORE_API_TOKEN` podem continuar no Railway, mas não são usados nesta versão.

## Limites do teste

- A cobertura depende de o mesmo jogo existir tanto na API-Tennis quanto na Polymarket.
- A mediana sem margem das casas é uma referência de mercado, não uma garantia de probabilidade verdadeira nem de lucro.
- O bot nunca compra automaticamente. Toda entrada é simulada.
- Nesta versão, um reinício entre o envio do sinal e a liquidação pode deixar o registro pendente no dashboard.
