// Accounted4Tax Practice Manager — Customer due diligence (CDD) card, Onboarding tab (10 Dec 2026).
// AML Manual Appendix A (risk rating) and Appendix C (CDD checklist). Applies to clients added from 10 Dec 2026:
// for them the card shows the overdue banner, runs the sanctions/PEP checks automatically, and filing actions
// warn (never block) while CDD is not complete. Older clients can use the card too, without warnings.
// The database works out "CDD complete" and the next review date (table client_cdd, trigger client_cdd_recalc).
// Never record suspicions or SARs here.

const CDD_FROM = '2026-12-10';
const CddRisk = { low: ['Low', 36], medium_low: ['Medium/Low', 24], medium: ['Medium', 12], medium_high: ['Medium/High', 6], high: ['High', 3] };
const CddItems = {
  details: 'Name, date of birth, address, nationality, NI and UTR recorded',
  photo_id: 'Photo ID valid and not expired',
  poa: 'Proof of address dated within 3 months',
  selfie: 'Selfie holding the ID – face and details matched',
  second_check: 'Second check done (certified copy or DVS)',
  purpose: 'Purpose, services, income sources and turnover recorded',
  ltd_ch: 'Ltd: Companies House and PSC register excerpt saved',
  ltd_owners: 'Ltd: beneficial owners over 25% identified and verified',
  ltd_officers: "Ltd: officers' other appointments, registered office and PSC discrepancies checked",
  sanctions: 'UK sanctions list checked',
  pep: 'PEP question answered and internet check done',
  adverse: 'Adverse media search (English and Romanian terms)',
  risk: 'Risk rating completed',
  loe: 'Engagement letter signed',
  prev_accountant: 'Previous accountant clearance (where applicable – optional)',
};
const CDD_ORDER = ['details', 'photo_id', 'poa', 'selfie', 'second_check', 'purpose', 'ltd_ch', 'ltd_owners', 'ltd_officers', 'sanctions', 'pep', 'adverse', 'risk', 'loe', 'prev_accountant'];

const Cdd = {
  applies(c) { return !!c && String(c.created_at || '').slice(0, 10) >= CDD_FROM; },
  required(isLtd, rating) {
    let r = ['details', 'photo_id', 'poa', 'selfie', 'purpose', 'sanctions', 'pep', 'adverse', 'risk', 'loe'];
    if (['medium_high', 'high'].includes(rating)) r = r.concat('second_check');
    if (isLtd) r = r.concat('ltd_ch', 'ltd_owners', 'ltd_officers');
    return r;
  },
  progress(c, row) {
    const req = this.required(c.client_type === 'ltd', row && row.risk_rating), ck = (row && row.checklist) || {};
    let done = req.filter(k => ck[k] && ck[k].done).length, total = req.length;
    if (row && row.risk_rating === 'high') { total++; if (row.mlro_approved_at) done++; }
    return { done, total, complete: !!(row && row.cdd_complete_at) };
  },

  // Warning before filing / submitting while CDD is not complete. Resolves true to carry on.
  async confirmFiling(clientId, what) {
    try {
      const [{ data: c }, { data: row }] = await Promise.all([
        sb.from('clients').select('id,created_at,client_type').eq('id', clientId).maybeSingle(),
        sb.from('client_cdd').select('*').eq('client_id', clientId).maybeSingle(),
      ]);
      if (!c || !this.applies(c) || (row && row.cdd_complete_at)) return true;
      const p = this.progress(c, row);
      const ok = await this.dialog(`<b>CDD is not complete for this client</b><p style="margin:6px 0 14px;color:#5B6676;">${p.done} of ${p.total} checks done. Continue anyway? This will be noted in the client's records.</p>`);
      if (ok) await sb.from('qs_events').insert({ source: 'admin', event_type: 'cdd_override', client_id: clientId, payload: { what, done: p.done, total: p.total, at: new Date().toISOString() } });
      return ok;
    } catch (_) { return true; } // never stop work because the check itself failed
  },
  dialog(html) {
    return new Promise(res => {
      const o = document.createElement('div');
      o.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.35);display:flex;align-items:center;justify-content:center;z-index:9999;';
      o.innerHTML = `<div role="alertdialog" aria-modal="true" style="background:#fff;border-radius:12px;box-shadow:0 8px 30px rgba(0,0,0,.18);padding:18px 20px;width:430px;max-width:92vw;font-size:14px;">${html}
        <div style="text-align:right;"><button type="button" class="btn btn-secondary btn-sm" data-x="0">Cancel</button> <button type="button" class="btn btn-primary btn-sm" data-x="1">Continue anyway</button></div></div>`;
      const done = (v) => { o.remove(); res(v); };
      o.querySelectorAll('[data-x]').forEach(b => b.addEventListener('click', () => done(b.dataset.x === '1')));
      o.addEventListener('click', (e) => { if (e.target === o) done(false); });
      document.body.appendChild(o); o.querySelector('[data-x="1"]').focus();
    });
  },

  async fn(body) {
    const res = await sb.functions.invoke('aml-screen', { body });
    if (res.error) {
      let m = res.error.message || 'Something went wrong';
      try { const b = await res.error.context.json(); if (b.error) m = b.error; } catch (_) {}
      throw new Error(m);
    }
    return res.data;
  },

  /* ---------------- The card ---------------- */
  async render(client, el, bannerEl) {
    this.c = client; this.el = el; this.bannerEl = bannerEl;
    if (!el) return;
    el.innerHTML = '<p class="muted-line">Loading customer due diligence…</p>';
    try { await this.load(); await this.autoTicks(); this.draw(); this.autoRun(); }
    catch (e) { el.innerHTML = `<p class="page-error">Could not load CDD: ${Esc(e.message)}</p>`; }
  },

  async load() {
    const c = this.c, isLtd = c.client_type === 'ltd';
    const [row, st, loes, ppl] = await Promise.all([
      sb.from('client_cdd').select('*').eq('client_id', c.id).maybeSingle(),
      sb.from('cdd_status').select('first_paid_at,overdue').eq('client_id', c.id).maybeSingle(),
      sb.from('loes').select('status,signed_date').eq('client_id', c.id),
      isLtd ? sb.from('company_people').select('id,name,roles,control,person_client_id,resigned_on').eq('company_id', c.id).order('name') : Promise.resolve({ data: [] }),
    ]);
    if (row.error) throw row.error;
    this.row = row.data || { client_id: c.id, checklist: {} };
    this.row.checklist = this.row.checklist || {};
    this.st = st.data || null;
    this.loes = loes.data || [];
    this.people = (ppl.data || []).filter(p => !p.resigned_on);
    const ids = [c.id].concat(this.people.map(p => p.person_client_id).filter(Boolean));
    const aml = await sb.from('aml_records').select('client_id,director_name,id_type,id_verified,id_verified_date,address_type,address_verified,address_verified_date,qs_aml_request_id,created_at').in('client_id', ids);
    this.aml = aml.data || [];
    const rids = this.aml.map(a => a.qs_aml_request_id).filter(Boolean);
    const rq = rids.length ? await sb.from('qs_aml_requests').select('id,needs').in('id', rids) : { data: [] };
    this.selfieReq = new Set((rq.data || []).filter(r => !r.needs || r.needs.includes('selfie')).map(r => r.id));
    this.excerpt = null;
    if (this.row.ch_excerpt_document_id) {
      const d = await sb.from('documents').select('id,file_url,file_name,created_at').eq('id', this.row.ch_excerpt_document_id).maybeSingle();
      this.excerpt = d.data || null;
    }
  },

  // Ticks the system can prove: verified ID, signed engagement letter, beneficial owners, details on file, risk rating.
  async autoTicks() {
    const c = this.c, ck = this.row.checklist, isLtd = c.client_type === 'ltd', today = new Date().toISOString().slice(0, 10);
    let changed = false;
    const set = (k, date, note) => { if (ck[k] && (ck[k].done || ck[k].auto === false)) return; // a box you unticked yourself stays unticked
      ck[k] = { done: true, date: date || today, note, auto: true }; changed = true; };
    const mine = this.aml.filter(a => isLtd ? true : a.client_id === c.id);
    const idv = mine.find(a => a.id_verified), adv = mine.find(a => a.address_verified);
    if (idv) set('photo_id', idv.id_verified_date, `${idv.id_type || 'Photo ID'}${isLtd && idv.director_name ? ' – ' + idv.director_name : ''} – verified ${Fmt.date(idv.id_verified_date || idv.created_at)}`);
    if (idv && idv.qs_aml_request_id && this.selfieReq.has(idv.qs_aml_request_id)) set('selfie', idv.id_verified_date, 'From the ID upload (selfie with the ID)');
    if (adv) set('poa', adv.address_verified_date, `${adv.address_type || 'Proof of address'} – verified ${Fmt.date(adv.address_verified_date || adv.created_at)}`);
    const signed = this.loes.filter(l => l.status === 'signed').sort((a, b) => String(b.signed_date).localeCompare(String(a.signed_date)))[0];
    if (signed) set('loe', signed.signed_date, `Signed ${Fmt.date(signed.signed_date)} – ticked automatically`);
    const hasDetails = isLtd ? c.company_name && c.crn && c.address : c.full_name && c.date_of_birth && c.address && c.ni_number && c.utr;
    if (hasDetails) set('details', today, 'All details on the client record');
    if (this.row.risk_rating && String(this.row.risk_rating_reasons || this.row.risk_reasons || '').trim()) set('risk', today, 'Rating and reasons recorded');
    if (isLtd && this.excerpt) set('ltd_ch', String(this.excerpt.created_at).slice(0, 10), 'Companies House excerpt saved');
    if (isLtd) {
      const owners = this.people.filter(p => (p.roles || []).includes('psc'));
      const ok = owners.filter(p => p.person_client_id && this.aml.some(a => a.client_id === p.person_client_id && a.id_verified));
      this.ownersNote = owners.length ? `${ok.length} of ${owners.length} verified` : 'No PSCs listed at Companies House';
      if (owners.length && ok.length === owners.length) set('ltd_owners', today, `${ok.length} of ${owners.length} verified`);
    }
    if (changed) await this.save({}, true);
  },

  async save(patch, quiet) {
    Object.assign(this.row, patch);
    const r = this.row;
    const { data, error } = await sb.from('client_cdd').upsert({ client_id: this.c.id, risk_rating: r.risk_rating || null, risk_reasons: r.risk_reasons || null,
      checklist: r.checklist || {}, mlro_approved_at: r.mlro_approved_at || null, mlro_reason: r.mlro_reason || null,
      next_review_date: r.next_review_date || null, next_review_manual: !!r.next_review_manual }, { onConflict: 'client_id' }).select('*').single();
    if (error) { if (!quiet) alert('Could not save: ' + error.message); return; }
    this.row = data; this.row.checklist = this.row.checklist || {};
  },

  // Screening runs by itself for new clients (first time, and again once a review is due); the excerpt is saved once.
  async autoRun() {
    const c = this.c, r = this.row, today = new Date().toISOString().slice(0, 10);
    if (!this.applies(c) || this._ran) return; this._ran = true;
    try {
      if (c.client_type === 'ltd' && c.ch_snapshot && !r.ch_excerpt_document_id) { await this.fn({ action: 'ch_excerpt', client_id: c.id }); await this.reload(); }
      const due = r.next_review_date && r.next_review_date <= today && (!r.screening_run_at || r.screening_run_at.slice(0, 10) < r.next_review_date);
      if (!r.screening_run_at || due) { await this.fn({ action: 'screen', client_id: c.id }); await this.reload(); }
    } catch (e) { this.err = e.message; this.draw(); }
  },
  async reload() { await this.load(); await this.autoTicks(); this.draw(); },

  draw() {
    const c = this.c, r = this.row, ck = r.checklist, isLtd = c.client_type === 'ltd', applies = this.applies(c);
    const p = this.progress(c, r), req = this.required(isLtd, r.risk_rating);
    const paid = this.st && this.st.first_paid_at;
    // Overdue banner (top of the Onboarding tab)
    if (this.bannerEl) {
      const od = applies && this.st && this.st.overdue;
      const days = paid ? Math.floor((Date.now() - new Date(paid)) / 864e5) : 0;
      const rev = applies && p.complete && r.next_review_date && r.next_review_date <= new Date().toISOString().slice(0, 10);
      this.bannerEl.hidden = !(od || rev);
      this.bannerEl.innerHTML = od ? `<b>CDD overdue.</b> Paid ${Fmt.date(paid)} – ${days} days ago, and CDD is still not complete. Complete it, or refund and close the client (Manual 5.9).`
        : rev ? `<b>CDD review due.</b> The review date was ${Fmt.date(r.next_review_date)}. Re-check the items below and update the risk rating.` : '';
    }
    const head = p.complete
      ? `<span class="pill pill-green">CDD complete ${Fmt.date(r.cdd_complete_at)}</span> <span class="muted-line" style="font-size:12.5px;">Risk: ${Esc((CddRisk[r.risk_rating] || ['–'])[0])} · next review ${Fmt.date(r.next_review_date)}</span>`
      : `<span class="pill pill-amber">Not complete – ${p.done} of ${p.total} done</span> <span class="muted-line" style="font-size:12.5px;">${paid ? 'Paid ' + Fmt.date(paid) + ' · ' : ''}client added ${Fmt.date(c.created_at)}${applies ? '' : ' · optional (added before 10 Dec 2026)'}</span>`;
    const rowHtml = (k) => {
      const it = ck[k] || {}, need = req.includes(k), opt = k === 'prev_accountant';
      if (!need && !opt) {
        if (k === 'second_check') return `<div class="cdd-row opt"><input type="checkbox" disabled aria-label="${Esc(CddItems[k])}"><span>${Esc(CddItems[k])}<span class="note">Only needed for Medium/High or High</span></span><span></span></div>`;
        return '';
      }
      let note = it.note ? Esc(it.note) : '';
      if (k === 'ltd_owners' && !it.done && this.ownersNote) note = Esc(this.ownersNote);
      if ((k === 'sanctions' || k === 'pep') && !it.done) note = this.screenNote();
      const label = k === 'details' && isLtd ? "Company details, registered office and the contact's details recorded" : CddItems[k];
      return `<div class="cdd-row${opt ? ' opt' : ''}"><input type="checkbox" data-ck="${k}" ${it.done ? 'checked' : ''} aria-label="${Esc(label)}"><span>${Esc(label)}${note ? `<span class="note">${note}</span>` : ''}${k === 'adverse' ? `<span class="note"><input data-cknote="${k}" value="${Esc(it.search || '')}" placeholder="search terms / result" class="cdd-in"></span>` : ''}</span><input type="date" data-ckdate="${k}" value="${Esc(it.date || '')}" aria-label="Date"></div>`;
    };
    const riskOpts = ['', ...Object.keys(CddRisk)].map(k => `<option value="${k}" ${r.risk_rating === k || (!r.risk_rating && !k) ? 'selected' : ''}>${k ? CddRisk[k][0] : 'Choose…'}</option>`).join('');
    const reviewLine = r.next_review_date ? `Next review: <b>${Fmt.date(r.next_review_date)}</b>${r.next_review_manual ? ' (set by you)' : r.risk_rating ? ` (${CddRisk[r.risk_rating][1]} months)` : ''}` : r.risk_rating ? 'Next review: set when CDD is complete' : '';
    this.el.innerHTML = `
      <div class="cdd-head"><h3 style="margin:0;">Customer due diligence (CDD)</h3><span>${head}</span></div>
      ${this.err ? `<p class="page-error" style="margin:8px 0 0;">${Esc(this.err)}</p>` : ''}
      <div class="cdd-grid">
        <div class="cdd-box">
          <h4>Risk rating (Appendix A)</h4>
          <select class="cdd-sel" id="cdd-risk" aria-label="Risk rating">${riskOpts}</select>
          <span class="muted-line" style="font-size:12.5px;margin-left:8px;">${reviewLine} ${r.risk_rating ? '<button type="button" class="btn-link" id="cdd-rev-btn">change</button>' : ''}</span>
          <div id="cdd-rev-edit" hidden style="margin-top:6px;font-size:13px;">Review on <input type="date" id="cdd-rev-date" value="${Esc(r.next_review_date || '')}"> <button type="button" class="btn btn-secondary btn-sm" id="cdd-rev-save">Save</button> ${r.next_review_manual ? '<button type="button" class="btn-link" id="cdd-rev-auto">use the standard date</button>' : ''}</div>
          <p style="margin:10px 0 4px;font-size:13px;font-weight:600;">Reasons</p>
          <textarea rows="3" id="cdd-reasons" placeholder="Business type, where the money comes from, countries, who owns and controls it…">${Esc(r.risk_reasons || '')}</textarea>
          ${r.risk_rating === 'high' ? `<div class="cdd-mlro"><b>MLRO approval (required for High)</b><div style="display:flex;gap:8px;margin-top:6px;flex-wrap:wrap;"><input type="date" id="cdd-mlro-date" value="${Esc(r.mlro_approved_at || '')}" aria-label="MLRO approval date"><input id="cdd-mlro-reason" class="cdd-in" style="flex:1;min-width:180px;" value="${Esc(r.mlro_reason || '')}" placeholder="Why you accept this client"></div></div>`
            : '<p class="muted-line" style="font-size:12px;margin:6px 0 0;">Medium/High or High → "Second check done" becomes required. High → MLRO approval (date + reason) appears here and is required.</p>'}
          ${isLtd ? this.ltdHtml() : ''}
          ${this.screenHtml()}
        </div>
        <div class="cdd-box">
          <h4>Checklist (Appendix C)</h4>
          ${CDD_ORDER.map(rowHtml).join('')}
        </div>
      </div>
      <div class="cdd-sar">Never record suspicions or SARs here, in the portal or in the client's Drive folder – use the restricted SAR folder only.</div>`;
    this.wire();
  },

  ltdHtml() {
    const ex = this.excerpt;
    const verified = (p) => p.person_client_id && this.aml.find(a => a.client_id === p.person_client_id && a.id_verified);
    return `<h4 style="margin-top:16px;">Companies House (Ltd)</h4>
      <div style="font-size:13.5px;">${ex ? `📄 <button type="button" class="btn-link" id="cdd-ex-open">Companies House + PSC excerpt – ${Fmt.date(ex.created_at)}.pdf</button> <span class="muted-line">· practice only</span> <button type="button" class="btn-link" id="cdd-ex-new">save a new one</button>`
        : this.c.ch_snapshot ? '<button type="button" class="btn btn-secondary btn-sm" id="cdd-ex-new">Save Companies House excerpt</button>' : '<span class="muted-line">Refresh the Companies House details on this client first.</span>'}</div>
      ${this.people.length ? `<table class="cdd-own">${this.people.map(p => { const v = verified(p); const roles = (p.roles || []).map(x => PmRole[x] === 'Person with significant control' ? 'PSC' : PmRole[x] || x).join(' · ');
        return `<tr><td><b>${p.person_client_id ? `<a href="#/clients/${p.person_client_id}">${Esc(p.name)}</a>` : Esc(p.name)}</b><div class="muted-line" style="font-size:12px;">${Esc(roles)}${(p.control || []).length ? ' · ' + Esc(p.control.join('; ')) : ''}</div></td>
          <td style="text-align:right;">${v ? `<span class="pill pill-green">ID verified ${Fmt.date(v.id_verified_date || v.created_at)}</span>` : `<span class="pill pill-amber">ID not verified</span>${p.person_client_id ? '' : '<div class="muted-line" style="font-size:11.5px;">Request it in Identity checks above</div>'}`}</td></tr>`; }).join('')}</table>` : ''}`;
  },

  screenRes() { return (this.row.screening && this.row.screening.results) || []; },
  screenNote() {
    const R = this.screenRes();
    if (!this.row.screening_run_at) return this.applies(this.c) ? 'Checking with dilisense…' : 'Run the dilisense check on the left';
    const hits = R.filter(x => x.total_hits);
    const open = hits.filter(x => !x.decision).length, match = hits.filter(x => x.decision === 'match').length;
    return match ? '<span style="color:#B42318;">Confirmed match – rate High, get MLRO approval; do not act if it is a sanctions match</span>' : open ? `${open} possible match${open === 1 ? '' : 'es'} to review on the left` : '';
  },
  screenHtml() {
    const r = this.row, R = this.screenRes();
    const rec = (x, i) => x.total_hits ? `<details class="cdd-hit"${x.decision ? '' : ' open'}><summary><b>${Esc(x.name)}</b> ${x.role ? `<span class="muted-line">· ${Esc(x.role)}</span>` : ''} – <span class="pill ${x.decision === 'not' ? 'pill-green' : x.decision === 'match' ? 'pill-red' : 'pill-amber'}">${x.decision === 'not' ? 'Not this person' : x.decision === 'match' ? 'Confirmed match' : x.total_hits + ' possible match' + (x.total_hits === 1 ? '' : 'es')}</span></summary>
        <ul>${(x.records || []).map(h => `<li><b>${Esc(h.name)}</b> · ${Esc(h.source_type || '')}${h.pep_type ? ' (' + Esc(h.pep_type) + ')' : ''}${h.source_id ? ' · ' + Esc(h.source_id) : ''}${(h.date_of_birth || []).length ? ' · born ' + Esc(h.date_of_birth.join(', ')) : ''}${(h.citizenship || []).length ? ' · ' + Esc(h.citizenship.join(', ')) : ''}${(h.positions || []).length ? '<br><span class="muted-line">' + Esc(h.positions.join('; ')) + '</span>' : ''}</li>`).join('')}</ul>
        <button type="button" class="btn btn-secondary btn-sm" data-hit="${i}" data-d="not">Not this person</button> <button type="button" class="btn btn-danger-outline btn-sm" data-hit="${i}" data-d="match">Confirmed match</button></details>`
      : `<div class="cdd-clear"><b>${Esc(x.name)}</b>${x.role ? ` <span class="muted-line">· ${Esc(x.role)}</span>` : ''} – <span class="pill pill-green">No matches</span></div>`;
    return `<h4 style="margin-top:16px;">Sanctions and PEP checks (dilisense)</h4>
      ${r.screening_run_at ? `<p class="muted-line" style="font-size:12px;margin:0 0 6px;">Checked ${Fmt.date(r.screening_run_at)} – UK, EU, UN and US sanctions, PEPs and criminal lists.</p>${R.map(rec).join('')}`
        : `<p class="muted-line" style="font-size:12.5px;margin:0 0 6px;">${this.applies(this.c) ? 'Running…' : 'Not checked yet.'}</p>`}
      <button type="button" class="btn btn-secondary btn-sm" id="cdd-screen" style="margin-top:6px;">${r.screening_run_at ? 'Check again' : 'Run check'}</button>
      <p class="muted-line" style="font-size:11.5px;margin:6px 0 0;">Adverse media is not covered – search Google in English and Romanian and tick it on the right.</p>`;
  },

  wire() {
    const el = this.el, $ = (id) => el.querySelector('#' + id), ck = this.row.checklist, today = new Date().toISOString().slice(0, 10);
    el.querySelectorAll('[data-ck]').forEach(b => b.addEventListener('change', async () => {
      const k = b.dataset.ck; ck[k] = b.checked ? { ...(ck[k] || {}), done: true, date: (ck[k] && ck[k].date) || today, auto: false } : { ...(ck[k] || {}), done: false, auto: false };
      await this.save({}); this.draw();
    }));
    el.querySelectorAll('[data-ckdate]').forEach(i => i.addEventListener('change', async () => { const k = i.dataset.ckdate; ck[k] = { ...(ck[k] || {}), date: i.value || null }; await this.save({}); }));
    el.querySelectorAll('[data-cknote]').forEach(i => i.addEventListener('change', async () => { const k = i.dataset.cknote; ck[k] = { ...(ck[k] || {}), search: i.value.trim() }; await this.save({}); }));
    $('cdd-risk').addEventListener('change', async (e) => { await this.save({ risk_rating: e.target.value || null }); await this.autoTicks(); this.draw(); });
    $('cdd-reasons').addEventListener('change', async (e) => { await this.save({ risk_reasons: e.target.value.trim() || null }); await this.autoTicks(); this.draw(); });
    const md = $('cdd-mlro-date'), mr = $('cdd-mlro-reason');
    if (md) md.addEventListener('change', async () => { await this.save({ mlro_approved_at: md.value || null }); this.draw(); });
    if (mr) mr.addEventListener('change', async () => { await this.save({ mlro_reason: mr.value.trim() || null }); });
    const rb = $('cdd-rev-btn'); if (rb) rb.addEventListener('click', () => { $('cdd-rev-edit').hidden = false; });
    const rs = $('cdd-rev-save'); if (rs) rs.addEventListener('click', async () => { const v = $('cdd-rev-date').value; await this.save({ next_review_date: v || null, next_review_manual: !!v }); this.draw(); });
    const ra = $('cdd-rev-auto'); if (ra) ra.addEventListener('click', async () => { await this.save({ next_review_date: null, next_review_manual: false }); this.draw(); });
    const busy = async (btn, fn) => { btn.disabled = true; const t = btn.textContent; btn.textContent = 'Working…'; this.err = null; try { await fn(); await this.reload(); } catch (e) { this.err = e.message; btn.disabled = false; btn.textContent = t; this.draw(); } };
    const sc = $('cdd-screen'); if (sc) sc.addEventListener('click', () => busy(sc, () => this.fn({ action: 'screen', client_id: this.c.id })));
    const xn = $('cdd-ex-new'); if (xn) xn.addEventListener('click', () => busy(xn, () => this.fn({ action: 'ch_excerpt', client_id: this.c.id })));
    const xo = $('cdd-ex-open'); if (xo) xo.addEventListener('click', () => pmPreview(this.excerpt.file_url, 'Companies House excerpt.pdf'));
    el.querySelectorAll('[data-hit]').forEach(b => b.addEventListener('click', async () => {
      const s = JSON.parse(JSON.stringify(this.row.screening || {})), x = (s.results || [])[Number(b.dataset.hit)]; if (!x) return;
      x.decision = b.dataset.d; x.decided_at = new Date().toISOString();
      const hits = s.results.filter(y => y.total_hits);
      const { error } = await sb.from('client_cdd').update({ screening: s }).eq('client_id', this.c.id);
      if (error) { alert('Could not save: ' + error.message); return; }
      this.row.screening = s;
      if (hits.every(y => y.decision === 'not')) {
        for (const k of ['sanctions', 'pep']) if (!(ck[k] && ck[k].done)) ck[k] = { done: true, date: today, note: `dilisense: possible matches reviewed – not the client`, auto: true };
        await this.save({});
      } else if (b.dataset.d === 'match') {
        for (const k of ['sanctions', 'pep']) if (ck[k] && ck[k].auto) ck[k] = { done: false };
        await this.save({});
      }
      this.draw();
    }));
  },
};
