/**
 * Everything that Open-Source Bots says, in Italian. language.js explains how this works.
 *
 * On the left is the English text exactly as it stands in the code, and on the right its translation. Words in curly brackets, such as {name},
 * are gaps for names and numbers and must stay as they are. tests/language.test.mjs says which texts are missing.
 *
 * The style: "tu", short sentences, and no form that depends on whether the reader is a man or a woman. "Bot Shelf" and "Authorize" stay as they
 * are, because the one is a name and the other is written on Cloudflare's button. Telegram's own "Start" button is called "Avvia" in Italian.
 */

export const TEXTS = {
  // --- Everywhere on the page ------------------------------------------------------------------------------------------
  Working: 'Sto lavorando',
  '‹ Back': '‹ Indietro',
  'Bot Shelf': 'Bot Shelf',
  BotFather: 'BotFather',
  'Try again': 'Riprova',
  Cancel: 'Annulla',
  'What we store': 'Che cosa conserviamo',
  'Privacy policy': 'Informativa sulla privacy',
  'Read the whole privacy policy': 'Leggi tutta l\'informativa sulla privacy',
  'See its source code': 'Guarda il suo codice sorgente',
  'Are you sure?': 'Vuoi continuare?',
  'Looking for your bots…': 'Cerco i tuoi bot…',
  'Open-Source Bots could not be reached. Check your internet connection and try again.': 'Non riesco a raggiungere Open-Source Bots. Controlla la connessione a internet e riprova.',

  // --- The bots that one can get ----------------------------------------------------------------------------------------
  'Your own bots, on your own shelf': 'I tuoi bot, sul tuo scaffale',
  'Pick a bot, and get your own private copy of it. You don\'t need to know anything about computers.': 'Scegli un bot e ricevine una copia privata, tutta tua. Non serve saper usare bene il computer.',
  'Been here before? Get your Bot Shelf back': 'Hai già un Bot Shelf? Ritrovalo qui',
  'Available bots': 'Bot disponibili',
  'Tap one to see what it does.': 'Toccane uno per vedere che cosa fa.',
  'Show only': 'Mostra solo',
  All: 'Tutti',
  Files: 'File',
  Tools: 'Strumenti',
  Lists: 'Liste',
  Finance: 'Soldi',
  Groups: 'Gruppi',
  Fun: 'Divertimento',
  Beta: 'Beta',
  'Only in English': 'Solo in inglese',
  'Stores nothing you send': 'Non conserva ciò che mandi',
  'You have this one': 'Questo ce l\'hai',

  // --- The explanation of a bot -------------------------------------------------------------------------------------------
  'An example': 'Un esempio',
  'You:': 'Tu:',
  'The bot:': 'Il bot:',
  'A QR code': 'Un codice QR',
  'A picture': 'Un\'immagine',
  'Forwarded from {name}': 'Inoltrato da {name}',
  'Only you see this': 'Lo vedi solo tu',
  'You press “{button}”': 'Premi “{button}”',
  'You write “{text}”, and this appears for everybody': 'Scrivi “{text}” e tutti vedono questo',
  'Before you decide': 'Prima di decidere',
  'What it stores': 'Che cosa conserva',
  'Nothing that you send it.': 'Niente di ciò che gli mandi.',
  'Like every bot here, it also keeps your Telegram number and the numbers of your latest messages. All of it stays in an account that belongs to you, not with us.':
    'Come tutti i bot qui, conserva anche il tuo numero di Telegram e i numeri dei tuoi ultimi messaggi. Tutto resta in un account che appartiene a te, non da noi.',
  'It also keeps the numbers of these groups, and of the people who use it there.': 'Conserva anche i numeri di questi gruppi e delle persone che lo usano lì.',
  'Who can read it': 'Chi può leggerlo',
  'In a group, everybody there can ask the bot. All of it is stored in your account, so you could also read what the others have entered. Tell them before they begin. If you remove the bot here, everything it has stored is gone, for the whole group.':
    'In un gruppo, tutti possono chiedere al bot. Tutto è conservato nel tuo account, quindi potresti leggere anche ciò che hanno inserito gli altri. Diglielo prima di cominciare. Se rimuovi il bot qui, tutto ciò che ha conservato sparisce, per tutto il gruppo.',
  'Websites it contacts': 'Siti web che contatta',
  'None. It talks only to Telegram.': 'Nessuno. Parla solo con Telegram.',
  'Who can use it': 'Chi può usarlo',
  'Only you. It refuses everybody else.': 'Solo tu. Rifiuta tutti gli altri.',
  'You, and everybody in the groups to which you add it. It leaves a group if somebody else adds it.': 'Tu, e tutti nei gruppi in cui lo aggiungi. Se lo aggiunge qualcun altro, esce dal gruppo.',
  'Questions at the start': 'Domande all\'inizio',
  'None.': 'Nessuna.',
  Version: 'Versione',

  // --- Where the bots live -----------------------------------------------------------------------------------------------------
  'Where should your bot live?': 'Dove deve vivere il tuo bot?',
  'Get your Bot Shelf back': 'Ritrova il tuo Bot Shelf',
  '{name} needs a home on the internet, so that it can answer you day and night. For now, there is one place:': '{name} ha bisogno di una casa su internet, per poterti rispondere giorno e notte. Per ora c\'è un solo posto:',
  'Connect the same Cloudflare account as before. Your bots are still there.': 'Collega lo stesso account Cloudflare di prima. I tuoi bot sono ancora lì.',
  'Your own Cloudflare account': 'Il tuo account Cloudflare',
  'Cloudflare is a company that runs programs on the internet. The account is free, and it belongs to you. So do your bots and their data.': 'Cloudflare è un\'azienda che fa funzionare programmi su internet. L\'account è gratuito e appartiene a te, come i tuoi bot e i loro dati.',
  'You connect it once. That takes about 15 minutes if you have no account yet. Afterwards, a new bot takes about two.': 'Lo colleghi una volta sola. Se non hai ancora un account, ci vogliono circa 15 minuti. Dopo, per un nuovo bot ne bastano circa due.',
  'Connect my Cloudflare account': 'Collega il mio account Cloudflare',
  'Continue with "Authorize"': 'Continua con "Authorize"',
  'Test version: "Authorize" will be the easy way for everybody. For now, Cloudflare allows it only to the makers of this bot.': 'Versione di prova: "Authorize" sarà il modo facile per tutti. Per ora Cloudflare lo permette solo a chi ha creato questo bot.',
  'This Telegram can\'t keep your access safely, so it forgets it when you close this page. Better use your phone.': 'Questo Telegram non può custodire il tuo accesso in modo sicuro, quindi lo dimentica quando chiudi questa pagina. Meglio usare il telefono.',

  // --- Connecting Cloudflare ------------------------------------------------------------------------------------------------------
  'Connect Cloudflare': 'Collega Cloudflare',
  'You create a key at Cloudflare and paste it here. Cloudflare calls it a "token".': 'Crei una chiave su Cloudflare e la incolli qui. Cloudflare la chiama "token".',
  '1. Your free account': '1. Il tuo account gratuito',
  'Sign up, then open the link in the e-mail that Cloudflare sends you. Skip everything else that it offers. You never need a bank card.': 'Registrati, poi apri il link nell\'e-mail che ti manda Cloudflare. Salta tutto il resto che ti propone. Non serve mai una carta di credito.',
  'Sign up at Cloudflare': 'Registrati su Cloudflare',
  'You already have an account? Go on with step 2.': 'Hai già un account? Vai al passo 2.',
  '2. Your key': '2. La tua chiave',
  'This opens a form that is already filled in. Change nothing. At its end, press "Review token", then "Create token", and copy the key.': 'Si apre un modulo già compilato. Non cambiare niente. In fondo premi "Review token", poi "Create token", e copia la chiave.',
  'Open the form': 'Apri il modulo',
  'You see another page? Come back and press this button again. Cloudflare shows the key only once.': 'Vedi un\'altra pagina? Torna qui e premi di nuovo questo pulsante. Cloudflare mostra la chiave una volta sola.',
  '3. Paste it here': '3. Incollala qui',
  'Key from Cloudflare': 'Chiave di Cloudflare',
  'cfat_…': 'cfat_…',
  Connect: 'Collega',
  'The key works like a password, so show it to nobody. It opens all programs and databases in this Cloudflare account. If you already use Cloudflare for something else, better make a new account.':
    'La chiave funziona come una password, quindi non mostrarla a nessuno. Apre tutti i programmi e i database di questo account Cloudflare. Se usi già Cloudflare per altro, meglio creare un nuovo account.',
  'Your phone keeps the key. It passes through our server while you use this page, and we don\'t keep it. It works until you delete it at Cloudflare.':
    'La chiave resta sul tuo telefono. Passa dal nostro server mentre usi questa pagina, e noi non la conserviamo. Funziona finché non la elimini su Cloudflare.',
  'See and delete my keys at Cloudflare': 'Vedi ed elimina le mie chiavi su Cloudflare',
  'Paste your key first.': 'Prima incolla la tua chiave.',
  'This is a bot\'s token from BotFather. Here you need the key from Cloudflare. It starts with "cfat_".': 'Questo è il token di un bot, di BotFather. Qui serve la chiave di Cloudflare. Comincia con "cfat_".',
  'Cloudflare doesn\'t accept this key. Did you copy all of it? If it still doesn\'t work, create a new one with step 2.': 'Cloudflare non accetta questa chiave. L\'hai copiata tutta? Se non funziona ancora, creane una nuova con il passo 2.',
  'Connected. Welcome back.': 'Collegato. I tuoi bot sono qui.',
  'Connected. Now add your first bot.': 'Collegato. Ora aggiungi il tuo primo bot.',
  'Waiting for Cloudflare': 'Aspetto Cloudflare',
  'Press "Authorize" on Cloudflare\'s page, then come back here. This page goes on by itself.': 'Premi "Authorize" nella pagina di Cloudflare, poi torna qui. Questa pagina va avanti da sola.',
  'Open Cloudflare again': 'Apri di nuovo Cloudflare',
  'Nothing happens? Close this page and press "Continue" in the chat.': 'Non succede niente? Chiudi questa pagina e premi "Continua" nella chat.',
  'You didn\'t allow it, so nothing has changed.': 'Non hai dato il permesso, quindi non è cambiato niente.',
  'That didn\'t work. Please try again.': 'Non ha funzionato. Riprova.',
  'Cloudflare no longer lets us in. Your bots keep running. Please connect your account again.': 'Cloudflare non ci lascia più entrare. I tuoi bot continuano a funzionare. Collega di nuovo il tuo account.',

  // --- The shelf ----------------------------------------------------------------------------------------------------------------------
  'Nothing here yet. Add your first bot.': 'Qui non c\'è ancora niente. Aggiungi il tuo primo bot.',
  'You have one bot. Tap it to see more.': 'Hai un bot. Toccalo per saperne di più.',
  'You have {n} bots. Tap one to see more.': 'Hai {n} bot. Toccane uno per saperne di più.',
  'Add a bot': 'Aggiungi un bot',
  'There is room for more': 'C\'è ancora posto',
  'Your Bot Shelf is empty': 'Il tuo Bot Shelf è vuoto',
  'You can have the same bot more than once. A free Cloudflare account has room for up to 10 bots.': 'Puoi avere lo stesso bot più di una volta. In un account Cloudflare gratuito c\'è posto per 10 bot al massimo.',
  'Looking…': 'Controllo…',
  Running: 'Funziona',
  'Needs a new token': 'Serve un nuovo token',
  'Please update': 'Da aggiornare',
  'Not answering': 'Non risponde',
  Unfinished: 'Incompleto',
  'Half installed': 'Installato a metà',
  'Half removed': 'Rimosso a metà',

  // --- Creating a bot --------------------------------------------------------------------------------------------------------------------
  'Create my bot': 'Crea il mio bot',
  'Your account is connected. Now create your bot.': 'Il tuo account è collegato. Ora crea il tuo bot.',
  'Choose a name in Telegram\'s window. This page goes on by itself.': 'Scegli un nome nella finestra di Telegram. Questa pagina va avanti da sola.',
  'Telegram creates it for you, and it belongs to you. Good to know: we, the makers of Open-Source Bots, could also control a bot that is created this way. We don\'t do that.':
    'Telegram lo crea per te, e il bot appartiene a te. Buono a sapersi: anche noi, che abbiamo creato Open-Source Bots, potremmo controllare un bot creato così. Non lo facciamo.',
  'Set up manually (only you control the bot)': 'Fai a mano (solo tu controlli il bot)',
  // These three belong together: "Create a bot in BotFather and paste …"
  'Create a bot in': 'Crea un bot in',
  'and paste its token here. We don\'t keep the token, and we can\'t fetch it later.': 'e incolla qui il suo token. Non conserviamo il token e non possiamo recuperarlo in seguito.',
  'Token from BotFather': 'Token di BotFather',
  '123456:ABC…': '123456:ABC…',
  'Use this token': 'Usa questo token',
  'Paste the token first.': 'Prima incolla il token.',
  'Your Telegram is too old for this. Update it, or use a token from BotFather below.': 'Il tuo Telegram è troppo vecchio per questo. Aggiornalo, oppure usa un token di BotFather qui sotto.',
  'Telegram thinks that its last window is still open. Please close this page, open it again and try once more.': 'Telegram crede che la sua ultima finestra sia ancora aperta. Chiudi questa pagina, riaprila e riprova.',
  'No bot was created. If you did create one, press "Continue" in the chat.': 'Non è stato creato nessun bot. Se invece ne hai creato uno, premi "Continua" nella chat.',
  'Did Telegram\'s "Create" button do nothing?': 'Il pulsante "Crea" di Telegram non ha fatto niente?',
  'Then Telegram has probably refused. It doesn\'t always say why. There are two usual reasons:': 'Allora probabilmente Telegram ha rifiutato. Non dice sempre perché. Di solito i motivi sono due:',
  'You have created several bots in a short time. Then only waiting helps. Telegram doesn\'t say how long.': 'Hai creato diversi bot in poco tempo. Allora puoi solo aspettare. Telegram non dice quanto.',
  'You have too many bots. Telegram allows 20 for each person, or 40 with Telegram Premium. Empty bots count too. Delete one that you no longer need, then try again.':
    'Hai troppi bot. Telegram ne permette 20 a persona, o 40 con Telegram Premium. Contano anche i bot vuoti. Eliminane uno che non ti serve più, poi riprova.',
  'Delete a bot in Telegram': 'Elimina un bot in Telegram',
  'Your new bot is ready to move in': 'Il tuo nuovo bot è pronto a traslocare',
  'What should it become? Tap the bot that you wanted.': 'Che cosa deve diventare? Tocca il bot che volevi.',

  // --- Installing ----------------------------------------------------------------------------------------------------------------------------
  'Your bot is moving in': 'Il tuo bot sta traslocando',
  'Your bot is being connected again': 'Il tuo bot viene ricollegato',
  'Look at your bot in Telegram': 'Guardo il tuo bot in Telegram',
  'Make a place for its data': 'Preparo un posto per i suoi dati',
  'Make a place for its program': 'Preparo un posto per il suo programma',
  'Upload the bot': 'Carico il bot',
  'Wait until it wakes up. This can take two minutes': 'Aspetto che si svegli. Possono volerci due minuti',
  'Connect it to Telegram': 'Lo collego a Telegram',
  'Please keep this page open.': 'Tieni aperta questa pagina.',
  'Your bot is ready. Open it and press "Start". You become its owner.': 'Il tuo bot è pronto. Aprilo e premi "Avvia". Da quel momento appartiene a te.',
  'Your bot is connected again. Your data is still there.': 'Il tuo bot è di nuovo collegato. I tuoi dati ci sono ancora.',

  // --- One bot ----------------------------------------------------------------------------------------------------------------------------------
  '{name}, version {version}': '{name}, versione {version}',
  'Version {version} is available': 'È disponibile la versione {version}',
  'We don\'t offer this bot here, so we can\'t check or update it': 'Qui non offriamo questo bot, quindi non possiamo controllarlo né aggiornarlo',
  'Its removal was interrupted. Press "Remove" to finish it.': 'La rimozione si è interrotta. Premi "Rimuovi" per completarla.',
  'Its installation was interrupted. Remove it, then add it again.': 'L\'installazione si è interrotta. Rimuovilo, poi aggiungilo di nuovo.',
  'Open my bot': 'Apri il mio bot',
  'Check code': 'Controlla il codice',
  'Is it exactly the published code?': 'È proprio il codice pubblicato?',
  Update: 'Aggiorna',
  'Install the newest version. Your data stays.': 'Installa la versione più recente. I tuoi dati restano.',
  Remove: 'Rimuovi',
  'Deletes the bot\'s program and all its data. Then you delete the empty bot in Telegram.': 'Elimina il programma del bot e tutti i suoi dati. Poi elimini il bot vuoto in Telegram.',
  'Version {version} is exactly the published code.': 'La versione {version} è esattamente il codice pubblicato.',
  'Version {version} is exactly the published code. But the bot needs its new token, see below.': 'La versione {version} è esattamente il codice pubblicato. Ma al bot serve il nuovo token, vedi sotto.',
  'Your bot comes from an older edition, so we can\'t compare it. Press "Update", then check again.': 'Il tuo bot viene da un\'edizione precedente, quindi non possiamo confrontarlo. Premi "Aggiorna", poi controlla di nuovo.',
  'Not the published code: {files}': 'Non è il codice pubblicato: {files}',
  missing: 'manca',
  changed: 'modificato',
  extra: 'in più',
  'Updating. This can take a minute. Please keep this page open.': 'Aggiornamento in corso. Può volerci un minuto. Tieni aperta questa pagina.',
  'Version {version} is installed. But the bot needs its new token, see below.': 'La versione {version} è installata. Ma al bot serve il nuovo token, vedi sotto.',
  'Version {version} is the newest one. It is installed again.': 'La versione {version} è la più recente. È stata installata di nuovo.',
  'Updated from {from} to {to}.': 'Aggiornato da {from} a {to}.',
  'Please press "Update" once. Until then, your Bot Shelf can\'t see whether this bot\'s token still works.': 'Premi "Aggiorna" una volta. Fino ad allora, il tuo Bot Shelf non può vedere se il token di questo bot funziona ancora.',

  // --- A bot whose token no longer works --------------------------------------------------------------------------------------------------------
  'This bot needs its new token': 'A questo bot serve il nuovo token',
  'Telegram no longer accepts the old one, so the bot can\'t answer. This happens after you revoke the token in BotFather.': 'Telegram non accetta più quello vecchio, quindi il bot non può rispondere. Succede dopo che hai revocato il token in BotFather.',
  'Open BotFather and choose': 'Apri BotFather e scegli',
  'Copy its token.': 'Copia il suo token.',
  'Paste it here. Your data and settings stay.': 'Incollalo qui. I tuoi dati e le tue impostazioni restano.',
  'Open BotFather': 'Apri BotFather',
  'New token from BotFather': 'Nuovo token di BotFather',
  'Connect it again': 'Ricollegalo',
  'Did you delete the bot in Telegram? Then press "Remove" below.': 'Hai eliminato il bot in Telegram? Allora premi "Rimuovi" qui sotto.',
  'Paste the new token first.': 'Prima incolla il nuovo token.',
  'This token belongs to another bot. In BotFather, choose @{username}.': 'Questo token è di un altro bot. In BotFather, scegli @{username}.',

  // --- Removing ------------------------------------------------------------------------------------------------------------------------------------
  // Telegram's window takes up to 64 letters for the question and 256 for what stands below it.
  'This deletes the bot\'s program and all its data. It can\'t be undone. The empty bot stays in Telegram. We show you afterwards how to delete it there.':
    'Elimini il programma del bot e tutti i suoi dati. Non si può annullare. Il bot vuoto resta in Telegram. Dopo ti mostriamo come eliminarlo lì.',
  'Removing. This can take a minute. Please keep this page open.': 'Rimozione in corso. Può volerci un minuto. Tieni aperta questa pagina.',
  'The bot\'s program and all its data are deleted.': 'Il programma del bot e tutti i suoi dati sono eliminati.',
  'One step is left': 'Manca un passo',
  'The empty bot is still in Telegram. Only you can delete it there, we can\'t do it for you.': 'Il bot vuoto è ancora in Telegram. Solo tu puoi eliminarlo lì, noi non possiamo farlo per te.',
  'Press the button below. It opens BotFather, Telegram\'s own bot for managing bots. If you see "Start", press it.': 'Premi il pulsante qui sotto. Si apre BotFather, il bot di Telegram per gestire i bot. Se vedi "Avvia", premilo.',
  Choose: 'Scegli',
  'the bot that you have just removed': 'il bot che hai appena rimosso',
  'Do what BotFather asks, to confirm.': 'Fai quello che chiede BotFather, per confermare.',
  'Delete it in Telegram': 'Eliminalo in Telegram',
  'You can also do this later. But Telegram allows only 20 bots for each person, or 40 with Telegram Premium, and empty ones count too.': 'Puoi farlo anche più tardi. Ma Telegram permette solo 20 bot a persona, o 40 con Telegram Premium, e contano anche quelli vuoti.',
  'We couldn\'t tell Telegram that this bot has moved out. That does no harm. If you have already deleted it in Telegram, you are done.': 'Non siamo riusciti a dire a Telegram che questo bot è andato via. Non è un problema. Se l\'hai già eliminato in Telegram, hai finito.',
  'Back to my Bot Shelf': 'Torna al mio Bot Shelf',

  // --- Forgetting the access ---------------------------------------------------------------------------------------------------------------------------
  'Forget my Cloudflare access': 'Dimentica il mio accesso a Cloudflare',
  Forget: 'Dimentica',
  'Your bots keep running. But without Cloudflare, you can\'t see your Bot Shelf, and you can\'t change your bots from here. To get everything back, just connect the same Cloudflare account again.':
    'I tuoi bot continuano a funzionare. Ma senza Cloudflare non vedi il tuo Bot Shelf e da qui non puoi modificare i bot. Per ritrovare tutto, basta ricollegare lo stesso account Cloudflare.',
  'Your phone has forgotten the key, and your bots keep running. The key itself still works. To end it, delete "OpenSourceBots" with the link at the end of this page.':
    'Il telefono ha dimenticato la chiave e i tuoi bot continuano a funzionare. La chiave però è ancora valida. Per disattivarla, elimina "OpenSourceBots" con il link in fondo a questa pagina.',
  'The access has ended, and your bots keep running. To see your Bot Shelf again, connect the same Cloudflare account.': 'L\'accesso è terminato e i tuoi bot continuano a funzionare. Per rivedere il tuo Bot Shelf, collega lo stesso account Cloudflare.',
  'Your bots keep running. This phone has forgotten the access, but Cloudflare didn\'t confirm. You can end it in your Cloudflare profile.': 'I tuoi bot continuano a funzionare. Questo telefono ha dimenticato l\'accesso, ma Cloudflare non ha confermato. Puoi terminarlo nel tuo profilo Cloudflare.',

  // --- The profile of a new bot in Telegram ---------------------------------------------------------------------------------------------------------------
  'Created with the help of @{maker}': 'Creato con l\'aiuto di @{maker}',
  'The code of this bot: {address}': 'Il codice di questo bot: {address}',
  'Code: {address}': 'Codice: {address}',

  // --- The chat with Open-Source Bots, and the pages in the browser ------------------------------------------------------------------------------------------
  'Pick a bot, and get your own private copy of it.': 'Scegli un bot e ricevine una copia privata, tutta tua.',
  'Open Bot Shelf': 'Apri il Bot Shelf',
  Continue: 'Continua',
  '@{username} is yours. It can\'t do anything yet.': '@{username} è tuo. Per ora non sa ancora fare niente.',
  'Cloudflare said yes.': 'Cloudflare ha detto di sì.',
  'What happens to your data: {address}': 'Che cosa succede ai tuoi dati: {address}',
  'This link has expired': 'Questo link è scaduto',
  'Please go back to Telegram and start again.': 'Torna in Telegram e ricomincia.',
  Done: 'Fatto',
  'Go back to Telegram. The page there goes on by itself.': 'Torna in Telegram. La pagina lì va avanti da sola.',
  'Nothing has changed': 'Non è cambiato niente',
  'You didn\'t allow it. You can go back to Telegram.': 'Non hai dato il permesso. Puoi tornare in Telegram.',
  'Back to Telegram': 'Torna in Telegram',

  // --- What the bots say about themselves, from their bot.json -----------------------------------------------------------------------------------------------------
  'Split Expenses': 'Dividi spese',
  'Splits shared expenses in a group chat, and says who owes whom.': 'Divide le spese comuni in una chat di gruppo e dice chi deve quanto a chi.',
  'For each group: its currency, and the name and Telegram number of the owner and of everybody who pressed "I\'m in".': 'Per ogni gruppo: la valuta, e il nome e il numero di Telegram di chi possiede il bot e di chi ha premuto "I\'m in" ("Ci sono").',
  'Every expense: the amount, the reason, who paid, who shares it, who entered it and when.': 'Ogni spesa: l\'importo, il motivo, chi ha pagato, chi la divide, chi l\'ha inserita e quando.',
  'Every payment that somebody recorded: who paid whom, how much, who recorded it and when.': 'Ogni pagamento registrato: chi ha pagato chi, quanto, chi l\'ha registrato e quando.',
  'What somebody is entering at the moment, for up to two days.': 'Ciò che qualcuno sta inserendo in questo momento, per due giorni al massimo.',
  'We are still testing this bot, so it may make mistakes. Try it with something small first, such as one evening with friends, and not with a whole holiday.':
    'Stiamo ancora provando questo bot, quindi può fare errori. Provalo prima con qualcosa di piccolo, come una serata tra amici, e non con un\'intera vacanza.',

  'QR Code': 'Codice QR',
  'Turns a link into a QR code that any phone can scan.': 'Trasforma un link in un codice QR che ogni telefono può leggere.',
  'wikipedia.org': 'wikipedia.org',
  'This code opens:\nhttps://wikipedia.org': 'Questo codice apre:\nhttps://wikipedia.org',

  'Message Info': 'Info messaggio',
  'Shows what Telegram tells a bot about you, or about the writer of a message that you forward.': 'Mostra che cosa dice Telegram a un bot su di te, o su chi ha scritto un messaggio che inoltri.',
  'See you at six!': 'Ci vediamo alle sei!',
  'This is what Telegram tells me about the writer of this message:\n\nNumber (ID): 9000000000002\nName: Bob Example\nUsername: @bob_example\nWritten: 28 December 2026 at 18:05':
    'Ecco che cosa mi dice Telegram di chi ha scritto questo messaggio:\n\nNumero (ID): 9000000000002\nNome: Bob Example\nNome utente: @bob_example\nScritto: 28 dicembre 2026 alle 18:05',

  'Pictures to PDF': 'Immagini in PDF',
  'Collects the pictures that you send and turns them into one PDF.': 'Raccoglie le immagini che mandi e le trasforma in un unico PDF.',
  'Which pictures you have sent and how large they are, until your PDF is made or for 7 days. The pictures themselves stay in your Telegram chat.': 'Quali immagini hai mandato e quanto sono grandi, finché il tuo PDF non è pronto o per 7 giorni. Le immagini stesse restano nella tua chat di Telegram.',
  'I have 3 of 20 pictures. Send me more, or press the button.': 'Ho 3 immagini su 20. Mandamene altre o premi il pulsante.',
  'Make the PDF': 'Crea il PDF',
  'Start again': 'Ricomincia',
  'Here is your PDF with 3 pages.': 'Ecco il tuo PDF con 3 pagine.',

  'Hello World': 'Hello World',
  'Greets you by name and counts your messages.': 'Ti saluta per nome e conta i tuoi messaggi.',
  'How many messages you have sent to the bot.': 'Quanti messaggi hai mandato al bot.',
  'Good morning!': 'Buongiorno!',
  'Hello, Ann! This is your first message.': 'Ciao, Ann! Questo è il tuo primo messaggio.',
  'How are you?': 'Come stai?',
  'Hello again, Ann! This is message number 2.': 'Ciao di nuovo, Ann! Questo è il messaggio numero 2.',

  // --- What we store, see stored.js -------------------------------------------------------------------------------------------------------------------------------------
  'On our side, for good: nothing': 'Da noi, per sempre: niente',
  'Open-Source Bots has no database. We keep no list of people or bots, and no log of what you do.': 'Open-Source Bots non ha un database. Non teniamo nessun elenco di persone o di bot, e nessun registro di ciò che fai.',
  'On our side, for up to three minutes': 'Da noi, per tre minuti al massimo',
  'When you press "Authorize": a one-time code from Cloudflare. Only your phone can use it.': 'Quando premi "Authorize": un codice di Cloudflare che vale una volta sola. Solo il tuo telefono può usarlo.',
  'When you create a bot here: a note with the bot\'s number.': 'Quando crei un bot qui: una nota con il numero del bot.',
  'Both are kept only in memory, under your Telegram number, so that this page can go on by itself.': 'Entrambi restano solo nella memoria temporanea, sotto il tuo numero di Telegram, così questa pagina può andare avanti da sola.',
  'Passes through us, and isn\'t kept': 'Passa da noi e non viene conservato',
  'Your access to Cloudflare, with everything that this page does there. Cloudflare doesn\'t let a page do this alone.': 'Il tuo accesso a Cloudflare, con tutto ciò che questa pagina fa lì. Cloudflare non permette a una pagina di farlo da sola.',
  'If you pasted a key from Cloudflare, that key. With "Authorize", what passes through ends after an hour. A pasted key works until you delete it at Cloudflare.':
    'Se hai incollato una chiave di Cloudflare, quella chiave. Con "Authorize", ciò che passa scade dopo un\'ora. Una chiave incollata funziona finché non la elimini su Cloudflare.',
  'Your bot\'s token, while the bot is being installed.': 'Il token del tuo bot, mentre il bot viene installato.',
  'Who you are on Telegram: your number, name, username, language and photo. Telegram sends this along. We use only the number, and the language to answer you in it.':
    'Chi sei su Telegram: numero, nome, nome utente, lingua e foto. Telegram ce li manda insieme al resto. Usiamo solo il numero, e la lingua per risponderti in quella.',
  'What you write to Open-Source Bots in the chat. Our server only looks whether it says "/privacy", and answers.': 'Ciò che scrivi a Open-Source Bots nella chat. Il nostro server guarda solo se c\'è scritto "/privacy", e risponde.',
  'With others': 'Presso altri',
  'Telegram keeps your chat with Open-Source Bots, as it keeps every chat.': 'Telegram conserva la tua chat con Open-Source Bots, come ogni altra chat.',
  'Our server runs at Cloudflare too. As every host does, Cloudflare sees visits, with your internet address and the time. It may also note a code computed from your Telegram number. It shows us how many requests there were. We have switched off the logs that would show us more.':
    'Anche il nostro server funziona presso Cloudflare. Come ogni fornitore di questo tipo, Cloudflare vede le visite, con il tuo indirizzo internet e l\'ora. Può anche annotare un codice calcolato dal tuo numero di Telegram. A noi mostra quante richieste ci sono state. Abbiamo disattivato i registri che ci mostrerebbero di più.',
  'On your phone': 'Sul tuo telefono',
  'Your key to Cloudflare, in Telegram\'s safe storage. "Forget my Cloudflare access" deletes it there. If your Telegram has no safe storage, the key is gone when you close the page.':
    'La tua chiave per Cloudflare, nello spazio sicuro di Telegram. "Dimentica il mio accesso a Cloudflare" la elimina da lì. Se il tuo Telegram non ha uno spazio sicuro, la chiave sparisce quando chiudi la pagina.',
  'After "Authorize", this also ends the access at Cloudflare. A key that you pasted has to be deleted at Cloudflare too.': 'Dopo "Authorize", questo termina anche l\'accesso presso Cloudflare. Una chiave che hai incollato va eliminata anche su Cloudflare.',
  'The bot that you picked, so that this page still knows it after you have connected Cloudflare. It is deleted right after that. If you stop halfway, it counts for an hour and is deleted when you next open this page.':
    'Il bot che hai scelto, così questa pagina lo sa ancora dopo che hai collegato Cloudflare. Viene eliminato subito dopo. Se ti fermi a metà, vale per un\'ora e viene eliminato la prossima volta che apri questa pagina.',
  'In your own Cloudflare account': 'Nel tuo account Cloudflare',
  'Your bots, their data and their tokens. Open-Source Bots gets in only while you use this page.': 'I tuoi bot, i loro dati e i loro token. Open-Source Bots entra solo mentre usi questa pagina.',
  'What we could do, and don\'t': 'Che cosa potremmo fare, e non facciamo',
  'Telegram lets us, the makers of Open-Source Bots, fetch the token of every bot that was created here with one tap, at any time. Whoever has the token controls the bot. If you don\'t want that, choose "Set up manually" when you add a bot.':
    'Telegram permette a noi, che abbiamo creato Open-Source Bots, di recuperare in qualsiasi momento il token di ogni bot creato qui con un tocco. Chi ha il token controlla il bot. Se non lo vuoi, scegli "Fai a mano" quando aggiungi un bot.',
  'If we run bots for you one day': 'Se un giorno faremo funzionare noi i bot per te',
  'This doesn\'t exist yet. We would then have to keep your Telegram number, your bot\'s token, its settings and all its data. You would see the exact list here, and would have to agree first.':
    'Questo non esiste ancora. Allora dovremmo conservare il tuo numero di Telegram, il token del tuo bot, le sue impostazioni e tutti i suoi dati. Vedresti qui l\'elenco esatto e dovresti prima dare il tuo consenso.',

  // --- The rest of the privacy policy, see privacy.js ----------------------------------------------------------------------------------------------------------------------------
  'Open-Source Bots, version of {day}': 'Open-Source Bots, versione del {day}',
  '30 December 2026': '30 dicembre 2026',
  'In short': 'In breve',
  'We have no database. Your bots and their data live in your own Cloudflare account.': 'Non abbiamo un database. I tuoi bot e i loro dati vivono nel tuo account Cloudflare.',
  'Your keys pass through our server while you use the bot, and we don\'t keep them.': 'Le tue chiavi passano dal nostro server mentre usi il bot, e noi non le conserviamo.',
  'No advertising, no tracking, and we sell nothing.': 'Niente pubblicità, niente tracciamento, e non vendiamo niente.',
  'Who we are': 'Chi siamo',
  'Open-Source Bots belongs to OpenTgBots, a free open-source project that one person runs in their free time. "We" means that person.': 'Open-Source Bots fa parte di OpenTgBots, un progetto open source gratuito che una sola persona porta avanti nel tempo libero. "Noi" significa quella persona.',
  'This is a test version. If you were invited to the test, ask the person who invited you about anything on this page.': 'Questa è una versione di prova. Se hai ricevuto un invito a provarla, chiedi a chi ti ha invitato qualsiasi cosa su questa pagina.',
  'Everybody else can write at https://github.com/opentgbots/app/issues. Everyone can read what you write there, so leave out private things, and never send a key or a token.':
    'Tutti gli altri possono scrivere su https://github.com/opentgbots/app/issues. Chiunque può leggere ciò che scrivi lì, quindi non scrivere cose private e non mandare mai una chiave o un token.',
  'What we receive, and from whom': 'Che cosa riceviamo, e da chi',
  'From Telegram, whenever you use our page or write to the bot: your Telegram number, your name, and, if you have them, your username, language, photo and whether you have Telegram Premium. Telegram decides what it sends. We use only two things: the number, to know that it is really you, and the language, to answer you in it.':
    'Da Telegram, ogni volta che usi la nostra pagina o scrivi al bot: il tuo numero di Telegram, il tuo nome e, se ci sono, il nome utente, la lingua, la foto e se hai Telegram Premium. È Telegram a decidere che cosa manda. Usiamo solo due cose: il numero, per sapere che sei davvero tu, e la lingua, per risponderti in quella.',
  'From Telegram, when you create a bot here: the new bot\'s number, name and token.': 'Da Telegram, quando crei un bot qui: il numero, il nome e il token del nuovo bot.',
  'From Cloudflare, after you press "Authorize": a one-time code.': 'Da Cloudflare, dopo che hai premuto "Authorize": un codice che vale una volta sola.',
  'From your browser, when you open this policy or come back from Cloudflare: the language that it prefers. We use it only to show the page in that language.':
    'Dal tuo browser, quando apri questa informativa o torni da Cloudflare: la lingua che preferisce. La usiamo solo per mostrare la pagina in quella lingua.',
  'From you: a key or a token, if you paste one.': 'Da te: una chiave o un token, se ne incolli uno.',
  'Why we use this data': 'Perché usiamo questi dati',
  'Only to do what you ask for: show your bots, and install, check, update or remove them. In the words of the European data protection law (GDPR), this is Article 6(1)(b).':
    'Solo per fare ciò che chiedi: mostrare i tuoi bot, e installarli, controllarli, aggiornarli o rimuoverli. Nelle parole del regolamento europeo sulla protezione dei dati (GDPR), è l\'articolo 6, paragrafo 1, lettera b).',
  'And to keep strangers away from your bots and our server. That is our legitimate interest, Article 6(1)(f).': 'E per tenere gli estranei lontani dai tuoi bot e dal nostro server. È il nostro legittimo interesse, articolo 6, paragrafo 1, lettera f).',
  'Who else is involved': 'Chi altro è coinvolto',
  'Cloudflare runs our server, in data centres all over the world, also outside the European Union. Its own rules: https://www.cloudflare.com/privacypolicy/':
    'Cloudflare fa funzionare il nostro server, in centri dati di tutto il mondo, anche fuori dall\'Unione europea. Le sue regole: https://www.cloudflare.com/privacypolicy/',
  'Telegram carries the chat and shows our page. Its own rules: https://telegram.org/privacy': 'Telegram trasporta la chat e mostra la nostra pagina. Le sue regole: https://telegram.org/privacy',
  'Nobody else gets data from us, unless a law forces us to hand it over. Because we keep nothing, there would be hardly anything to hand over.':
    'Nessun altro riceve dati da noi, a meno che una legge non ci obblighi a consegnarli. Poiché non conserviamo niente, non ci sarebbe quasi nulla da consegnare.',
  'Your own Cloudflare account is a matter between you and Cloudflare.': 'Il tuo account Cloudflare riguarda solo te e Cloudflare.',
  'What you can do': 'Che cosa puoi fare',
  '"Forget my Cloudflare access" ends our way into your account. If you pasted a key, delete it at Cloudflare as well. "Remove" deletes a bot\'s program with all its data. The empty bot stays in Telegram until you delete it in BotFather. You can also delete the chat with us in Telegram.':
    '"Dimentica il mio accesso a Cloudflare" chiude la nostra via verso il tuo account. Se hai incollato una chiave, eliminala anche su Cloudflare. "Rimuovi" elimina il programma di un bot con tutti i suoi dati. Il bot vuoto resta in Telegram finché non lo elimini in BotFather. Puoi anche eliminare la chat con noi in Telegram.',
  'You have the right to ask what we know about you, to get a copy, to have it corrected or deleted, and to object. We answer within 30 days. Usually the answer will be that we have nothing.':
    'Hai il diritto di chiedere che cosa sappiamo di te, di averne una copia, di farlo correggere o eliminare, e di opporti. Rispondiamo entro 30 giorni. Di solito la risposta sarà che non abbiamo niente.',
  'You can also complain to the data protection authority of your country.': 'Puoi anche presentare un reclamo all\'autorità per la protezione dei dati del tuo Paese.',
  'If this changes': 'Se qualcosa cambia',
  'The new text appears here with a new date. Every earlier version stays visible at https://github.com/opentgbots/app/commits/main/botshelf/page':
    'Il nuovo testo appare qui con una nuova data. Ogni versione precedente resta visibile su https://github.com/opentgbots/app/commits/main/botshelf/page',
  'If we ever want to keep more about you, we ask you first.': 'Se un giorno vorremo conservare di più su di te, prima te lo chiederemo.',
};

/**
 * Finished messages from the installer and from our server, which don't translate anything themselves. Here, a gap such as {name} also finds
 * out what stands in that place, see `told` in language.js.
 */
export const MESSAGES = {
  'Open-Source Bots could not be reached. Check your internet connection and try again.': 'Non riesco a raggiungere Open-Source Bots. Controlla la connessione a internet e riprova.',
  'Telegram could not be reached. Check your internet connection and try again.': 'Non riesco a raggiungere Telegram. Controlla la connessione a internet e riprova.',
  'Cloudflare could not be reached. Check your internet connection and try again.': 'Non riesco a raggiungere Cloudflare. Controlla la connessione a internet e riprova.',

  'This doesn\'t look like a bot token. Copy the whole token from BotFather.': 'Questo non sembra il token di un bot. Copia tutto il token da BotFather.',
  'Telegram doesn\'t accept this bot token. Copy it again from BotFather.': 'Telegram non accetta questo token. Copialo di nuovo da BotFather.',
  'Telegram refused {method}: {why}': 'Telegram ha rifiutato {method}: {why}',
  'Telegram didn\'t save the bot\'s address. Please install again.': 'Telegram non ha salvato l\'indirizzo del bot. Installalo di nuovo.',
  '@{username} already works for another program. Create a new bot in BotFather, so that the other one keeps working.': '@{username} lavora già per un altro programma. Crea un nuovo bot in BotFather, così l\'altro continua a funzionare.',
  '{name} is already installed with another Telegram bot, @{username}. Remove it first, or use that bot\'s token.': '{name} è già installato con un altro bot di Telegram, @{username}. Prima rimuovilo, oppure usa il token di quel bot.',

  'This doesn\'t look like a Cloudflare token. Copy it again.': 'Questa non sembra una chiave di Cloudflare. Copiala di nuovo.',
  'Cloudflare doesn\'t accept this token, or the token lacks a permission. Create a new one with the link.': 'Cloudflare non accetta questa chiave, oppure alla chiave manca un permesso. Creane una nuova con il link.',
  'This token should open exactly one Cloudflare account, but it opens {n}. Create a new one with the link.': 'Questa chiave dovrebbe aprire un solo account Cloudflare, ma ne apre {n}. Creane una nuova con il link.',
  'Cloudflare has a problem at the moment. Wait a few minutes, then try again.': 'Cloudflare ha un problema in questo momento. Aspetta qualche minuto, poi riprova.',
  'Cloudflare has a problem at the moment. It isn\'t your fault. Wait a few minutes, then try again. ({details})': 'Cloudflare ha un problema in questo momento. Non è colpa tua. Aspetta qualche minuto, poi riprova. ({details})',
  'Cloudflare refused {call} with status {status}: {details}': 'Cloudflare ha rifiutato {call} con lo stato {status}: {details}',
  'Cloudflare can\'t run this bot. {why}': 'Cloudflare non riesce a far funzionare questo bot. {why}',
  'Two versions of this program are running at once. OpenTgBots never does that, so somebody changed it by hand.': 'Due versioni di questo programma funzionano insieme. OpenTgBots non lo fa mai, quindi qualcuno l\'ha modificato a mano.',

  'Version {installed} is installed, which is newer than {offered}.': 'È installata la versione {installed}, che è più recente della {offered}.',
  'Please answer first: {questions}': 'Prima rispondi: {questions}',
  '"{name}" isn\'t installed in this Cloudflare account, or not completely.': '"{name}" non è installato in questo account Cloudflare, o non del tutto.',
  '"{name}" isn\'t installed in this Cloudflare account.': '"{name}" non è installato in questo account Cloudflare.',
  'The bot\'s address doesn\'t work yet. Wait a few minutes, then install again.': 'L\'indirizzo del bot non funziona ancora. Aspetta qualche minuto, poi installalo di nuovo.',
  'The new version doesn\'t answer yet. Look again in a few minutes.': 'La nuova versione non risponde ancora. Riguarda tra qualche minuto.',

  'Please close this page and open it again from the chat.': 'Chiudi questa pagina e riaprila dalla chat.',
  'This button has expired. Please create the bot again.': 'Questo pulsante è scaduto. Crea di nuovo il bot.',
  'Something went wrong. Please try again.': 'Qualcosa è andato storto. Riprova.',
  'There is nothing here.': 'Qui non c\'è niente.',
  'Open-Source Bots doesn\'t pass this call on.': 'Open-Source Bots non inoltra questa richiesta.',
};
