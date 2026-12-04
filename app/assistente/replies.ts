// Starting options and scripted answers. This is the seam where the model will plug in:
// replace replyTo() with a model call and keep the routes and storage unchanged.

export const topics = [
  {
    id: "nuova-polizza",
    title: "Richiedi una nuova polizza",
    description: "Proteggi un nuovo rischio della tua azienda.",
  },
  {
    id: "analisi-polizze",
    title: "Analisi delle polizze",
    description: "Carica le polizze attuali: controlliamo coperture, buchi e doppioni.",
  },
  {
    id: "scadenze",
    title: "Rinnovi e scadenze",
    description: "Tieni sotto controllo le date di rinnovo delle tue polizze.",
  },
  {
    id: "consulente",
    title: "Parla con un consulente",
    description: "Ti richiamiamo entro un giorno lavorativo.",
  },
] as const;

export type TopicId = (typeof topics)[number]["id"];

export const isTopic = (value: unknown): value is TopicId => topics.some((topic) => topic.id === value);

// Topics where the chat opens the upload panel right away.
export const uploadTopics: TopicId[] = ["analisi-polizze", "scadenze"];

export function replyTo(topic: TopicId, message?: string) {
  if (message) {
    return "Grazie, abbiamo ricevuto il tuo messaggio. Un consulente lo legge e ti risponde qui al più presto.";
  }
  switch (topic) {
    case "nuova-polizza":
      return "Bene. Scrivi qui sotto cosa vuoi assicurare, ad esempio un nuovo magazzino, un macchinario o la responsabilità verso i clienti. Un consulente prepara la richiesta per le compagnie.";
    case "analisi-polizze":
      return "Carica qui sotto le polizze che hai già: vanno bene PDF, foto o documenti Word. Le leggiamo e ti segnaliamo coperture mancanti, doppioni e scadenze.";
    case "scadenze":
      return "Carica le polizze in scadenza oppure scrivi qui sotto quali sono e quando scadono. Ti avvisiamo in tempo per confrontare le offerte.";
    case "consulente":
      return "Certo. Un consulente ti chiama ai recapiti che ci hai lasciato entro un giorno lavorativo. Se vuoi, scrivi qui sotto l’argomento.";
  }
}
