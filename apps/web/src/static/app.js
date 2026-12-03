// Qbicle web-app: kleine hulp voor formulieren. De pagina's werken als gewone
// HTML; dit script stuurt formulieren als JSON naar de API (/api/v1), toont
// foutmeldingen in gewone taal en gaat daarna naar de volgende pagina.
(function () {
  'use strict';

  function store(op, key, value) {
    try {
      if (op === 'set') sessionStorage.setItem('qbicle_' + key, value);
      else if (op === 'remove') sessionStorage.removeItem('qbicle_' + key);
      else return sessionStorage.getItem('qbicle_' + key);
    } catch (e) { return null; }
    return null;
  }

  // Qbicle Audit is een apart product met een eigen inlogpagina.
  function inlogPad() { return location.pathname.indexOf('/audit') === 0 ? '/audit/inloggen' : '/inloggen'; }

  function pick(obj, path) {
    return path.split('.').reduce(function (o, k) { return o == null ? undefined : o[k]; }, obj);
  }

  // Alleen naar onze eigen app of een https-adres (de betaalpagina). Nooit javascript: of data:.
  function safeDest(dest) {
    try {
      var u = new URL(String(dest), location.href);
      return u.origin === location.origin || u.protocol === 'https:';
    } catch (e) { return false; }
  }

  function nextUrl(template, json) {
    // {veld} wordt vervangen door een waarde uit het antwoord. Een veld dat zelf een
    // volledige URL is (de betaalpagina) gebruik je met data-next-veld.
    return template.replace(/\{([\w.]+)\}/g, function (_, k) { return encodeURIComponent(pick(json, k) ?? ''); });
  }

  function formToJson(form, submitter) {
    var data = {};
    // Groepen vinkjes (data-meerdere) worden een lijst, ook als er niets is aangevinkt.
    form.querySelectorAll('[data-meerdere]').forEach(function (el) { data[el.name] = []; });
    new FormData(form).forEach(function (value, key) {
      var el = form.querySelector('[name="' + key + '"]');
      if (el && el.hasAttribute('data-meerdere')) {
        data[key].push(value);
      } else if (el && el.hasAttribute('data-lijst')) {
        data[key] = String(value).split(/[\s,;]+/).filter(Boolean);
      } else {
        data[key] = value;
      }
    });
    if (submitter && submitter.name) data[submitter.name] = submitter.value;
    return data;
  }

  // Bestanden (input type=file met data-base64) gaan als base64 mee in de JSON, met de naam in <naam>naam.
  // Zo blijft de API alleen-JSON (CSRF-controle) en is er geen aparte uploadroute nodig.
  function leesBase64(file) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(String(r.result).replace(/^data:[^,]*,/, '')); };
      r.onerror = function () { reject(r.error); };
      r.readAsDataURL(file);
    });
  }
  async function bestandenErbij(form, data) {
    var velden = form.querySelectorAll('input[type="file"][data-base64]');
    for (var i = 0; i < velden.length; i++) {
      var el = velden[i];
      var f = el.files && el.files[0];
      if (!f) { delete data[el.name]; continue; }
      data[el.name] = await leesBase64(f);
      data[el.name + 'naam'] = f.name;
    }
    return data;
  }

  async function send(url, method, body) {
    var res = await fetch(url, {
      method: method,
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    var json = {};
    if (res.status !== 204) {
      try { json = await res.json(); } catch (e) { json = {}; }
    }
    return { ok: res.ok, status: res.status, json: json };
  }

  function showError(form, text, upgrade) {
    var box = form.querySelector('.form-fout');
    if (!box) { box = document.createElement('p'); box.className = 'form-fout'; box.setAttribute('role', 'alert'); form.prepend(box); }
    box.textContent = '';
    var zin = document.createElement('span');
    zin.className = 'form-fout-tekst';
    zin.textContent = text;
    box.appendChild(zin);
    // Niet in je pakket (Qbicle Start): één zin, één knop naar het pakket waarin het wel zit.
    if (upgrade && upgrade.url && /^\/o\//.test(upgrade.url)) {
      var a = document.createElement('a');
      a.className = 'btn klein upgrade-knop'; a.href = upgrade.url; a.textContent = upgrade.knop || 'Pakket bekijken';
      box.appendChild(a);
    }
    // Een melding blijft nooit voor altijd staan: wegklikken met het kruisje, Esc of ergens anders klikken.
    var sluit = document.createElement('button');
    sluit.type = 'button'; sluit.className = 'form-fout-sluit'; sluit.setAttribute('aria-label', 'Melding sluiten'); sluit.textContent = '×';
    box.appendChild(sluit);
    box.hidden = false;
  }
  function verbergFouten(behalve) {
    document.querySelectorAll('.form-fout:not([hidden])').forEach(function (f) {
      if (behalve && behalve.contains(f)) return;
      f.hidden = true;
    });
  }
  document.addEventListener('click', function (e) {
    var t = e.target instanceof Element ? e.target : null;
    if (!t) return;
    var sluit = t.closest('.form-fout-sluit');
    if (sluit) { sluit.closest('.form-fout').hidden = true; return; }
    // Klik buiten het formulier van de melding: dat is een nieuwe actie, de oude melding gaat weg.
    verbergFouten(t.closest('form'));
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') verbergFouten(null); });
  document.addEventListener('input', function (e) {
    var f = e.target instanceof Element ? e.target.closest('form') : null;
    var err = f && f.querySelector('.form-fout:not([hidden])');
    if (err) err.hidden = true;
  });

  // Tijdstip zoals op de server: "vandaag om 09:56" of "op 29 november om 09:56".
  function controleTijd(iso) {
    var d = new Date(iso);
    var opt = { timeZone: 'Europe/Amsterdam' };
    var t = d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' });
    if (d.toLocaleDateString('nl-NL', opt) === new Date().toLocaleDateString('nl-NL', opt)) return 'vandaag om ' + t;
    return 'op ' + d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', timeZone: 'Europe/Amsterdam' }) + ' om ' + t;
  }

  // Het controle-blok (zie Controle in layout.tsx) live bijwerken.
  function toonControle(box, c) {
    if (!box) return;
    box.className = 'controle cs-' + c.stand;
    box.innerHTML = '';
    var icoon = document.createElement('span');
    icoon.className = 'controle-icoon'; icoon.setAttribute('aria-hidden', 'true');
    var tekst = document.createElement('div');
    tekst.className = 'stack-xs';
    var kop = document.createElement('p');
    kop.className = 'controle-titel'; kop.textContent = c.titel;
    tekst.appendChild(kop);
    if (c.tekst || c.gecontroleerdOp) {
      var p = document.createElement('p');
      p.className = 'controle-tekst';
      if (c.gecontroleerdOp) {
        var tijd = document.createElement('span');
        tijd.className = 'controle-tijd'; tijd.textContent = 'Gecontroleerd ' + controleTijd(c.gecontroleerdOp) + '. ';
        p.appendChild(tijd);
      }
      p.appendChild(document.createTextNode(c.tekst || ''));
      tekst.appendChild(p);
    }
    box.appendChild(icoon); box.appendChild(tekst);
    box.hidden = false;
  }

  function controleBox(form) {
    if (form.dataset.controleIn) return document.getElementById(form.dataset.controleIn);
    var blok = form.closest('[data-controle-blok]');
    return (blok || form).querySelector('[data-controle-uitslag]');
  }

  // Een actie moet altijd zichtbaar iets doen: de knop draait, en bij een controle
  // (data-controle) staat er eerst "Bezig met controleren" en daarna de uitkomst met tijdstip.
  var MIN_BEZIG_MS = 900;
  var wacht = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

  // Naam intypen om te bevestigen (data-typ-bevestig): hoofdletters, spaties en een punt
  // aan het eind maken niet uit. Klopt het niet, dan staat direct onder het veld wat er mis is.
  function typNorm(v) { return String(v || '').replace(/\s+/g, '').toLowerCase().replace(/\.$/, ''); }
  function typHint(input) {
    var id = input.getAttribute('aria-describedby');
    var hint = id ? document.getElementById(id) : null;
    if (hint && !hint.dataset.standaard) hint.dataset.standaard = hint.textContent;
    return hint;
  }
  function typStand(input, stand, tekst) {
    var hint = typHint(input);
    input.setAttribute('aria-invalid', stand === 'fout' ? 'true' : 'false');
    if (!hint) return;
    hint.classList.toggle('fout', stand === 'fout');
    hint.classList.toggle('ok', stand === 'ok');
    hint.textContent = tekst || hint.dataset.standaard || '';
  }
  function typFout(input) {
    var doel = typNorm(input.dataset.typBevestig);
    var v = typNorm(input.value);
    if (!v) return 'Typ eerst ' + input.dataset.typBevestig + ' in dit veld.';
    if (doel.indexOf('.') > 0 && v === doel.slice(0, doel.indexOf('.'))) return 'Bijna: de extensie ontbreekt. Typ de volledige naam: ' + input.dataset.typBevestig;
    return 'Dit klopt nog niet. Typ de volledige naam: ' + input.dataset.typBevestig;
  }
  document.addEventListener('input', function (e) {
    var input = e.target;
    if (!(input instanceof HTMLInputElement) || !input.dataset.typBevestig) return;
    var err = input.form && input.form.querySelector('.form-fout');
    if (err) err.hidden = true;
    if (typNorm(input.value) === typNorm(input.dataset.typBevestig)) typStand(input, 'ok', 'Klopt. Je kunt nu definitief verwijderen.');
    else typStand(input, 'neutraal');
  });

  document.addEventListener('submit', async function (e) {
    var form = e.target;
    if (!(form instanceof HTMLFormElement) || !form.dataset.api) return;
    e.preventDefault();
    // Knop met formnovalidate (bijv. "Microsoft" bij registreren): controleer alleen de velden die
    // hij nodig heeft (data-velden), zoals de bedrijfsnaam en het vinkje voor de voorwaarden.
    var sub = e.submitter;
    if (sub && sub.dataset && sub.dataset.velden) {
      var velden = sub.dataset.velden.split(' ');
      for (var i = 0; i < velden.length; i++) {
        var veld = form.elements.namedItem(velden[i]);
        if (veld && veld.reportValidity && !veld.reportValidity()) return;
      }
    }
    var typVeld = form.querySelector('input[data-typ-bevestig]');
    if (typVeld && typNorm(typVeld.value) !== typNorm(typVeld.dataset.typBevestig)) {
      typStand(typVeld, 'fout', typFout(typVeld));
      typVeld.focus();
      return;
    }
    if (form.dataset.bevestig && !window.confirm(form.dataset.bevestig)) return;
    // Een vraag op de knop zelf (bijv. alleen bij "Nee, stop de toegang").
    if (e.submitter instanceof HTMLButtonElement && e.submitter.dataset.bevestig && !window.confirm(e.submitter.dataset.bevestig)) return;
    if (form.dataset.bezigMet) return; // al bezig: niet twee keer versturen
    form.dataset.bezigMet = '1';
    var buttons = form.querySelectorAll('button');
    var knop = e.submitter instanceof HTMLButtonElement ? e.submitter : form.querySelector('button[type="submit"], button:not([type])');
    var knopTekst = knop ? knop.textContent : '';
    buttons.forEach(function (b) { b.disabled = true; });
    if (knop) {
      knop.classList.add('bezig');
      knop.setAttribute('aria-busy', 'true');
      if (knop.dataset.bezig) knop.textContent = knop.dataset.bezig;
    }
    var err = form.querySelector('.form-fout');
    if (err) err.hidden = true;
    var box = form.hasAttribute('data-controle') ? controleBox(form) : null;
    if (box) toonControle(box, { stand: 'bezig', titel: form.dataset.controle || 'Bezig met controleren…', tekst: form.dataset.controleTekst || '' });
    var begin = Date.now();
    var blijft = false; // true als we naar een andere pagina gaan: knop dan bezig laten
    // Optioneel: laat zien dat we bezig zijn (bijv. "Even nadenken...") op de plek van het antwoord.
    var bezigIn = form.dataset.bezig && document.getElementById(form.dataset.toonIn || '');
    if (bezigIn && !('value' in bezigIn)) { bezigIn.textContent = form.dataset.bezig; bezigIn.hidden = false; }
    try {
      var r = await send(form.dataset.api, form.dataset.method || 'POST', await bestandenErbij(form, formToJson(form, e.submitter)));
      if (box && Date.now() - begin < MIN_BEZIG_MS) await wacht(MIN_BEZIG_MS - (Date.now() - begin));
      if (!r.ok) {
        if (r.status === 401) { blijft = true; location.href = inlogPad(); return; }
        if (bezigIn) bezigIn.hidden = true;
        var tekst = r.json.bericht || 'Er ging iets mis. Probeer het opnieuw.';
        if (box && !r.json.upgrade) toonControle(box, { stand: 'fout', titel: 'De controle lukte niet.', tekst: tekst });
        else { if (box) box.hidden = true; showError(form, tekst, r.json.upgrade); }
        return;
      }
      if (box && r.json.controle) {
        toonControle(box, r.json.controle);
        // Gelukt: even laten zien, dan de pagina bijwerken (bijv. domein staat nu op Bevestigd).
        if (r.json.controle.stand === 'ok') {
          blijft = true;
          setTimeout(function () { form.dataset.next ? (location.href = nextUrl(form.dataset.next, r.json)) : location.reload(); }, 1600);
        }
        return;
      }
      if (form.dataset.toonVeld) {
        // Toon een waarde uit het antwoord (bijv. een deellink) in plaats van te herladen.
        var out = document.getElementById(form.dataset.toonIn || '');
        var waarde = String(pick(r.json, form.dataset.toonVeld) ?? '');
        // Alleen invoervelden kun je selecteren; een <output> heeft wel .value maar geen .select()
        // (dat gaf na een gelukte "Dit wil ik" ten onrechte "Geen verbinding met Qbicle").
        var veld = out instanceof HTMLInputElement || out instanceof HTMLTextAreaElement;
        if (out && 'value' in out) { out.value = waarde; out.hidden = false; }
        else if (out) { out.textContent = waarde; out.hidden = false; }
        // Sjablonen naast het formulier (bijv. het bericht voor de webbouwer) met de waarde invullen.
        var blok = form.closest('[data-code-blok]');
        if (blok) {
          var tot = form.dataset.toonTot ? pick(r.json, form.dataset.toonTot) : null;
          var totTekst = tot ? new Date(tot).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Amsterdam' }) : '';
          var vul = function (s, enc) {
            var f = enc ? encodeURIComponent : function (x) { return x; };
            return s.replace(/\{code\}|%7Bcode%7D/g, f(waarde)).replace(/\{tot\}|%7Btot%7D/g, f(totTekst)).replace(/\{origin\}|%7Borigin%7D/g, f(location.origin));
          };
          blok.querySelectorAll('[data-met-code]').forEach(function (el) { el.hidden = false; });
          blok.querySelectorAll('[data-kopieer-sjabloon]').forEach(function (el) { el.setAttribute('data-kopieer', vul(el.getAttribute('data-kopieer-sjabloon'), false)); });
          blok.querySelectorAll('[data-href-sjabloon]').forEach(function (el) { el.setAttribute('href', vul(el.getAttribute('data-href-sjabloon'), true)); });
          blok.querySelectorAll('[data-sjabloon-tekst]').forEach(function (el) { el.textContent = vul(el.getAttribute('data-sjabloon-tekst'), false); });
        }
        // Eenmalige actie (bijv. "Dit wil ik"): knop weg, alleen de rustige bevestiging blijft staan.
        if (form.hasAttribute('data-verberg-knop')) buttons.forEach(function (b) { if (!b.classList.contains('form-fout-sluit')) b.hidden = true; });
        if (veld) { out.focus(); out.select(); }
        return;
      }
      blijft = true;
      if (form.dataset.nextVeld) {
        var dest = pick(r.json, form.dataset.nextVeld);
        if (dest && String(dest).indexOf('mailto:') === 0) {
          // E-mailprogramma openen en daarna de pagina bijwerken met wat er net is opgeslagen.
          location.href = dest;
          setTimeout(function () { location.reload(); }, 800);
          return;
        }
        if (dest && safeDest(dest)) { location.href = dest; return; }
      }
      if (form.dataset.next) { location.href = nextUrl(form.dataset.next, r.json); return; }
      location.reload();
    } catch (x) {
      if (bezigIn) bezigIn.hidden = true;
      var geenVerbinding = 'Geen verbinding met Qbicle. Controleer je internet en probeer het opnieuw.';
      if (box) toonControle(box, { stand: 'fout', titel: 'De controle lukte niet.', tekst: geenVerbinding });
      else showError(form, geenVerbinding);
    } finally {
      if (!blijft) {
        delete form.dataset.bezigMet;
        buttons.forEach(function (b) { b.disabled = false; });
        if (knop) { knop.classList.remove('bezig'); knop.removeAttribute('aria-busy'); if (knop.dataset.bezig) knop.textContent = knopTekst; }
      }
    }
  });

  // Terug naar een pagina uit de cache van de browser: knoppen niet bezig laten staan.
  window.addEventListener('pageshow', function (e) {
    if (!e.persisted) return;
    document.querySelectorAll('form[data-bezig-met]').forEach(function (f) {
      delete f.dataset.bezigMet;
      f.querySelectorAll('button').forEach(function (b) { b.disabled = false; b.classList.remove('bezig'); b.removeAttribute('aria-busy'); });
    });
  });

  // Filterformulieren met data-direct: een keuze in een lijst past de pagina direct aan (zonder JS: knop Toon).
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (!(t instanceof HTMLSelectElement) || !t.form || !t.form.hasAttribute('data-direct')) return;
    t.form.requestSubmit ? t.form.requestSubmit() : t.form.submit();
  });
  // Lege keuzes niet in de URL zetten, zodat een gedeelde link kort en leesbaar blijft.
  document.addEventListener('submit', function (e) {
    var f = e.target;
    if (!(f instanceof HTMLFormElement) || !f.hasAttribute('data-direct')) return;
    Array.prototype.forEach.call(f.elements, function (el) { if (el.name && !el.value) el.disabled = true; });
  });
  window.addEventListener('pageshow', function () {
    document.querySelectorAll('form[data-direct] [disabled]').forEach(function (el) { el.disabled = false; });
  });

  // Pakketkeuze: bij wisselen van product het eerste pakket van dat product kiezen.
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (!(t instanceof HTMLInputElement) || t.name !== 'product') return;
    var panel = document.querySelector('.product-panel.' + t.value);
    var first = panel && panel.querySelector('input[name="pakket"]');
    if (first && !(panel.querySelector('input[name="pakket"]:checked'))) first.checked = true;
    var url = new URL(location.href);
    url.searchParams.set('product', t.value);
    history.replaceState(null, '', url);
  });

  // Kopieerknoppen: waarde op het klembord, korte melding "Gekopieerd".
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise(function (resolve, reject) {
      var t = document.createElement('textarea');
      t.value = text; t.setAttribute('readonly', ''); t.className = 'copy-hidden';
      document.body.appendChild(t); t.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(t);
      ok ? resolve() : reject(new Error('kopiëren lukt niet'));
    });
  }
  var live = document.createElement('p');
  live.className = 'copy-hidden'; live.setAttribute('role', 'status'); live.setAttribute('aria-live', 'polite');
  document.body.appendChild(live);
  document.addEventListener('click', function (e) {
    var btn = e.target instanceof Element ? e.target.closest('[data-kopieer]') : null;
    if (!btn) return;
    copyText(btn.getAttribute('data-kopieer')).then(function () {
      btn.classList.add('gekopieerd');
      live.textContent = 'Gekopieerd';
      setTimeout(function () { btn.classList.remove('gekopieerd'); live.textContent = ''; }, 1600);
    }, function () {
      live.textContent = 'Kopiëren lukte niet. Selecteer de tekst en kopieer hem zelf.';
    });
  });

  // Links uit e-mails: het token staat achter # en gaat met een POST naar de API.
  var tokenBox = document.querySelector('[data-token-post]');
  if (tokenBox) {
    var token = new URLSearchParams(location.hash.slice(1)).get('token');
    history.replaceState(null, '', location.pathname);
    var status = tokenBox.querySelector('[data-status]');
    if (!token) {
      status.textContent = 'Deze link is niet compleet. Kopieer de hele link uit de e-mail, of vraag een nieuwe aan.';
    } else {
      send(tokenBox.dataset.tokenPost, 'POST', { token: token }).then(function (r) {
        // Uitnodiging openen zonder in te loggen: token even bewaren, inloggen, daarna verder.
        if (r.status === 401 && tokenBox.dataset.bewaarToken) {
          store('set', tokenBox.dataset.bewaarToken, token);
          location.href = inlogPad();
          return;
        }
        if (!r.ok) { status.textContent = r.json.bericht || 'Deze link werkt niet meer. Vraag een nieuwe aan.'; return; }
        var reg = r.json.registratie;
        var pending = store('get', 'uitnodiging');
        var auditPending = store('get', 'audit-uitnodiging');
        if (r.json.dealId) {
          location.href = '/audit/d/' + encodeURIComponent(r.json.dealId);
        } else if (auditPending && !tokenBox.dataset.bewaarToken) {
          store('remove', 'audit-uitnodiging');
          location.href = '/audit/uitnodiging#token=' + encodeURIComponent(auditPending);
        } else if (reg && reg.product === 'audit') {
          location.href = '/audit/nieuw';
        } else if (pending && !tokenBox.dataset.bewaarToken) {
          store('remove', 'uitnodiging');
          location.href = '/uitnodiging#token=' + encodeURIComponent(pending);
        } else if (reg && reg.organizationId) {
          // Bestond de organisatie al (zelfde naam), dan geen welkomstap maar gewoon het overzicht.
          location.href = '/o/' + reg.organizationId + (reg.bestaand ? '/overzicht?al-bekend' : '/welkom');
        } else if (r.json.organizationId) {
          location.href = '/o/' + r.json.organizationId + '/overzicht';
        } else {
          location.href = tokenBox.dataset.next || '/overzicht';
        }
      }, function () {
        status.textContent = 'Geen verbinding met Qbicle. Probeer het opnieuw.';
      });
    }
  }
  // Hercontrole van één bevinding: elke 2 seconden de stand ophalen, bij klaar de pagina verversen.
  document.querySelectorAll('[data-hercontrole]').forEach(function (box) {
    var tekst = box.querySelector('[data-hercontrole-tekst]');
    var start = Date.now();
    var poll = async function () {
      var r;
      try { r = await send(box.dataset.hercontrole, 'GET'); } catch (e) { r = null; }
      if (r && r.status === 401) { location.href = '/inloggen'; return; }
      if (r && r.ok && (r.json.status === 'klaar' || r.json.status === 'mislukt')) { location.reload(); return; }
      if (r && r.ok && tekst && r.json.tekst) tekst.textContent = r.json.tekst;
      if (Date.now() - start > 120000) {
        if (tekst) tekst.textContent = 'Dit duurt langer dan normaal. Ververs de pagina over een minuut.';
        return;
      }
      setTimeout(poll, 2000);
    };
    setTimeout(poll, 1500);
  });

  // Live voortgang van een scan: elke 2 seconden de stand ophalen. De controles die
  // de scanner afrondde, tonen we één voor één (met hun echte uitslag), zodat je ziet
  // wat er gecontroleerd wordt. Alleen de weergave wacht: we verzinnen niets en de
  // uitslag is al bekend. Daarna een samenvatting en door naar het overzicht.
  var scanBox = document.querySelector('[data-scan]');
  if (scanBox && /^(wachtrij|bezig)$/.test(scanBox.dataset.scanStatus || '')) {
    var LABEL = { wachten: ['Wacht', 'unk'], bezig: ['Bezig', 'warn'], klaar: ['Klaar', 'ok'] };
    var BADGE = { wachtrij: ['In de wachtrij', 'unk'], bezig: ['Bezig', 'warn'], klaar: ['Klaar', 'ok'], mislukt: ['Niet gelukt', 'crit'] };
    var REVEAL_MS = 1100; // per controle
    var MIN_MS = 15000; // de voortgang staat minstens zo lang in beeld
    var REDIRECT_MS = 7000;
    var badge = function (el, pair) {
      if (!el) return;
      el.innerHTML = '';
      var span = document.createElement('span');
      span.className = 'status st-' + pair[1];
      var dot = document.createElement('i');
      dot.setAttribute('aria-hidden', 'true');
      span.appendChild(dot);
      span.appendChild(document.createTextNode(pair[0]));
      el.appendChild(span);
    };
    var uitslag = function (c) {
      if (c.uitkomst === 'ok') return ['In orde', 'ok'];
      if (c.uitkomst === 'finding') return [c.bevindingen === 1 ? '1 bevinding' : c.bevindingen + ' bevindingen', 'warn'];
      if (c.uitkomst === 'not_applicable') return ['Niet van toepassing', 'unk'];
      return ['Niet te controleren', 'unk'];
    };
    var samenvatting = function (cs) {
      var u = 0, b = 0, n = 0;
      cs.forEach(function (c) {
        if (c.uitkomst === 'ok' || c.uitkomst === 'finding') u++;
        if (c.uitkomst === 'finding') b += c.bevindingen;
        if (c.uitkomst === 'unknown' || c.uitkomst === 'error') n++;
      });
      return 'Dit hebben we gecontroleerd: ' + (u === 1 ? '1 controle' : u + ' controles') + ', ' +
        (b === 0 ? 'geen bevindingen' : b === 1 ? '1 bevinding' : b + ' bevindingen') +
        (n ? '. ' + (n === 1 ? '1 controle kon' : n + ' controles konden') + ' we deze keer niet uitvoeren' : '') + '.';
    };
    var q = function (sel) { return scanBox.querySelector(sel); };
    var lijst = q('[data-scan-controles]');
    var nu = q('[data-scan-nu]');
    var begin = Date.now();
    var shown = lijst ? lijst.children.length : 0; // al op de pagina gezet door de server
    var laatste = null; // laatste antwoord van de server
    var revealing = false;
    var klaarGetoond = false;
    var stapTekst = function (groep) {
      var li = scanBox.querySelector('[data-stap="' + groep + '"]');
      return (li && li.dataset.stapBezig) || 'We controleren';
    };
    var setStap = function (li, status) {
      if (!li || li.dataset.stapStatus === status) return;
      li.dataset.stapStatus = status;
      badge(li.querySelector('[data-stap-badge]'), LABEL[status]);
    };
    // Stappen en balk volgen wat al in beeld is, niet wat de server al weet.
    var render = function () {
      var s = laatste;
      if (!s) return;
      var cs = s.controles || [];
      var zichtbaar = cs.filter(function (c) { return gezien[sleutel(c)]; });
      (s.steps || []).forEach(function (st) {
        var li = scanBox.querySelector('[data-stap="' + st.key + '"]');
        var inGroep = cs.filter(function (c) { return c.groep === st.key; }).length;
        var getoond = zichtbaar.filter(function (c) { return c.groep === st.key; }).length;
        var status = 'wachten';
        if (st.status === 'klaar' && getoond >= inGroep) status = 'klaar';
        else if (getoond > 0 || (st.status !== 'wachten' && cs.length === 0)) status = 'bezig';
        setStap(li, status);
      });
      var balk = q('[data-scan-balk]');
      var pct = s.status === 'klaar' || s.status === 'bezig'
        ? (cs.length ? Math.round(5 + 90 * shown / cs.length) : s.pct)
        : s.pct;
      if (s.status === 'bezig') pct = Math.min(pct, s.pct);
      if (s.status === 'klaar' && shown >= cs.length && Date.now() - begin >= MIN_MS) pct = 100;
      if (balk) { balk.value = pct; balk.parentNode.setAttribute('aria-valuenow', String(pct)); }
    };
    var toon = function (c, direct) {
      if (!lijst) return;
      q('[data-scan-controles-blok]').hidden = false;
      var li = document.createElement('li');
      li.setAttribute('data-controle', sleutel(c));
      var t = document.createElement('span');
      t.className = 'stap-tekst';
      var st = document.createElement('strong');
      st.textContent = c.titel;
      var a = document.createElement('span');
      a.className = 'stap-uitleg';
      a.textContent = c.asset;
      t.appendChild(st);
      t.appendChild(a);
      var b = document.createElement('span');
      li.appendChild(t);
      li.appendChild(b);
      lijst.appendChild(li);
      if (direct) { badge(b, uitslag(c)); return; }
      li.dataset.bezig = '';
      badge(b, ['Bezig', 'warn']);
      if (nu) { nu.hidden = false; nu.textContent = stapTekst(c.groep) + '…'; }
      setTimeout(function () { delete li.dataset.bezig; badge(b, uitslag(c)); }, Math.round(REVEAL_MS * 0.6));
    };
    // In de volgorde van de stappen tonen (DNS, e-mail, certificaat, website), ook als de
    // scanner ze door elkaar afrondde. Bijhouden welke al in beeld zijn via sleutel + asset.
    var gezien = {};
    var STAP_VOLGORDE = Array.prototype.map.call(scanBox.querySelectorAll('[data-stap]'), function (li) { return li.dataset.stap; });
    var sleutel = function (c) { return c.key + '|' + c.asset; };
    if (lijst) Array.prototype.forEach.call(lijst.children, function (li) { gezien[li.getAttribute('data-controle')] = true; });
    var volgendeControle = function (cs) {
      var best = null;
      cs.forEach(function (c, i) {
        if (gezien[sleutel(c)]) return;
        var r = STAP_VOLGORDE.indexOf(c.groep) * 1000 + i;
        if (!best || r < best.r) best = { c: c, r: r };
      });
      return best && best.c;
    };
    var volgende = function () {
      var s = laatste;
      var cs = (s && s.controles) || [];
      var c = volgendeControle(cs);
      if (c) {
        revealing = true;
        gezien[sleutel(c)] = true;
        toon(c, false);
        shown++;
        render();
        setTimeout(volgende, REVEAL_MS);
        return;
      }
      revealing = false;
      if (s && s.status === 'klaar') afronden();
    };
    var afronden = function () {
      var s = laatste;
      if (klaarGetoond) return;
      var wacht = MIN_MS - (Date.now() - begin);
      if (wacht > 0) {
        if (nu) { nu.hidden = false; nu.textContent = 'We zetten de uitkomsten op een rij…'; }
        setTimeout(afronden, Math.min(wacht, 1500));
        return;
      }
      klaarGetoond = true;
      render();
      if (nu) nu.hidden = true;
      var titel = document.querySelector('[data-scan-titel]');
      if (titel) titel.textContent = 'Scan van ' + s.domain + ' is klaar';
      badge(q('[data-scan-badge]'), BADGE.klaar);
      q('[data-scan-tekst]').textContent = 'Klaar. Je resultaten staan in het overzicht.';
      var sv = q('[data-scan-samenvatting]');
      if (sv && s.controles && s.controles.length) { sv.textContent = samenvatting(s.controles); sv.hidden = false; }
      var res = q('[data-scan-resultaat]');
      if (res && s.result) {
        res.textContent = 'Urgentie ' + s.result.urgency + ', ' + (s.result.openFindings === 1 ? 'één punt' : s.result.openFindings + ' punten') +
          ' om naar te kijken. We sturen je zo door naar het overzicht.';
        res.hidden = false;
      }
      scanBox.querySelectorAll('[hidden]').forEach(function (el) { if (el.matches('a')) el.hidden = false; });
      setTimeout(function () { location.href = scanBox.dataset.scanKlaar; }, REDIRECT_MS);
    };
    var fouten = 0;
    var tick = async function () {
      var r;
      try { r = await send(scanBox.dataset.scan, 'GET'); } catch (e) { r = null; }
      if (!r || !r.ok) {
        if (r && r.status === 401) { location.href = '/inloggen'; return; }
        if (++fouten > 5) { q('[data-scan-tekst]').textContent = 'We kunnen de voortgang nu niet ophalen. Ververs de pagina over een minuut.'; return; }
        setTimeout(tick, 4000);
        return;
      }
      fouten = 0;
      var s = r.json;
      laatste = s;
      if (s.status !== 'klaar') badge(q('[data-scan-badge]'), BADGE[s.status] || BADGE.wachtrij);
      var tekst = q('[data-scan-tekst]');
      var titel = document.querySelector('[data-scan-titel]');
      var vast = q('[data-scan-vast]');
      var isVast = s.status === 'wachtrij' && s.wacht && s.wacht.vast;
      if (vast) {
        vast.hidden = !isVast;
        if (isVast) {
          q('[data-scan-vast-tekst]').textContent = s.wacht.tekst;
          var hulp = q('[data-scan-hulp]');
          if (hulp) { hulp.textContent = s.wacht.hulp || ''; hulp.hidden = !s.wacht.hulp; }
        }
      }
      tekst.hidden = Boolean(isVast);
      if (s.status === 'wachtrij') {
        tekst.textContent = (s.wacht && s.wacht.tekst) || 'De scan begint over een paar seconden.';
      } else if (s.status === 'bezig' || s.status === 'klaar') {
        tekst.textContent = 'We kijken van buitenaf naar je domein, mail en website. Je kunt deze pagina open laten staan.';
        if (titel && !klaarGetoond) titel.textContent = 'Qbicle scant ' + s.domain;
        if (nu && !revealing && shown >= (s.controles || []).length && s.status === 'bezig') {
          var actief = (s.steps || []).filter(function (st) { return st.status === 'bezig'; })[0];
          nu.hidden = false;
          nu.textContent = (actief ? actief.bezig : 'We controleren je domein') + '…';
        }
      }
      if (s.status === 'mislukt') {
        // Wat al gecontroleerd is direct tonen; geen kunstmatige vertraging bij een fout.
        (s.controles || []).forEach(function (c) { if (!gezien[sleutel(c)]) { gezien[sleutel(c)] = true; toon(c, true); } });
        shown = (s.controles || []).length;
        if (nu) nu.hidden = true;
        badge(q('[data-scan-badge]'), BADGE.mislukt);
        if (titel) titel.textContent = 'Scan van ' + s.domain + ' is niet gelukt';
        tekst.textContent = s.error || 'De scan is niet gelukt.';
        var opnieuw = q('[data-scan-opnieuw]');
        if (opnieuw && s.retryable) opnieuw.hidden = false;
        scanBox.querySelectorAll('a[hidden]').forEach(function (el) { if (!el.hasAttribute('data-scan-naar')) el.hidden = false; });
        return;
      }
      render();
      if (!revealing) volgende();
      if (s.status === 'klaar') return; // volgende() rondt af zodra alles in beeld is
      setTimeout(tick, 2000);
    };
    setTimeout(tick, 1500);
  }
})();

// Tabbladen op de assetpagina: direct wisselen zonder herladen, ?tab=... in de adresbalk
// (zodat herladen na een actie hetzelfde tabblad toont), pijltjestoetsen, en een link naar
// iets in een verborgen tabblad (zoals #wpk-kop of ?tab=wordpress#wpk-kop) opent eerst dat tabblad.
(function () {
  var box = document.querySelector('[data-tabs]');
  if (!box) return;
  var tabs = Array.prototype.slice.call(box.querySelectorAll('[role="tab"]'));
  function kies(key, focus) {
    var gevonden = false;
    tabs.forEach(function (t) {
      var aan = t.getAttribute('data-tab') === key;
      if (aan) gevonden = true;
      t.setAttribute('aria-selected', aan ? 'true' : 'false');
      t.tabIndex = aan ? 0 : -1;
      var p = document.getElementById(t.getAttribute('aria-controls'));
      if (p) p.hidden = !aan;
      if (aan && focus) t.focus();
    });
    if (!gevonden) return false;
    var url = new URL(location.href);
    url.searchParams.set('tab', key);
    history.replaceState(null, '', url.pathname + url.search + url.hash);
    return true;
  }
  function paneelVan(el) {
    var p = el && el.closest('[data-paneel]');
    return p ? p.getAttribute('data-paneel') : null;
  }
  function gaNaar(id) {
    var el = id && document.getElementById(id);
    if (!el) return false;
    var key = paneelVan(el);
    if (key) kies(key);
    var d = el.closest('details');
    while (d) { d.open = true; d = d.parentElement && d.parentElement.closest('details'); }
    if (el.tagName === 'DETAILS') el.open = true;
    el.scrollIntoView({ block: 'start' });
    return true;
  }
  box.addEventListener('click', function (e) {
    var t = e.target.closest('[role="tab"]');
    if (!t || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    kies(t.getAttribute('data-tab'));
  });
  box.addEventListener('keydown', function (e) {
    var t = e.target.closest('[role="tab"]');
    if (!t) return;
    var i = tabs.indexOf(t), j = -1;
    if (e.key === 'ArrowRight') j = (i + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') j = (i - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') j = 0;
    else if (e.key === 'End') j = tabs.length - 1;
    if (j < 0) return;
    e.preventDefault();
    kies(tabs[j].getAttribute('data-tab'), true);
  });
  // Links op dezelfde pagina: "#id" of "?tab=x#id".
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href]');
    if (!a || a.closest('[role="tablist"]') || e.metaKey || e.ctrlKey || e.shiftKey) return;
    var href = a.getAttribute('href');
    if (!href || (href.charAt(0) !== '#' && href.indexOf('?tab=') !== 0)) return;
    var m = /^\?tab=([\w-]+)/.exec(href);
    var id = href.indexOf('#') >= 0 ? decodeURIComponent(href.slice(href.indexOf('#') + 1)) : '';
    if (m && !kies(m[1])) return;
    e.preventDefault();
    if (id) { history.replaceState(null, '', location.pathname + location.search + '#' + id); gaNaar(id); }
  });
  if (location.hash) gaNaar(decodeURIComponent(location.hash.slice(1)));
})();

// Een link naar iets in een ingeklapt blok (bijvoorbeeld "opgelost in 30 dagen" naar de
// geschiedenis) klapt dat blok eerst open, zodat je niet op een lege plek uitkomt.
(function () {
  function openDoel() {
    if (!location.hash) return;
    var el = document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (!el) return;
    var d = el.closest('details');
    while (d) { d.open = true; d = d.parentElement && d.parentElement.closest('details'); }
    if (el.tagName === 'DETAILS') el.open = true;
  }
  window.addEventListener('hashchange', openDoel);
  openDoel();
})();

// Qbicle Assistent: knop rechtsonder, paneel met startvragen, en "Leg uit" bij bevindingen.
// Alles wat de assistent terugstuurt komt er als tekst in (textContent), nooit als HTML.
(function () {
  'use strict';
  var root = document.querySelector('[data-assistent]');
  if (!root) return;
  var org = root.getAttribute('data-assistent');
  var plek = root.getAttribute('data-plek') || 'overzicht';
  var base = '/api/v1/organisaties/' + encodeURIComponent(org) + '/assistent';
  var knop = root.querySelector('[data-as-open]');
  var paneel = root.querySelector('.as-paneel');
  var gesprek = root.querySelector('[data-as-gesprek]');
  var startBox = root.querySelector('[data-as-start]');
  var form = root.querySelector('[data-as-form]');
  var capRegel = root.querySelector('[data-as-cap]');
  var geschiedenis = [];
  var bezig = false;
  var assetMatch = /\/assets\/([0-9a-f-]{36})/.exec(location.pathname);
  var assetId = assetMatch ? assetMatch[1] : null;

  async function api(method, pad, body) {
    var res = await fetch(base + pad, {
      method: method,
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    var json = {};
    try { json = await res.json(); } catch (e) { json = {}; }
    return { ok: res.ok, status: res.status, json: json };
  }

  function el(tag, cls, tekst) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (tekst !== undefined) e.textContent = tekst;
    return e;
  }

  function toonCap(cap) {
    if (!cap || !capRegel) return;
    if (cap.status === 'op') capRegel.textContent = 'De AI-vragen van deze maand zijn op. Support helpt je verder.';
    else if (cap.status === 'bijna') capRegel.textContent = 'Je hebt ' + cap.procent + '% van de AI-vragen van deze maand gebruikt.';
    else capRegel.textContent = '';
  }

  function bronnenLijst(bronnen) {
    if (!bronnen || !bronnen.length) return null;
    var box = el('div', 'as-bronnen');
    box.appendChild(el('span', 'small', 'Bron:'));
    bronnen.forEach(function (b) {
      // Alleen links binnen de eigen klantomgeving.
      var a = b.href && /^\/o\/[0-9a-f-]{36}\//.test(b.href) ? el('a', 'as-bron', b.label) : el('span', 'as-bron', b.label);
      if (a.tagName === 'A') a.href = b.href;
      box.appendChild(a);
    });
    return box;
  }

  function voegToe(rol, tekst) {
    var b = el('div', 'as-beurt as-' + rol);
    tekst.split(/\n+/).forEach(function (regel) { if (regel.trim()) b.appendChild(el('p', null, regel)); });
    gesprek.appendChild(b);
    gesprek.scrollTop = gesprek.scrollHeight;
    return b;
  }

  function antwoordBlok(r) {
    var b = voegToe('assistent', r.antwoord);
    var bronnen = bronnenLijst(r.bronnen);
    if (bronnen) b.appendChild(bronnen);
    var acties = el('div', 'as-acties');
    if (r.weetNiet) {
      var sup = el('button', 'btn secondary', 'Vraag het support');
      sup.type = 'button';
      sup.addEventListener('click', async function () {
        sup.disabled = true;
        var res = await api('POST', '/gesprekken/' + r.gesprekId + '/support', {});
        sup.replaceWith(el('p', 'small', res.ok ? 'Doorgestuurd naar support. Je krijgt antwoord per mail.' : (res.json.bericht || 'Doorsturen is niet gelukt.')));
      });
      acties.appendChild(sup);
    }
    [['1', 'Goed antwoord'], ['-1', 'Geen goed antwoord']].forEach(function (d) {
      var k = el('button', 'linkbtn as-duim', d[0] === '1' ? 'Klopt' : 'Klopt niet');
      k.type = 'button';
      k.setAttribute('aria-label', d[1]);
      k.addEventListener('click', async function () {
        await api('POST', '/gesprekken/' + r.gesprekId + '/feedback', { duim: Number(d[0]) });
        acties.querySelectorAll('.as-duim').forEach(function (x) { x.remove(); });
        acties.appendChild(el('span', 'small', 'Bedankt.'));
      });
      acties.appendChild(k);
    });
    b.appendChild(acties);
    if (r.vervolgvragen && r.vervolgvragen.length) {
      var v = el('div', 'as-start');
      r.vervolgvragen.forEach(function (q) { v.appendChild(startKnop(q)); });
      b.appendChild(v);
    }
  }

  function startKnop(q) {
    var k = el('button', 'as-chip', q);
    k.type = 'button';
    k.addEventListener('click', function () { vraag(q); });
    return k;
  }

  async function vraag(tekst) {
    if (bezig || !tekst.trim()) return;
    bezig = true;
    startBox.hidden = true;
    voegToe('klant', tekst);
    var wacht = voegToe('assistent as-wacht', 'Even kijken in je gegevens…');
    var res = await api('POST', '/vraag', { vraag: tekst, geschiedenis: geschiedenis.slice(-12), plek: plek, assetId: assetId });
    wacht.remove();
    if (res.ok) {
      antwoordBlok(res.json);
      toonCap(res.json.cap);
      geschiedenis.push({ rol: 'klant', tekst: tekst }, { rol: 'assistent', tekst: res.json.antwoord });
    } else {
      voegToe('assistent', res.json.bericht || 'Er ging iets mis. Probeer het later opnieuw.');
    }
    bezig = false;
  }

  function open(aan) {
    paneel.hidden = !aan;
    knop.setAttribute('aria-expanded', aan ? 'true' : 'false');
    if (aan) root.querySelector('textarea').focus();
  }

  async function start() {
    var s = await api('GET', '');
    if (!s.ok || !s.json.beschikbaar || !s.json.aan) return;
    knop.hidden = false;
    toonCap(s.json.cap);
    (s.json.startvragen[plek] || s.json.startvragen.overzicht).slice(0, 4).forEach(function (q) { startBox.appendChild(startKnop(q)); });
    knop.addEventListener('click', function () { open(paneel.hidden); });
    root.querySelector('[data-as-sluit]').addEventListener('click', function () { open(false); knop.focus(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !paneel.hidden) { open(false); knop.focus(); } });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var t = form.querySelector('textarea');
      var q = t.value;
      t.value = '';
      vraag(q);
    });
    form.querySelector('textarea').addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); }
    });
    root.querySelector('[data-as-wis]').addEventListener('click', async function () {
      var res = await api('DELETE', '/gesprekken', {});
      gesprek.querySelectorAll('.as-beurt').forEach(function (x) { x.remove(); });
      geschiedenis = [];
      startBox.hidden = false;
      voegToe('assistent', res.ok ? 'Je gesprekken zijn gewist.' : 'Wissen is niet gelukt.');
    });

    // Helpagent in het helpcentrum: "Vraag de helpagent" stelt de gezochte vraag in het paneel.
    document.querySelectorAll('[data-as-vraag]').forEach(function (box) {
      var q = box.getAttribute('data-as-vraag') || '';
      if (!q.trim()) return;
      box.hidden = false;
      box.querySelector('button').addEventListener('click', function () {
        open(true);
        vraag(q);
      });
    });

    // "Leg uit" bij elke bevinding.
    document.querySelectorAll('[data-leg-uit]').forEach(function (box) {
      box.hidden = false;
      var b = box.querySelector('button');
      var uit = box.querySelector('.as-uitleg');
      b.addEventListener('click', async function () {
        b.disabled = true;
        uit.hidden = false;
        uit.textContent = 'Even kijken…';
        var res = await api('POST', '/uitleg', { findingId: box.getAttribute('data-leg-uit') });
        uit.textContent = '';
        if (!res.ok) { uit.appendChild(el('p', null, res.json.bericht || 'Uitleg is nu niet beschikbaar.')); b.disabled = false; return; }
        uit.appendChild(el('p', null, res.json.antwoord));
        var br = bronnenLijst(res.json.bronnen);
        if (br) uit.appendChild(br);
        var meer = el('button', 'linkbtn', 'Stel een vraag hierover');
        meer.type = 'button';
        meer.addEventListener('click', function () { open(true); });
        uit.appendChild(meer);
        b.hidden = true;
        toonCap(res.json.cap);
      });
    });
  }
  start();
})();

// Kop: het puntje bij het belletje (ongelezen meldingen) en de kleur van het statusvinkje.
// Zonder JavaScript zijn het gewone links; hier vullen we alleen de stand in.
(function () {
  'use strict';
  var bel = document.querySelector('[data-meldingen-teller]');
  if (bel) {
    fetch(bel.getAttribute('data-meldingen-teller'), { credentials: 'same-origin', headers: { accept: 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        if (!j || !j.ongelezen) return;
        var stip = bel.querySelector('[data-melding-stip]');
        var tekst = bel.querySelector('[data-melding-tekst]');
        if (stip) stip.hidden = false;
        if (tekst) tekst.textContent = j.ongelezen === 1 ? ', één nieuwe' : ', ' + j.ongelezen + ' nieuwe';
        bel.setAttribute('aria-label', 'Meldingen' + (j.ongelezen === 1 ? ', één nieuwe' : ', ' + j.ongelezen + ' nieuwe'));
      })
      .catch(function () {});
  }

  var st = document.querySelector('[data-status-bron]');
  if (st) {
    fetch(st.getAttribute('data-status-bron'), { headers: { accept: 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        if (!j) return;
        // Alleen een puntje bij verstoord of storing; "werkt" en "niet gemeten" laten we rustig.
        var stip = st.querySelector('[data-status-stip]');
        if (stip && (j.stand === 'verstoord' || j.stand === 'storing')) {
          stip.hidden = false;
          stip.className = 'status-stip ss-' + j.stand;
        }
        st.setAttribute('title', 'Systeemstatus: ' + j.zin);
        st.setAttribute('aria-label', 'Systeemstatus: ' + j.zin);
      })
      .catch(function () {});
  }

  // Een melding openen = gelezen. sendBeacon kan geen JSON met eigen kop sturen, dus fetch met keepalive.
  document.addEventListener('click', function (e) {
    var a = e.target instanceof Element ? e.target.closest('[data-melding-open]') : null;
    if (!a) return;
    try {
      fetch(a.getAttribute('data-melding-api'), {
        method: 'POST',
        keepalive: true,
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ sleutel: a.getAttribute('data-melding-open') }),
      }).catch(function () {});
    } catch (err) { /* openen gaat altijd door */ }
  });

  // Wachtwoordcheck (k-anonimiteit): de hash maken we hier in de browser. Alleen de eerste 5 tekens gaan naar
  // de server; de vergelijking gebeurt hier. Het wachtwoord verlaat de browser nooit en wordt daarna gewist.
  document.querySelectorAll('form[data-wachtwoordcheck]').forEach(function (form) {
    var uit = form.querySelector('[data-wachtwoordcheck-uitkomst]');
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      var veld = form.querySelector('input[type="password"]');
      var ww = veld ? veld.value : '';
      if (!ww) return;
      uit.className = 'small';
      uit.textContent = 'Bezig met controleren…';
      try {
        var buf = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(ww));
        var hex = Array.from(new Uint8Array(buf)).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('').toUpperCase();
        veld.value = '';
        ww = '';
        var res = await fetch(form.getAttribute('data-wachtwoordcheck') + hex.slice(0, 5), { credentials: 'same-origin', headers: { accept: 'text/plain' } });
        if (!res.ok) throw new Error('status ' + res.status);
        var rest = hex.slice(5);
        var aantal = 0;
        (await res.text()).split('\n').forEach(function (r) {
          var d = r.trim().split(':');
          if (d[0] === rest) aantal = parseInt(d[1], 10) || 0;
        });
        hex = '';
        if (aantal > 0) {
          uit.className = 'melding crit';
          uit.textContent = 'Dit wachtwoord kwam ' + aantal.toLocaleString('nl-NL') + ' keer voor in datalekken. Gebruik het nergens meer en kies een nieuw, uniek wachtwoord.';
        } else {
          uit.className = 'melding';
          uit.textContent = 'Niet gevonden in bekende datalekken. Dat zegt niet dat het sterk is: gebruik een lang, uniek wachtwoord met tweestapsverificatie.';
        }
      } catch (err) {
        uit.className = 'melding warn';
        uit.textContent = 'De controle lukte nu niet, dus dit is niet gecontroleerd. Probeer het zo opnieuw.';
      }
    });
  });

  // Verloop: zweven, tikken of Tab op een week zet die week in de weekregel (tekst komt van de server).
  document.querySelectorAll('[data-verloop]').forEach(function (kaart) {
    var regel = kaart.querySelector('[data-weekregel]');
    if (!regel) return;
    function kies(i) {
      kaart.querySelectorAll('[data-verloop-week]').forEach(function (el) {
        var aan = el.getAttribute('data-verloop-week') === i;
        el.classList.toggle('gekozen', aan);
        if (aan && el.hasAttribute('data-tekst')) regel.textContent = el.getAttribute('data-tekst');
      });
      kaart.querySelectorAll('[data-verloop-staaf]').forEach(function (el) {
        el.classList.toggle('gekozen', el.getAttribute('data-verloop-staaf') === i);
      });
    }
    kaart.querySelectorAll('[data-verloop-week]').forEach(function (el) {
      var i = el.getAttribute('data-verloop-week');
      ['mouseenter', 'focus', 'click'].forEach(function (ev) { el.addEventListener(ev, function () { kies(i); }); });
      el.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); kies(i); return; }
        // Eén tabstop voor de hele grafiek; pijltjes gaan naar de vorige of volgende week.
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        var weken = Array.prototype.slice.call(kaart.querySelectorAll('[data-verloop-week][tabindex]'));
        var j = weken.indexOf(el) + (e.key === 'ArrowLeft' ? -1 : 1);
        if (j < 0 || j >= weken.length) return;
        e.preventDefault();
        el.setAttribute('tabindex', '-1');
        weken[j].setAttribute('tabindex', '0');
        weken[j].focus();
      });
    });
  });

  // Profielmenu sluiten bij een klik ernaast of Escape.
  var profiel = document.querySelector('details.profiel');
  if (profiel) {
    document.addEventListener('click', function (e) { if (profiel.open && !profiel.contains(e.target)) profiel.open = false; });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && profiel.open) { profiel.open = false; profiel.querySelector('summary').focus(); } });
  }
})();
