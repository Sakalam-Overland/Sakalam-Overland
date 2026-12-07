// GET /api/admin?key=<ADMIN_KEY>: the club's private list of RSVPs, waitlists, crew sign-ups and rig submissions.
// The key lives in Vercel as ADMIN_KEY. After the first visit it's kept in a cookie so the link can be bookmarked without it.
import { timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { allEvents, db, esc, mailReady, page, prettyDate, promoteNext, query, sendMail, siteOrigin, sql, today } from './_lib.js';

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const when = (d: string | Date) => new Date(d).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' });

interface Rsvp { id: number; event_slug: string; name: string; email: string; vehicle: string | null; passengers: number; experience: string; status: string; created_at: string; promoted_at: string | null }

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    const key = process.env.ADMIN_KEY ?? '';
    const q = query(req);
    const given = q.get('key') ?? /(?:^|;\s*)club_key=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1] ?? '';
    if (!key || !same(given, key)) {
      return page(res, 401, 'Club list', `<div class="card"><h1>Club list</h1><p class="muted">Open this page with the private link from your site manager.</p></div>`);
    }
    if (q.get('key')) {
      res.setHeader('Set-Cookie', `club_key=${key}; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=${60 * 60 * 24 * 180}`);
      res.statusCode = 303;
      res.setHeader('Location', '/api/admin');
      return void res.end();
    }
    await db();
    const events = allEvents();

    // Remove someone from an event; the next person on the waitlist moves up.
    if (req.method === 'POST') {
      const id = Number(q.get('cancel'));
      const rows = (await sql`UPDATE rsvps SET status = 'cancelled', cancelled_at = now() WHERE id = ${id} AND status <> 'cancelled' RETURNING event_slug`) as { event_slug: string }[];
      const event = rows[0] && events.find((e) => e.slug === rows[0].event_slug);
      if (event) {
        const next = await promoteNext(event);
        if (next) {
          await sendMail(next.email, `A spot opened up: you're in for ${event.title}`, [
            `Hi ${esc(next.name)},`,
            `Good news. A spot opened up and you're off the waitlist for <b>${esc(event.title)}</b> on ${prettyDate(event.start)}. Meet at ${esc(event.meetTime)}, ${esc(event.location)}.`,
            `Can't make it after all? <a href="${siteOrigin(req)}/api/events?cancel=${next.token}">Cancel your spot</a> so the next person gets it.`,
          ]);
        }
      }
      res.statusCode = 303;
      res.setHeader('Location', '/api/admin');
      return void res.end();
    }

    const [rsvps, members, rigs] = (await Promise.all([
      sql`SELECT id, event_slug, name, email, vehicle, passengers, experience, status, created_at, promoted_at FROM rsvps ORDER BY created_at, id`,
      sql`SELECT name, email, instagram, rig, interests, created_at FROM members ORDER BY created_at DESC`,
      sql`SELECT nickname, vehicle, owner, email, mods, photo, created_at FROM rig_submissions ORDER BY created_at DESC LIMIT 40`,
    ])) as [Rsvp[], { name: string; email: string; instagram: string | null; rig: string | null; interests: string[]; created_at: string }[], { nickname: string; vehicle: string | null; owner: string; email: string; mods: string | null; photo: string | null; created_at: string }[]];

    if (q.get('csv')) {
      const cell = (v: unknown) => `"${String(v ?? '').replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"`; // no spreadsheet formulas
      const out = [['event', 'status', 'name', 'email', 'rig', 'passengers', 'experience', 'signed up'].join(',')]
        .concat(rsvps.map((r) => [r.event_slug, r.status, r.name, r.email, r.vehicle, r.passengers, r.experience, new Date(r.created_at).toISOString()].map(cell).join(',')))
        .join('\n');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="sakalam-rsvps.csv"');
      return void res.end(out);
    }

    const order = { going: 0, waitlist: 1, cancelled: 2 } as Record<string, number>;
    const slugs = [...new Set([...events.filter((e) => e.end >= today()).sort((a, b) => a.start.localeCompare(b.start)).map((e) => e.slug), ...rsvps.map((r) => r.event_slug)])];
    const sections = slugs.map((slug) => {
      const e = events.find((x) => x.slug === slug);
      const list = rsvps.filter((r) => r.event_slug === slug).sort((a, b) => order[a.status] - order[b.status]);
      const going = list.filter((r) => r.status === 'going').length;
      const waiting = list.filter((r) => r.status === 'waitlist').length;
      const head = e
        ? `${esc(e.title)} <span class="muted">· ${prettyDate(e.start)} · ${Math.min(e.capacity, e.rsvps + going)} of ${e.capacity} spots taken (${going} online, ${e.rsvps} entered in the editor)${waiting ? ` · ${waiting} waiting` : ''}</span>`
        : `${esc(slug)} <span class="muted">· no longer on the site</span>`;
      const rows = list.length
        ? list.map((r) => `<tr><td><span class="pill ${esc(r.status)}">${r.status === 'going' ? (r.promoted_at ? 'Going (moved up)' : 'Going') : r.status === 'waitlist' ? 'Waitlist' : 'Cancelled'}</span></td>
<td>${esc(r.name)}</td><td><a href="mailto:${esc(r.email)}">${esc(r.email)}</a></td><td>${esc(r.vehicle ?? '')}</td><td>${r.passengers}</td><td>${esc(r.experience)}</td><td>${when(r.created_at)}</td>
<td>${r.status === 'cancelled' ? '' : `<form class="inline" method="post" action="/api/admin?cancel=${r.id}" onsubmit="return confirm('Remove ${esc(r.name).replace(/'/g, '')} from this event?')"><button class="link">Remove</button></form>`}</td></tr>`).join('')
        : `<tr><td colspan="8" class="muted">No online RSVPs yet.</td></tr>`;
      return `<h2>${head}</h2><div class="wrap"><table><tr><th>Status</th><th>Name</th><th>Email</th><th>Rig</th><th>Passengers</th><th>Experience</th><th>Signed up</th><th></th></tr>${rows}</table></div>`;
    });

    page(res, 200, 'Club list', `<h1>Club list</h1>
<p class="muted">Everything people send through the site. ${mailReady() ? 'Email confirmations and reminders are on.' : '<b>Emails are off</b> until the club Gmail is connected, so reach out to people from here.'} · <a href="/api/admin?csv=1">Download RSVPs as a spreadsheet</a></p>
${sections.join('') || '<p>No events yet.</p>'}
<h2>Crew sign-ups <span class="muted">· ${members.length}</span></h2>
<div class="wrap"><table><tr><th>Name</th><th>Email</th><th>Instagram</th><th>Rig</th><th>Interests</th><th>Joined</th></tr>${
      members.map((m) => `<tr><td>${esc(m.name)}</td><td><a href="mailto:${esc(m.email)}">${esc(m.email)}</a></td><td>${esc(m.instagram ?? '')}</td><td>${esc(m.rig ?? '')}</td><td>${esc(m.interests.join(', '))}</td><td>${when(m.created_at)}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">None yet.</td></tr>'
    }</table></div>
<h2>Rig submissions <span class="muted">· right-click a photo to save it, then add the rig under Rig showcase in the site editor</span></h2>
<div class="wrap"><table><tr><th>Photo</th><th>Rig name</th><th>Vehicle</th><th>Mods</th><th>Owner</th><th>Sent</th></tr>${
      rigs.map((r) => `<tr><td>${r.photo ? `<a href="${r.photo}" download="${esc(r.nickname)}.jpg"><img class="thumb" src="${r.photo}" alt=""></a>` : ''}</td><td>"${esc(r.nickname)}"</td><td>${esc(r.vehicle ?? '')}</td><td>${esc(r.mods ?? '')}</td><td>${esc(r.owner)}<br><a href="mailto:${esc(r.email)}">${esc(r.email)}</a></td><td>${when(r.created_at)}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">None yet.</td></tr>'
    }</table></div>`);
  } catch (err) {
    console.error(err);
    page(res, 500, 'Club list', `<div class="card"><h1>Something went wrong.</h1><p class="muted">Try again in a minute.</p></div>`);
  }
}
