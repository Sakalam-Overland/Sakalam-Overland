// POST /api/members: "Join the crew" sign-ups.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { CLUB_EMAIL, db, esc, isEmail, json, readJson, sendMail, sql, str } from './_lib.js';

const INTERESTS = ['overlanding', 'hiking', 'camping', 'rock-crawling', 'beach', 'salu-salo'];

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
    const body = await readJson(req);
    if (!body) return json(res, 400, { error: 'Bad request' });
    const name = str(body.name, 80);
    const email = str(body.email, 120).toLowerCase();
    const instagram = str(body.instagram, 31);
    const rig = str(body.rig, 120);
    const interests = Array.isArray(body.interests) ? body.interests.filter((i): i is string => INTERESTS.includes(i as string)).slice(0, 6) : [];
    const fields: Record<string, string> = {};
    if (name.length < 2) fields.name = 'Tell us your name.';
    if (!isEmail(email)) fields.email = 'We need a valid email.';
    if (instagram && !/^@?[\w.]{1,30}$/.test(instagram)) fields.instagram = 'Invalid handle';
    if (Object.keys(fields).length) return json(res, 422, { error: 'Validation failed', fields });

    await db();
    const rows = (await sql`
      INSERT INTO members (name, email, instagram, rig, interests) VALUES (${name}, ${email}, ${instagram || null}, ${rig || null}, ${interests})
      ON CONFLICT (email) DO NOTHING RETURNING id`) as unknown[];
    const fresh = rows.length > 0;
    if (fresh) {
      await Promise.all([
        sendMail(email, 'Welcome to the Sakalam crew', [
          `Hi ${esc(name)},`,
          `Welcome to Sakalam Overland. You're on the crew list, so you'll hear about rides, campouts and salu-salo first.`,
          `Follow <a href="https://www.instagram.com/nysakalamoverland">@nysakalamoverland</a> for pop-up rides. Kita-kits!`,
        ]),
        sendMail(CLUB_EMAIL, `New crew member: ${name}`, [
          `<b>${esc(name)}</b> (${esc(email)}) joined the crew.`,
          `Instagram: ${esc(instagram || 'not given')} · Rig: ${esc(rig || 'not given')} · Interests: ${esc(interests.join(', ') || 'none picked')}`,
        ], email),
      ]);
    }
    json(res, fresh ? 201 : 200, { welcome: fresh });
  } catch (err) {
    console.error(err);
    json(res, 500, { error: 'Something went wrong on our end.' });
  }
}
