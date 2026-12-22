# Calcio GM

Prototipo di gioco manageriale di calcio nel browser, interamente lato client
(TypeScript + Vite + React + Zustand, salvataggi in IndexedDB).

**Campionati.** 17 campionati in 10 paesi, 360 club e circa 10.500 giocatori, tutti
simulati insieme: Italia (Serie A, Serie B, Serie C a tre gironi), Inghilterra (Premier
Division, Championship, League One), Francia (Division 1 e 2), Germania (Bundesliga,
2. Bundesliga), Spagna (Primera e Segunda División), Croazia (Prva Liga, quattro giri),
Grecia (Super League), Paesi Bassi (Eredivisie), Portogallo (Primeira Liga) e Turchia
(Süper Lig). I nomi dei campionati di Inghilterra e Francia sono generici per non usare
marchi registrati.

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

## Struttura

```
src/
  engine/              logica pura (niente React/DOM), deterministica dato un seed
    config.ts          TUTTI i parametri di bilanciamento, commentati
    types.ts           modello dati (GameState serializzabile in JSON)
    rng.ts             PRNG con seed (SFC32), stato salvabile, fork per partita
    ratings.ts         OVR per posizione, valore di mercato, richieste di stipendio
    positions.ts       le 10 posizioni: sigle, nomi, compatibilità, composizione delle rose
    formations.ts      moduli: per ogni slot reparto, posizione richiesta e punto sul campo
    generator/         nazioni e nomi, i 20 club (team.ts), giocatori, mondo
    ai/lineup.ts       formazione automatica (CPU e pulsante "formazione automatica")
    match/simulate.ts  simulazione minuto per minuto
    match/prepare.ts   dalle tattiche della squadra all'input della partita
    league/            calendario, classifica, nuova partita, giornate, statistiche
    progression/       crescita, declino e ritiri dei giocatori
    finance/           economia del club: biglietti, merchandising, diritti TV, premi UEFA,
                       stipendi, fair play finanziario, storico dei bilanci
    coach/             allenatori: attributi, stili, scelte tattiche, effetti; mercato allenatori
    cup/               coppe nazionali: sorteggio, turni, rigori, premi
    europe/            coppe europee: qualificazione, fase campionato, spareggi, eliminazione diretta
    intl/              nazionali: ranking, convocazioni, qualificazioni, Mondiali e tornei continentali
    training/          allenamento della prima squadra: intensità, indirizzo, intesa sui moduli
    youth/             vivaio: nuovi talenti, allenamento, promozioni, stima del potenziale
    market/            finestre, trattative (offerte, controfferte, prestiti), mercato CPU,
                       contratti e spostamenti dei giocatori
    season/            fine stagione e pausa estiva (premi, ritiri, giorni di mercato, nuova stagione),
                       riepilogo della stagione e festeggiamenti per i trofei
    save.ts            esportazione/importazione JSON e conversione dei vecchi salvataggi
  store/
    db.ts              IndexedDB (libreria idb): partite e indice dei salvataggi
    gameStore.ts       Zustand: partita corrente, azioni, salvataggio automatico
  ui/
    App.tsx            router a hash e ripristino dell'ultima partita
    components/        layout con barra laterale, volti (Face), stemmi (Crest), bandiere (Flag),
                       tabelle ordinabili, campo, grafici, finestra offerte
    pages/             Home, Panoramica, Rosa, Formazione, Vivaio, Classifica, Calendario,
                       Statistiche, Coppe europee, Nazionali, Allenamento, Cerca giocatori,
                       Trattative, Contratti, Finanze e stadio, Notizie, Albo d'oro, Partita,
                       Squadra, Giocatore, Allenatori, Allenatore, Coppe nazionali,
                       Riepilogo stagione
  tests/               test Vitest
```

ESLint impedisce a `src/engine` di importare React, Zustand, idb, `ui/` o `store/`.

## Come si gioca

Sei il **direttore sportivo** del club: gestisci rosa, mercato, contratti, vivaio,
allenamento, finanze e la scelta dell'allenatore. Modulo, titolari e stile di gioco li
decide l'allenatore prima di ogni partita.

1. Nella schermata iniziale scegli nome, seed (facoltativo), il campionato e il club.
   Le stelle confrontano la forza su scala assoluta (5 = le big dei campionati maggiori).
2. **Allenatore**: ogni club ha un allenatore con sei attributi (tattica, motivazione,
   preparazione atletica, sviluppo giovani, disciplina, adattabilità), uno stile preferito
   (equilibrato, offensivo, difensivo, possesso palla, contropiede, pressing alto), da uno
   a tre moduli preferiti, reputazione, contratto e carriera. Prima di ogni partita sceglie
   modulo e titolari (preferendo i suoi moduli, ma tenendo conto dell'intesa della squadra)
   e lo stile: la pagina Formazione mostra quanto la rosa si adatta a ogni stile, e un
   allenatore adattabile cambia stile se il suo non funziona con i giocatori che ha.
   Gli effetti: tattica e motivazione alzano il rendimento, la preparazione atletica
   migliora recupero e infortuni, lo sviluppo giovani la crescita degli under 23, la
   disciplina riduce i cartellini; il pressing alto stanca di più.
   **Mercato allenatori** (pagina Allenatore): gli svincolati si ingaggiano in qualsiasi
   momento; un allenatore sotto contratto accetta solo un club più prestigioso (di molto,
   a stagione in corso) e va pagato un indennizzo al suo club (75% del contratto residuo).
   Esonerare costa metà del contratto residuo; fino al nuovo ingaggio la squadra è affidata
   a un traghettatore. Puoi rinnovare il contratto; se scade, l'allenatore se ne va a inizio
   stagione. I club CPU esonerano chi va male (anche a metà stagione), si contendono gli
   allenatori in estate e quelli anziani si ritirano.
3. **Formazione** (sola lettura): la scelta dell'allenatore tra uno dei 26 moduli
   (difesa a 4: 4-4-2, 4-3-3, 4-2-3-1, 4-1-4-1, 4-5-1, 4-3-1-2, 4-3-2-1, 4-4-1-1, 4-2-2-2, 4-1-2-1-2, 4-2-4; difesa a 3: 3-5-2, 3-4-3,
   3-4-1-2, 3-4-2-1, 3-1-4-2, 3-2-4-1, 3-3-3-1, 3-3-1-3, 3-2-5, 3-3-4; difesa a 5: 5-3-2,
   5-4-1, 5-2-3, 5-1-3-1, 5-3-1-1). Ogni modulo ha uno stile ricavato dalla sua forma (più
   attaccanti e trequartisti spingono l'attacco ma scoprono la difesa, e viceversa; più
   centrocampisti danno più possesso); nessun modulo è superiore agli altri a parità di
   rosa. Il numero sotto il nome è il rendimento in quella posizione (in rosso se fuori ruolo, con accanto la sua
   posizione naturale).
4. **Gioca giornata**, **Guarda** (mostra la tua partita minuto per minuto), **Fino al
   mercato** (avanza fino all'apertura della successiva finestra di mercato, visibile
   quando la finestra è chiusa) o **Fine stagione**.
   **Coppe nazionali**: ogni paese ha la sua coppa (Coppa Italia, Coppa d'Inghilterra,
   Coppa di Francia, di Germania, Coppa del Re...) a eliminazione diretta in gara secca
   con rigori, con le big che entrano nei turni successivi, semifinali di andata e
   ritorno dove previsto (Italia, Spagna, Portogallo, Grecia, Croazia), il campo della
   squadra di categoria inferiore dove si usa (Inghilterra, Germania, Spagna, Francia,
   Paesi Bassi, Turchia) e finale in campo neutro. Premi e incassi vanno al bilancio; la
   vincitrice si qualifica alla Coppa Europa.
   **Riepilogo stagione**: a fine anno una pagina riassume campioni, seconde e
   capocannonieri di tutti i campionati, vincitori delle coppe nazionali, europee e dei
   tornei per nazionali, e la stagione del tuo club (piazzamento, bilancio, coppe,
   protagonisti, mercato). Ogni trofeo vinto dal tuo club (campionato, coppa nazionale,
   coppa europea) è festeggiato con un'animazione.
   Ogni giocatore ha 18 attributi in sei gruppi: fisico (velocità, resistenza, forza),
   attacco (finalizzazione, tiro da fuori, colpo di testa), tecnica (passaggio, visione di
   gioco, cross, dribbling, controllo di palla), difesa (contrasto, marcatura, posizione),
   mentalità (freddezza) e portiere (tuffo, presa, riflessi). L'OVR pesa gli attributi in
   base alla posizione (vedi **Posizioni** più sotto); in partita la finalizzazione e la freddezza decidono i tiri e i rigori,
   passaggio, visione e cross gli assist, la resistenza la stanchezza.
5. **Vivaio**: ogni club ha una Primavera (visibile anche per le altre squadre). I giovani si
   allenano ogni 4 giornate con l'indirizzo che scegli (tecnica, tiro, difesa, fisico,
   portiere): se l'indirizzo combacia con il ruolo l'OVR sale di più. Puoi promuoverli in
   prima squadra o riportare nel vivaio i giocatori sotto i 20 anni. Il livello del centro
   giovanile (potenziabile) migliora crescita, qualità dei nuovi talenti e precisione degli
   osservatori (il potenziale è mostrato come intervallo stimato).
6. **Finanze e stadio**: biglietti (prezzo regolabile) e **abbonamenti** (prezzo fissato in
   estate, incassati a inizio stagione), diritti TV, **sponsor** di maglia da scegliere tra tre
   offerte (fisso più alto, fisso + bonus piazzamento, contratto pluriennale), merchandising;
   uscite per stipendi, stadio, vivaio, **centro sportivo** (recupero più rapido, meno
   infortuni) e interessi. Puoi ampliare lo stadio, potenziare negozi, vivaio e centro
   sportivo, chiedere un **prestito bancario** (rimborso in 3 stagioni con interessi) o
   estinguerlo. Chi retrocede riceve un **paracadute** sui diritti TV. Tutte le cifre
   (ricavi, costi, stipendi, valori di mercato, prezzi) dipendono dall'economia del
   campionato: la Premier vale più della Serie A, la Serie C una frazione.
7. **Mercato**: finestra estiva (pausa estiva + prime 2 giornate) e invernale (giornate
   a metà stagione); gli svincolati si possono ingaggiare sempre. Puoi comprare da qualsiasi
   campionato (filtro per paese/campionato). Le rose dei club CPU hanno 24-28 giocatori,
   come nella realtà: quando un club cede o presta un giocatore lo sostituisce subito
   (prima dal vivaio, poi tra gli svincolati), quindi può sempre far fronte a una
   cessione; rifiuta solo nel raro caso in cui la rosa scenda a 20 giocatori. Il tuo club
   ha sempre almeno il 10% di margine sul monte ingaggi a inizio stagione. Fai offerte (prezzo, stipendio e durata):
   club e giocatori hanno un **margine di trattativa** nascosto. Sotto il loro minimo fanno
   una controproposta che scende a ogni rilancio; offerte troppo basse consumano la loro
   pazienza e la trattativa si chiude per qualche giorno. Lo stesso vale per le CPU che
   comprano i tuoi giocatori (puoi chiedere di più) e per i rinnovi.
   Le CPU fanno offerte per i tuoi giocatori (accetta, rifiuta o chiedi di più), ti
   propongono i loro esuberi e trattano tra loro. Puoi mettere giocatori in lista
   trasferimenti, venderli subito, prestarli o prenderne in prestito, e seguire giocatori
   negli "osservati". Nella pausa estiva **Giorno di mercato** fa avanzare le trattative.
8. La partita viene salvata in IndexedDB dopo ogni giornata; riaprendo il browser si riparte
   dall'ultima partita aperta. "Menu principale" mostra tutti i salvataggi.

9. A fine campionato **Concludi la stagione** assegna i premi (campione, capocannoniere,
   miglior giocatore per voto medio), gioca **playoff, playout e spareggi** e applica
   **promozioni e retrocessioni** secondo le regole reali di ciascun paese (es. Serie B:
   2 promosse dirette + playoff 3°-8°, playout 16°-17°; Bundesliga: spareggio 16° contro
   3° della seconda; Championship: playoff 3°-6° con finale secca; Serie C: tre vincitrici
   dei gironi + playoff, rigironamento per zona). L'ultima serie simulata di ogni paese non
   retrocede. Salva la stagione nell'**Albo d'oro** (per campionato) e apre la pausa
   estiva: i giocatori crescono o calano, i più anziani si ritirano, arrivano i giovani del
   vivaio, le squadre CPU rinnovano, vendono e comprano. Le **Notizie** riassumono tutto.
10. Nella pausa estiva rinnovi i contratti scaduti (**Contratti**: ogni giocatore tratta
   per conto suo, con un minimo nascosto sotto la richiesta; a ogni offerta bassa abbassa
   un po' la richiesta senza mai rivelare il minimo, e il "clima della trattativa" mostra
   quanta pazienza gli resta; dopo troppe offerte basse rompe. Lo stesso vale per gli
   svincolati e per lo stipendio nei trasferimenti) e usi il **Mercato**
   (vedi sopra). Chi non rinnovi lascia la squadra quando premi **Inizia la stagione**.
11. **Salvataggi**: ogni nuova partita è uno slot; "Salva copia" crea un altro slot dalla
   partita corrente; "Esporta" scarica un file JSON, che si reimporta dal menu principale
   (sempre come nuovo slot). I salvataggi della versione 0.3 vengono convertiti ai nuovi
   attributi; quelli della 0.2 e precedenti non sono compatibili con il mondo a 17
   campionati e vengono rifiutati con un messaggio.
12. **Più schede**: puoi giocare la stessa partita in più schede o finestre (anche aperte
   con clic destro → nuova scheda). Ogni azione è una transazione: sotto un blocco condiviso
   tra le schede (Web Locks) la scheda ricarica la versione più recente, applica l'azione,
   la salva con un nuovo numero di revisione e avvisa le altre (BroadcastChannel), che si
   aggiornano subito. Nessuna azione viene persa o sovrascritta, anche mentre un'altra
   scheda sta simulando la stagione.

13. **Coppe europee** (Coppa dei Campioni, Coppa Europa, Coppa Conference, sul modello
   delle tre coppe UEFA): 36 squadre per coppa, qualificate in base al piazzamento della
   stagione precedente e al peso del campionato (Italia, Inghilterra, Spagna e Germania 5
   posti in Coppa dei Campioni...). Fase campionato con 8 avversari diversi da due fasce,
   poi spareggi (9ª–24ª), ottavi, quarti e semifinali andata e ritorno con rigori, finale
   secca in campo neutro. Si gioca il martedì/mercoledì tra una giornata e l'altra: il
   pulsante diventa **Gioca coppa**. Premi di partecipazione, per vittoria/pareggio, per
   turno e quota ranking; le partite in casa portano incassi extra.
14. **Ricavi**: i diritti TV del campionato si dividono come nei campionati reali (quota
   uguale, quota per il piazzamento, quota per bacino d'utenza). Sponsor e budget della
   dirigenza tengono conto della coppa europea conquistata. A fine stagione il bilancio
   entra nello **storico**; con stipendi oltre il 90% dei ricavi arriva una multa di fair
   play finanziario. Puoi decidere quanta parte dei ricavi destinare agli stipendi.
15. **Vivaio**: osservatori orientati per paese e ruolo (all'estero costa di più ma trovano
   più potenziale), prestito dei giovani a club di categoria inferiore per farli giocare.
16. **Allenamento**: intensità (recupero contro crescita e rischio infortuni), indirizzo
   (attacco, difesa, possesso, fisico, tattica) e intesa con i moduli, che cresce
   allenandoli e usandoli in partita.
17. **Nazionali** (gestite dal computer): ranking, qualificazioni nelle soste, Mondiali,
   Europeo, Copa América e Coppa d'Africa. I convocati tornano stanchi e possono
   infortunarsi; durante la Coppa d'Africa i giocatori africani mancano per alcune giornate.
18. **Storico trasferimenti** su ogni pagina giocatore, con presenze per competizione e
   presenze/gol in nazionale.
19. **Posizioni**: ogni giocatore ha una posizione naturale tra dieci — portiere (POR),
   terzino sinistro (TS), difensore centrale (DC), terzino destro (TD), centrocampista
   difensivo (CDC), centrocampista centrale (CC), centrocampista offensivo (COC), ala
   sinistra (AS), ala destra (AD), centravanti (ATT) — e fino a due posizioni alternative
   in cui rende quasi allo stesso modo.
   - **Attributi**: ogni posizione pesa gli attributi in modo diverso (il terzino vive di
     velocità, cross e contrasto, il difensore centrale di marcatura e colpo di testa, il
     centravanti di finalizzazione...). I giocatori nascono con attributi adatti alla loro
     posizione, e crescita e allenamento seguono gli stessi pesi.
   - **Moduli**: ogni slot di ognuno dei 26 moduli chiede una posizione (gli esterni di
     centrocampo sono ali, i quinti sono terzini, il mediano è un CDC, trequartista e
     seconda punta sono COC). Il rendimento di un giocatore in uno slot è l'OVR dei suoi
     attributi in quella posizione per la compatibilità: 1 nella posizione naturale, 0,97
     in un'alternativa, meno fuori ruolo (un terzino a destra invece che a sinistra 0,92,
     un difensore centrale da centravanti 0,78).
   - **Partita**: attacco, centrocampo e difesa usano questi valori; chi tira e chi serve
     l'assist dipende dalla posizione (centravanti e ali tirano di più, trequartisti e
     centrocampisti servono più assist).
   - **Mercato**: le CPU completano la rosa cercando le posizioni scoperte; le proposte che
     ricevi puntano allo slot più debole del tuo modulo; rosa e ricerca giocatori si
     filtrano per reparto o per posizione (chi ci può giocare).
   - **Pagina giocatore**: mostra il rendimento in ogni posizione.

Lo stato della partita vive nello store Zustand: il motore lo modifica sul posto e lo store
incrementa un contatore di revisione per far ridisegnare i componenti (più economico che
clonare alcuni MB a ogni giornata).

## Bilanciamento

Tutti i parametri stanno in `src/engine/config.ts`:

- `GENERATION`: forza delle squadre (`teamStrengthMin/Max`), composizione delle rose,
  distribuzione delle età, potenziale dei giovani (`potentialPerYear`).
- `POSITION_WEIGHTS`: come si calcola l'OVR in ciascuna posizione; `ROLE_PROFILES` +
  `POSITION_TWEAKS`: che forma hanno gli attributi dei giocatori generati per ruolo e
  posizione; `POSITION_SHARE`: quante ali, terzini... ha una rosa.
- `ECONOMY`: valore di mercato, stipendi, budget.
- `POSITION_FIT`, `ALT_POSITION_FIT`: penalità per giocatore fuori posizione;
  `LINEUP.fitnessImpact`: quanto pesa la condizione.
- `UNIT_WEIGHTS`, `FORMATION_STYLE`: come i ruoli compongono attacco/centrocampo/difesa e
  l'effetto (piccolo) del modulo.
- `MATCH`: tutti i parametri della partita.

- `FATIGUE`: stanchezza per partita, recupero tra le giornate, portieri.
- `PROGRESSION`: quota del margine di crescita colmata ogni anno, declino per età, casualità.
- `RETIREMENT`, `YOUTH`: probabilità di ritiro per età, quantità e livello dei giovani.
- `CONTRACTS`, `TRANSFERS`: richieste di rinnovo, limiti di rosa.
- `MARKET`: finestre, valutazioni dei giocatori (importanza in rosa, lista trasferimenti,
  contratto in scadenza), soglia delle controfferte, attività delle CPU, prestiti.
- `FINANCE`: tifosi, stadio, prezzi, TV, merchandising, costi, investimenti, premi,
  reputazione, tetto ingaggi. La "dimensione" di un club è (reputazione/100)³ così i ricavi
  seguono i monti ingaggi, molto diversi tra grandi e piccole.
- `YOUTH`, `TRAINING`: talenti per stagione, età di uscita dal vivaio, effetto del livello
  del centro giovanile e degli indirizzi di allenamento, errore degli osservatori.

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

### Come avanza la stagione

`playRound(state)` gioca la giornata successiva:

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

## Stato

- [x] Tappa 1: tipi, RNG, generatore di giocatori e squadre, test
- [x] Tappa 2: formazione automatica, simulatore di partita + test statistico
- [x] Tappa 3: calendario, classifica, avanzamento stagione
- [x] Tappa 4: interfaccia (nuova partita, classifica, calendario, rosa, formazione, partita,
      statistiche, squadre, giocatori, tema chiaro/scuro, salvataggio automatico)
- [x] Tappa 5: fine stagione, progressione, ritiri, vivaio, contratti, mercato, storico,
      slot di salvataggio, esportazione/importazione JSON
- [x] Versione 0.2: club ispirati alle città italiane, nazioni reali, economia con stadio e
      merchandising, vivaio visibile e allenabile, mercato con finestre, trattative,
      prestiti e CPU attive, restyling grafico con volti e stemmi generati
- [x] Versione 0.3: 17 campionati in 10 paesi con promozioni, retrocessioni, playoff e
      playout reali; calendario comune (simulazione completa per il tuo campionato,
      rapida per gli altri); economia per campionato; mercato tra paesi; margini di
      trattativa per club e giocatori; abbonamenti, sponsor, prestiti bancari, centro
      sportivo e paracadute
- [x] Versione 0.4: 26 moduli, 18 attributi per giocatore (con conversione dei
      salvataggi), trattative individuali con concessioni graduali per rinnovi,
      stipendi e svincolati, sincronizzazione tra più schede
- [x] Versione 0.4.1: rose CPU più profonde con sostituzione immediata dei ceduti
      (le cessioni non si bloccano più per la rosa corta)
- [x] Versione 0.5: coppe europee, diritti TV e premi UEFA, fair play finanziario e storico
      dei bilanci, osservatori e prestiti del vivaio, allenamento della prima squadra,
      nazionali e tornei internazionali, storico trasferimenti (salvataggi 0.3/0.4 convertiti)
- [x] Versione 0.6: dieci posizioni dei giocatori legate agli attributi e agli slot di ogni
      modulo, compatibilità fuori ruolo, tiri e assist per posizione, mercato per posizione
      (salvataggi precedenti convertiti: ogni rosa viene distribuita sulle posizioni in base
      agli attributi)
- [x] Versione 0.7: allenatori con attributi, moduli e stili (adattati alla rosa) e
      mercato degli allenatori; l'utente diventa direttore sportivo; coppe nazionali per
      ogni paese; riepilogo di fine stagione; animazioni per i trofei; avanzamento fino
      alla finestra di mercato (salvataggi precedenti convertiti: un allenatore per ogni club)

Semplificazioni note: le coppe europee usano i 10 paesi del gioco, quindi vi partecipa
gran parte delle squadre di prima divisione; Mondiali ed Europeo hanno 16 squadre;
i playoff greci sono ridotti alla stagione regolare; la Serie C
non ha la fase nazionale completa dei playoff (un tabellone unico a eliminazione).
