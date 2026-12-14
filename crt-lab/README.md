# CRT Lab

Sito nero e oro per la Candle Range Theory con:

- home, guida alla strategia e piattaforma grafica in stile TradingView;
- prezzi dell'oro **in tempo reale** (PAXG/USDT da Binance, gratis, senza chiave);
- segnali **BUY LIMIT / SELL LIMIT** sotto il grafico appena si creano;
- caricamento dei tuoi CSV esportati da MetaTrader 5;
- registrazione utenti (nel browser, oppure online con Supabase).

## Metterlo online con GitHub Pages (gratis)

1. Vai su github.com e accedi (o crea un account).
2. In alto a destra premi **+** → **New repository**.
   Nome: `crt-lab` · visibilità **Public** → **Create repository**.
3. Nella pagina del repository premi **Add file** → **Upload files**
   e carica tutti i file di questa cartella (`index.html`, `app.js`, `config.js`, `README.md`, `supabase.sql`).
   Premi **Commit changes**.
4. Vai su **Settings** → **Pages**.
   In *Build and deployment* scegli **Deploy from a branch**, branch **main**, cartella **/ (root)** → **Save**.
5. Dopo 1–2 minuti il sito è online su:
   `https://TUONOMEUTENTE.github.io/crt-lab/`

Dal telefono: apri github.com nel browser e usa "Versione desktop" se non vedi **Upload files**.

## Account online con email e password (facoltativo)

Senza questo passaggio la registrazione funziona lo stesso, ma il profilo resta solo nel browser di chi lo crea.

1. Crea un account gratis su supabase.com e un nuovo progetto.
2. Apri **SQL Editor**, incolla il contenuto di `supabase.sql` e premi **Run**.
3. Apri **Project Settings** → **API**: copia **Project URL** e la chiave **anon public**.
4. Incollale in `config.js` (`SUPABASE_URL` e `SUPABASE_ANON_KEY`) e ricarica il file su GitHub.
5. In Supabase → **Authentication** → **URL Configuration** metti come *Site URL* l'indirizzo GitHub Pages.

La chiave *anon* è fatta per stare nel sito pubblico: i dati sono protetti dalle regole in `supabase.sql`
(ogni utente vede solo il proprio profilo). Non mettere mai la chiave *service_role* nel sito.

## Prezzi live

`config.js` → `LIVE_SYMBOL` decide il mercato (default `PAXGUSDT`).
PAXG segue l'oro spot ma può differire di qualche dollaro dal XAUUSD del tuo broker e scambia anche nel weekend.
Puoi usare qualsiasi coppia Binance, ad esempio `BTCUSDT`.

Niente di questo sito è un consiglio finanziario.
