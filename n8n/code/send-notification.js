// n8n Code node — "Send notification (mock)" (Run once for all items).
// Builds the message for the one person concerned and "sends" it by logging it.
// Swap this node for an Email / Slack / Discord node in production; nothing else changes.
const { event } = $input.first().json;
const { loan, recipient } = event;
const dates = `${loan.startDate} → ${loan.endDate}`;

const MESSAGES = {
  requested: `Hi ${recipient.firstName}, a neighbor would like to borrow your "${loan.toolName}" (${dates}). Open LendLoop to approve or decline.`,
  approved: `Good news ${recipient.firstName}! Your request for "${loan.toolName}" (${dates}) was approved.`,
  declined: `Hi ${recipient.firstName}, your request for "${loan.toolName}" (${dates}) was declined.`,
  cancelled: `Hi ${recipient.firstName}, the request for your "${loan.toolName}" (${dates}) was cancelled by the borrower.`,
  returned: `Thanks ${recipient.firstName}! "${loan.toolName}" has been marked as returned.`,
};

const text = MESSAGES[loan.status];
if (!text) throw new Error(`Unknown loan status: ${loan.status}`); // -> error workflow + 500 so Convex retries

// Mock delivery. Only the recipient's first name and the message are logged, never the e-mail.
console.log(`[LendLoop notification] to=${recipient.role}:${recipient.firstName} event=${event.id} :: ${text}`);

// Remember the event only after a successful send, so a failed send is retried by Convex.
const store = $getWorkflowStaticData("global");
store.processedEvents = store.processedEvents || {};
store.processedEvents[event.id] = Date.now();
// Keep the de-duplication window bounded (last 7 days).
for (const [id, at] of Object.entries(store.processedEvents)) if (Date.now() - at > 7 * 86400000) delete store.processedEvents[id];

return [{ json: { eventId: event.id, channel: "mock-log", to: recipient.email ? "redacted" : null, text } }];
