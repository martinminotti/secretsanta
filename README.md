# Secret Santa 🎁

Estrazione del Secret Santa con una scena 3D natalizia (Three.js): notte con aurora, albero illuminato,
regali con i nomi, estrazione cinematografica e un regalo da scartare per scoprire a chi fare il regalo.

Sito statico, **nessun build e nessun backend**: basta servire la cartella.

## Come funziona
1. L'organizzatore aggiunge i nomi (opzionali: budget, data, note, coppie da non abbinare, niente scambi reciproci).
2. **Fai l'estrazione**: show 3D, poi un link personale per ognuno (WhatsApp / copia) oppure un solo link per il gruppo.
3. Ogni amico apre il suo link, tocca il regalo e scopre a chi deve pensare. L'organizzatore non vede gli abbinamenti.

L'abbinamento viaggia nella parte `#hash` dell'URL (il browser non la manda mai al server) ed è **offuscato, non
crittografato**: va benissimo tra amici, non è a prova di smanettone. Il link di gruppo funziona sulla fiducia.

## Sviluppo in locale
```bash
python3 -m http.server 8000   # poi apri http://localhost:8000
```
Three.js è incluso in `vendor/three` (r187, minificato): non serve `npm`.

## Pubblicazione su Hostinger (secretsanta.martinminotti.com)
**Opzione A: Git di hPanel (la più semplice)**
1. hPanel → Domini → Sottodomini → crea `secretsanta` (cartella `public_html/secretsanta` o simile).
2. hPanel → Siti web → Avanzate → **Git** → repository `https://github.com/martinminotti/secretsanta`, branch `main`,
   directory di installazione = la cartella del sottodominio. Premi **Distribuisci** e attiva il webhook per i deploy automatici.

**Opzione B: GitHub Actions via FTP** (`.github/workflows/deploy.yml`)
Nei Secrets del repo aggiungi `FTP_SERVER`, `FTP_USERNAME`, `FTP_PASSWORD` (e `FTP_DIR`, es. `/domains/martinminotti.com/public_html/secretsanta/`).
Ad ogni push su `main` il sito viene caricato da solo.

Dopo il deploy attiva l'SSL gratuito del sottodominio da hPanel.

## Struttura
```
index.html  css/style.css
js/main.js     UI, router, link
js/world.js    scena Three.js, estrazione, apertura regalo
js/fx.js       tween, particelle, coriandoli
js/gifts.js    regali e etichette   js/palette.js colori
js/pairing.js  estrazione   js/codec.js link   js/audio.js suoni
vendor/three   Three.js + addons (bloom, RoundedBox, ...)
```
