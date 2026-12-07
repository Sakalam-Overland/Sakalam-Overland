// POST /api/rig: a member sends their rig for the showcase. The club reviews it on the club list
// and adds it to the site through the CMS.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { CLUB_EMAIL, db, esc, isEmail, json, readJson, sendMail, siteOrigin, sql, str } from './_lib.js';

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
    const body = await readJson(req, 3_500_000); // the photo is resized in the browser first
    if (!body) return json(res, 413, { error: 'That photo is too large. Try a smaller one.' });
    const nickname = str(body.nickname, 60);
    const vehicle = str(body.vehicle, 120);
    const owner = str(body.owner, 80);
    const email = str(body.email, 120).toLowerCase();
    const mods = str(body.mods, 300);
    const photo = typeof body.photo === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(body.photo) ? body.photo : '';
    const fields: Record<string, string> = {};
    if (nickname.length < 2) fields.nickname = 'Give your rig a name.';
    if (owner.length < 2) fields.owner = 'Tell us your name.';
    if (!isEmail(email)) fields.email = 'We need a valid email.';
    if (!photo) fields.photo = 'Add a photo of your rig.';
    if (Object.keys(fields).length) return json(res, 422, { error: 'Validation failed', fields });

    await db();
    const recent = (await sql`SELECT count(*)::int AS n FROM rig_submissions WHERE email = ${email} AND created_at > now() - interval '1 day'`) as { n: number }[];
    if (recent[0].n >= 3) return json(res, 429, { error: "You've sent a few already today. Try again tomorrow." });
    await sql`INSERT INTO rig_submissions (nickname, vehicle, owner, email, mods, photo) VALUES (${nickname}, ${vehicle || null}, ${owner}, ${email}, ${mods || null}, ${photo})`;
    await sendMail(CLUB_EMAIL, `Rig submitted: "${nickname}"`, [
      `<b>${esc(owner)}</b> (${esc(email)}) sent in their rig <b>"${esc(nickname)}"</b>.`,
      `Vehicle: ${esc(vehicle || 'not given')} · Mods: ${esc(mods || 'not given')}`,
      `See the photo and details on the <a href="${siteOrigin(req)}/api/admin">club list</a>, then add it under Rig showcase in the site editor.`,
    ], email);
    json(res, 201, { ok: true });
  } catch (err) {
    console.error(err);
    json(res, 500, { error: 'Something went wrong on our end.' });
  }
}
