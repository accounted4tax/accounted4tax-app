// Accounted4Tax Practice Manager — limited companies and their people (8 Dec 2026)
// A Ltd client is shown by its company name. Its directors and people with significant control (from Companies House)
// are listed on the company; each can get their own client record (Individual / Director, or Director / Sole trader),
// linked both ways. The director's own ID checks and documents live on their own record.

function pmClientName(c) { return c ? (c.client_type === 'ltd' ? (c.company_name || c.full_name) : c.full_name) || '' : ''; }
const PmRole = { director: 'Director', psc: 'Person with significant control' };

const CompanyPeople = {
  // { personClientId: [ {company_id, company_name, roles} ] } for list labels and headers
  async directorships(ids) {
    let q = sb.from('company_people').select('person_client_id,company_id,roles,resigned_on,company:clients!company_people_company_id_fkey(company_name,full_name)').not('person_client_id', 'is', null);
    if (ids) q = q.in('person_client_id', ids);
    const { data } = await q;
    const m = {}; (data || []).forEach(r => { (m[r.person_client_id] = m[r.person_client_id] || []).push(r); }); return m;
  },
  typeLabel(c, dirs) {
    if (c.client_type === 'individual') return 'Individual / Director';
    if (dirs && dirs.length && c.client_type === 'sole_trader') return 'Director / Sole trader';
    if (dirs && dirs.length && c.client_type === 'landlord') return 'Director / Landlord';
    return clientTypeLabel(c.client_type);
  },

  // The links under the client's name in the header
  async headerLinks(c, el) {
    if (!el) return;
    if (c.client_type === 'ltd') {
      const { data } = await sb.from('company_people').select('id,name,roles,person_client_id,resigned_on').eq('company_id', c.id).order('name');
      const P = (data || []).filter(p => !p.resigned_on && p.roles.includes('director'));
      el.innerHTML = `Limited company${c.crn ? ' · ' + Esc(c.crn) : ''}${P.length ? ' · Director' + (P.length > 1 ? 's' : '') + ': ' + P.map(p => p.person_client_id ? `<a href="#/clients/${p.person_client_id}">${Esc(p.name)}</a>` : Esc(p.name)).join(', ') : c.full_name ? ' · Contact: ' + Esc(c.full_name) : ''}`;
    } else {
      const m = await this.directorships([c.id]), D = (m[c.id] || []).filter(d => !d.resigned_on);
      el.innerHTML = `${this.typeLabel(c, D)}${D.length ? ' · ' + D.map(d => `${d.roles.includes('director') ? 'Director' : 'PSC'} of <a href="#/clients/${d.company_id}">${Esc(d.company ? d.company.company_name || d.company.full_name : 'company')}</a>`).join(', ') : ''}`;
    }
  },

  // Onboarding tab card: on a company – its people; on a person – their companies
  async render(c, el) {
    if (!el) return;
    if (c.client_type === 'ltd') return this.renderCompany(c, el);
    const m = await this.directorships([c.id]), D = m[c.id] || [];
    if (!D.length) { el.hidden = true; return; }
    el.hidden = false;
    el.innerHTML = `<div class="pm-card-head"><h3>Companies</h3></div>
      <table class="data-table" style="width:100%;font-size:13px;"><tbody>${D.map(d => `<tr><td><a href="#/clients/${d.company_id}"><b>${Esc(d.company ? d.company.company_name || d.company.full_name : 'Company')}</b></a></td>
        <td>${d.roles.map(r => `<span class="pill pill-grey">${PmRole[r] || r}</span>`).join(' ')}${d.resigned_on ? ` <span class="pill pill-amber">Resigned ${Fmt.date(d.resigned_on)}</span>` : ''}</td>
        <td style="text-align:right;"><a class="btn btn-secondary btn-sm" href="#/clients/${d.company_id}">Open company →</a></td></tr>`).join('')}</tbody></table>
      <p class="muted-line" style="font-size:12px;margin:6px 0 0;">The company's own documents stay on the company; this person's ID checks and personal documents stay here.</p>`;
  },

  async renderCompany(c, el) {
    el.hidden = false;
    el.innerHTML = '<div class="pm-card-head"><h3>Directors and people with significant control</h3></div><p class="muted-line">Loading…</p>';
    const [{ data, error }, others] = await Promise.all([
      sb.from('company_people').select('*').eq('company_id', c.id).order('resigned_on', { nullsFirst: true }).order('name'),
      sb.from('clients').select('id,full_name,client_type').neq('client_type', 'ltd').order('full_name'),
    ]);
    if (error) { el.innerHTML = `<div class="pm-card-head"><h3>Directors and people with significant control</h3></div><p class="page-error">Could not load: ${Esc(error.message)}</p>`; return; }
    const P = data || [], O = others.data || [];
    const key = (s) => String(s || '').toLowerCase().replace(/[^a-zà-ž]+/g, ' ').trim().split(/\s+/).sort().join(' ');
    const row = (p) => {
      const contact = key(c.full_name) === p.person_key;
      const same = O.filter(o => key(o.full_name) === p.person_key);
      const info = [p.appointed_on ? 'Appointed ' + Fmt.date(p.appointed_on) : '', p.dob_month && p.dob_year ? 'Born ' + new Date(p.dob_year, p.dob_month - 1, 15).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }) : '', p.nationality || ''].filter(Boolean).join(' · ');
      const act = p.person_client_id
        ? `<a class="btn btn-secondary btn-sm" href="#/clients/${p.person_client_id}">Open personal account →</a>`
        : `<label style="font-size:13px;white-space:nowrap;"><input type="checkbox" data-cp-pick="${p.id}" ${contact && !p.resigned_on ? 'checked' : ''}> Create personal account</label>
           <select class="input" data-cp-type="${p.id}" style="max-width:220px;margin-top:4px;" aria-label="Type of personal account for ${Esc(p.name)}">
             <option value="individual">Individual / Director</option><option value="sole_trader">Director / Sole trader</option><option value="landlord">Director / Landlord</option>
             ${same.map(o => `<option value="link:${o.id}" selected>Link to existing client: ${Esc(o.full_name)}</option>`).join('')}
             ${O.filter(o => !same.includes(o)).length ? `<optgroup label="Or link to another existing client">${O.filter(o => !same.includes(o)).map(o => `<option value="link:${o.id}">${Esc(o.full_name)}</option>`).join('')}</optgroup>` : ''}
           </select>`;
      return `<tr${p.resigned_on ? ' style="opacity:.6;"' : ''}><td><b>${p.person_client_id ? `<a href="#/clients/${p.person_client_id}">${Esc(p.name)}</a>` : Esc(p.name)}</b>
          <div class="muted-line" style="font-size:12px;">${Esc(info)}</div>${p.control && p.control.length ? `<div class="muted-line" style="font-size:11.5px;">${p.control.map(Esc).join('; ')}</div>` : ''}</td>
        <td>${p.roles.map(r => `<span class="pill pill-grey">${PmRole[r] || r}</span>`).join(' ')}${contact ? ' <span class="pill pill-green">Main contact</span>' : ''}${p.resigned_on ? ` <span class="pill pill-amber">Resigned ${Fmt.date(p.resigned_on)}</span>` : ''}</td>
        <td style="text-align:right;">${act}</td></tr>`;
    };
    const free = P.filter(p => !p.person_client_id);
    el.innerHTML = `<div class="pm-card-head"><h3>Directors and people with significant control</h3>${c.ch_snapshot ? '<span class="muted-line" style="font-size:12px;">From Companies House</span>' : ''}</div>
      ${P.length ? `<table class="data-table" style="width:100%;font-size:13px;"><tbody>${P.map(row).join('')}</tbody></table>` : '<p class="empty-state">No directors found. Add the company number (Edit client → Companies House lookup) to fill this in.</p>'}
      ${free.length ? `<div style="margin-top:10px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;"><button type="button" class="btn btn-primary btn-sm" id="cp-create">Create personal accounts for the ticked people</button>
        <span class="muted-line" style="font-size:12px;">Each gets their own client record linked to this company. Their ID checks move to their own record; the main contact's email and phone are copied.</span></div>` : ''}
      <p class="muted-line" style="font-size:12px;margin:8px 0 0;">The company's documents, engagement letter and services stay on the company.</p>`;
    const b = el.querySelector('#cp-create');
    if (b) b.addEventListener('click', async () => {
      const picks = [...el.querySelectorAll('[data-cp-pick]:checked')].map(x => x.dataset.cpPick);
      if (!picks.length) { alert('Tick at least one person.'); return; }
      b.disabled = true; b.textContent = 'Creating…';
      for (const id of picks) {
        const v = el.querySelector(`[data-cp-type="${id}"]`).value;
        const { error } = await sb.rpc('create_director_account', v.startsWith('link:') ? { p_person_id: id, p_type: 'individual', p_link_client_id: v.slice(5) } : { p_person_id: id, p_type: v, p_link_client_id: null });
        if (error) { alert(`Could not create: ${error.message}`); break; }
      }
      this.renderCompany(c, el);
      const h = document.getElementById('client-type-line'); if (h) this.headerLinks(c, h);
    });
  },
};
