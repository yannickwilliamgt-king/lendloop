// n8n Code node — "Send notification (mock)" (Run once for all items).
// Builds the message, in the recipient's language, for the one person concerned and
// "sends" it by logging it. Swap this node for an Email / Slack / Discord node in production.
const { event } = $input.first().json;
const { loan, recipient } = event;
const name = recipient.firstName;
const tool = loan.toolName;
const dates = `${loan.startDate} → ${loan.endDate}`;

const MESSAGES = {
  en: {
    requested: `Hi ${name}, a neighbor would like to borrow your "${tool}" (${dates}). Open LendLoop to approve or decline.`,
    approved: `Good news ${name}! Your request for "${tool}" (${dates}) was approved.`,
    declined: `Hi ${name}, your request for "${tool}" (${dates}) was declined.`,
    cancelled: `Hi ${name}, the request for your "${tool}" (${dates}) was cancelled by the borrower.`,
    returned: `Thanks ${name}! "${tool}" has been marked as returned.`,
  },
  fr: {
    requested: `Bonjour ${name}, un voisin aimerait emprunter votre « ${tool} » (${dates}). Ouvrez LendLoop pour accepter ou refuser.`,
    approved: `Bonne nouvelle ${name} ! Votre demande pour « ${tool} » (${dates}) a été acceptée.`,
    declined: `Bonjour ${name}, votre demande pour « ${tool} » (${dates}) a été refusée.`,
    cancelled: `Bonjour ${name}, la demande pour votre « ${tool} » (${dates}) a été annulée par l'emprunteur.`,
    returned: `Merci ${name} ! « ${tool} » a été marqué comme rendu.`,
  },
  es: {
    requested: `Hola ${name}, un vecino quiere pedir prestado tu «${tool}» (${dates}). Abre LendLoop para aprobar o rechazar.`,
    approved: `¡Buenas noticias ${name}! Tu solicitud de «${tool}» (${dates}) fue aprobada.`,
    declined: `Hola ${name}, tu solicitud de «${tool}» (${dates}) fue rechazada.`,
    cancelled: `Hola ${name}, la solicitud de tu «${tool}» (${dates}) fue cancelada por quien la pidió.`,
    returned: `¡Gracias ${name}! «${tool}» se marcó como devuelto.`,
  },
};

const lang = MESSAGES[recipient.locale] ? recipient.locale : "en";
const text = MESSAGES[lang][loan.status];
if (!text) throw new Error(`Unknown loan status: ${loan.status}`); // -> error workflow + 500 so Convex retries

// Mock delivery. Only the recipient's first name and the message are logged, never the e-mail.
console.log(`[LendLoop notification] to=${recipient.role}:${name} lang=${lang} event=${event.id} :: ${text}`);

// Remember the event only after a successful send, so a failed send is retried by Convex.
const store = $getWorkflowStaticData("global");
store.processedEvents = store.processedEvents || {};
store.processedEvents[event.id] = Date.now();
// Keep the de-duplication window bounded (last 7 days).
for (const [id, at] of Object.entries(store.processedEvents)) if (Date.now() - at > 7 * 86400000) delete store.processedEvents[id];

return [{ json: { eventId: event.id, channel: "mock-log", lang, to: recipient.email ? "redacted" : null, text } }];
