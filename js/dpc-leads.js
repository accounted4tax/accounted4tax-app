// Accounted4Tax Practice Manager — Leads › Director calculator (Add-on 02, 19 Dec 2026).
// Requests from the website's director salary and dividend calculator (table dpc_submissions, admin only by database rules).
// Free route = the person agreed to marketing emails; £20 route = paid, no marketing (and £20 credit if they become a client).
// PDF and Resend go through the dpc Edge Function (the PDF is rebuilt from the saved results; it is never stored).

const DpcLeads = {
  rows: [],
  filter: { route: 'all', status: 'all', quote: 'all' },
  ROUTES: { free_marketing: 'Free (agreed to emails)', paid_no_marketing: 'Paid £20 (no marketing)' },
  STATUS: { new: 'New', pending_payment: 'Waiting for payment', ready: 'Ready to send', sent: 'Sent', failed: 'Email failed', expired: 'Checkout not finished' },
  money(n) { return n == null ? '—' : '£' + Math.round(Number(n)).toLocaleString('en-GB'); },

  async call(body) {
    const res = await sb.functions.invoke('dpc', { body });
    if (res.error) {
      let m = res.error.message || 'Something went wrong';
      try { const b = await res.error.context.json(); if (b.error) m = b.error.message; } catch (_) {}
      throw new Error(m);
    }
    return res.data;
  },

  async render() {
    const el = App.content();
    el.innerHTML = LeadSources.tabs() + '<div class="page-loading">Loading director calculator requests…</div>';
    LeadSources.bind(el);
    const { data, error } = await sb.from('dpc_submissions')
      .select('id,created_at,last_contact_at,first_name,email,route,marketing_consented,consent_wording_version,consented_at,unsubscribed_at,status,paid_at,amount_paid_pence,results,quote_included,quote_total_from,quote_lines,formal_quote_requested_at,credit_available,became_client_at,email_sent_at,send_error,anonymised_at')
      .order('created_at', { ascending: false }).limit(1000);
    if (LeadSources.active !== 'dpc' || !location.hash.startsWith('#/leads')) return;
    if (error) {
      const notYet = /dpc_submissions|does not exist|schema cache/i.test(error.message);
      el.innerHTML = LeadSources.tabs() + (notYet ? '<div class="empty-state" style="padding:24px;color:#4A5568">The director calculator is not switched on yet (its database tables have not been created).</div>' : `<div class="page-error">Could not load requests: ${Esc(error.message)}</div>`);
      LeadSources.bind(el); return;
    }
    this.rows = data || [];
    this.draw();
  },

  visible() {
    const f = this.filter;
    return this.rows.filter(r =>
      (f.route === 'all' || r.route === f.route) &&
      (f.status === 'all' || r.status === f.status) &&
      (f.quote === 'all' || (f.quote === 'yes' ? !!r.formal_quote_requested_at : !r.formal_quote_requested_at)));
  },

  draw() {
    const el = App.content(), f = this.filter, rows = this.visible();
    const sel = (id, cur, opts) => `<select class="input input-select" data-f="${id}">${opts.map(([v, l]) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
    el.innerHTML = LeadSources.tabs() + `
      <p style="margin:0 0 14px;color:#4A5568;font-size:14px">People who used the director salary and dividend calculator on the website. Only email marketing to people on the free route who have not unsubscribed and are not on the do-not-contact list. You can always reply to anyone who contacts you.</p>
      <div class="page-toolbar" style="flex-wrap:wrap;gap:8px">
        ${sel('route', f.route, [['all', 'Route: any'], ['free_marketing', 'Free (emails agreed)'], ['paid_no_marketing', 'Paid £20 (no marketing)']])}
        ${sel('status', f.status, [['all', 'Status: any'], ['sent', 'Sent'], ['pending_payment', 'Waiting for payment'], ['failed', 'Email failed'], ['expired', 'Checkout not finished']])}
        ${sel('quote', f.quote, [['all', 'Quote request: any'], ['yes', 'Asked for a quote'], ['no', 'No quote request']])}
        <button type="button" class="btn btn-secondary" id="dpc-csv" style="margin-left:auto">Download CSV (${rows.length})</button>
      </div>
      ${rows.length ? `<table class="data-table"><thead><tr><th>Date</th><th>Name</th><th>Route</th><th>Status</th><th style="text-align:right">Salary</th><th style="text-align:right">Dividends</th><th style="text-align:right">Fees from</th><th>Quote</th><th>Client</th><th></th></tr></thead><tbody>
        ${rows.map(r => {
          const rec = (r.results || {}).recommended || {};
          const emails = r.route === 'free_marketing' ? (r.unsubscribed_at ? '<span class="pill pill-grey">Unsubscribed</span>' : '<span class="pill pill-green">Emails OK</span>') : '<span class="pill pill-grey">No marketing</span>';
          const paid = r.route === 'paid_no_marketing' ? (r.paid_at ? `<div style="font-size:11px;color:#4A5568">Paid ${this.money((r.amount_paid_pence || 0) / 100)} · ${Fmt.date(r.paid_at)}${r.credit_available ? ' · £20 credit due' : ''}</div>` : '<div style="font-size:11px;color:#4A5568">Not paid</div>') : '';
          const st = r.status === 'sent' ? 'pill-green' : r.status === 'failed' ? 'pill-red' : r.status === 'pending_payment' ? 'pill-amber' : 'pill-grey';
          return `<tr>
            <td style="white-space:nowrap">${Fmt.date(r.created_at)}</td>
            <td>${r.anonymised_at ? '<i>Removed after 2 years</i>' : `<b>${Esc(r.first_name || '')}</b><div style="font-size:12px"><a href="mailto:${Esc(r.email || '')}">${Esc(r.email || '')}</a></div>`}</td>
            <td style="font-size:13px">${Esc(this.ROUTES[r.route] || r.route)}<div>${emails}</div>${paid}</td>
            <td><span class="pill ${st}">${Esc(this.STATUS[r.status] || r.status)}</span>${r.send_error ? `<div class="page-error" style="font-size:11px">${Esc(r.send_error)}</div>` : ''}</td>
            <td style="text-align:right;font-variant-numeric:tabular-nums">${this.money(rec.salary)}</td>
            <td style="text-align:right;font-variant-numeric:tabular-nums">${this.money(rec.dividends)}</td>
            <td style="text-align:right;font-variant-numeric:tabular-nums">${r.quote_included ? this.money(r.quote_total_from) : '—'}</td>
            <td>${r.formal_quote_requested_at ? `<span class="pill pill-green">Asked</span><div style="font-size:11px;color:#4A5568">${Fmt.date(r.formal_quote_requested_at)}</div>` : '—'}</td>
            <td><label style="font-size:13px;display:flex;gap:6px;align-items:center"><input type="checkbox" data-client="${r.id}" ${r.became_client_at ? 'checked' : ''} ${r.anonymised_at ? 'disabled' : ''}> Client</label></td>
            <td style="white-space:nowrap">${r.anonymised_at ? '' : `<button type="button" class="btn btn-secondary btn-sm" data-pdf="${r.id}">PDF</button> <button type="button" class="btn btn-secondary btn-sm" data-resend="${r.id}" ${r.route === 'paid_no_marketing' && !r.paid_at ? 'disabled' : ''}>Resend</button>`}</td>
          </tr>`;
        }).join('')}
      </tbody></table>` : '<div class="empty-state" style="padding:24px;color:#4A5568">No requests match these filters yet.</div>'}`;
    LeadSources.bind(el);
    el.querySelectorAll('[data-f]').forEach(s => s.addEventListener('change', () => { this.filter[s.dataset.f] = s.value; this.draw(); }));
    el.querySelectorAll('[data-pdf]').forEach(b => b.addEventListener('click', async () => {
      b.disabled = true; const t = b.textContent; b.textContent = '…';
      try {
        const r = await this.call({ action: 'pdf', id: b.dataset.pdf });
        const bytes = Uint8Array.from(atob(r.pdf), c => c.charCodeAt(0)), a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' })); a.download = 'Director pay report.pdf';
        document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      } catch (e) { alert(e.message); }
      b.disabled = false; b.textContent = t;
    }));
    el.querySelectorAll('[data-resend]').forEach(b => b.addEventListener('click', async () => {
      if (!confirm('Send the results email and PDF to this person again?')) return;
      b.disabled = true;
      try { await this.call({ action: 'resend', id: b.dataset.resend }); alert('Sent.'); } catch (e) { alert(e.message); }
      this.render();
    }));
    el.querySelectorAll('[data-client]').forEach(c => c.addEventListener('change', async () => {
      try { await this.call({ action: 'mark_client', id: c.dataset.client, value: c.checked }); } catch (e) { alert(e.message); c.checked = !c.checked; }
    }));
    document.getElementById('dpc-csv').addEventListener('click', () => this.csv(rows));
  },

  csv(rows) {
    const q = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const head = ['Date', 'First name', 'Email', 'Route', 'Marketing emails OK', 'Consent wording', 'Consent date', 'Unsubscribed', 'Status', 'Paid', 'Salary', 'Dividends', 'Take-home', 'Fees from', 'Services', 'Quote requested', 'Client', 'Last contact'];
    const lines = [head.map(q).join(',')].concat(rows.filter(r => !r.anonymised_at).map(r => {
      const rec = (r.results || {}).recommended || {};
      return [(r.created_at || '').slice(0, 10), r.first_name, r.email, this.ROUTES[r.route] || r.route,
        r.route === 'free_marketing' && r.marketing_consented && !r.unsubscribed_at ? 'Yes' : 'No', r.consent_wording_version || '', (r.consented_at || '').slice(0, 10), (r.unsubscribed_at || '').slice(0, 10),
        this.STATUS[r.status] || r.status, r.paid_at ? (r.amount_paid_pence || 0) / 100 : '', rec.salary ?? '', rec.dividends ?? '', rec.net ?? '', r.quote_total_from ?? '',
        (r.quote_lines || []).map(l => l.service).join('; '), (r.formal_quote_requested_at || '').slice(0, 10), r.became_client_at ? 'Yes' : '', (r.last_contact_at || '').slice(0, 10)].map(q).join(',');
    }));
    const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `Director calculator leads ${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  },
};

// Settings › General tax rates (rates_general): salary, dividend, NI and Corporation Tax rates by tax year.
// Used by the director calculator now and by later add-ons. Never written into the add-ons' code.
const GeneralRates = {
  year: null, rows: [],
  async draw() {
    const el = document.getElementById('set-general-rates'); if (!el) return;
    const { data, error } = await sb.from('rates_general').select('*').order('tax_year', { ascending: false }).order('rate_key');
    if (error) {
      const notYet = /rates_general|does not exist|schema cache/i.test(error.message);
      el.innerHTML = `<div class="pm-card-head"><h3>General tax rates (salary, dividends, NI, Corporation Tax)</h3></div>${notYet ? '<p class="muted-line">Not set up yet – the table is created when the director calculator is switched on.</p>' : `<p class="page-error">Could not load: ${Esc(error.message)}</p>`}`;
      return;
    }
    this.rows = data || [];
    const years = [...new Set(this.rows.map(r => r.tax_year))];
    if (!this.year || !years.includes(this.year)) this.year = years[0];
    const list = this.rows.filter(r => r.tax_year === this.year);
    const shown = (r) => r.unit === 'pct' ? `${Number(r.value)}%` : r.unit === 'gbp' ? '£' + Number(r.value).toLocaleString('en-GB') : String(Number(r.value));
    el.innerHTML = `
      <div class="pm-card-head"><h3>General tax rates (salary, dividends, NI, Corporation Tax)</h3>
        <select class="input input-select" id="gr-year" style="width:auto">${years.map(y => `<option ${y === this.year ? 'selected' : ''}>${Esc(y)}</option>`).join('')}</select></div>
      <p class="muted-line" style="font-size:13px;margin-top:0">Used by the director salary and dividend calculator on the website. Change a figure here and the next calculation uses it straight away.</p>
      <table class="data-table data-table-compact"><thead><tr><th>Rate</th><th style="text-align:right">Value</th><th>Status</th><th>Note</th><th></th></tr></thead><tbody>
      ${list.map(r => `<tr><td>${Esc(r.label)}<div style="font-size:11px;color:#4A5568">${Esc(r.rate_key)}</div></td>
        <td style="text-align:right;font-variant-numeric:tabular-nums"><span data-show="${r.id}">${shown(r)}</span><input class="input" data-edit="${r.id}" value="${Esc(String(Number(r.value)))}" style="width:110px;display:none;text-align:right"></td>
        <td>${r.status === 'confirmed' ? '<span class="pill pill-green">Confirmed</span>' : `<span class="pill pill-amber">${Esc(r.status)}</span>`}</td>
        <td style="font-size:12px;color:#4A5568">${Esc(r.source_note || '')}${r.updated_by ? `<div>Updated ${Fmt.date(r.updated_at)} · ${Esc(r.updated_by)}</div>` : ''}</td>
        <td><button type="button" class="btn btn-secondary btn-sm" data-ed="${r.id}">Change</button></td></tr>`).join('')}
      </tbody></table>`;
    document.getElementById('gr-year').addEventListener('change', (e) => { this.year = e.target.value; this.draw(); });
    el.querySelectorAll('[data-ed]').forEach(b => b.addEventListener('click', async () => {
      const id = b.dataset.ed, inp = el.querySelector(`[data-edit="${id}"]`), span = el.querySelector(`[data-show="${id}"]`);
      if (inp.style.display === 'none') { inp.style.display = ''; span.style.display = 'none'; b.textContent = 'Save'; inp.focus(); return; }
      const v = Number(String(inp.value).replace(/[£,%\s]/g, ''));
      if (!Number.isFinite(v)) { alert('Please enter a number.'); return; }
      b.disabled = true;
      const { data: u } = await sb.auth.getUser();
      const { error: e } = await sb.from('rates_general').update({ value: v, updated_at: new Date().toISOString(), updated_by: (u && u.user && u.user.email) || 'Practice Manager' }).eq('id', id);
      if (e) alert('Could not save: ' + e.message);
      this.draw();
    }));
  },
};
