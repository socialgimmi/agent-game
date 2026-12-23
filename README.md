# Calcio Agent

Gioco di carriera nel browser: sei un **procuratore di calciatori** che parte senza soldi
né fama e costruisce la propria agenzia, mentre il mondo del calcio va avanti da solo.
Interamente lato client (TypeScript + Vite + React + Zustand, salvataggi in IndexedDB).

> Il gioco nasce dalla trasformazione di "Calcio GM", in cui si faceva il direttore
> sportivo. I salvataggi di quel gioco **non sono compatibili**: restano nel browser, nel
> loro archivio, ma non si possono aprire qui.

**Il mondo.** 23 serie in 10 paesi, circa 600 club e 19.000 giocatori, tutti simulati
insieme. Le serie minori, dove comincia la carriera: Serie D (4 gironi) ed Eccellenza
(4 gironi) in Italia, League Two in Inghilterra, terza serie in Francia, Germania e Spagna.
Sopra di loro i campionati maggiori di Italia, Inghilterra, Francia, Germania e Spagna, e le
prime divisioni di Croazia, Grecia, Paesi Bassi, Portogallo e Turchia. Promozioni,
retrocessioni, playoff, coppe nazionali ed europee, nazionali, crescita, ritiri, nuovi
giovani e mercato tra club funzionano senza intervento dell'utente.

**Club, giocatori e diritti.** I club richiamano le città delle squadre reali ma usano
solo nomi geografici, quartieri o colori con suffissi generici ("Milano Atletico",
"Manchester Sky", "Lisboa Luz", "Istanbul Galata"...), colori sociali e stemmi generati:
nessun nome ufficiale, soprannome, stemma o marchio reale. Le nazionalità sono paesi reali; i nomi dei
giocatori sono generati (nomi propri comuni + cognomi costruiti da sillabe), quindi
le persone sono inventate. I volti sono disegnati da un generatore SVG originale
(`ui/components/Face.tsx`). Questa è una scelta prudente, non un parere legale: prima
di una pubblicazione commerciale conviene una verifica con un legale.

Font (Inter, Barlow Condensed) e icone (lucide) sono inclusi nel bundle: nessuna chiamata
di rete a runtime.

## Avvio

```bash
npm install
npm run dev      # server di sviluppo
npm test         # test del motore (Vitest)
npm run lint     # ESLint
npm run build    # type-check + build di produzione
```

## Come si gioca

La **guida** in cima alle pagine accompagna fino al primo assistito e al primo contratto: ogni
passo si chiude facendo davvero quello che chiede. Si nasconde e si riapre dal profilo.

1. **Crea il procuratore**: nome, nome dell'agenzia (si può cambiare anche dopo), età, nazionalità, città di partenza e passato. Il passato
   (ex calciatore, avvocato, commerciale, giornalista) decide abilità, soldi e reputazione
   iniziali. All'inizio si lavora solo nel paese della propria città.
2. **Una settimana alla volta**: non c'è un limite totale di azioni. Hanno un massimo
   settimanale solo gli incontri per un mandato (4), i giocatori osservati (4), le partite (3),
   le proposte ai club (8), le tregue (1), le persone contattate (3) e i rilanci nella stessa trattativa (3): sono in
   `LIMITS`. Le altre azioni hanno regole proprie (pause, un tentativo per giocatore). *Settimana successiva* gioca le partite; *Fino a una novità* avanza finché
   arriva un messaggio, apre il mercato o finisce la stagione.
3. **Cerca talenti**: i giocatori senza procuratore alla tua portata. Livello e potenziale
   sono **stime**, tanto più larghe quanto più è bassa la tua abilità di scouting. Dopo
   un incontro si **tratta il mandato** su più voci: commissione (3-10%), durata (1-3 stagioni),
   premio alla firma, assistenza personale, quota sugli sponsor, clausola di uscita e promesse.
   Se non basta, il giocatore può dire a quali condizioni firmerebbe; pazienza e tempo sono
   limitati. Ciò che conta di più dipende dal suo carattere. I valori sono in `MANDATES`.
   I **minorenni** si possono rappresentare dai 16 anni, per una sola stagione e senza
   commissioni: si tratta con la famiglia su contributo per gli studi, tutor e visite, nessun
   club lontano da casa, promesse e commissione dai 18 anni (così il mandato prosegue).
   Chi dice di no si può ricontattare dalla **finestra di mercato successiva** (mai prima di
   `AGENT.approach.refusalMinWeeks` settimane): un messaggio avvisa quando è di nuovo possibile.
   I filtri coprono nome, ruolo, campionato, età, livello e potenziale stimati, valore,
   stipendio, nazionalità, contratto e probabilità di accettare.
4. **Trattative**: proponi un assistito ai club (a mercato aperto, o sempre se è senza
   squadra) o chiedi un nuovo contratto al suo club nell'ultima stagione. I club rispondono
   la settimana dopo. Si tratta su tutto il pacchetto: stipendio, durata, premio alla firma,
   bonus presenze, clausola rescissoria, compenso per te e quota sulla rivendita. Il club
   guarda il costo totale, ha un limite e una pazienza nascosti e fa controproposte. Puoi
   dare un ultimatum, citare altre offerte, **bluffare** o aprire un'**asta** tra più club.
   Il giocatore dice che cosa ne pensa e non firma ciò a cui è contrario. A mercato aperto
   puoi anche cercare un **prestito** per chi gioca poco.
   Ogni club ha un **direttore sportivo** con un carattere (cordiale, duro, calcolatore,
   impulsivo) che ricorda come ti sei comportato: un pessimo rapporto chiude la porta. Ogni
   estate qualcuno cambia lavoro e si riparte da zero.
   In **Rapporti** si coltivano le relazioni con direttori sportivi e **allenatori** (telefonate,
   pranzi, chiarimenti) e si chiedono favori: chi cerca il club, un'offerta per un assistito, i
   giovani migliori, più spazio in campo. Il rapporto con un allenatore lo segue quando cambia
   club. I valori sono in `CONTACTS`.
   Si tratta anche il **ruolo in squadra**: un posto migliore di quello previsto costa al club
   (`TALKS.roleCost`), pesa nelle scelte dell'allenatore (`LINEUP.promisedRole`) senza garantire
   nulla, e se poi il giocatore resta in panchina il suo morale cala di più.
5. **Guadagni**: la commissione su stipendio, premio alla firma e bonus dei contratti che
   tratti tu (lo stipendio a rate: alla firma e all'inizio di ogni stagione successiva finché
   durano contratto e mandato), il 2% sul prezzo dei trasferimenti, il compenso pagato dal
   club e le quote sulla rivendita. Se il compenso è troppo alto, il giocatore può scoprirlo.
   Escono le spese quotidiane, i viaggi e l'assistenza agli assistiti, che cresce con le
   commissioni dei contratti in corso.
6. **Persone**: ogni assistito ha un carattere (che cosa conta per lui, ambizione, legame con
   la squadra, famiglia), un **morale** e una **fiducia** in te. Le **promesse** (squadra,
   minuti, categoria, stipendio) aiutano subito, ma hanno una scadenza. Panchina, infortuni,
   voglia di andarsene, famiglia, problemi personali e scandali aspettano una tua decisione.
   Se la fiducia crolla, revoca il mandato. Puoi far girare **voci** sui giornali, con il
   rischio che il suo club scopra che vengono da te.
7. **Reputazione**: cresce con i contratti firmati (sempre meno, più sei conosciuto) e porta da esordiente a procuratore
   locale, nazionale, internazionale e super-agente. Ogni livello apre giocatori più forti,
   club più prestigiosi e più assistiti; dal terzo si lavora anche all'estero, dove conta la
   reputazione che ti sei fatto in quel paese. Per salire serve anche la **licenza** giusta
   (provvisoria, nazionale, internazionale): si ottiene con un esame, ha una quota annua e
   limita il numero di minorenni.
8. **Scouting**: guarda una partita (vedi i ventidue titolari), segui un singolo giocatore o
   vai a un torneo giovanile (sei a stagione). Ogni osservazione costa il viaggio e
   restringe le stime; con gli anni si dimentica.
9. **La tua agenzia**: le abilità crescono usandole e con i corsi. Una sede ti dà spazio per
   assistiti e **collaboratori** (osservatore, avvocato, addetto stampa, preparatore, mental
   coach, commercialista), ma affitto e stipendi si pagano ogni settimana.
10. **Tasse, banca, fallimento**: a luglio si pagano le tasse sull'utile. La banca fa un prestito
    alla volta. Dopo 10 settimane di fila in rosso l'agenzia fallisce e la carriera finisce.
11. **Obiettivi**: tre per stagione e dodici traguardi di carriera, che danno reputazione.
12. **Sponsor e immagine**: ogni assistito maggiorenne ha popolarità (squadra, livello,
    prestazioni, social, marketing) e condotta. Presentalo alle aziende, tratta la cifra e
    scegli la tua quota. Interviste e social lo fanno conoscere, ma possono creare una crisi;
    con una condotta pessima gli sponsor se ne vanno.
13. **Procuratori**: quasi trecento agenzie in dieci paesi, quante ne servono per rappresentare
    ogni giocatore che ha un procuratore. Ognuna ha un profilo con tutti i suoi clienti. Solo i
    concorrenti diretti (reputazione vicina alla tua, o ostili) cercano chi si fida poco di te;
    puoi incontrare il giocatore, abbassare la commissione, denunciare o proporre una tregua. Puoi anche prendere i loro clienti.
14. **Federazione**: contattare chi ha un mandato in corso o non dichiarare un doppio mandato
    dà punti di penalità se vieni scoperto: ammonizione, multa, sospensione, licenza ridotta.

**Salvataggi**: automatico dopo ogni azione; "Salva copia" crea un altro slot, "Esporta"
scarica un file compresso (JSON gzip) che si reimporta dal menu principale, come i vecchi JSON.
Nell'archivio il gioco è scritto in forma compatta (`engine/pack.ts`), circa un terzo del JSON. La stessa partita si può tenere
aperta in più schede: ogni azione è una transazione (Web Locks + BroadcastChannel).

## Stato dei lavori

- [x] **Fase 1**: procuratore, serie minori, settimane, primi assistiti, contratti semplici,
      commissioni, conti, salvataggio
- [x] **Fase 2**: direttori sportivi con carattere e memoria, trattative su più voci (bonus,
      clausole, rivendita), bluff e concorrenza, prestiti, personalità, famiglia, promesse,
      eventi
- [x] **Fase 3**: osservazione di partite e tornei, crescita delle abilità, ufficio e staff,
      reputazione per paese con effetti, licenza, obiettivi, tasse, prestiti, fallimento
- [x] **Fase 4**: sponsor, social e stampa, procuratori rivali, conflitti di interesse,
      sanzioni
- [x] **Fase 5**: guida delle prime settimane, bilanciamento su molte carriere, salvataggi
      compatti, settimane più veloci

## Struttura

```
src/
  engine/              logica pura (niente React/DOM), deterministica dato un seed
    config.ts          parametri di bilanciamento, commentati (quelli dell'agenzia in AGENT)
    types.ts           modello dati (GameState serializzabile in JSON)
    agent/             il procuratore
      agent.ts         creazione, livelli, conti, messaggi, limiti settimanali
      recruit.ts       ricerca degli assistiti, mandati, regole sui minorenni
      scouting.ts      partite, visite, tornei, osservatori
      agency.ts        corsi, licenza, sede, collaboratori, tasse, prestiti, fallimento
      goals.ts         obiettivi della stagione e traguardi
      media.ts         popolarità, condotta, social, interviste, crisi
      sponsors.ts      sponsor degli assistiti
      rivals.ts        procuratori rivali, clienti contesi, tregue
      federation.ts    punti di penalità, sanzioni, conflitti di interesse
      offers.ts        club interessati, offerte, richieste, parere del giocatore, firma
      estimate.ts      stime di livello, potenziale e attributi
      tutorial.ts      guida delle prime settimane
      week.ts          avanzamento a settimane e vita settimanale dell'agenzia
      time.ts          settimane e date
    generator/         nazioni e nomi, club (lowerClubs.ts: serie minori), giocatori, mondo
    leagues/           definizione dei campionati, regole di promozione, economia per serie
    ai/lineup.ts       scelta della formazione
    match/             simulazione completa (club degli assistiti) e rapida (gli altri)
    league/            calendario, classifica, nuova partita, giornate, statistiche
    progression/       crescita, declino e ritiri dei giocatori
    finance/           economia dei club
    coach/             allenatori: attributi, stili, scelte tattiche, mercato
    cup/ europe/ intl/ coppe nazionali, coppe europee, nazionali
    training/ youth/   intesa sui moduli; vivai dei club
    market/            finestre, mercato tra club, ricambi delle rose
    season/            fine stagione, pausa estiva, promozioni, riepilogo
    save.ts            esportazione, importazione, aggiornamento dei salvataggi
    pack.ts            forma compatta dei salvataggi
  store/               IndexedDB (db.ts) e stato Zustand con salvataggio automatico
  ui/                  router a hash, componenti, pagine
  tests/               test Vitest (agent.test.ts e career.test.ts: procuratore)
```

ESLint impedisce a `src/engine` di importare React, Zustand, idb, `ui/` o `store/`.

Lo stato della partita vive nello store Zustand: il motore lo modifica sul posto e lo store
incrementa un contatore di revisione per ridisegnare i componenti (più economico che clonare
molti MB a ogni settimana).

## Bilanciamento

I parametri stanno tutti in `src/engine/config.ts`: `AGENT` per il procuratore (livelli, spese,
commissioni, probabilità, offerte, reputazione), `TALKS`, `DIRECTORS` e `PEOPLE` per trattative
e persone, `SKILLS`, `SCOUTING`, `OFFICES`, `STAFF`, `LICENCES`, `MONEY` e `GOALS` per l'agenzia,
`MEDIA`, `SPONSORS`, `RIVALS` e `FEDERATION` per immagine, sponsor, rivali e regole,
`LEAGUE_NUMBERS` per forza ed economia dei campionati, gli altri blocchi per il mondo. Formato e
regole di promozione dei campionati sono in `src/engine/leagues/leagues.ts`.

### La carriera

Risultati attesi giocando con cura, da carriere simulate: livello locale nella seconda stagione,
nazionale verso la quinta, internazionale verso l'ottava. Chi non fa nulla fallisce nella quarta
stagione; chi apre sedi e assume appena ha due soldi rischia molto. Leve principali:

- `AGENT.reputationFade`: quanto rallenta la reputazione. È ciò che regola tutto il resto, perché
  apre giocatori e club più ricchi;
- `AGENT.baseCash`: margine per la prima stagione, che di solito chiude in perdita;
- `LIMITS`, `AGENT.travelCost`, `SCOUTING.matchCost`: senza un limite totale di azioni sono i viaggi
  a frenare chi esagera;
- `AGENT.settleWeeks`: ogni quanto un assistito può cambiare club (e pagare una commissione);
- `MONEY.assistance`, `STAFF.salaryGrowth`, `OFFICES`: spese che crescono con l'agenzia;
- `SPONSORS.base` e `growth`: peso degli sponsor.

### Equilibrio su più stagioni

Il rischio principale è la deriva: se i giovani arrivano troppo forti il campionato si
"gonfia" negli anni, se i vecchi calano troppo si sgonfia. `src/tests/season.test.ts`
simula 4 stagioni e richiede che la forza media dei migliori 11 resti entro ±2,5 punti.
Leve principali: `GENERATION.potentialPerYear` (potenziale dei giovani), `PROGRESSION.decline`,
`YOUTH.ovrGap` e `YOUTH.leagueLevelWeight` (le squadre deboli recuperano col vivaio).
Altre protezioni: nel mercato tra CPU un club non cede i suoi migliori 6
(`MARKET.cpuProtectedTop`); la reputazione torna ogni anno un po' verso il valore della
fascia del club (`FINANCE.reputationRegression`), così nessuno domina all'infinito; le CPU
sopra il tetto ingaggi mettono in vendita o svincolano i contratti più pesanti.
Simulando 10 stagioni la forza media resta stabile (±1), la prima fa 80-95 punti,
le CPU fanno 25-35 affari a stagione e le casse restano in equilibrio.
- `LINEUP.continuityBonus`: quanto l'IA preferisce confermare i titolari.

### Come si gioca una giornata

`playDay(state)` gioca la giornata successiva (`advanceWeek` ne gioca una settimana intera):

1. l'allenatore di ogni squadra sceglie modulo, titolari e stile (esclusi infortunati e
   squalificati);
2. simula le partite, ciascuna con un RNG derivato da seed + id della partita (il risultato
   non dipende dall'ordine di simulazione);
3. scala di una giornata infortuni e squalifiche precedenti;
4. applica i risultati: statistiche, stanchezza, nuovi infortuni, rossi e accumulo di gialli
   (5 gialli = 1 giornata);
5. tutti recuperano condizione.

Quando non restano partite la fase diventa `seasonOver`. Classifica: punti, differenza reti,
gol fatti, vittorie (gli scontri diretti non sono ancora considerati).

### Come funziona la partita

Ogni minuto (più il recupero) il motore:

1. calcola attacco, centrocampo e difesa di ciascuna squadra come media pesata della
   valutazione dei giocatori nella posizione occupata (× compatibilità con la posizione ×
   energia), con i pesi del reparto dello slot (`UNIT_WEIGHTS`);
2. divide il possesso con una logistica sulla differenza di centrocampo (`possessionScale`,
   `homeMidfieldBonus`);
3. per ogni squadra, crea un tiro con probabilità
   `baseShotPerMinute × (possesso/0,5)^possessionWeight × m(attacco − difesa avversaria) × vantaggio casa`,
   dove `m(d) = 2 / (1 + e^(−d/chanceScale))`. Poiché `m(d) + m(−d) = 2`, il divario
   tecnico sposta occasioni da una squadra all'altra senza gonfiare i gol totali;
4. sceglie chi tira con `shooterWeight` della posizione dello slot × (tiro/60)^`shooterSkillPower`
   (chi serve l'assist con `assistWeight` × capacità di passaggio);
5. il tiro può essere rigore, autogol, murato, fuori, parato o gol: la precisione dipende
   da tiro contro difesa (`onTargetPerPoint`), il gol da tiro contro portiere (`goalScale`);
6. gestisce cartellini, infortuni, cambi programmati e calo di energia.

### Ricalibrare

Il test `src/tests/match.test.ts` simula 4000 partite tra squadre equivalenti (10 rose
clonate) e richiede 2,5-2,8 gol a partita, 22-28% di pareggi, 40-45% di vittorie interne;
un altro test verifica che la media su un campionato generato stia tra 2,4 e 3,0.

- Troppi/pochi gol → `baseShotPerMinute` (effetto circa proporzionale).
- Vittorie interne → `homeAdvantage` (+0,01 ≈ +0,7 punti percentuali).
- Pareggi troppi → riduci `trailingPush` (la rimonta pareggia i punteggi) o aumenta i gol.
- Squadre forti troppo/poco dominanti → `chanceScale` (più basso = più dominio).
- Capocannonieri con troppi gol → riduci `shooterWeight.ST` o `shooterSkillPower`.

Dopo una modifica lancia `npm test`: la riga `[match stats]` nel log mostra i valori ottenuti.

Semplificazioni note: le coppe europee usano i 10 paesi del gioco, quindi vi partecipa gran
parte delle squadre di prima divisione; Mondiali ed Europeo hanno 16 squadre; i playoff greci
sono ridotti alla stagione regolare; la Serie C ha un tabellone playoff unico; l'ultima serie
di ogni paese non retrocede.
