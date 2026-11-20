// SpendGood: Supabase Edge Function (Deno) that emails pending notifications.
//
// Invoked every few minutes by pg_cron (see supabase/cron/schedule_email_jobs.sql).
// For each notification not yet processed it checks the owner's email preference
// for that notification type, sends through Resend, and records the outcome
// (sent / skipped / failed) so nothing is ever emailed twice.
//
// Required secrets (supabase secrets set ...):
//   RESEND_API_KEY   API key from https://resend.com
//   EMAIL_FROM       e.g. "SpendGood <alerts@yourdomain.com>" (domain verified in Resend)
//   APP_URL          e.g. https://spendgood.example.com
//   CRON_SECRET      random string; the cron job sends it in the x-cron-secret header
// Provided automatically by Supabase: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
//
// Deploy:  supabase functions deploy send-notification-emails --no-verify-jwt
// (JWT verification is replaced by the CRON_SECRET check below.)

import { createClient } from 'npm:@supabase/supabase-js@2';

const TYPE_TO_PREF: Record<string, string> = {
  budget_threshold: 'email_budget',
  budget_exceeded: 'email_budget',
  budget_period_ending: 'email_budget',
  recurring_due: 'email_recurring',
  goal_milestone: 'email_goals',
  monthly_summary: 'email_summary',
};

const BATCH = 50;        // per run; keeps well under provider rate limits
const MAX_AGE_HOURS = 48; // older unsent notifications are skipped, not emailed late

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

function renderEmail(n: { title: string; body: string | null; link: string | null }, name: string | null, appUrl: string) {
  const href = `${appUrl}${n.link && n.link.startsWith('/') ? n.link : '/'}`;
  const prefs = `${appUrl}/settings#notifications`;
  const html = `<!doctype html><html><body style="margin:0;background:#f4f6f8;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#0f1b2d">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px"><tr><td align="center">
    <table width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:12px;border:1px solid #e3e7ec">
      <tr><td style="padding:20px 24px;border-bottom:1px solid #e3e7ec;font-weight:600;font-size:16px">SpendGood</td></tr>
      <tr><td style="padding:24px">
        <p style="margin:0 0 6px;font-size:13px;color:#5b6676">Hi ${esc(name || 'there')},</p>
        <h1 style="margin:0 0 10px;font-size:18px">${esc(n.title)}</h1>
        ${n.body ? `<p style="margin:0 0 20px;font-size:14px;line-height:1.5;color:#334155">${esc(n.body)}</p>` : ''}
        <a href="${esc(href)}" style="display:inline-block;background:#16a34a;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:8px;font-size:14px;font-weight:600">Open SpendGood</a>
      </td></tr>
      <tr><td style="padding:16px 24px;border-top:1px solid #e3e7ec;font-size:12px;color:#5b6676">
        You're receiving this because email alerts are on for this notification type.
        <a href="${esc(prefs)}" style="color:#16a34a">Manage email preferences</a>.
      </td></tr>
    </table>
  </td></tr></table></body></html>`;
  const text = `${n.title}\n\n${n.body ?? ''}\n\nOpen SpendGood: ${href}\n\nManage email preferences: ${prefs}`;
  return { html, text };
}

Deno.serve(async (req) => {
  const secret = Deno.env.get('CRON_SECRET');
  if (!secret || req.headers.get('x-cron-secret') !== secret) {
    return new Response('Unauthorized', { status: 401 });
  }
  const resendKey = Deno.env.get('RESEND_API_KEY');
  const from = Deno.env.get('EMAIL_FROM');
  const appUrl = (Deno.env.get('APP_URL') ?? '').replace(/\/$/, '');
  if (!resendKey || !from || !appUrl) {
    return new Response(JSON.stringify({ error: 'RESEND_API_KEY, EMAIL_FROM and APP_URL must be set' }), { status: 500 });
  }

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

  // Optionally generate time-based notifications first (?generate=1, used by the daily job).
  if (new URL(req.url).searchParams.get('generate') === '1') {
    const { error } = await db.rpc('generate_scheduled_notifications');
    if (error) console.error('generate_scheduled_notifications failed', error.message);
  }

  const since = new Date(Date.now() - MAX_AGE_HOURS * 3600_000).toISOString();
  // Mark stale unsent notifications as skipped so they never go out days late.
  await db.from('notifications').update({ emailed_at: new Date().toISOString(), email_status: 'skipped', email_error: 'too old' })
    .is('emailed_at', null).lt('created_at', since);

  const { data: pending, error } = await db.from('notifications')
    .select('id, user_id, type, title, body, link')
    .is('emailed_at', null).gte('created_at', since)
    .order('created_at').limit(BATCH);
  if (error) return new Response(JSON.stringify({ error: error.message }), { status: 500 });
  if (!pending?.length) return Response.json({ sent: 0, skipped: 0, failed: 0 });

  const userIds = [...new Set(pending.map((n) => n.user_id))];
  const [{ data: prefs }, { data: profiles }] = await Promise.all([
    db.from('user_preferences').select('user_id, email_budget, email_recurring, email_goals, email_summary').in('user_id', userIds),
    db.from('profiles').select('id, email, full_name').in('id', userIds),
  ]);
  const prefBy = new Map((prefs ?? []).map((p) => [p.user_id, p as Record<string, unknown>]));
  const profBy = new Map((profiles ?? []).map((p) => [p.id, p]));

  let sent = 0, skipped = 0, failed = 0;
  for (const n of pending) {
    const pref = prefBy.get(n.user_id);
    const profile = profBy.get(n.user_id);
    const key = TYPE_TO_PREF[n.type];
    const mark = (status: 'sent' | 'skipped' | 'failed', err: string | null = null) =>
      db.from('notifications').update({ emailed_at: status === 'failed' ? null : new Date().toISOString(), email_status: status, email_error: err }).eq('id', n.id);

    if (!key || !pref?.[key] || !profile?.email) { await mark('skipped'); skipped++; continue; }

    const { html, text } = renderEmail(n, profile.full_name, appUrl);
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': `notification-${n.id}` },
        body: JSON.stringify({ from, to: [profile.email], subject: n.title, html, text }),
      });
      if (res.ok) { await mark('sent'); sent++; }
      else {
        const body = (await res.text()).slice(0, 400);
        // 4xx (bad address, unverified domain) won't fix itself: stop retrying. 429/5xx: retry next run.
        if (res.status >= 400 && res.status < 500 && res.status !== 429) { await mark('skipped', `HTTP ${res.status}: ${body}`); skipped++; }
        else { await mark('failed', `HTTP ${res.status}: ${body}`); failed++; }
      }
    } catch (e) {
      await mark('failed', String(e).slice(0, 400)); failed++;
    }
  }
  return Response.json({ sent, skipped, failed });
});
