// Events with live spot counts, RSVPs with a waitlist, and the private cancel link.
//   GET  /api/events[?upcoming=true]     the list
//   GET  /api/events/<slug>              one event
//   POST /api/events/<slug>/rsvp         save a spot (or join the waitlist when full)
//   GET  /api/events?cancel=<token>      "cancel my spot?" page, POST confirms it
import { randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { CLUB_EMAIL, allEvents, db, esc, goingCounts, isEmail, json, page, prettyDate, promoteNext, query, readJson, sendMail, siteOrigin, sql, str, today, type EventRow } from './_lib.js';

const withCounts = async (list: EventRow[]) => {
  const counts = await goingCounts();
  return list.map((e) => ({ ...e, rsvps: Math.min(e.capacity, e.rsvps + (counts.get(e.slug) ?? 0)) }));
};

async function rsvp(req: IncomingMessage, res: ServerResponse, event: EventRow) {
  const body = await readJson(req);
  if (!body) return json(res, 400, { error: 'Bad request' });
  const name = str(body.name, 80);
  const email = str(body.email, 120).toLowerCase();
  const vehicle = str(body.vehicle, 120);
  const passengers = Number(body.passengers ?? 0);
  const experience = str(body.experience, 20);
  const fields: Record<string, string> = {};
  if (name.length < 2) fields.name = 'Tell us your name.';
  if (!isEmail(email)) fields.email = 'We need a valid email for trip details.';
  if (!Number.isInteger(passengers) || passengers < 0 || passengers > 6) fields.passengers = '0–6 passengers.';
  if (!['first-timer', 'some', 'seasoned'].includes(experience)) fields.experience = 'Pick one.';
  if (Object.keys(fields).length) return json(res, 422, { error: 'Validation failed', fields });
  if (event.end < today()) return json(res, 409, { error: 'This event has already happened.' });

  await db();
  const token = randomBytes(18).toString('base64url');
  // One statement decides "going" or "waitlist", so two people can't both take the last spot.
  // Someone who cancelled earlier can sign up again and goes to the back of the line.
  const rows = (await sql`
    INSERT INTO rsvps (event_slug, name, email, vehicle, passengers, experience, token, status)
    VALUES (${event.slug}, ${name}, ${email}, ${vehicle || null}, ${passengers}, ${experience}, ${token},
      CASE WHEN (SELECT count(*) FROM rsvps WHERE event_slug = ${event.slug} AND status = 'going') + ${event.rsvps} >= ${event.capacity}
        THEN 'waitlist' ELSE 'going' END)
    ON CONFLICT (event_slug, email) DO UPDATE
      SET name = EXCLUDED.name, vehicle = EXCLUDED.vehicle, passengers = EXCLUDED.passengers, experience = EXCLUDED.experience,
          token = EXCLUDED.token, status = EXCLUDED.status, created_at = now(), cancelled_at = NULL, promoted_at = NULL, reminded_at = NULL
      WHERE rsvps.status = 'cancelled'
    RETURNING status`) as { status: string }[];
  if (!rows.length) return json(res, 409, { error: "You're already on the list for this one." });

  const waitlisted = rows[0].status === 'waitlist';
  const cancelUrl = `${siteOrigin(req)}/api/events?cancel=${token}`;
  const link = `${siteOrigin(req)}/events/${event.slug}`;
  await Promise.all([
    sendMail(
      email,
      waitlisted ? `You're on the waitlist: ${event.title}` : `You're in: ${event.title}`,
      waitlisted
        ? [
            `Hi ${esc(name)},`,
            `<b>${esc(event.title)}</b> is full right now, so you're on the waitlist. If someone drops out, the next person in line gets the spot automatically and we'll email you right away.`,
            `<a href="${link}">Event details</a> · <a href="${cancelUrl}">Take me off the waitlist</a>`,
          ]
        : [
            `Hi ${esc(name)},`,
            `You're in for <b>${esc(event.title)}</b> on ${prettyDate(event.start)}. Meet at ${esc(event.meetTime)}, ${esc(event.location)}.`,
            `We'll send a reminder with final details before the ride.`,
            `<a href="${link}">Event details and what to bring</a>`,
            `Can't make it? <a href="${cancelUrl}">Cancel your spot</a> so someone on the waitlist can take it.`,
          ],
    ),
    sendMail(
      CLUB_EMAIL,
      `${waitlisted ? 'Waitlist' : 'RSVP'}: ${name} for ${event.title}`,
      [
        `<b>${esc(name)}</b> (${esc(email)}) ${waitlisted ? 'joined the waitlist for' : 'RSVPed to'} <b>${esc(event.title)}</b>.`,
        `Rig: ${esc(vehicle || 'not given')} · Passengers: ${passengers} · Experience: ${esc(experience)}`,
      ],
      email,
    ),
  ]);

  const [fresh] = await withCounts([event]);
  json(res, 201, { event: fresh, waitlisted, cancelUrl });
}

async function cancel(req: IncomingMessage, res: ServerResponse, token: string) {
  await db();
  const found = (await sql`SELECT event_slug, name, status FROM rsvps WHERE token = ${token}`) as { event_slug: string; name: string; status: string }[];
  const row = found[0];
  const event = row && allEvents().find((e) => e.slug === row.event_slug);
  const title = event?.title ?? 'this event';
  if (!row) return page(res, 404, 'Link not found', `<div class="card"><h1>That link didn't work.</h1><p class="muted">It may have been replaced by a newer RSVP. Message us on Instagram and we'll sort it out.</p></div>`);
  const forget = `<script>try{localStorage.removeItem('rsvp-link:${row.event_slug.replace(/[^a-z0-9-]/g, '')}')}catch(e){}</script>`;
  if (row.status === 'cancelled') {
    return page(res, 200, 'Spot cancelled', `<div class="card"><h1>Your spot is cancelled.</h1><p>Thanks for letting us know, ${esc(row.name)}. Hope to see you on the next one.</p><a class="btn" href="/events">See upcoming events</a></div>${forget}`);
  }
  if (req.method !== 'POST') {
    return page(res, 200, 'Cancel your spot', `<div class="card"><p class="muted">${esc(title)}</p><h1>${row.status === 'waitlist' ? 'Leave the waitlist?' : 'Cancel your spot?'}</h1>
<p>${row.status === 'waitlist' ? 'We will take you off the list.' : 'Your spot goes to the next person on the waitlist.'}</p>
<form method="post"><button class="btn warn" type="submit">Yes, cancel it</button></form><p><a href="/events/${esc(row.event_slug)}">No, keep my spot</a></p></div>`);
  }
  const changed = (await sql`UPDATE rsvps SET status = 'cancelled', cancelled_at = now() WHERE token = ${token} AND status <> 'cancelled' RETURNING status`) as unknown[];
  if (changed.length && event) {
    const next = await promoteNext(event);
    if (next) {
      const origin = siteOrigin(req);
      await Promise.all([
        sendMail(next.email, `A spot opened up: you're in for ${event.title}`, [
          `Hi ${esc(next.name)},`,
          `Good news. A spot opened up and you're off the waitlist for <b>${esc(event.title)}</b> on ${prettyDate(event.start)}. Meet at ${esc(event.meetTime)}, ${esc(event.location)}.`,
          `<a href="${origin}/events/${event.slug}">Event details and what to bring</a>`,
          `Can't make it after all? <a href="${origin}/api/events?cancel=${next.token}">Cancel your spot</a> so the next person gets it.`,
        ]),
        sendMail(CLUB_EMAIL, `Waitlist moved: ${next.name} is in for ${event.title}`, [`${esc(row.name)} cancelled. <b>${esc(next.name)}</b> (${esc(next.email)}) moved up from the waitlist.`]),
      ]);
    } else {
      await sendMail(CLUB_EMAIL, `Cancelled: ${row.name} for ${event.title}`, [`${esc(row.name)} cancelled their ${row.status === 'waitlist' ? 'waitlist place' : 'spot'} for <b>${esc(event.title)}</b>.`]);
    }
  }
  page(res, 200, 'Spot cancelled', `<div class="card"><h1>Done. Your spot is cancelled.</h1><p>Thanks for letting us know, ${esc(row.name)}. Hope to see you on the next one.</p><a class="btn" href="/events">See upcoming events</a></div>${forget}`);
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    const q = query(req);
    const token = q.get('cancel');
    if (token) return await cancel(req, res, token);

    const slug = q.get('slug');
    if (!slug) {
      if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed' });
      let list = allEvents();
      if (q.get('upcoming') === 'true') list = list.filter((e) => e.end >= today());
      return json(res, 200, (await withCounts(list)).sort((a, b) => a.start.localeCompare(b.start)));
    }
    const event = allEvents().find((e) => e.slug === slug);
    if (!event) return json(res, 404, { error: 'Event not found' });
    if (q.get('action') === 'rsvp') {
      if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
      return await rsvp(req, res, event);
    }
    json(res, 200, (await withCounts([event]))[0]);
  } catch (err) {
    console.error(err);
    json(res, 500, { error: 'Something went wrong on our end.' });
  }
}
