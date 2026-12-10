// Accounted4Tax Practice Manager — Identity checks (CDD) panel on the client page.
// One row per person: the contact, plus every director and PSC from Companies House.
// "Request ID" emails that person a secure upload link (photo ID, selfie with the ID, proof of address).
// When documents arrive: "Review" shows them; "Verified" saves an AML record; "Not accepted" emails a new link with the reason.
// Everything runs through the Supabase Edge Function "aml" (shared with the Quotes app).

const AmlRoleLabel = { individual: 'Client', director: 'Director', psc: 'PSC', director_psc: 'Director + PSC' };
const AmlStatus = {
  none:      { t: 'Not requested', c: 'pill-grey' },
  requested: { t: 'Link sent', c: 'pill-amber' },
  received:  { t: 'Received – review', c: 'pill-amber' },
  verified:  { t: 'CDD verified', c: 'pill-green' },
  rejected:  { t: 'Not accepted', c: 'pill-red' },
};

const AmlVia = { whatsapp: 'WhatsApp', email: 'Email', post: 'Post', in_person: 'In person', other: 'Other' };
const AmlItemLabel = { photo_id: 'Photo ID', selfie: 'Selfie', proof_of_address: 'Proof of address' };
const AmlIdKinds = [['passport', 'Passport'], ['driving_licence', 'UK or EEA photocard driving licence (full)'], ['national_id', 'National identity card with photo'],
  ['cis4', 'Photographic CIS4 registration card'], ['firearms', 'Firearms or shotgun certificate'], ['residence_permit', 'Home Office residence permit']];
const AmlPoaKinds = [['bank', 'Bank or building society statement', 'm3'], ['utility', 'Utility bill (gas, electricity, satellite TV, landline)', 'm3'],
  ['council_tax', 'Council tax bill', 'ct_year'], ['mortgage', 'Mortgage statement', 'm13'], ['solicitor', "Solicitor's letter / Land Registry", 'm3'],
  ['tenancy', 'Rent card or tenancy agreement', 'm12'], ['hmrc', 'HMRC Self Assessment letter or tax demand', 'tax_year'], ['benefits', 'Benefits letter', 'none'],
  ['nhs', 'Electoral register, NHS card or GP letter', 'none'], ['driving_licence', 'Full UK driving licence (if not used as photo ID)', 'none']];

const ClientAmlPanel = {
  async render(clientId, containerEl) {
    this.clientId = clientId; this.containerEl = containerEl;
    containerEl.innerHTML = `<p class="muted-line">Loading identity checks…</p>`;
    try {
      this.data = await this.call({ action: 'people', client_id: clientId });
      this.draw();
    } catch (err) {
      containerEl.innerHTML = `<p class="page-error">Could not load identity checks: ${this.esc(err.message)}</p>`;
    }
  },

  esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); },

  async call(body) {
    const res = await sb.functions.invoke('aml', { body });
    if (res.error) {
      let m = res.error.message || 'Something went wrong';
      try { const b = await res.error.context.json(); if (b.error) m = b.error.message; } catch (_) {}
      throw new Error(m);
    }
    return res.data;
  },

  draw() {
    const d = this.data, esc = this.esc.bind(this);
    const overall = AmlStatus[d.client.aml_status === 'not_requested' ? 'none' : d.client.aml_status] || AmlStatus.none;
    this.containerEl.innerHTML = `
      <div class="panel-header-row" style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
        <span>Overall: <span class="pill ${overall.c}">${overall.t}</span>
          ${d.client.aml_status !== 'verified' ? '<span class="muted-line" style="font-size:12px;margin-left:6px;">Do not start work until CDD is verified.</span>' : ''}</span>
        <button type="button" class="btn btn-secondary btn-sm" id="aml-add">+ Add person</button>
      </div>
      <div style="overflow-x:auto;">
      <table class="data-table" style="width:100%;font-size:13px;">
        <thead><tr><th>Person</th><th>Role</th><th>Email</th><th>Status</th><th></th></tr></thead>
        <tbody>
          ${d.people.map((p, i) => {
            const st = AmlStatus[p.request ? p.request.status : 'none'] || AmlStatus.none;
            const when = p.request ? (p.request.verified_at || p.request.received_at || p.request.requested_at) : null;
            const actions = [];
            if (!p.request || ['requested', 'rejected'].includes(p.request.status)) actions.push(`<button class="btn btn-primary btn-sm" data-req="${i}">${p.request ? 'Resend link' : 'Request ID'}</button>`);
            if (!p.request || ['requested', 'rejected'].includes(p.request.status)) actions.push(`<button class="btn btn-secondary btn-sm" data-man="${i}" title="Add ID documents the client sent by WhatsApp, email, post or in person">Upload docs</button>`);
            if (p.request && p.request.status === 'received') actions.push(`<button class="btn btn-primary btn-sm" data-rev="${i}">Review</button>`);
            if (p.request && p.request.status === 'verified') actions.push(`<button class="btn btn-secondary btn-sm" data-rev="${i}">View</button>`);
            return `<tr>
              <td><b>${esc(p.name)}</b>${p.source === 'companies_house' ? '<div class="muted-line" style="font-size:11px;">from Companies House</div>' : ''}</td>
              <td>${esc(AmlRoleLabel[p.role] || p.role)}</td>
              <td><input class="input" style="min-width:190px;padding:4px 8px;font-size:13px;" type="email" data-email="${i}" value="${esc(p.email)}" placeholder="email needed"></td>
              <td><span class="pill ${st.c}">${st.t}</span>${when ? `<div class="muted-line" style="font-size:11px;">${Fmt.date(when)}</div>` : ''}
                ${p.record && p.record.review_date ? `<div class="muted-line" style="font-size:11px;">Review by ${Fmt.date(p.record.review_date)}</div>` : ''}</td>
              <td style="white-space:nowrap;">${actions.join(' ')}</td></tr>`;
          }).join('')}
        </tbody>
      </table></div>`;
    this.containerEl.querySelectorAll('[data-req]').forEach(b => b.addEventListener('click', () => this.request(+b.dataset.req, b)));
    this.containerEl.querySelectorAll('[data-man]').forEach(b => b.addEventListener('click', () => this.manualUpload(+b.dataset.man)));
    this.containerEl.querySelectorAll('[data-rev]').forEach(b => b.addEventListener('click', () => this.review(+b.dataset.rev)));
    document.getElementById('aml-add').addEventListener('click', () => this.addPerson());
  },

  async request(i, btn) {
    const p = this.data.people[i];
    const email = this.containerEl.querySelector(`[data-email="${i}"]`).value.trim();
    if (!email) { alert(`Please enter ${p.name}'s email address first.`); return; }
    if (!confirm(`Email ${p.name} (${email}) a secure link to upload their ID?`)) return;
    btn.disabled = true; btn.textContent = 'Sending…';
    try {
      const r = await this.call({ action: 'request', client_id: this.clientId, person_name: p.name, person_role: p.role, email });
      if (!r.email_ok) alert(`The link was created but the email could not be sent: ${r.email_error || 'unknown error'}`);
      this.render(this.clientId, this.containerEl);
    } catch (err) { alert(`Could not send: ${err.message}`); btn.disabled = false; btn.textContent = 'Request ID'; }
  },

  addPerson() {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
      <div class="modal"><h3>Add person for identity checks</h3>
        <form id="aml-add-form">
          <label class="form-field"><span>Full name *</span><input class="input" name="name" required></label>
          <label class="form-field"><span>Role</span><select class="input input-select" name="role">
            <option value="director">Director</option><option value="psc">PSC (owns or controls more than 25%)</option><option value="director_psc">Director + PSC</option><option value="individual">Client</option></select></label>
          <label class="form-field"><span>Email *</span><input class="input" type="email" name="email" required></label>
          <div class="modal-actions"><button type="button" class="btn btn-secondary" id="modal-cancel">Cancel</button><button type="submit" class="btn btn-primary">Send ID request</button></div>
        </form></div>`;
    document.body.appendChild(overlay);
    overlay.querySelector('#modal-cancel').addEventListener('click', () => overlay.remove());
    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
    overlay.querySelector('#aml-add-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        const r = await this.call({ action: 'request', client_id: this.clientId, person_name: fd.get('name'), person_role: fd.get('role'), email: fd.get('email') });
        if (!r.email_ok) alert(`The link was created but the email could not be sent: ${r.email_error || 'unknown error'}`);
        overlay.remove(); this.render(this.clientId, this.containerEl);
      } catch (err) { alert(`Could not send: ${err.message}`); }
    });
  },

  // ID documents the client sent another way (WhatsApp, email, post, in person): the practice uploads them here,
  // then reviews them with the same Review button as an online upload.
  manualUpload(i) {
    const p = this.data.people[i], esc = this.esc.bind(this), today = new Date().toISOString().slice(0, 10);
    const opt = (list) => list.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('');
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
      <div class="modal" style="max-width:620px;width:96%;max-height:92vh;overflow:auto;"><h3>Upload ID documents – ${esc(p.name)}</h3>
        <p class="muted-line" style="font-size:12.5px;margin-top:0;">For documents the client sent by WhatsApp, email, post or in person. After saving, use <b>Review</b> to check and verify them, as with an online upload.</p>
        <form id="aml-man-form">
          <div style="display:flex;gap:10px;flex-wrap:wrap;">
            <label class="form-field" style="flex:1;min-width:160px;"><span>Sent by</span><select class="input input-select" name="via">${opt(Object.entries(AmlVia))}</select></label>
            <label class="form-field" style="flex:1;min-width:160px;"><span>Received on</span><input class="input" type="date" name="on" value="${today}" max="${today}" required></label>
          </div>
          <fieldset style="border:1px solid #E3E6EC;border-radius:10px;padding:10px 12px;margin:10px 0;"><legend style="font-weight:600;padding:0 4px;">Photo ID *</legend>
            <label class="form-field"><span>Type</span><select class="input input-select" name="id_kind">${opt(AmlIdKinds)}</select></label>
            <label class="form-field"><span>Files (front and back, up to 3)</span><input type="file" name="photo_id" multiple accept="image/*,application/pdf" required></label></fieldset>
          <fieldset style="border:1px solid #E3E6EC;border-radius:10px;padding:10px 12px;margin:10px 0;"><legend style="font-weight:600;padding:0 4px;">Selfie holding the ID</legend>
            <label class="form-field"><span>File (if the client sent one)</span><input type="file" name="selfie" accept="image/*"></label></fieldset>
          <fieldset style="border:1px solid #E3E6EC;border-radius:10px;padding:10px 12px;margin:10px 0;"><legend style="font-weight:600;padding:0 4px;">Proof of address *</legend>
            <label class="form-field"><span>Type</span><select class="input input-select" name="poa_kind">${opt(AmlPoaKinds)}</select></label>
            <label class="form-field"><span>Date on the document</span><input class="input" type="date" name="poa_date" max="${today}"></label>
            <label class="form-field"><span>Files (up to 4)</span><input type="file" name="proof_of_address" multiple accept="image/*,application/pdf" required></label></fieldset>
          <p class="page-error" id="aml-man-err" hidden></p>
          <div class="modal-actions"><button type="button" class="btn btn-secondary" id="modal-cancel">Cancel</button><button type="submit" class="btn btn-primary">Save documents</button></div>
        </form></div>`;
    document.body.appendChild(overlay);
    overlay.querySelector('#modal-cancel').addEventListener('click', () => overlay.remove());
    const form = overlay.querySelector('#aml-man-form'), errEl = overlay.querySelector('#aml-man-err');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form), err = (m) => { errEl.textContent = m; errEl.hidden = false; };
      const files = { photo_id: [...form.elements.photo_id.files], selfie: [...form.elements.selfie.files], proof_of_address: [...form.elements.proof_of_address.files] };
      const max = { photo_id: 3, selfie: 1, proof_of_address: 4 };
      for (const k of Object.keys(files)) if (files[k].length > max[k]) return err(`Too many files for ${AmlItemLabel[k]} (up to ${max[k]}).`);
      for (const f of [].concat(...Object.values(files))) {
        if (f.size > 10 * 1024 * 1024) return err(`${f.name} is larger than 10 MB.`);
        if (!/^(image\/|application\/pdf$)/.test(f.type || '')) return err(`${f.name} is not a photo or PDF.`);
      }
      const idKind = fd.get('id_kind'), poaKind = fd.get('poa_kind'), poaDate = fd.get('poa_date') || null;
      if (idKind === 'driving_licence' && poaKind === 'driving_licence') return err('The same document cannot be used for both photo ID and proof of address.');
      const poaRule = (AmlPoaKinds.find(x => x[0] === poaKind) || [])[2];
      if (poaRule !== 'none' && !poaDate) return err('Please enter the date on the proof of address.');
      if (poaRule === 'm3' && poaDate && (Date.now() - new Date(poaDate)) / 864e5 > 92 && !confirm('This proof of address is more than 3 months old. Save it anyway?')) return;
      const btn = form.querySelector('[type=submit]'); btn.disabled = true; btn.textContent = 'Uploading…'; errEl.hidden = true;
      try { await this.saveManual(p, { via: fd.get('via'), on: fd.get('on'), idKind, poaKind, poaDate, files }); overlay.remove(); this.render(this.clientId, this.containerEl); }
      catch (ex) { err('Could not save: ' + ex.message); btn.disabled = false; btn.textContent = 'Save documents'; }
    });
  },

  async saveManual(p, m) {
    const cid = this.clientId, nowIso = new Date().toISOString(), BUCKET = 'qs-aml-docs';
    // use the person's open request (the emailed link then stops working), or start one without sending an email
    let req = p.request && p.request.status === 'requested' ? p.request : null;
    if (!req) {
      const tok = [...crypto.getRandomValues(new Uint8Array(32))].map(b => b.toString(16).padStart(2, '0')).join('');
      const { data, error } = await sb.from('qs_aml_requests').insert({ client_id: cid, person_name: p.name, person_role: p.role, person_email: p.email || null,
        upload_token: tok, status: 'requested', requested_at: nowIso, needs: ['photo_id', 'selfie', 'proof_of_address'], notes: 'Documents added by the practice' }).select('*').single();
      if (error) throw error; req = data;
    }
    const idL = (AmlIdKinds.find(x => x[0] === m.idKind) || [])[1], poaL = (AmlPoaKinds.find(x => x[0] === m.poaKind) || [])[1];
    const label = { photo_id: `Photo ID – ${idL}`, selfie: 'Selfie holding photo ID', proof_of_address: `Proof of address – ${poaL}` };
    let n = 0;
    for (const t of ['photo_id', 'selfie', 'proof_of_address']) for (const f of m.files[t]) {
      const ext = (f.type === 'application/pdf' ? 'pdf' : (f.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg')).slice(0, 5);
      const path = `${cid}/${req.id}/${t}-${Date.now()}-${Math.random().toString(16).slice(2, 10)}.${ext}`;
      const up = await sb.storage.from(BUCKET).upload(path, f, { contentType: f.type });
      if (up.error) throw up.error;
      const { data: doc, error: de } = await sb.from('documents').insert({ client_id: cid, category: t === 'proof_of_address' ? 'aml_address' : 'aml_id',
        file_name: `${p.name} – ${label[t]} (${f.name.slice(0, 80)})`, file_url: `${BUCKET}/${path}`, file_size: f.size, mime_type: f.type, uploaded_by: 'practice',
        verified: false, visible_to_client: false, received_via: m.via, received_on: m.on, notes: t === 'proof_of_address' && m.poaDate ? `Dated ${m.poaDate}` : null }).select('id').single();
      if (de) throw de;
      const { error: qe } = await sb.from('qs_aml_documents').insert({ request_id: req.id, client_id: cid, doc_type: t, storage_path: path, file_name: f.name.slice(0, 200),
        mime_type: f.type, size_bytes: f.size, doc_kind: t === 'photo_id' ? m.idKind : t === 'proof_of_address' ? m.poaKind : 'selfie',
        doc_date: t === 'proof_of_address' ? m.poaDate : null, pm_document_id: doc.id });
      if (qe) throw qe;
      n++;
    }
    const needs = ['photo_id', 'proof_of_address'].concat(m.files.selfie.length ? ['selfie'] : []);
    const { error: ue } = await sb.from('qs_aml_requests').update({ status: 'received', received_at: nowIso, needs,
      submitted: { id_kind: m.idKind, id_label: idL, poa_kind: m.poaKind, poa_label: poaL, poa_date: m.poaDate, files: n, at: nowIso, items: needs, via: m.via, received_on: m.on, by_practice: true } }).eq('id', req.id);
    if (ue) throw ue;
    await sb.from('qs_events').insert({ source: 'admin', event_type: 'aml_received', client_id: cid, payload: { request_id: req.id, person: p.name, via: m.via, by_practice: true } });
    // overall status = the "least done" of the people asked (same rule as the online upload)
    const { data: rs } = await sb.from('qs_aml_requests').select('person_name,status,created_at').eq('client_id', cid).neq('status', 'cancelled').order('created_at', { ascending: false });
    const key = (x) => String(x || '').toLowerCase().replace(/\b(mr|mrs|ms|miss|dr)\b\.?/g, '').replace(/[^a-z]/g, '');
    const latest = new Map(); (rs || []).forEach(r => { const k = key(r.person_name); if (!latest.has(k)) latest.set(k, r.status); });
    const st = [...latest.values()];
    const status = !st.length ? 'not_requested' : st.every(s => s === 'verified') ? 'verified' : st.some(s => s === 'requested' || s === 'rejected') ? 'requested' : 'received';
    await sb.from('clients').update({ aml_status: status }).eq('id', cid);
  },

  async review(i) {
    const p = this.data.people[i], esc = this.esc.bind(this);
    let D;
    try { D = await this.call({ action: 'docs', request_id: p.request.id }); } catch (err) { alert(err.message); return; }
    const s = D.request.submitted || {};
    const done = p.request.status === 'verified';
    const prev = D.request.review || {};
    const decision = {};   // item → { ok, reason }
    D.items.forEach(it => {
      if (it.accepted_earlier) decision[it.item] = { ok: true, locked: true };
      else if (done && prev[it.item]) decision[it.item] = { ...prev[it.item], locked: true };
    });
    const what = { photo_id: s.id_label, proof_of_address: (s.poa_label || '') + (s.poa_date ? ' – dated ' + Fmt.date(s.poa_date) : ''), selfie: 'Holding the photo ID next to their face' };

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    document.body.appendChild(overlay);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });

    const fileHtml = (f) => f.url && /^image\/(jpeg|png|webp)$/.test(f.mime || '')
      ? `<a href="${f.url}" target="_blank" rel="noopener"><img src="${f.url}" alt="" style="width:120px;height:90px;object-fit:cover;border-radius:4px;border:1px solid #E3E6EC;"></a>`
      : `<a href="${f.url}" target="_blank" rel="noopener" class="btn btn-secondary btn-sm">Open ${f.mime === 'application/pdf' ? 'PDF' : 'file'}</a>`;

    const draw = () => {
      const decided = D.items.every(it => decision[it.item] && (decision[it.item].ok === true || decision[it.item].ok === false));
      const anyNo = D.items.some(it => decision[it.item] && decision[it.item].ok === false);
      overlay.innerHTML = `
      <div class="modal" style="max-width:760px;width:96%;max-height:92vh;overflow:auto;">
        <h3>Identity check – ${esc(p.name)}</h3>
        <p class="muted-line" style="font-size:12px;">${esc(AmlRoleLabel[p.role] || p.role)} · received ${Fmt.date(D.request.received_at)} · ${s.via ? `sent by ${esc(AmlVia[s.via] || s.via)}, added by you` : `uploaded from ${esc(s.ip || '?')}`}</p>
        <p style="font-size:12px;margin:6px 0 10px;">Check each document: ID in date · same name on both documents · selfie matches the photo ID · a home address (not a PO box). Tick ✓ to accept or ✗ to ask again.</p>
        ${D.items.map(it => {
          const dd = decision[it.item] || {};
          const col = dd.ok === true ? '#1E7B4B' : dd.ok === false ? '#B3261E' : '#E3E6EC';
          const bg = dd.ok === true ? '#EEF8F2' : dd.ok === false ? '#FCEEEE' : '#fff';
          return `<div style="border:2px solid ${col};background:${bg};border-radius:10px;padding:10px;margin-bottom:10px;">
            <div style="display:flex;justify-content:space-between;gap:8px;align-items:center;flex-wrap:wrap;">
              <div><b>${esc(it.label)}</b> <span class="muted-line" style="font-size:12px;">${esc(what[it.item] || '')}</span>
                ${it.accepted_earlier ? '<span class="pill pill-green" style="margin-left:6px;">accepted earlier</span>' : ''}</div>
              ${dd.locked ? `<span class="pill ${dd.ok ? 'pill-green' : 'pill-red'}">${dd.ok ? '✓ Verified' : '✗ Not verified'}</span>` : `
              <div style="display:flex;gap:6px;">
                <button type="button" data-ok="${it.item}" title="Verified" style="width:44px;height:36px;border-radius:8px;font-size:18px;cursor:pointer;border:2px solid #1E7B4B;background:${dd.ok === true ? '#1E7B4B' : '#fff'};color:${dd.ok === true ? '#fff' : '#1E7B4B'};">✓</button>
                <button type="button" data-no="${it.item}" title="Not verified" style="width:44px;height:36px;border-radius:8px;font-size:18px;cursor:pointer;border:2px solid #B3261E;background:${dd.ok === false ? '#B3261E' : '#fff'};color:${dd.ok === false ? '#fff' : '#B3261E'};">✗</button>
              </div>`}
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">${it.files.map(fileHtml).join('') || '<span class="muted-line">No file</span>'}</div>
            ${dd.ok === false && !dd.locked ? `<label class="form-field" style="margin-top:8px;"><span>Reason (sent to ${esc(p.name.split(' ')[0])}) *</span>
              <input class="input" data-reason="${it.item}" value="${esc(dd.reason || '')}" placeholder="e.g. the photo is blurred / the statement is older than 3 months"></label>` : ''}
            ${dd.locked && dd.ok === false && dd.reason ? `<p style="font-size:12px;margin:6px 0 0;">Reason: ${esc(dd.reason)}</p>` : ''}
          </div>`;
        }).join('')}
        ${done ? `<p><span class="pill pill-green">CDD verified</span> ${p.record ? `Risk ${esc(p.record.risk_rating)} · PEP ${esc(p.record.pep_check)} · sanctions ${esc(p.record.sanctions_check)} · review by ${Fmt.date(p.record.review_date)}` : ''}</p>
          <div class="modal-actions"><button type="button" class="btn btn-secondary" id="modal-cancel">Close</button></div>`
        : `<div id="aml-cdd" style="${anyNo ? 'opacity:.45;pointer-events:none;' : ''}">
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:8px;">
              <label class="form-field"><span>PEP check</span><select class="input input-select" id="aml-pep"><option value="no">Not a PEP</option><option value="yes">PEP</option><option value="close_associate">Close associate of a PEP</option></select></label>
              <label class="form-field"><span>Sanctions list check</span><select class="input input-select" id="aml-sanc"><option value="clear">Clear</option><option value="not_checked">Not checked</option><option value="match">Possible match</option></select></label>
              <label class="form-field"><span>Risk rating</span><select class="input input-select" id="aml-risk"><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></label>
            </div>
            <label class="form-field"><span>Notes (optional)</span><textarea class="input textarea" id="aml-notes" rows="2"></textarea></label>
          </div>
          <div class="modal-actions">
            <button type="button" class="btn btn-secondary" id="modal-cancel">Cancel</button>
            ${anyNo ? `<button type="button" class="btn btn-primary" id="aml-send" ${decided ? '' : 'disabled'}>Ask again for ✗ only</button>`
              : `<button type="button" class="btn btn-primary" id="aml-send" ${decided ? '' : 'disabled'}>CDD verified</button>`}
          </div>
          ${decided ? '' : '<p class="muted-line" style="font-size:12px;text-align:right;margin-top:4px;">Tick or cross every document first.</p>'}`}
      </div>`;
      overlay.querySelector('#modal-cancel').addEventListener('click', () => overlay.remove());
      overlay.querySelectorAll('[data-ok]').forEach(b => b.addEventListener('click', () => { decision[b.dataset.ok] = { ok: true }; keep(); draw(); }));
      overlay.querySelectorAll('[data-no]').forEach(b => b.addEventListener('click', () => { decision[b.dataset.no] = { ok: false, reason: (decision[b.dataset.no] || {}).reason || '' }; keep(); draw(); }));
      overlay.querySelectorAll('[data-reason]').forEach(inp => inp.addEventListener('input', () => { decision[inp.dataset.reason].reason = inp.value; }));
      const sendBtn = overlay.querySelector('#aml-send');
      if (sendBtn) sendBtn.addEventListener('click', () => send(anyNo));
      if (form) { ['pep', 'sanc', 'risk', 'notes'].forEach(k => { const el = overlay.querySelector('#aml-' + k); if (el && form[k] !== undefined) el.value = form[k]; }); }
    };
    let form = null;
    const keep = () => { // remember the dropdowns while redrawing
      const g = (k) => overlay.querySelector('#aml-' + k);
      if (g('pep')) form = { pep: g('pep').value, sanc: g('sanc').value, risk: g('risk').value, notes: g('notes').value };
    };
    const send = async (anyNo) => {
      keep();
      const items = {};
      for (const it of D.items) {
        if (it.accepted_earlier) continue;
        const dd = decision[it.item];
        if (!dd) { alert('Tick or cross every document first.'); return; }
        if (dd.ok === false && String(dd.reason || '').trim().length < 3) { alert(`Please give a reason for "${it.label}", so ${p.name.split(' ')[0]} knows what to send.`); return; }
        items[it.item] = dd.ok ? { ok: true } : { ok: false, reason: dd.reason.trim() };
      }
      if (anyNo) {
        const list = Object.entries(items).filter(([, v]) => !v.ok).map(([k]) => D.items.find(x => x.item === k).label).join(', ');
        if (!confirm(`Email ${p.name} asking again for: ${list}?`)) return;
      } else if (form && form.sanc === 'match' && !confirm('A possible sanctions match is recorded. Mark as CDD verified anyway?')) return;
      try {
        await this.call({ action: 'review', request_id: p.request.id, items, pep_check: form?.pep, sanctions_check: form?.sanc, risk_rating: form?.risk, notes: form?.notes });
        overlay.remove(); this.render(this.clientId, this.containerEl);
      } catch (err) { alert(err.message); }
    };
    draw();
  },
};
