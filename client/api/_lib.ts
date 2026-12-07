// Shared pieces for the site's form functions (RSVPs, members, rig submissions, the club list).
// The leading underscore keeps Vercel from serving this file.
import { neon } from '@neondatabase/serverless';
import { createRequire } from 'node:module';
import nodemailer, { type Transporter } from 'nodemailer';
import type { IncomingMessage, ServerResponse } from 'node:http';

// --- Events come straight from the CMS content file, so capacity and dates are always current. ----------
const require = createRequire(import.meta.url);

export interface EventRow {
  slug: string;
  title: string;
  start: string;
  end: string;
  meetTime: string;
  location: string;
  capacity: number;
  /** Spots the club marked as taken in the CMS; online RSVPs are added on top. */
  rsvps: number;
  [k: string]: unknown;
}

export const allEvents = (): EventRow[] => (require('../../content/events.json') as { items: EventRow[] }).items;
export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' }); // YYYY-MM-DD in club time

// --- Database ---------------------------------------------------------------------------------------------
export const sql = neon(process.env.DATABASE_URL ?? process.env.POSTGRES_URL ?? '');

let ready: Promise<unknown> | undefined;
/** Create the tables on first use. Cheap to call on every request. */
export const db = () =>
  (ready ??= sql.transaction([
    sql`CREATE TABLE IF NOT EXISTS rsvps (
      id bigserial PRIMARY KEY,
      event_slug text NOT NULL,
      name text NOT NULL,
      email text NOT NULL,
      vehicle text,
      passengers int NOT NULL DEFAULT 0,
      experience text NOT NULL,
      status text NOT NULL,               -- going | waitlist | cancelled
      token text NOT NULL UNIQUE,         -- the private cancel link
      created_at timestamptz NOT NULL DEFAULT now(),
      promoted_at timestamptz,
      cancelled_at timestamptz,
      reminded_at timestamptz,
      UNIQUE (event_slug, email)
    )`,
    sql`CREATE TABLE IF NOT EXISTS members (
      id bigserial PRIMARY KEY,
      name text NOT NULL,
      email text NOT NULL UNIQUE,
      instagram text,
      rig text,
      interests text[] NOT NULL DEFAULT '{}',
      created_at timestamptz NOT NULL DEFAULT now()
    )`,
    sql`CREATE TABLE IF NOT EXISTS rig_submissions (
      id bigserial PRIMARY KEY,
      nickname text NOT NULL,
      vehicle text,
      owner text NOT NULL,
      email text NOT NULL,
      mods text,
      photo text,                         -- a resized JPEG as a data URL
      created_at timestamptz NOT NULL DEFAULT now()
    )`,
  ]).catch((err) => {
    ready = undefined;
    throw err;
  }));

/** How many online RSVPs hold a spot, per event. */
export async function goingCounts() {
  await db();
  const rows = (await sql`SELECT event_slug, count(*)::int AS n FROM rsvps WHERE status = 'going' GROUP BY event_slug`) as { event_slug: string; n: number }[];
  return new Map(rows.map((r) => [r.event_slug, r.n]));
}

/** If there's room, move the longest-waiting person off the waitlist. Returns who got the spot, if anyone. */
export async function promoteNext(event: EventRow) {
  const rows = (await sql`
    UPDATE rsvps SET status = 'going', promoted_at = now()
    WHERE id = (SELECT id FROM rsvps WHERE event_slug = ${event.slug} AND status = 'waitlist' ORDER BY created_at, id LIMIT 1)
      AND (SELECT count(*) FROM rsvps WHERE event_slug = ${event.slug} AND status = 'going') + ${event.rsvps} < ${event.capacity}
    RETURNING name, email, token`) as { name: string; email: string; token: string }[];
  return rows[0];
}

// --- HTTP helpers -----------------------------------------------------------------------------------------
export const siteOrigin = (req: IncomingMessage) => `https://${req.headers['x-forwarded-host'] ?? req.headers.host}`;
export const query = (req: IncomingMessage) => new URL(req.url ?? '', 'http://x').searchParams;

export function json(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

export function page(res: ServerResponse, status: number, title: string, body: string) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · Sakalam Overland</title>
<style>
  body{margin:0;font-family:system-ui,-apple-system,sans-serif;background:#f4f5f1;color:#272928;line-height:1.5}
  main{max-width:1100px;margin:0 auto;padding:2rem 1.25rem 4rem}
  .card{max-width:30rem;margin:12vh auto 0;background:#fff;border-radius:1.5rem;padding:2rem;text-align:center;box-shadow:0 20px 40px -30px rgba(24,59,34,.6)}
  h1,h2{color:#183b22;line-height:1.15} h1{font-size:1.6rem;margin:.5rem 0} h2{font-size:1.15rem;margin:2.2rem 0 .6rem}
  a{color:#183b22} .btn{display:inline-block;margin-top:1rem;padding:.75rem 1.4rem;border-radius:999px;background:#183b22;color:#fff;text-decoration:none;font-weight:600;border:0;font-size:1rem;cursor:pointer}
  .btn.warn{background:#b3261e} .muted{color:#5c625e;font-size:.9rem}
  table{width:100%;border-collapse:collapse;background:#fff;border-radius:.75rem;overflow:hidden;font-size:.9rem}
  th,td{text-align:left;padding:.55rem .7rem;border-bottom:1px solid #e6e9e3;vertical-align:top} th{background:#183b22;color:#fff;font-weight:600;white-space:nowrap}
  .wrap{overflow-x:auto} .pill{display:inline-block;padding:.1rem .55rem;border-radius:999px;font-size:.78rem;font-weight:600}
  .going{background:#e6f2e9;color:#183b22} .waitlist{background:#fdf0c8;color:#6b4e00} .cancelled{background:#eee;color:#5c625e}
  form.inline{display:inline} button.link{background:none;border:0;color:#b3261e;text-decoration:underline;cursor:pointer;font-size:.85rem;padding:0}
  img.thumb{width:120px;border-radius:.5rem;display:block}
</style><main>${body}</main></html>`);
}

export const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Read a JSON body, refusing anything over the limit. */
export async function readJson(req: IncomingMessage, limit = 20_000): Promise<Record<string, unknown> | null> {
  const pre = (req as IncomingMessage & { body?: unknown }).body;
  if (pre && typeof pre === 'object') return pre as Record<string, unknown>;
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) return null;
    chunks.push(chunk as Buffer);
  }
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
export const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) && v.length <= 120;

// --- Email ------------------------------------------------------------------------------------------------
// Sends from the club's Gmail once GMAIL_APP_PASSWORD is set in Vercel (an "app password" made at
// myaccount.google.com/apppasswords; GMAIL_USER defaults to the club address).
// A Resend setup (RESEND_API_KEY + MAIL_FROM on a verified domain) also works and is used if Gmail isn't set.
// Until one of them exists every send is skipped quietly and the club list at /api/admin is the record.
export const CLUB_EMAIL = process.env.CLUB_EMAIL ?? 'sakalamoverland@gmail.com';
const gmailUser = () => process.env.GMAIL_USER ?? CLUB_EMAIL;
const gmailReady = () => !!process.env.GMAIL_APP_PASSWORD;
const resendReady = () => !!(process.env.RESEND_API_KEY && process.env.MAIL_FROM);
export const mailReady = () => gmailReady() || resendReady();

let gmail: Transporter | undefined;

export async function sendMail(to: string, subject: string, lines: string[], replyTo = CLUB_EMAIL) {
  if (!mailReady()) return false;
  const html = `<div style="font-family:system-ui,sans-serif;font-size:16px;line-height:1.55;color:#272928;max-width:34rem">
${lines.map((l) => `<p style="margin:0 0 14px">${l}</p>`).join('\n')}
<p style="margin:24px 0 0;color:#5c625e;font-size:13px">Sakalam Overland · Sama-sama sa daan</p></div>`;
  try {
    if (gmailReady()) {
      gmail ??= nodemailer.createTransport({
        host: 'smtp.gmail.com',
        port: 465,
        secure: true,
        auth: { user: gmailUser(), pass: (process.env.GMAIL_APP_PASSWORD ?? '').replace(/\s/g, '') },
      });
      await gmail.sendMail({ from: `Sakalam Overland <${gmailUser()}>`, to, subject, html, replyTo });
      return true;
    }
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: process.env.MAIL_FROM, to, subject, html, reply_to: replyTo }),
    });
    if (!r.ok) console.error('mail failed', r.status, await r.text());
    return r.ok;
  } catch (err) {
    console.error('mail failed', err);
    return false;
  }
}

export const prettyDate = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
