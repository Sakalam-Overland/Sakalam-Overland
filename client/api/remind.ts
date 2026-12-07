// Runs once a day (see vercel.json). Two days before an event, everyone holding a spot gets a reminder.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { allEvents, db, esc, json, mailReady, prettyDate, sendMail, siteOrigin, sql, today } from './_lib.js';

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    const secret = process.env.CRON_SECRET;
    if (!secret || req.headers.authorization !== `Bearer ${secret}`) return json(res, 401, { error: 'Unauthorized' });
    if (!mailReady()) return json(res, 200, { sent: 0, note: 'email is not set up' });
    await db();
    const now = today();
    const soon = new Date(`${now}T12:00:00Z`);
    soon.setUTCDate(soon.getUTCDate() + 2);
    const until = soon.toISOString().slice(0, 10);
    let sent = 0;
    for (const event of allEvents().filter((e) => e.start >= now && e.start <= until)) {
      const rows = (await sql`SELECT id, name, email, token FROM rsvps WHERE event_slug = ${event.slug} AND status = 'going' AND reminded_at IS NULL LIMIT 80`) as { id: number; name: string; email: string; token: string }[];
      for (const r of rows) {
        const ok = await sendMail(r.email, `Reminder: ${event.title} is ${event.start === now ? 'today' : `on ${prettyDate(event.start)}`}`, [
          `Hi ${esc(r.name)},`,
          `<b>${esc(event.title)}</b> is coming up on ${prettyDate(event.start)}. Meet at ${esc(event.meetTime)}, ${esc(event.location)}.`,
          `<a href="${siteOrigin(req)}/events/${event.slug}">What to bring and where to meet</a>`,
          `Plans changed? <a href="${siteOrigin(req)}/api/events?cancel=${r.token}">Cancel your spot</a> so someone on the waitlist can come.`,
        ]);
        if (ok) {
          await sql`UPDATE rsvps SET reminded_at = now() WHERE id = ${r.id}`;
          sent++;
        }
      }
    }
    json(res, 200, { sent });
  } catch (err) {
    console.error(err);
    json(res, 500, { error: 'Something went wrong.' });
  }
}
