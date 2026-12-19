// Accounted4Tax Practice Manager — Leads: source tabs + Mileage Tracker sign-ups (Add-on 01). Director calculator tab: js/dpc-leads.js (Add-on 02).
// Mileage data comes from mileage_admin_leads() (admin only): lead details, vehicles and business miles per month.
// Individual trips are never shown here (promised in the tracker's privacy notice).

const LeadSources = {
  active: 'ch',
  counts: null,
  async loadCounts() {
    const [ch, ml, dpc] = await Promise.all([
      sb.from('ch_report_rows').select('company_number', { count: 'exact', head: true }).eq('status', 'checked').is('printed_at', null).is('responded_at', null).is('opted_out_at', null).eq('in_area', true),
      sb.from('app_profiles').select('user_id', { count: 'exact', head: true }).eq('source_tool', 'mileage'),
      sb.from('dpc_submissions').select('id', { count: 'exact', head: true }).is('anonymised_at', null), // Add-on 02 (no count until its table exists)
    ]);
    this.counts = { ch: ch.count, mileage: ml.count, dpc: dpc.error ? null : dpc.count };
  },
  tabs() {
    const c = this.counts || {};
    const tab = (k, label, n, hint) => `<button type="button" class="btn ${this.active === k ? 'btn-primary' : 'btn-secondary'}" style="margin-left:0" data-source="${k}" title="${hint}">${label}${n == null ? '' : ` <span class="pill pill-grey" style="margin-left:6px">${n}</span>`}</button>`;
    return `<div class="page-toolbar" role="tablist" aria-label="Where the leads come from" style="flex-wrap:wrap;gap:8px;border-bottom:1px solid var(--border);padding-bottom:12px;margin-bottom:14px">
      ${tab('ch', 'Companies House (Romanian directors)', c.ch, 'Letters to print in your area')}
      ${tab('mileage', 'Mileage Tracker', c.mileage, 'People who signed up to the free mileage tracker')}
      ${tab('dpc', 'Director calculator', c.dpc, 'People who used the director salary and dividend calculator')}
    </div>`;
  },
  bind(el) {
    el.querySelectorAll('[data-source]').forEach(b => b.addEventListener('click', () => {
      if (this.active === b.dataset.source) return;
      this.active = b.dataset.source;
      LeadsPage.render();
    }));
  },
};

const MileageLeads = {
  rows: [], dnc: [],
  filter: { type: 'all', accountant: 'all', marketing: 'all', joined: 'all' },
  open: new Set(),
  TYPES: { sole_trader: 'Self-employed / CIS', ltd_director: 'Ltd director', employee: 'Employee', other: 'Other' },

  taxYearNow() { const d = new Date(), y = d.getFullYear(); return d >= new Date(y, 3, 6) ? y : y - 1; },
  tyKey(y) { return y + '-' + String((y + 1) % 100).padStart(2, '0'); },
  monthLabel(ym) { return new Date(ym + '-15').toLocaleDateString('en-GB', { month: 'short', year: '2-digit' }); },
  miles(n) { return (Math.round((n || 0) * 10) / 10).toLocaleString('en-GB', { maximumFractionDigits: 1 }); },
  yearMiles(r, key) { const m = (r.monthly_miles || {})[key] || {}; return Object.values(m).reduce((a, b) => a + Number(b || 0), 0); },

  async render() {
    const el = App.content();
    el.innerHTML = LeadSources.tabs() + '<div class="page-loading">Loading mileage tracker sign-ups…</div>';
    LeadSources.bind(el);
    const [a, b] = await Promise.all([sb.rpc('mileage_admin_leads'), sb.from('do_not_contact').select('*').order('added_at', { ascending: false })]);
    if (LeadSources.active !== 'mileage' || !location.hash.startsWith('#/leads')) return; // tab changed while loading – don't draw over it
    if (a.error) { el.innerHTML = LeadSources.tabs() + `<div class="page-error">Could not load mileage leads: ${Esc(a.error.message)}</div>`; LeadSources.bind(el); return; }
    this.rows = (a.data || []).filter(r => r.source_tool === 'mileage');
    this.dnc = b.data || [];
    this.draw();
  },

  visible() {
    const f = this.filter, now = new Date(), monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    return this.rows.filter(r =>
      (f.type === 'all' || r.user_type === f.type) &&
      (f.accountant === 'all' || String(!!r.has_accountant) === f.accountant) &&
      (f.marketing === 'all' || String(!!r.marketing_consent) === f.marketing) &&
      (f.joined === 'all' || new Date(r.joined_at) >= (f.joined === 'month' ? monthStart : new Date(now - 7 * 864e5))));
  },

  draw() {
    const el = App.content(), f = this.filter, y = this.taxYearNow(), key = this.tyKey(y), rows = this.visible();
    const sel = (id, cur, opts) => `<select class="input input-select" data-f="${id}">${opts.map(([v, l]) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
    el.innerHTML = LeadSources.tabs() + `
      <p style="margin:0 0 14px;color:#4A5568;font-size:14px">People who signed up to the free mileage tracker on the website. You see their details, vehicles and business miles per month – never their individual journeys.</p>
      <div class="page-toolbar" style="flex-wrap:wrap;gap:8px">
        ${sel('type', f.type, [['all', 'Everyone'], ['sole_trader', 'Self-employed / CIS'], ['ltd_director', 'Ltd directors'], ['employee', 'Employees'], ['other', 'Other']])}
        ${sel('accountant', f.accountant, [['all', 'Accountant: any'], ['false', 'No accountant'], ['true', 'Has an accountant']])}
        ${sel('marketing', f.marketing, [['all', 'Marketing: any'], ['true', 'Agreed to emails'], ['false', 'No emails']])}
        ${sel('joined', f.joined, [['all', 'Joined: any time'], ['week', 'Last 7 days'], ['month', 'This month']])}
        <button type="button" class="btn btn-secondary" id="ml-csv" style="margin-left:auto">Download CSV (${rows.length})</button>
      </div>
      ${rows.length ? `<table class="data-table"><thead><tr><th>Joined</th><th>Name</th><th>Contact</th><th>Type</th><th>Accountant</th><th>Emails</th><th>Vehicles</th><th style="text-align:right">Miles ${y}/${String((y + 1) % 100).padStart(2, '0')}</th><th>Last trip</th><th></th></tr></thead><tbody>
        ${rows.map(r => {
          const veh = (r.vehicles || []).filter(v => !v.archived);
          const isOpen = this.open.has(r.user_id);
          return `<tr>
            <td style="white-space:nowrap">${Fmt.date(r.joined_at)}</td>
            <td><b>${Esc(r.full_name)}</b></td>
            <td><a href="mailto:${Esc(r.email)}">${Esc(r.email)}</a>${r.phone ? `<div style="font-size:12px"><a href="tel:${Esc(r.phone)}">${Esc(r.phone)}</a></div>` : ''}</td>
            <td>${Esc(this.TYPES[r.user_type] || r.user_type)}</td>
            <td>${r.has_accountant ? 'Yes' : '<span class="pill pill-green">No</span>'}</td>
            <td>${r.marketing_consent ? '<span class="pill pill-green">Yes</span>' : '<span class="pill pill-grey">No</span>'}${r.consent_recorded_at ? `<div style="font-size:11px;color:#4A5568">${Fmt.date(r.consent_recorded_at)} · ${Esc(r.consent_wording || '')}</div>` : ''}</td>
            <td style="font-size:13px">${veh.length ? veh.map(v => `${Esc(v.name)}${v.registration ? ` <span style="color:#4A5568">${Esc(v.registration)}</span>` : ''}${v.type === 'motorcycle' ? ' (motorcycle)' : ''}${v.actual_costs_claimed ? ' <span class="pill pill-amber">actual costs</span>' : ''}`).join('<br>') : '—'}</td>
            <td style="text-align:right;font-variant-numeric:tabular-nums">${this.miles(this.yearMiles(r, key))}</td>
            <td style="white-space:nowrap">${r.last_trip_logged ? Fmt.date(r.last_trip_logged) : '—'}</td>
            <td><button type="button" class="btn btn-secondary btn-sm" data-open="${r.user_id}">${isOpen ? 'Hide' : 'Monthly miles'}</button></td>
          </tr>${isOpen ? `<tr><td colspan="10" style="background:#F7F8FA">${this.monthlyHtml(r)}</td></tr>` : ''}`;
        }).join('')}
      </tbody></table>` : '<div class="empty-state" style="padding:24px;color:#4A5568">No sign-ups match these filters yet.</div>'}
      <div class="pm-card" style="margin-top:18px">
        <div class="pm-card-head"><h3>Do not contact</h3><span class="pill pill-grey">${this.dnc.length}</span></div>
        <p style="margin:0 0 8px;font-size:13px;color:#4A5568">People who deleted their tracker account. Never email or call them about the tracker or our services.</p>
        ${this.dnc.length ? `<table class="data-table data-table-compact"><thead><tr><th>Email</th><th>Since</th></tr></thead><tbody>${this.dnc.map(d => `<tr><td>${Esc(d.email)}</td><td>${Fmt.date(d.added_at)}</td></tr>`).join('')}</tbody></table>` : '<p style="margin:0;font-size:13px">Nobody yet.</p>'}
      </div>`;
    LeadSources.bind(el);
    el.querySelectorAll('[data-f]').forEach(s => s.addEventListener('change', () => { this.filter[s.dataset.f] = s.value; this.draw(); }));
    el.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => { const id = b.dataset.open; this.open.has(id) ? this.open.delete(id) : this.open.add(id); this.draw(); }));
    document.getElementById('ml-csv').addEventListener('click', () => this.csv(rows));
  },

  monthlyHtml(r) {
    const years = Object.keys(r.monthly_miles || {}).sort().reverse();
    if (!years.length) return '<span style="font-size:13px;color:#4A5568">No trips logged yet.</span>';
    return years.map(ty => {
      const m = r.monthly_miles[ty], months = Object.keys(m).sort(), total = months.reduce((a, k) => a + Number(m[k] || 0), 0);
      return `<div style="margin:4px 0 10px"><b style="font-size:13px">Tax year ${Esc(ty.replace('-', '/'))}</b> – ${this.miles(total)} business miles
        <table class="data-table data-table-compact" style="margin-top:6px;width:auto"><thead><tr>${months.map(k => `<th style="text-align:right">${this.monthLabel(k)}</th>`).join('')}</tr></thead>
        <tbody><tr>${months.map(k => `<td style="text-align:right;font-variant-numeric:tabular-nums">${this.miles(m[k])}</td>`).join('')}</tr></tbody></table></div>`;
    }).join('');
  },

  csv(rows) {
    const y = this.taxYearNow(), key = this.tyKey(y);
    const q = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const head = ['Joined', 'Name', 'Email', 'Phone', 'Type', 'Has accountant', 'Marketing emails', 'Consent recorded', 'Consent wording version', 'Vehicles', `Business miles ${key}`, 'Monthly miles (all tax years)', 'Last trip logged'];
    const lines = [head.map(q).join(',')].concat(rows.map(r => [
      (r.joined_at || '').slice(0, 10), r.full_name, r.email, r.phone || '', this.TYPES[r.user_type] || r.user_type, r.has_accountant ? 'Yes' : 'No',
      r.marketing_consent ? 'Yes' : 'No', (r.consent_recorded_at || '').slice(0, 10), r.consent_wording || '',
      (r.vehicles || []).filter(v => !v.archived).map(v => v.name + (v.registration ? ' ' + v.registration : '')).join('; '),
      this.miles(this.yearMiles(r, key)),
      Object.keys(r.monthly_miles || {}).sort().map(ty => Object.keys(r.monthly_miles[ty]).sort().map(k => k + ': ' + r.monthly_miles[ty][k]).join('; ')).join('; '),
      (r.last_trip_logged || '').slice(0, 10),
    ].map(q).join(',')));
    const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `Mileage tracker leads ${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  },
};
