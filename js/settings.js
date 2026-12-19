// Accounted4Tax Practice Manager — Settings page.
// Google Drive: the drive-sync Edge Function copies client files into Drive through a Google Apps Script
// running as info@ (same method as Tax Letter Sorted). Automatic every 10 minutes, or "Copy to Drive now".
const SettingsPage = {
  async render() {
    App.content().innerHTML = `
      <div class="page-header"><h1>Settings</h1></div>
      <div class="pm-card" id="set-drive"><p class="muted-line">Loading…</p></div>
      <div class="pm-card" id="set-rates" style="margin-top:16px"><p class="muted-line">Loading…</p></div>
      <div class="pm-card" id="set-general-rates" style="margin-top:16px"><p class="muted-line">Loading…</p></div>`;
    this.flash = null;
    this.drawDrive();
    TaxRates.draw();
    if (typeof GeneralRates !== 'undefined') GeneralRates.draw();
  },
  async call(action) {
    const res = await sb.functions.invoke('drive-sync', { body: { action } });
    if (res.error) {
      let m = res.error.message || 'Something went wrong';
      try { const b = await res.error.context.json(); if (b.error) m = b.error.message; } catch (_) {}
      throw new Error(m);
    }
    return res.data;
  },
  async drawDrive() {
    const el = document.getElementById('set-drive'); if (!el) return;
    let s;
    try { s = await this.call('status'); } catch (e) { el.innerHTML = `<p class="page-error">Could not check Google Drive: ${Esc(e.message)}</p>`; return; }
    const r = s.last_result || {};
    const when = (x) => x ? `${Fmt.date(x)} ${new Date(x).toTimeString().slice(0, 5)}` : '—';
    el.innerHTML = `
      <div class="pm-card-head"><h3>Google Drive copy of client files</h3>${s.connected ? '<span class="pill pill-green">Connected</span>' : '<span class="pill pill-grey">Not connected</span>'}</div>
      ${this.flash ? `<p class="${this.flash[0] === 'ok' ? 'pill pill-green' : 'page-error'}" style="display:inline-block;margin:0 0 10px;">${Esc(this.flash[1])}</p>` : ''}
      <p class="muted-line" style="font-size:13px;margin-top:0;">When a client first signs in to the portal, a folder is created for them in Drive. Every new file they upload, and every file you share, is copied into the right service and year folder. The Client details document and the Master list are kept up to date. It's a one-way copy: changes in Drive don't change the portal.</p>
      ${!s.configured ? `<p class="page-error">Not set up yet: the Google script's address and key (GDRIVE_URL and GDRIVE_SECRET) need adding in Supabase secrets.</p>` : ''}
      ${s.connected ? `
        <dl class="pm-dl" style="max-width:640px;">
          <dt>Google account</dt><dd>${Esc(s.email || '—')}</dd>
          <dt>Copying files added since</dt><dd>${when(s.sync_from)}</dd>
          <dt>Last copy</dt><dd>${when(s.last_run_at)}${s.last_error ? ` <span class="pill pill-red">Problem</span><div class="page-error" style="font-size:12.5px;">${Esc(s.last_error)}</div>` : r.files != null ? ` – ${r.files} file${r.files === 1 ? '' : 's'} copied${r.failed ? `, ${r.failed} failed (will retry)` : ''}${r.more ? ', more waiting' : ''}` : ''}</dd>
        </dl>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;">
          ${s.root_link ? `<a class="btn btn-secondary btn-sm" href="${Esc(s.root_link)}" target="_blank" rel="noopener">Open clients folder ↗</a>` : ''}
          ${s.sheet_link ? `<a class="btn btn-secondary btn-sm" href="${Esc(s.sheet_link)}" target="_blank" rel="noopener">Open master list ↗</a>` : ''}
          <button type="button" class="btn btn-primary btn-sm" id="drive-sync">Copy to Drive now</button>
          <button type="button" class="btn btn-secondary btn-sm" id="drive-connect">Test connection</button>
          <button type="button" class="btn btn-danger-outline btn-sm" id="drive-off">Disconnect</button>
        </div>` : `<button type="button" class="btn btn-primary" id="drive-connect" ${s.configured ? '' : 'disabled'}>Connect and start copying</button>`}`;
    const $ = (id) => document.getElementById(id);
    if ($('drive-connect')) $('drive-connect').addEventListener('click', async (e) => {
      e.target.disabled = true;
      try {
        const r = await this.call('connect');
        this.flash = ['ok', `Connected to ${r.email || 'Google Drive'}. Copying now…`]; this.drawDrive();
        await this.call('sync').catch(() => {});
        this.flash = ['ok', `Connected to ${r.email || 'Google Drive'}.`];
      } catch (err) { this.flash = ['err', err.message]; }
      this.drawDrive();
    });
    if ($('drive-sync')) $('drive-sync').addEventListener('click', async (e) => {
      e.target.disabled = true; e.target.textContent = 'Copying…';
      try { await this.call('sync'); } catch (err) { alert(err.message); }
      this.flash = null; this.drawDrive();
    });
    if ($('drive-off')) $('drive-off').addEventListener('click', async () => {
      if (!confirm('Stop copying to Google Drive? Files already in Drive stay there.')) return;
      await this.call('disconnect'); this.drawDrive();
    });
  },
};


// Tax rates used by the website add-ons (Mileage Tracker now; later add-ons reuse the same table).
// Rates live in the tax_rates table and are never written into the add-ons' code: change them here and every user's
// totals and downloads follow straight away. Only the practice admin can change them (database rules).
const TaxRates = {
  KEYS: { car_van: 'Car or van', motorcycle: 'Motorcycle', passenger: 'Passenger (directors/employees)' },
  editing: null,
  async draw() {
    const el = document.getElementById('set-rates'); if (!el) return;
    const { data, error } = await sb.from('tax_rates').select('*').order('year_start', { ascending: false }).order('rate_key');
    if (error) { el.innerHTML = `<p class="page-error">Could not load tax rates: ${Esc(error.message)}</p>`; return; }
    this.rows = data || [];
    const years = [...new Set(this.rows.map(r => r.tax_year))];
    const p = (v) => v == null ? '—' : `${Number(v)}p`;
    el.innerHTML = `
      <div class="pm-card-head"><h3>Tax rates (website tools)</h3><button type="button" class="btn btn-secondary btn-sm" id="rate-add">Add next tax year</button></div>
      <p class="muted-line" style="font-size:13px;margin-top:0;">HMRC approved mileage rates used by the Mileage Tracker and the calculators. Change a rate here and every user's totals and downloads update straight away. "Awaiting legislation" shows users the rate has been announced but isn't law yet.</p>
      <div id="rate-msg"></div>
      <table class="data-table data-table-compact"><thead><tr><th>Tax year</th><th>Vehicle</th><th style="text-align:right">First 10,000 miles</th><th style="text-align:right">After 10,000</th><th style="text-align:right">NIC (directors)</th><th>Status</th><th>Note</th><th></th></tr></thead><tbody>
      ${years.map(y => this.rows.filter(r => r.tax_year === y).map((r, i) => this.editing === r.id ? this.editRow(r) : `<tr${i === 0 ? ' style="border-top:2px solid var(--border)"' : ''}>
        <td>${i === 0 ? `<b>${Esc(y.replace('-', '/'))}</b>` : ''}</td><td>${Esc(this.KEYS[r.rate_key] || r.rate_key)}</td>
        <td style="text-align:right">${p(r.rate_first_pence)}</td><td style="text-align:right">${r.band_miles ? p(r.rate_after_pence) : '<span style="color:#8A94A6">no band</span>'}</td><td style="text-align:right">${p(r.nic_pence)}</td>
        <td>${r.status === 'confirmed' ? '<span class="pill pill-green">Confirmed</span>' : '<span class="pill pill-amber">Awaiting legislation</span>'}</td>
        <td style="font-size:12px;color:#4A5568;max-width:280px">${Esc(r.source_note || '')}${r.updated_by ? `<div>Updated ${Fmt.date(r.updated_at)} · ${Esc(r.updated_by)}</div>` : ''}</td>
        <td><button type="button" class="btn btn-secondary btn-sm" data-rate-edit="${r.id}">Edit</button></td></tr>`).join('')).join('')}
      </tbody></table>`;
    el.querySelectorAll('[data-rate-edit]').forEach(b => b.addEventListener('click', () => { this.editing = Number(b.dataset.rateEdit); this.draw(); }));
    const cancel = el.querySelector('#rate-cancel'); if (cancel) cancel.addEventListener('click', () => { this.editing = null; this.draw(); });
    const save = el.querySelector('#rate-save'); if (save) save.addEventListener('click', () => this.save());
    el.querySelector('#rate-add').addEventListener('click', () => this.addYear());
  },
  editRow(r) {
    const n = (id, v, step) => `<input class="input" id="${id}" type="number" step="${step || '0.01'}" min="0" value="${v == null ? '' : Number(v)}" style="width:90px;text-align:right">`;
    return `<tr style="background:#F7F8FA"><td><b>${Esc(r.tax_year.replace('-', '/'))}</b></td><td>${Esc(this.KEYS[r.rate_key] || r.rate_key)}</td>
      <td style="text-align:right">${n('rate-first', r.rate_first_pence)}</td>
      <td style="text-align:right">${r.band_miles ? n('rate-after', r.rate_after_pence) : '—'}</td>
      <td style="text-align:right">${n('rate-nic', r.nic_pence)}</td>
      <td><select class="input input-select" id="rate-status"><option value="confirmed" ${r.status === 'confirmed' ? 'selected' : ''}>Confirmed</option><option value="awaiting_legislation" ${r.status !== 'confirmed' ? 'selected' : ''}>Awaiting legislation</option></select></td>
      <td><input class="input" id="rate-note" value="${Esc(r.source_note || '')}" maxlength="300" style="min-width:200px"></td>
      <td style="white-space:nowrap"><button type="button" class="btn btn-primary btn-sm" id="rate-save">Save</button> <button type="button" class="btn btn-secondary btn-sm" id="rate-cancel">Cancel</button></td></tr>`;
  },
  msg(t, ok) { const m = document.getElementById('rate-msg'); if (m) m.innerHTML = t ? `<p class="${ok ? 'pill pill-green' : 'page-error'}" style="display:inline-block;margin:0 0 10px;">${Esc(t)}</p>` : ''; },
  async who() { const { data } = await sb.auth.getUser(); return (data && data.user && data.user.email) || 'practice'; },
  async save() {
    const v = (id) => { const e = document.getElementById(id); return !e || e.value === '' ? null : Number(e.value); };
    const first = v('rate-first');
    if (first == null || first < 0 || first > 200) { this.msg('Please enter the first rate in pence, e.g. 55.'); return; }
    const row = { rate_first_pence: first, nic_pence: v('rate-nic'), status: document.getElementById('rate-status').value,
      source_note: document.getElementById('rate-note').value.trim() || null, updated_at: new Date().toISOString(), updated_by: await this.who() };
    if (document.getElementById('rate-after')) row.rate_after_pence = v('rate-after');
    const { error } = await sb.from('tax_rates').update(row).eq('id', this.editing);
    if (error) { this.msg('Could not save: ' + error.message); return; }
    this.editing = null; await this.draw(); this.msg('Saved. Users\' totals now use the new rate.', true);
  },
  async addYear() {
    const latest = this.rows.reduce((a, r) => (!a || r.year_start > a ? r.year_start : a), null);
    if (!latest) return;
    const y = Number(latest.slice(0, 4)) + 1, key = y + '-' + String((y + 1) % 100).padStart(2, '0');
    if (!confirm(`Add tax year ${key.replace('-', '/')}? It starts as a copy of the latest rates, marked "Awaiting legislation" – then edit any rate that changes.`)) return;
    const by = await this.who();
    const copies = this.rows.filter(r => r.year_start === latest).map(r => ({ rate_key: r.rate_key, tax_year: key, year_start: `${y}-04-06`, year_end: `${y + 1}-04-05`,
      band_miles: r.band_miles, rate_first_pence: r.rate_first_pence, rate_after_pence: r.rate_after_pence, nic_pence: r.nic_pence,
      status: 'awaiting_legislation', source_note: 'Copied from ' + r.tax_year.replace('-', '/') + ' – check against HMRC', updated_by: by }));
    const { error } = await sb.from('tax_rates').insert(copies);
    if (error) { this.msg('Could not add the year: ' + error.message); return; }
    await this.draw(); this.msg(`Tax year ${key.replace('-', '/')} added.`, true);
  },
};
