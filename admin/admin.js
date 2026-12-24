// MealPost admin. Password + authenticator-app code; the server (admin edge
// function) also refuses anyone not in the admins table or without 2FA.
(() => {
  'use strict';
  if (window.top !== window.self) { document.body.textContent = ''; return; } // no framing
  const URL = 'https://jzdnafllbhkypbknwgfi.supabase.co';
  const KEY = 'sb_publishable_TN5wDPrkv5_WshYRLQwwUw_E9RP32C2';
  const IDLE_MS = 15 * 60 * 1000;
  const sb = supabase.createClient(URL, KEY, {
    auth: { storage: window.sessionStorage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  });

  const $ = (id) => document.getElementById(id);
  const show = (id) => { ['login', 'mfa', 'dash'].forEach((s) => ($(s).hidden = s !== id)); $('signout').hidden = id === 'login'; };
  const toast = (msg) => { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 3500); };
  const arr = (x) => (Array.isArray(x) ? x : []);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const day = (d) => (d ? new Date(d).toLocaleDateString() : '–');
  const when = (d) => (d ? new Date(d).toLocaleString() : '–');
  const money = (n) => '$' + Number(n || 0).toFixed(2);
  const busy = async (btn, fn) => { btn.disabled = true; try { await fn(); } catch (e) { toast(e.message || String(e)); } finally { btn.disabled = false; } };

  const FIELDS = { office: 'Office / 9-to-5', fire: 'Fire', ems: 'EMS', nursing: 'Nursing / healthcare', police: 'Law enforcement', corrections: 'Corrections', military: 'Military', industrial: 'Plant / industrial', service: 'Retail / service', flexible: 'Student / flexible', other: 'Something else' };
  const DIETS = { none: 'No restriction', no_pork: 'No pork', vegetarian: 'Vegetarian', pescatarian: 'Pescatarian', halal: 'Halal', kosher: 'Kosher', dairy_free: 'Dairy-free', gluten_free: 'Gluten-free' };
  const ALLERGENS = { peanuts: 'Peanuts', tree_nuts: 'Tree nuts', fish: 'Fish', shellfish: 'Shellfish', eggs: 'Eggs', dairy: 'Dairy', soy: 'Soy', gluten: 'Gluten / wheat', sesame: 'Sesame' };

  // ---------- idle sign-out ----------
  let idle;
  const bump = () => { clearTimeout(idle); idle = setTimeout(() => signOut('Signed out after 15 minutes idle.'), IDLE_MS); };
  ['click', 'keydown', 'mousemove', 'touchstart'].forEach((e) => addEventListener(e, bump, { passive: true }));

  async function signOut(msg) {
    const { data } = await sb.auth.getSession();
    if (data.session && !msg) {
      fetch(`${URL}/functions/v1/admin`, { method: 'POST', headers: { Authorization: `Bearer ${data.session.access_token}`, apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'end' }) }).catch(() => {});
    }
    await sb.auth.signOut({ scope: 'local' }).catch(() => {});
    sessionStorage.clear();
    $('who').textContent = '';
    $('rows').innerHTML = '';
    $('detail').innerHTML = '<p class="sub">Pick a user.</p>';
    show('login');
    if (msg) toast(msg);
  }

  // ---------- API ----------
  async function api(action, body = {}) {
    const { data } = await sb.auth.getSession();
    const token = data.session?.access_token;
    if (!token) { await signOut(); throw new Error('Signed out.'); }
    const res = await fetch(`${URL}/functions/v1/admin`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, apikey: KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ...body }),
    });
    const out = await res.json().catch(() => ({}));
    if (res.status === 401) { await signOut('Session expired.'); throw new Error('Session expired.'); }
    if (res.status === 403) { await signOut(out.code ? 'Sign in again.' : 'This account is not an admin.'); throw new Error(out.error || 'Not allowed.'); }
    if (!res.ok) throw new Error(out.error || `Error ${res.status}`);
    return out;
  }

  // ---------- sign-in: password, then an emailed code ----------
  let pendingEmail = '';
  async function route() {
    const { data: s } = await sb.auth.getSession();
    if (!s.session) return show('login');
    try {
      const me = await api('me');
      $('who').textContent = me.email;
      show('dash');
      bump();
      loadStats();
      loadList();
    } catch (e) { /* api() already routed */ }
  }

  async function sendCode() {
    const { error } = await sb.auth.signInWithOtp({ email: pendingEmail, options: { shouldCreateUser: false } });
    if (error) throw new Error(/rate|seconds/i.test(error.message) ? 'Wait a minute before asking for another code.' : error.message);
    $('codeTo').textContent = pendingEmail;
    $('totp').value = '';
    show('mfa');
    $('totp').focus();
  }

  $('loginBtn').onclick = (ev) => busy(ev.target, async () => {
    const email = $('email').value.trim().toLowerCase();
    const { error } = await sb.auth.signInWithPassword({ email, password: $('password').value });
    $('password').value = '';
    if (error) throw new Error('Wrong email or password.');
    try {
      await api('begin'); // records the password step on the server
    } catch (e) { return; }
    pendingEmail = email;
    await sb.auth.signOut({ scope: 'local' }); // the code sign-in replaces this session
    await sendCode();
  });
  $('password').onkeydown = (e) => { if (e.key === 'Enter') $('loginBtn').click(); };
  $('totp').onkeydown = (e) => { if (e.key === 'Enter') $('totpBtn').click(); };
  $('resend').onclick = (e) => { e.preventDefault(); busy(e.target, sendCode); };
  $('totpBtn').onclick = (ev) => busy(ev.target, async () => {
    const { error } = await sb.auth.verifyOtp({ email: pendingEmail, token: $('totp').value.trim(), type: 'email' });
    if (error) throw new Error('That code didn’t work. Use the newest email.');
    const me = await api('finish');
    $('who').textContent = me.email;
    show('dash');
    bump();
    loadStats();
    loadList();
  });
  $('forgot').onclick = (e) => { e.preventDefault(); $('resetBox').hidden = !$('resetBox').hidden; };
  $('sendReset').onclick = (ev) => busy(ev.target, async () => {
    const email = $('email').value.trim();
    if (!email) throw new Error('Type your email above first.');
    const { error } = await sb.auth.resetPasswordForEmail(email);
    if (error) throw error;
    toast('Code sent. Check your email.');
  });
  $('setPass').onclick = (ev) => busy(ev.target, async () => {
    const pw = $('newPass').value;
    if (pw.length < 12) throw new Error('Use at least 12 characters.');
    const v = await sb.auth.verifyOtp({ email: $('email').value.trim(), token: $('resetCode').value.trim(), type: 'recovery' });
    if (v.error) throw new Error('That code didn’t work.');
    const u = await sb.auth.updateUser({ password: pw });
    $('newPass').value = '';
    if (u.error) throw u.error;
    await sb.auth.signOut({ scope: 'local' });
    $('resetBox').hidden = true;
    toast('Password saved. Sign in with it now.');
  });
  $('signout').onclick = () => signOut();

  // ---------- dashboard ----------
  async function loadStats() {
    const s = await api('stats');
    const items = [['Accounts', s.users], ['Set up', s.onboarded], ['Paying', s.paying], ['On trial', s.trials], ['Basic', s.basic], ['Plus', s.plus], ['Free access', s.comp], ['New 7 days', s.new_7d], ['AI cost 30d', money(s.ai_cost_30d)], ['Apple codes left', s.reward_codes_left]];
    $('stats').innerHTML = items.map(([k, v]) => `<div class="stat"><b>${esc(v ?? 0)}</b><span class="sub">${esc(k)}</span></div>`).join('');
  }

  const PAGE = 50;
  let offset = 0, total = 0, selected = null, searchT;
  $('search').oninput = () => { clearTimeout(searchT); searchT = setTimeout(() => { offset = 0; loadList(); }, 300); };
  $('prev').onclick = () => { offset = Math.max(0, offset - PAGE); loadList(); };
  $('next').onclick = () => { if (offset + PAGE < total) { offset += PAGE; loadList(); } };

  function accessPills(u) {
    const p = [];
    if (u.store_tier !== 'none') p.push(`<span class="pill ${u.period_type === 'TRIAL' ? 'trial' : esc(u.store_tier)}">${u.period_type === 'TRIAL' ? 'Trial ' : ''}${esc(u.store_tier)}</span>`);
    if (u.comp_tier) p.push(`<span class="pill free">Free ${esc(u.comp_tier)}${u.comp_expires_at ? ' → ' + day(u.comp_expires_at) : ''}</span>`);
    if (!p.length) p.push('<span class="pill">None</span>');
    if (u.unread_messages) p.push(`<span class="pill msg">${u.unread_messages} unread</span>`);
    return p.join('');
  }

  async function loadList() {
    const r = await api('list', { search: $('search').value.trim(), limit: PAGE, offset });
    total = Number(r.total) || 0;
    $('rows').innerHTML = r.users.map((u) => `<tr data-id="${esc(u.id)}" class="${u.id === selected ? 'on' : ''}">
      <td><b>${esc(u.display_name || '—')}</b><br><span class="sub">${esc(u.email)}</span></td>
      <td>${accessPills(u)}</td><td>${day(u.created_at)}</td><td>${day(u.last_sign_in_at)}</td><td>${money(u.ai_cost_30d)}</td></tr>`).join('') ||
      '<tr><td colspan="5" class="sub">No users found.</td></tr>';
    $('page').textContent = total ? `${offset + 1}–${Math.min(offset + PAGE, total)} of ${total}` : '';
    $('rows').querySelectorAll('tr[data-id]').forEach((tr) => (tr.onclick = () => openUser(tr.dataset.id)));
  }

  // ---------- one user ----------
  async function openUser(id) {
    selected = id;
    $('rows').querySelectorAll('tr').forEach((tr) => tr.classList.toggle('on', tr.dataset.id === id));
    $('detail').innerHTML = '<p class="sub">Loading…</p>';
    const d = await api('user', { id });
    const s = d.summary || {};
    const p = d.profile?.settings || {};
    const e = d.entitlement;
    const t = p.targets || {};
    const opt = (map, cur) => Object.entries(map).map(([k, v]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${esc(v)}</option>`).join('');
    const usage = Object.entries(d.usage30d).map(([k, v]) => `${esc(k)}: ${v.calls} (${money(v.cost)})`).join(' · ') || 'none';
    $('detail').innerHTML = `
      <h1>${esc(p.displayName || d.auth.email)}</h1>
      <p class="sub">${esc(d.auth.email)} · ${esc(id)}</p>
      <dl class="kv">
        <dt>Joined</dt><dd>${when(d.auth.created_at)}</dd>
        <dt>Last sign-in</dt><dd>${when(d.auth.last_sign_in_at)}</dd>
        <dt>Email confirmed</dt><dd>${d.auth.confirmed ? 'Yes' : 'No'}</dd>
        <dt>Came from</dt><dd>${esc([s.ad_source, s.ad_campaign].filter(Boolean).join(' / ') || '–')}</dd>
        <dt>Set up done</dt><dd>${s.onboarded ? 'Yes' : 'No'}</dd>
        <dt>AI last 30 days</dt><dd>${usage}</dd>
        <dt>Household</dt><dd>${d.household.length ? d.household.map((m) => esc(m.display_name || m.user_id)).join(', ') : '–'}</dd>
        <dt>Referrals</dt><dd>${d.referrals.filter((r) => r.referrer === id).length} invited${d.referrals.some((r) => r.referred_user === id) ? ' · joined from a referral' : ''}</dd>
      </dl>

      <h3>Subscription</h3>
      <dl class="kv">
        <dt>Has access</dt><dd>${accessPills(s)}</dd>
        <dt>Apple / Google</dt><dd>${e && e.tier !== 'none' ? `${esc(e.tier)} · ${esc(e.product_id || '')} · ${esc(e.store || '')}${e.period_type ? ' · ' + esc(e.period_type) : ''} · renews/ends ${day(e.expires_at)}` : 'Not subscribed'}</dd>
        <dt>Apple codes given</dt><dd>${d.rewardCodes.map((c) => `<code>${esc(c.code)}</code> (${day(c.given_at)})`).join(', ') || '–'}</dd>
      </dl>
      <p class="sub">Store billing is Apple's and Google's, so it can't be changed from here. Give free access below, or a one-time Apple code for a free month.</p>
      <div class="row">
        <label>Free tier<select id="cTier"><option value="plus" ${s.comp_tier !== 'basic' ? 'selected' : ''}>Plus</option><option value="basic" ${s.comp_tier === 'basic' ? 'selected' : ''}>Basic</option></select></label>
        <label>Until (blank = no end)<input id="cUntil" type="date" value="${s.comp_expires_at ? s.comp_expires_at.slice(0, 10) : ''}"></label>
      </div>
      <label>Reason<input id="cNote" maxlength="300" value="${esc(s.comp_note || '')}" placeholder="e.g. Sorry for the billing mix-up"></label>
      <div class="row mt">
        <button id="c30" class="ghost">+1 month</button><button id="c90" class="ghost">+3 months</button>
        <button id="cSave">Save free access</button>${s.comp_tier ? '<button id="cDel" class="ghost">Remove</button>' : ''}
        <button id="code" class="ghost">Give Apple code</button>
      </div>

      <h3>Messages and notes</h3>
      <textarea id="nBody" maxlength="4000" placeholder="Write a note or a message…"></textarea>
      <div class="seg"><label><input type="radio" name="nKind" value="note" checked> Staff note (only admins see it)</label>
      <label><input type="radio" name="nKind" value="message"> Message to the user (shows in their app)</label></div>
      <button id="nAdd">Add</button>
      <div id="notes">${d.notes.map((n) => `<div class="note ${esc(n.kind)}"><div class="meta"><span>${n.kind === 'message' ? 'Message to user' : 'Staff note'} · ${esc(n.author_email || '')} · ${when(n.created_at)}${n.kind === 'message' ? (n.read_at ? ' · read ' + when(n.read_at) : ' · not read yet') : ''}</span><button class="ghost small" data-del="${n.id}">Delete</button></div>${esc(n.body)}</div>`).join('') || '<p class="sub">None yet.</p>'}</div>

      <h3>Profile</h3>
      <p class="sub">Changes reach the app the next time they open it.</p>
      <label>Name<input id="pName" maxlength="60" value="${esc(p.displayName || '')}"></label>
      <div class="row">
        <label>Work<select id="pField">${opt(FIELDS, p.field)}</select></label>
        <label>Diet<select id="pDiet">${opt(DIETS, p.diet || 'none')}</select></label>
        <label>Units<select id="pUnits">${opt({ us: 'US', metric: 'Metric' }, p.units || 'us')}</select></label>
        <label>Recipes per meal / week<select id="pVariety">${opt({ 1: '1', 2: '2', 3: '3', 4: '4', 5: '5' }, String(p.variety || 2))}</select></label>
      </div>
      <label>Allergies</label>
      <div class="seg wrap">${Object.entries(ALLERGENS).map(([k, v]) => `<label><input type="checkbox" class="pAll" value="${k}" ${arr(p.allergies).includes(k) ? 'checked' : ''}> ${esc(v)}</label>`).join('')}</div>
      <label>Other allergies they typed (comma separated)<input id="pOther" value="${esc(arr(p.allergies).filter((a) => !Object.hasOwn(ALLERGENS, a)).join(', '))}"></label>
      <label>Foods they avoid (comma separated)<input id="pDis" value="${esc(arr(p.dislikes).join(', '))}"></label>
      <label>Favorite foods (comma separated)<input id="pFav" value="${esc(arr(p.favorites).join(', '))}"></label>
      <label>Goal<input id="pGoal" maxlength="200" value="${esc(p.customGoal || '')}"></label>
      <div class="row">
        <label>Calories<input id="tK" type="number" value="${Number(t.kcal) || ''}"></label><label>Protein g<input id="tP" type="number" value="${Number(t.protein) || ''}"></label>
        <label>Carbs g<input id="tC" type="number" value="${Number(t.carbs) || ''}"></label><label>Fat g<input id="tF" type="number" value="${Number(t.fat) || ''}"></label>
      </div>
      <button id="pSave" ${d.profile ? '' : 'disabled'}>Save profile</button>${d.profile ? '' : '<p class="sub">They haven\u2019t finished setup, so there\u2019s no profile yet.</p>'}

      <h3>Admin history for this user</h3>
      ${d.audit.map((a) => `<div class="sub">${when(a.created_at)} · ${esc(a.admin_email)} · ${esc(a.action)}</div>`).join('') || '<p class="sub">Nothing yet.</p>'}`;

    const reload = async (msg) => { toast(msg); await openUser(id); loadList(); loadStats(); };
    const addDays = (n) => {
      const base = s.comp_expires_at && new Date(s.comp_expires_at) > new Date() ? new Date(s.comp_expires_at) : new Date();
      base.setDate(base.getDate() + n);
      $('cUntil').value = base.toISOString().slice(0, 10);
    };
    $('c30').onclick = () => addDays(30);
    $('c90').onclick = () => addDays(90);
    $('cSave').onclick = (ev) => busy(ev.target, async () => {
      const until = $('cUntil').value;
      await api('set_comp', { id, tier: $('cTier').value, expires_at: until ? new Date(until + 'T23:59:59').toISOString() : null, note: $('cNote').value });
      await reload('Free access saved.');
    });
    if ($('cDel')) $('cDel').onclick = (ev) => { if (confirm('Remove free access?')) busy(ev.target, async () => { await api('remove_comp', { id }); await reload('Free access removed.'); }); };
    $('code').onclick = (ev) => { if (confirm('Give this user one Apple offer code (1 free month)?')) busy(ev.target, async () => { const r = await api('give_code', { id }); prompt('Send them this code (copy it):', r.code); await reload('Code given.'); }); };
    $('nAdd').onclick = (ev) => busy(ev.target, async () => {
      const kind = document.querySelector('input[name=nKind]:checked').value;
      const body = $('nBody').value.trim();
      if (!body) throw new Error('Write something first.');
      if (kind === 'message' && !confirm('The user will see this in the app. Send it?')) return;
      await api('add_note', { id, kind, body });
      await reload(kind === 'message' ? 'Message sent.' : 'Note saved.');
    });
    $('notes').querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => { if (confirm('Delete this?')) busy(b, async () => { await api('delete_note', { note_id: Number(b.dataset.del) }); await reload('Deleted.'); }); }));
    $('pSave').onclick = (ev) => busy(ev.target, async () => {
      const list = (v) => v.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 100);
      const num = (v, d) => (v === '' ? d : Math.max(0, Math.round(Number(v))));
      const patch = {
        displayName: $('pName').value.trim(), field: $('pField').value, diet: $('pDiet').value, units: $('pUnits').value,
        variety: Number($('pVariety').value), allergies: [...document.querySelectorAll('.pAll:checked')].map((c) => c.value).concat(list($('pOther').value).map((x) => x.toLowerCase())),
        dislikes: list($('pDis').value), favorites: list($('pFav').value), customGoal: $('pGoal').value.trim(),
      };
      const nt = { kcal: num($('tK').value, t.kcal), protein: num($('tP').value, t.protein), carbs: num($('tC').value, t.carbs), fat: num($('tF').value, t.fat) };
      if (JSON.stringify(nt) !== JSON.stringify({ kcal: t.kcal, protein: t.protein, carbs: t.carbs, fat: t.fat })) { patch.targets = nt; patch.autoTargets = false; }
      await api('update_profile', { id, patch });
      await reload('Profile saved.');
    });
  }

  $('auditBtn').onclick = (ev) => busy(ev.target, async () => {
    const r = await api('audit');
    selected = null;
    $('detail').innerHTML = '<h1>Admin log</h1>' + (r.audit.map((a) => `<div class="note"><div class="meta"><span>${when(a.created_at)} · ${esc(a.admin_email)}</span><span>${esc(a.action)}</span></div>${esc(a.target_user || '')}${a.detail ? '\n' + esc(JSON.stringify(a.detail)) : ''}</div>`).join('') || '<p class="sub">Empty.</p>');
  });

  $('app').hidden = false;
  route();
})();
