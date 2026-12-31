/* Orbita 2027 – veškerý JavaScript webu.
   Klasický skript (ne ES modul), aby fungoval i z file://. Data: window.FESTIVAL_DATA z data.js.
   Stránka se pozná podle <body data-stranka="…">. */
(function () {
  'use strict';

  var D = window.FESTIVAL_DATA;
  if (!D) return;
  var C = D.ciselniky;
  var WEB = D.festival.web + '/';
  var stranka = document.body.getAttribute('data-stranka');

  // ---------- pomocné funkce ----------
  function mapa(arr) { var m = {}; arr.forEach(function (x) { m[x.id] = x; }); return m; }
  var SC = mapa(D.sceny), U = mapa(D.ucinkujici), FI = mapa(D.filmy), PR = mapa(D.program);
  var PROGRAM = D.program.slice().sort(function (a, b) { return cas(a.zacatek) - cas(b.zacatek) || a.id.localeCompare(b.id); });

  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function cas(iso) { return Date.parse(iso); }
  function hm(iso) { return iso.slice(11, 16); }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  // bez diakritiky a velikosti písmen; po znacích, aby indexy seděly s originálem (kvůli <mark>)
  function foldZnak(ch) {
    var f = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    return f.length === 1 ? f : ch.toLowerCase().charAt(0) || ch;
  }
  function fold(s) { return Array.prototype.map.call(String(s), foldZnak).join(''); }
  function jmeno(u) { return u.jmeno + ' ' + u.prijmeni; }
  function inicialy(u) { return u.jmeno.charAt(0) + u.prijmeni.charAt(0); }
  function plural(n, tvary) { return n + ' ' + (n === 1 ? tvary[0] : n >= 2 && n <= 4 ? tvary[1] : tvary[2]); }
  function vekText(v) { return v ? 'od ' + v + ' let' : 'pro všechny'; }
  var collator = new Intl.Collator('cs');
  var nazvyZemi = (function () {
    try { var dn = new Intl.DisplayNames(['cs'], { type: 'region' }); return function (k) { return dn.of(k); }; }
    catch (e) { return function (k) { return k; }; }
  })();

  function oznam(text) {
    var o = $('#oznameni');
    if (!o) return;
    o.textContent = '';
    setTimeout(function () { o.textContent = text; }, 50);
  }

  function jsonLd(id, obj) {
    var s = document.getElementById(id);
    if (!s) { s = document.createElement('script'); s.type = 'application/ld+json'; s.id = id; document.head.appendChild(s); }
    s.textContent = JSON.stringify(obj);
  }

  // položky, kde účinkující vystupuje (index pro detail a filtr podle dne)
  var polozkyOsoby = {};
  PROGRAM.forEach(function (p) {
    p.ucinkujici.forEach(function (x) { (polozkyOsoby[x.ucinkujiciId] = polozkyOsoby[x.ucinkujiciId] || []).push(p); });
  });
  var projekceFilmu = {};
  PROGRAM.forEach(function (p) { p.filmIds.forEach(function (f) { (projekceFilmu[f] = projekceFilmu[f] || []).push(p); }); });

  // ---------- stav formuláře <-> URL (filtr programu, hostů, filmů) ----------
  function formZUrl(form) {
    var q = new URLSearchParams(location.search);
    $$('input, select', form).forEach(function (el) {
      if (!el.name) return;
      var hodnoty = q.getAll(el.name);
      if (el.type === 'checkbox' || el.type === 'radio') {
        el.checked = hodnoty.indexOf(el.value) !== -1;
      } else if (el.tagName === 'SELECT') {
        var v = q.get(el.name) || '';
        el.value = $$('option', el).some(function (o) { return o.value === v; }) ? v : el.options[0].value;
      }
    });
    // skupina přepínačů bez platné hodnoty z URL -> výchozí volba (value="")
    $$('input[type="radio"][value=""]', form).forEach(function (el) {
      if (!form.querySelector('input[type="radio"][name="' + el.name + '"]:checked')) el.checked = true;
    });
  }
  function urlZFormu(form) {
    var q = new URLSearchParams();
    new FormData(form).forEach(function (v, k) { if (v !== '') q.append(k, v); });
    var s = q.toString();
    history.replaceState(null, '', location.pathname + (s ? '?' + s : '') + location.hash);
  }
  function napojFiltr(form, render) {
    formZUrl(form);
    var odeslat = $('[type="submit"]', form);
    if (odeslat) odeslat.hidden = true; // s JS se filtruje okamžitě
    function zmena() { urlZFormu(form); render(true); }
    form.addEventListener('change', zmena);
    form.addEventListener('submit', function (e) { e.preventDefault(); zmena(); });
    render(false);
  }
  function aktivniKriteria(form) {
    var n = 0;
    new FormData(form).forEach(function (v) { if (v !== '') n++; });
    return n;
  }

  function prejdiNaKotvu() {
    if (!location.hash) return;
    var cil = document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (!cil) return;
    cil.classList.add('zvyrazneno');
    cil.setAttribute('tabindex', '-1');
    cil.scrollIntoView();
    cil.focus({ preventScroll: true });
  }

  // ---------- Můj program (localStorage) ----------
  var KLIC = 'orbita.mujProgram.v1';
  var ulozeno = {
    nacti: function () {
      try {
        var a = JSON.parse(localStorage.getItem(KLIC) || '[]');
        return Array.isArray(a) ? a.filter(function (id) { return PR[id]; }) : [];
      } catch (e) { return []; }
    },
    uloz: function (a) {
      try { localStorage.setItem(KLIC, JSON.stringify(a)); return true; } catch (e) { return false; }
    },
    ma: function (id) { return this.nacti().indexOf(id) !== -1; },
    prepni: function (id) { // vrací nový stav, nebo null při chybě úložiště
      var a = this.nacti(), i = a.indexOf(id);
      if (i === -1) a.push(id); else a.splice(i, 1);
      return this.uloz(a) ? i === -1 : null;
    }
  };

  function tlacitkoUlozit(id) {
    var on = ulozeno.ma(id);
    return '<button type="button" class="ulozit" data-ulozit="' + id + '" data-ulozeno="' + on + '" aria-describedby="' + id + '-n">' +
      (on ? '★ Odebrat z Můj program' : '☆ Uložit do Můj program') + '</button>';
  }
  function nastavTlacitko(b, on) {
    b.setAttribute('data-ulozeno', String(on));
    b.textContent = on ? '★ Odebrat z Můj program' : '☆ Uložit do Můj program';
  }
  function aktualizujPocet() {
    var n = ulozeno.nacti().length;
    $$('[data-pocet]').forEach(function (el) { el.innerHTML = n ? '<span class="vh">, uloženo: </span>' + n : ''; });
  }

  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-ulozit]');
    if (!b) return;
    var id = b.getAttribute('data-ulozit');
    var on = ulozeno.prepni(id);
    if (on === null) { oznam('Uložení se nezdařilo: prohlížeč nepovoluje ukládání dat (např. v anonymním režimu).'); return; }
    $$('[data-ulozit="' + id + '"]').forEach(function (x) { nastavTlacitko(x, on); });
    aktualizujPocet();
    oznam('„' + PR[id].nazev + '“ ' + (on ? 'uloženo do Můj program.' : 'odebráno z Můj program.'));
    if (stranka === 'muj-program') { mujProgram(); var h = $('h1'); h.setAttribute('tabindex', '-1'); h.focus(); }
  });
  window.addEventListener('storage', function (e) {
    if (e.key !== KLIC) return;
    aktualizujPocet();
    $$('[data-ulozit]').forEach(function (b) { nastavTlacitko(b, ulozeno.ma(b.getAttribute('data-ulozit'))); });
    if (stranka === 'muj-program') mujProgram();
  });

  // ---------- kategorie programu: barva + ikona v odznaku (ne barevný pruh) ----------
  var IKONY = {
    projekce: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 5v14M17 5v14M3 9.5h4M3 14.5h4M17 9.5h4M17 14.5h4"/>',
    prednaska: '<rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M12 16v4M8 20h8M7 12l3-3 2 2 4-4"/>',
    debata: '<path d="M3.5 5h11v7.5H8L4.5 15.5z"/><path d="M14.5 8.5h6V17l-3-2.5h-6v-2"/>',
    pozorovani: '<path d="M19.5 14.5A8 8 0 1 1 9.5 4.5a6.5 6.5 0 0 0 10 10z"/><path d="M17 3.5v3M15.5 5h3"/>',
    workshop: '<path d="M14.7 6.3a4 4 0 0 0 5 5L11 20a2.1 2.1 0 0 1-3-3z"/><path d="M14.7 6.3L17 4l3 3-2.3 2.3"/>',
    detsky: '<path d="M12 2.5c3 2.2 4.5 5.4 4.5 9.5l-2 3.5h-5l-2-3.5c0-4.1 1.5-7.3 4.5-9.5z"/><circle cx="12" cy="9.5" r="1.6"/><path d="M9.5 15.5L7.5 20M14.5 15.5l2 4.5M12 17v4"/>'
  };
  function odznak(typ) {
    return '<span class="odznak odznak--' + typ + '"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + IKONY[typ] + '</svg>' + C.typ[typ] + '</span>';
  }
  function legenda() {
    return '<section class="legenda" aria-labelledby="h-legenda"><h2 id="h-legenda">Legenda kategorií</h2><ul class="stitky">' +
      Object.keys(IKONY).map(function (t) { return '<li>' + odznak(t) + '</li>'; }).join('') + '</ul></section>';
  }
  // ilustrace karet (vlastní SVG z tools/make-images.py) – soubor podle kategorie, alt text česky
  var OBRAZKY = {
    'program-projekce': 'promítací plátno s planetou pod hvězdnou oblohou',
    'program-prednaska': 'tabule s oběžnou dráhou a řečnický pult',
    'program-debata': 'dvě bubliny rozhovoru',
    'program-pozorovani': 'dalekohled mířící na noční oblohu s Měsícem a meteory',
    'program-workshop': 'ozubené kolo a klíč na pracovním stole',
    'program-detsky': 'startující raketa s obláčky kouře',
    'film-hard-scifi': 'vesmírná stanice nad okrajem planety',
    'film-kosmicka-opera': 'planeta s prstencem a dvě vesmírné lodě',
    'film-dystopie': 'město mrakodrapů pod kupolí',
    'film-dokument': 'Země z vesmíru',
    'film-klasika': 'létající talíř ve stylu starých filmů',
    'film-kratky': 'filmový pás a hvězda',
    'film-rodinny': 'raketa a Měsíc',
    'film-animovany': 'usměvavá planeta s prstencem',
    'host-reziser': 'filmová klapka',
    'host-herec': 'postava v kuželu reflektoru',
    'host-scenarista': 'zápisník a pero',
    'host-producent': 'filmová cívka',
    'host-vedec': 'model atomu',
    'host-astronom': 'dalekohled a Měsíc',
    'host-moderator': 'mikrofon',
    'host-lektor': 'tabule s nakreslenou raketou'
  };
  function obrazek(klic) {
    return OBRAZKY[klic] ? '<img class="karta__obrazek" src="images/karty/' + klic + '.svg" width="640" height="360" loading="lazy" alt="Ilustrace: ' + OBRAZKY[klic] + '">' : '';
  }

  // první věta delšího textu na kartu; celý text zůstává v detailu
  function veta(t) { var m = String(t).match(/^.*?[.!?](?=\s|$)/); return m ? m[0] : t; }
  function kdyKde(p) {
    return esc(C.dny[p.den]) + ', <time datetime="' + p.zacatek + '">' + hm(p.zacatek) + '</time> · ' + esc(SC[p.sceneId].nazev);
  }

  // ---------- karta programové položky ----------
  function odkazOsoby(x) {
    var role = x.role === 'host' ? '' : ' (' + C.roleVPolozce[x.role].toLowerCase() + ')';
    return '<a href="ucinkujici-detail.html?id=' + x.ucinkujiciId + '">' + esc(jmeno(U[x.ucinkujiciId])) + '</a>' + role;
  }
  function karta(p, h, moznosti) {
    moznosti = moznosti || {};
    var s = SC[p.sceneId];
    var filmy = p.filmIds.map(function (id) { return '<a href="filmy.html#' + id + '">' + esc(FI[id].nazev) + '</a>'; }).join(', ');
    var lide = p.ucinkujici.map(odkazOsoby).join(', ');
    var podrobnosti = (filmy ? '<p>' + (p.filmIds.length > 1 ? 'Filmy: ' : 'Film: ') + filmy + '</p>' : '') +
      (lide ? '<p>Účinkují: ' + lide + '</p>' : '') +
      (p.typ === 'pozorovani' ? oblohaVKarte(p.den) : '');
    var html = '<article class="polozka" id="' + p.id + '">' + obrazek('program-' + p.typ) +
      '<h' + h + ' id="' + p.id + '-n">' + esc(p.nazev) + '</h' + h + '>' +
      '<p class="polozka__odznak">' + odznak(p.typ) + '</p>' +
      '<p class="polozka__meta">' + (moznosti.den ? esc(C.dny[p.den]) + ', ' : '') +
      '<time datetime="' + p.zacatek + '">' + hm(p.zacatek) + '</time>–<time datetime="' + p.konec + '">' + hm(p.konec) + '</time>' +
      ' · <a href="sceny.html#' + s.id + '">' + esc(s.nazev) + '</a></p>' +
      '<p>' + esc(p.popis) + '</p>' +
      '<ul class="stitky"><li class="stitek">' + vekText(p.vekOd) + '</li>' +
      p.tagy.map(function (t) { return '<li class="stitek">' + esc(C.tagy[t]) + '</li>'; }).join('') +
      (p.vstup !== 'v-cene' ? '<li class="stitek stitek--akcent">' + C.vstup[p.vstup] + '</li>' : '') + '</ul>' +
      (podrobnosti ? '<details class="vice"><summary>Podrobnosti<span class="vh">: ' + esc(p.nazev) + '</span></summary>' + podrobnosti + '</details>' : '') +
      (moznosti.navic || '') +
      tlacitkoUlozit(p.id) +
      '</article>';
    return html;
  }
  function oblohaVKarte(den) {
    var o = obloha(den);
    return '<p>' + (o ? 'Obloha: úplná tma od ' + o.konecAstronomickehoSoumraku + ', Měsíc zapadá v ' + o.mesic.zapad +
      ', až ' + o.perseidyOdhadZHR + ' meteorů za hodinu (' + C.hodnoceni[o.hodnoceni].toLowerCase() + ' podmínky). ' : '') +
      '<a href="obloha.html#vecer-' + den + '">Podmínky na obloze tento večer</a></p>';
  }
  function seznamKaret(polozky, h, moznosti) {
    return '<ul class="seznam seznam--mrizka">' + polozky.map(function (p) { return '<li>' + karta(p, h, moznosti) + '</li>'; }).join('') + '</ul>';
  }
  function odkazNaPolozku(p) { return 'program.html?den=' + p.den + '#' + p.id; }

  function ldUdalost(p) {
    var o = {
      '@type': p.typ === 'projekce' ? 'ScreeningEvent' : 'Event',
      name: p.nazev,
      startDate: p.zacatek,
      endDate: p.konec,
      description: p.popis,
      eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
      eventStatus: 'https://schema.org/EventScheduled',
      location: { '@type': 'Place', name: SC[p.sceneId].nazev + ', ' + D.festival.misto.nazev, address: D.festival.kontakt.adresa },
      url: WEB + odkazNaPolozku(p)
    };
    if (p.filmIds.length === 1) o.workPresented = { '@type': 'Movie', name: FI[p.filmIds[0]].nazev };
    if (p.ucinkujici.length) o.performer = p.ucinkujici.map(function (x) { return { '@type': 'Person', name: jmeno(U[x.ucinkujiciId]) }; });
    return o;
  }

  // ---------- účet (maketa, jen localStorage) ----------
  // Ukládá se jen jméno a e-mail přihlášeného uživatele. Hesla se neukládají ani neověřují, nic se neodesílá.
  var KLIC_UCET = 'orbita.uzivatel.v1', KLIC_UCTY = 'orbita.ucty.v1';
  var ucet = {
    cti: function (k, vychozi) { try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? vychozi : v; } catch (e) { return vychozi; } },
    pis: function (k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
    kdo: function () {
      var u = this.cti(KLIC_UCET, null);
      return u && typeof u.jmeno === 'string' && typeof u.email === 'string' ? { jmeno: u.jmeno, email: u.email } : null;
    },
    prihlas: function (jmeno, email) {
      var ok = this.pis(KLIC_UCET, { jmeno: jmeno, email: email });
      if (ok) hlavickaUctu();
      return ok;
    },
    odhlas: function () { this.pis(KLIC_UCET, null); hlavickaUctu(); },
    // seznam registrovaných (jméno + e-mail), aby přihlášení e-mailem znalo jméno
    registruj: function (jmeno, email) {
      var a = this.cti(KLIC_UCTY, []);
      a = (Array.isArray(a) ? a : []).filter(function (x) { return x && x.email !== email; });
      a.push({ jmeno: jmeno, email: email });
      return this.pis(KLIC_UCTY, a);
    },
    jmenoPro: function (email) {
      var a = this.cti(KLIC_UCTY, []);
      var x = (Array.isArray(a) ? a : []).filter(function (x) { return x && x.email === email; })[0];
      return x ? x.jmeno : null;
    }
  };
  window.OrbitaUcet = ucet; // pro pokladnu (předvyplnění kontaktu)

  function inicialyZeJmena(j) {
    return j.trim().split(/\s+/).slice(0, 2).map(function (c) { return c.charAt(0).toUpperCase(); }).join('') || '?';
  }
  function hlavickaUctu() {
    var box = $('[data-ucet]');
    if (!box) return;
    var u = ucet.kdo();
    if (!u) {
      if (box.getAttribute('data-stav') === 'prihlasen') box.innerHTML = box.getAttribute('data-puvodni');
      box.removeAttribute('data-stav');
      return;
    }
    if (!box.hasAttribute('data-puvodni')) box.setAttribute('data-puvodni', box.innerHTML);
    box.setAttribute('data-stav', 'prihlasen');
    box.innerHTML =
      '<button type="button" class="ikona-odkaz" aria-expanded="false" aria-controls="ucet-menu">' +
      '<span class="avatar avatar--mini" aria-hidden="true">' + esc(inicialyZeJmena(u.jmeno)) + '</span>' +
      '<span class="ikona-odkaz__text">' + esc(u.jmeno) + '</span><span class="vh"> – účet</span></button>' +
      '<ul class="ucet__menu" id="ucet-menu" hidden>' +
      '<li class="ucet__kdo">' + esc(u.email) + '</li>' +
      '<li><a href="muj-program.html">Můj program</a></li>' +
      '<li><a href="ucet.html#vstupenky">Moje vstupenky</a></li>' +
      '<li><button type="button" data-odhlasit>Odhlásit</button></li></ul>';
  }
  function zavriMenuUctu(vratitFokus) {
    var b = $('[data-ucet] [aria-expanded="true"]');
    if (!b) return;
    b.setAttribute('aria-expanded', 'false');
    $('#ucet-menu').hidden = true;
    if (vratitFokus) b.focus();
  }
  document.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target : null;
    if (!t) return;
    var b = t.closest('[data-ucet] [aria-controls="ucet-menu"]');
    if (b) {
      var otevrit = b.getAttribute('aria-expanded') !== 'true';
      b.setAttribute('aria-expanded', String(otevrit));
      $('#ucet-menu').hidden = !otevrit;
      if (otevrit) $('#ucet-menu a').focus();
      return;
    }
    if (t.closest('[data-odhlasit]')) {
      ucet.odhlas();
      oznam('Byli jste odhlášeni.');
      if (stranka === 'ucet') ucetStranka();
      else { var odkaz = $('[data-ucet] a'); if (odkaz) odkaz.focus(); }
      return;
    }
    if (!t.closest('[data-ucet]')) zavriMenuUctu(false);
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') zavriMenuUctu(true); });
  document.addEventListener('focusin', function (e) { if (!e.target.closest('[data-ucet]')) zavriMenuUctu(false); });

  // ---------- počet v košíku (logika košíku je v kosik.js) ----------
  function pocetKosiku() {
    if (!window.Kosik) return;
    var n = window.Kosik.pocetKusu();
    $$('[data-kosik-pocet]').forEach(function (el) { el.innerHTML = n ? '<span class="vh">, položek: </span>' + n : ''; });
  }
  document.addEventListener('kosik-zmena', pocetKosiku);
  window.addEventListener('storage', function (e) {
    if (e.key === KLIC_UCET) { hlavickaUctu(); if (stranka === 'ucet') ucetStranka(); }
    if (window.Kosik && e.key === window.Kosik.KLIC) {
      pocetKosiku();
      if (stranka === 'kosik') kosikStranka();
    }
  });

  // ---------- mobilní menu ----------
  (function () {
    var b = $('.menu-tlacitko'), nav = $('.hlavni-nav');
    if (!b || !nav) return;
    b.hidden = false;
    b.addEventListener('click', function () {
      var otevrit = b.getAttribute('aria-expanded') !== 'true';
      b.setAttribute('aria-expanded', String(otevrit));
      nav.classList.toggle('otevreno', otevrit);
    });
  })();

  // ================= STRÁNKY =================

  // ---------- A) Program s filtrem ----------
  function program() {
    var form = $('#filtr-programu'), vystup = $('#vysledky'), stav = $('#stav'), details = $('.filtr'), souhrn = $('.filtr > summary');
    if (window.matchMedia('(max-width: 47.99em)').matches && location.search) details.open = false;

    function render(zUzivatele) {
      var f = new FormData(form);
      var den = f.get('den') || '', sceny = f.getAll('scena'), typy = f.getAll('typ'),
        zanr = f.get('zanr') || '', vek = f.get('vek') || '', bezb = f.get('bezbarierove') === '1';
      var vysledek = PROGRAM.filter(function (p) {
        return (!den || p.den === den) &&
          (!sceny.length || sceny.indexOf(p.sceneId) !== -1) &&
          (!typy.length || typy.indexOf(p.typ) !== -1) &&
          (!zanr || p.filmIds.some(function (id) { return FI[id].subzanr.indexOf(zanr) !== -1; })) &&
          (vek === '' || p.vekOd <= Number(vek)) &&
          (!bezb || SC[p.sceneId].pristupnost.bezbarierova === 'ano');
      });
      var n = aktivniKriteria(form);
      souhrn.textContent = 'Filtr programu' + (n ? ' (' + plural(n, ['aktivní', 'aktivní', 'aktivních']) + ')' : '');

      if (!vysledek.length) {
        vystup.innerHTML = '<p>Žádná položka programu neodpovídá zvolenému filtru. <a href="program.html">Zrušit filtry</a></p>';
      } else {
        var dny = {};
        vysledek.forEach(function (p) { (dny[p.den] = dny[p.den] || []).push(p); });
        vystup.innerHTML = Object.keys(dny).sort().map(function (d) {
          return '<section aria-labelledby="den-' + d + '"><h2 id="den-' + d + '">' + esc(C.dny[d]) +
            ' <small class="meta">(' + plural(dny[d].length, ['položka', 'položky', 'položek']) + ')</small></h2>' +
            seznamKaret(dny[d], 3) + '</section>';
        }).join('');
      }
      var text = vysledek.length ? 'Nalezeno: ' + plural(vysledek.length, ['položka', 'položky', 'položek']) + '.' : 'Nenalezena žádná položka.';
      stav.textContent = zUzivatele ? '' : text;
      if (zUzivatele) setTimeout(function () { stav.textContent = text; }, 50);

      jsonLd('ld-program', {
        '@context': 'https://schema.org', '@type': 'ItemList', name: 'Program festivalu Orbita 2027',
        itemListElement: vysledek.map(function (p, i) { return { '@type': 'ListItem', position: i + 1, item: ldUdalost(p) }; })
      });
      if (!zUzivatele) prejdiNaKotvu();
    }
    var leg = $('#legenda');
    if (leg) leg.innerHTML = legenda();
    napojFiltr(form, render);

    var kopirovat = $('#kopirovat-odkaz');
    kopirovat.hidden = false;
    kopirovat.addEventListener('click', function () {
      var url = location.href;
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(url).then(function () { oznam('Odkaz na výběr zkopírován do schránky.'); },
          function () { ukazOdkaz(url); });
      } else ukazOdkaz(url);
    });
    function ukazOdkaz(url) {
      var pole = $('#odkaz-vyberu');
      pole.hidden = false;
      var input = $('input', pole);
      input.value = url;
      input.focus();
      input.select();
      oznam('Odkaz nelze zkopírovat automaticky. Je označený v poli Odkaz na výběr, zkopírujte jej klávesami Ctrl+C.');
    }
  }

  // ---------- D) Hosté a tvůrci ----------
  function ucinkujici() {
    var form = $('#filtr-hostu'), vystup = $('#vysledky'), stav = $('#stav');
    function render(zUzivatele) {
      var f = new FormData(form), role = f.get('role') || '', den = f.get('den') || '', razeni = f.get('razeni') || 'az';
      var seznam = D.ucinkujici.filter(function (u) {
        return (!role || u.role.indexOf(role) !== -1) &&
          (!den || (polozkyOsoby[u.id] || []).some(function (p) { return p.den === den; }));
      }).sort(function (a, b) {
        var r = collator.compare(a.prijmeni, b.prijmeni) || collator.compare(a.jmeno, b.jmeno);
        return razeni === 'za' ? -r : r;
      });
      vystup.innerHTML = seznam.length ? '<ul class="seznam seznam--mrizka">' + seznam.map(function (u) {
        var vystoupeni = polozkyOsoby[u.id] || [];
        return '<li><article class="karta">' + obrazek('host-' + u.role[0]) + '<div>' +
          '<h2><a href="ucinkujici-detail.html?id=' + u.id + '">' + esc(jmeno(u)) + '</a></h2>' +
          '<p class="meta">' + (vystoupeni.length ? kdyKde(vystoupeni[0]) + (vystoupeni.length > 1 ? ' a další termíny' : '') : 'Bez vystoupení v programu') + '</p>' +
          '<p>' + esc(veta(u.medailon)) + '</p>' +
          '<ul class="stitky">' + u.role.map(function (r) { return '<li class="stitek">' + C.role[r] + '</li>'; }).join('') +
          (u.obor ? '<li class="stitek">' + esc(u.obor) + '</li>' : '') + '</ul>' +
          '</div></article></li>';
      }).join('') + '</ul>' : '<p>Filtru neodpovídá nikdo. <a href="ucinkujici.html">Zrušit filtry</a></p>';
      var text = 'Zobrazeno: ' + plural(seznam.length, ['host nebo tvůrce', 'hosté a tvůrci', 'hostů a tvůrců']) + '.';
      stav.textContent = '';
      setTimeout(function () { stav.textContent = text; }, zUzivatele ? 50 : 0);
      jsonLd('ld-seznam', {
        '@context': 'https://schema.org', '@type': 'ItemList', name: 'Hosté a tvůrci festivalu Orbita 2027',
        itemListElement: seznam.map(function (u, i) { return { '@type': 'ListItem', position: i + 1, url: WEB + 'ucinkujici-detail.html?id=' + u.id, name: jmeno(u) }; })
      });
    }
    napojFiltr(form, render);
  }

  // ---------- detail hosta / tvůrce ----------
  function detail() {
    var id = new URLSearchParams(location.search).get('id');
    var u = id && U[id], obsah = $('#detail');
    if (!u) {
      document.title = 'Host nenalezen – Orbita 2027';
      obsah.innerHTML = '<h1>Host nenalezen</h1><p>Hledaný host nebo tvůrce v programu není. Zkuste <a href="ucinkujici.html">seznam hostů a tvůrců</a> nebo vyhledávání.</p>';
      return;
    }
    var nazev = jmeno(u), polozky = polozkyOsoby[u.id] || [];
    var filmy = D.filmy.filter(function (f) { return f.stab.some(function (s) { return s.ucinkujiciId === u.id; }); });
    var popis = nazev + ' (' + u.role.map(function (r) { return C.role[r].toLowerCase(); }).join(', ') + ') na festivalu Orbita 2027: ' + u.medailon;

    document.title = nazev + ' – Hosté a tvůrci – Orbita 2027';
    $('meta[name="description"]').setAttribute('content', popis.slice(0, 160));
    var url = WEB + 'ucinkujici-detail.html?id=' + u.id;
    $('link[rel="canonical"]').setAttribute('href', url);
    $('meta[property="og:url"]').setAttribute('content', url);
    $('meta[property="og:title"]').setAttribute('content', document.title);
    $('meta[property="og:description"]').setAttribute('content', popis.slice(0, 200));
    $('#drobek-aktualni').textContent = nazev;

    obsah.innerHTML =
      '<div class="osoba"><span class="avatar avatar--velky" aria-hidden="true">' + esc(inicialy(u)) + '</span><div>' +
      '<h1>' + esc(nazev) + '</h1>' +
      '<p class="meta">' + u.role.map(function (r) { return C.role[r]; }).join(', ') + (u.obor ? ' · ' + esc(u.obor) : '') + ' · ' + esc(nazvyZemi(u.zeme)) + '</p>' +
      '</div></div>' +
      '<p>' + esc(u.medailon) + '</p>' +
      '<section aria-labelledby="h-vystoupeni"><h2 id="h-vystoupeni">Na festivalu (' + polozky.length + ')</h2>' +
      seznamKaret(polozky, 3, { den: true }) + '</section>' +
      (filmy.length ? '<section aria-labelledby="h-filmy"><h2 id="h-filmy">Filmy na festivalu</h2><ul>' + filmy.map(function (f) {
        var role = f.stab.filter(function (s) { return s.ucinkujiciId === u.id; }).map(function (s) { return C.roleVeStabu[s.role].toLowerCase(); }).join(', ');
        return '<li><a href="filmy.html#' + f.id + '">' + esc(f.nazev) + '</a> (' + f.rok + ', ' + f.delkaMin + ' min) – ' + role + '</li>';
      }).join('') + '</ul></section>' : '');

    jsonLd('ld-osoba', {
      '@context': 'https://schema.org', '@type': 'Person', name: nazev, description: u.medailon, url: url,
      jobTitle: u.role.map(function (r) { return C.role[r]; }).join(', '),
      nationality: { '@type': 'Country', name: nazvyZemi(u.zeme) },
      performerIn: polozky.map(ldUdalost)
    });
  }

  // ---------- D) Filmy ----------
  function filmy() {
    var form = $('#filtr-filmu'), vystup = $('#vysledky'), stav = $('#stav');
    var razeni = {
      nazev: function (a, b) { return collator.compare(a.nazev, b.nazev); },
      'rok-novejsi': function (a, b) { return b.rok - a.rok || collator.compare(a.nazev, b.nazev); },
      'rok-starsi': function (a, b) { return a.rok - b.rok || collator.compare(a.nazev, b.nazev); },
      'delka-kratsi': function (a, b) { return a.delkaMin - b.delkaMin; },
      'delka-delsi': function (a, b) { return b.delkaMin - a.delkaMin; }
    };
    function render(zUzivatele) {
      var f = new FormData(form), zanr = f.get('zanr') || '', delka = f.get('delka') || '', r = razeni[f.get('razeni')] || razeni.nazev;
      var seznam = D.filmy.filter(function (x) {
        return (!zanr || x.subzanr.indexOf(zanr) !== -1) &&
          (!delka || (delka === 'kratky') === (x.subzanr.indexOf('kratky') !== -1));
      }).sort(r);
      vystup.innerHTML = seznam.length ? '<ul class="seznam seznam--mrizka">' + seznam.map(function (x) {
        var projekce = projekceFilmu[x.id] || [];
        return '<li><article class="karta" id="' + x.id + '">' + obrazek('film-' + x.subzanr[0]) +
          '<h2>' + esc(x.nazev) + '</h2>' +
          '<p class="polozka__odznak">' + odznak('projekce') + '</p>' +
          '<p class="meta">' + (projekce.length ? kdyKde(projekce[0]) + (projekce.length > 1 ? ' a další termíny' : '') : 'Mimo program') + '</p>' +
          '<p>' + esc(veta(x.anotace)) + '</p>' +
          '<ul class="stitky">' + x.subzanr.map(function (z) { return '<li class="stitek">' + C.subzanr[z] + '</li>'; }).join('') +
          '<li class="stitek">' + vekText(x.vekovaPristupnost) + '</li>' +
          (x.soutez ? '<li class="stitek stitek--akcent">Soutěž krátkých filmů</li>' : '') + '</ul>' +
          '<details class="vice"><summary>Více o filmu<span class="vh">: ' + esc(x.nazev) + '</span></summary>' +
          '<p class="meta">' + (x.nazevOriginal !== x.nazev ? esc(x.nazevOriginal) + ' · ' : '') +
          x.rok + ' · ' + x.delkaMin + ' min · ' + x.zeme.map(nazvyZemi).map(esc).join(', ') + '</p>' +
          (x.anotace.length > veta(x.anotace).length ? '<p>' + esc(x.anotace.slice(veta(x.anotace).length).trim()) + '</p>' : '') +
          '<p>Jazyk: ' + esc(x.jazyk) + (x.titulky ? ', titulky: ' + esc(x.titulky) : '') + '</p>' +
          '<p>Tvůrci: ' + x.stab.map(function (s) {
            return '<a href="ucinkujici-detail.html?id=' + s.ucinkujiciId + '">' + esc(jmeno(U[s.ucinkujiciId])) + '</a> (' + C.roleVeStabu[s.role].toLowerCase() + ')';
          }).join(', ') + '</p>' +
          '<h3>Projekce</h3><ul>' + projekce.map(function (p) {
            return '<li><a href="' + odkazNaPolozku(p) + '">' + esc(C.dny[p.den]) + ', ' + hm(p.zacatek) + '</a> – ' + esc(SC[p.sceneId].nazev) +
              (p.filmIds.length > 1 ? ' (' + esc(p.nazev) + ')' : '') + '</li>';
          }).join('') + '</ul></details>' +
          '</article></li>';
      }).join('') + '</ul>' : '<p>Filtru neodpovídá žádný film. <a href="filmy.html">Zrušit filtry</a></p>';
      var text = 'Zobrazeno: ' + plural(seznam.length, ['film', 'filmy', 'filmů']) + '.';
      stav.textContent = '';
      setTimeout(function () { stav.textContent = text; }, zUzivatele ? 50 : 0);
      jsonLd('ld-seznam', {
        '@context': 'https://schema.org', '@type': 'ItemList', name: 'Filmy festivalu Orbita 2027',
        itemListElement: seznam.map(function (x, i) {
          return {
            '@type': 'ListItem', position: i + 1, item: {
              '@type': 'Movie', name: x.nazev, dateCreated: String(x.rok), duration: 'PT' + x.delkaMin + 'M', description: x.anotace,
              url: WEB + 'filmy.html#' + x.id,
              director: x.stab.filter(function (s) { return s.role === 'rezie'; }).map(function (s) { return { '@type': 'Person', name: jmeno(U[s.ucinkujiciId]) }; })
            }
          };
        })
      });
      if (!zUzivatele) prejdiNaKotvu();
    }
    napojFiltr(form, render);
  }

  // ---------- C) Vyhledávání ----------
  function zvyrazni(text, slova) {
    var f = fold(text), znacky = new Array(text.length + 1).join('0').split('').map(Number);
    slova.forEach(function (w) {
      var i = f.indexOf(w);
      while (i !== -1) { for (var k = i; k < i + w.length; k++) znacky[k] = 1; i = f.indexOf(w, i + w.length); }
    });
    var out = '', v = false;
    for (var j = 0; j < text.length; j++) {
      if (znacky[j] && !v) { out += '<mark>'; v = true; }
      if (!znacky[j] && v) { out += '</mark>'; v = false; }
      out += esc(text.charAt(j));
    }
    return out + (v ? '</mark>' : '');
  }
  function hledat() {
    var q = (new URLSearchParams(location.search).get('q') || '').trim();
    var vystup = $('#vysledky'), stav = $('#stav');
    var slova = fold(q).split(/\s+/).filter(Boolean);
    if (!q) { vystup.innerHTML = '<p>Zadejte hledaný výraz do pole v záhlaví stránky – například jméno hosta, název filmu nebo téma (Perseidy, AI, klima).</p>'; return; }
    $('h1').textContent = 'Výsledky hledání „' + q + '“';
    document.title = 'Hledání: ' + q + ' – Orbita 2027';
    if (q.length < 2) { stav.textContent = 'Zadejte alespoň 2 znaky.'; return; }

    function sedi(text) { var f = fold(text); return slova.every(function (w) { return f.indexOf(w) !== -1; }); }
    var hoste = D.ucinkujici.filter(function (u) {
      return sedi([jmeno(u), u.role.map(function (r) { return C.role[r]; }).join(' '), u.obor || ''].join(' '));
    });
    var filmyV = D.filmy.filter(function (x) {
      return sedi([x.nazev, x.nazevOriginal, x.anotace, x.subzanr.map(function (z) { return C.subzanr[z]; }).join(' '),
        x.stab.map(function (s) { return jmeno(U[s.ucinkujiciId]); }).join(' ')].join(' '));
    });
    var polozky = PROGRAM.filter(function (p) {
      return sedi([p.nazev, p.popis, SC[p.sceneId].nazev, C.typ[p.typ], p.tagy.map(function (t) { return C.tagy[t]; }).join(' '),
        p.ucinkujici.map(function (x) { return jmeno(U[x.ucinkujiciId]); }).join(' '),
        p.filmIds.map(function (id) { return FI[id].nazev; }).join(' ')].join(' '));
    });
    var celkem = hoste.length + filmyV.length + polozky.length;

    function sekce(id, nadpis, pole, polozka) {
      return '<section aria-labelledby="' + id + '"><h2 id="' + id + '">' + nadpis + ' (' + pole.length + ')</h2>' +
        (pole.length ? '<ul>' + pole.map(polozka).join('') + '</ul>' : '<p>Nic nenalezeno.</p>') + '</section>';
    }
    vystup.innerHTML = celkem ? (
      sekce('h-hoste', 'Hosté a tvůrci', hoste, function (u) {
        return '<li><a href="ucinkujici-detail.html?id=' + u.id + '">' + zvyrazni(jmeno(u), slova) + '</a> – ' +
          u.role.map(function (r) { return C.role[r].toLowerCase(); }).join(', ') + (u.obor ? ', ' + zvyrazni(u.obor, slova) : '') + '</li>';
      }) +
      sekce('h-filmy', 'Filmy', filmyV, function (x) {
        return '<li><a href="filmy.html#' + x.id + '">' + zvyrazni(x.nazev, slova) + '</a> (' + x.rok + ') – režie ' +
          x.stab.filter(function (s) { return s.role === 'rezie'; }).map(function (s) { return zvyrazni(jmeno(U[s.ucinkujiciId]), slova); }).join(', ') + '</li>';
      }) +
      sekce('h-program', 'Program', polozky, function (p) {
        return '<li><a href="' + odkazNaPolozku(p) + '">' + zvyrazni(p.nazev, slova) + '</a> – ' + esc(C.dny[p.den]) + ' ' + hm(p.zacatek) +
          ', ' + esc(SC[p.sceneId].nazev) + ' (' + C.typ[p.typ].toLowerCase() + ')</li>';
      })
    ) : '<p>Pro „' + esc(q) + '“ jsme nic nenašli. Zkuste jen příjmení, část názvu filmu nebo obecnější téma. Můžete také projít <a href="program.html">celý program</a> nebo <a href="ucinkujici.html">seznam hostů a tvůrců</a>.</p>';
    stav.textContent = celkem
      ? 'Nalezeno: ' + plural(celkem, ['výsledek', 'výsledky', 'výsledků']) + ' – hosté a tvůrci: ' + hoste.length + ', filmy: ' + filmyV.length + ', program: ' + polozky.length + '.'
      : 'Nic nenalezeno.';
  }

  // ---------- B) Můj program + F) export .ics ----------
  function kolize(polozky) {
    var k = {};
    polozky.forEach(function (a) {
      polozky.forEach(function (b) {
        if (a === b) return;
        var od = Math.max(cas(a.zacatek), cas(b.zacatek)), do_ = Math.min(cas(a.konec), cas(b.konec));
        if (od < do_) (k[a.id] = k[a.id] || []).push({ p: b, min: Math.round((do_ - od) / 60000) });
      });
    });
    return k;
  }
  function mujProgram() {
    var vystup = $('#vysledky'), akce = $('#akce-mp');
    var ids = ulozeno.nacti();
    var polozky = PROGRAM.filter(function (p) { return ids.indexOf(p.id) !== -1; });
    var kol = kolize(polozky);
    akce.hidden = !polozky.length;
    if (!polozky.length) {
      vystup.innerHTML = '<p>Zatím nemáte nic uloženo. V <a href="program.html">programu</a> nebo u <a href="ucinkujici.html">hostů a tvůrců</a> klikněte u položky na „Uložit do Můj program“.</p>';
      $('#stav').textContent = 'Můj program je prázdný.';
      return;
    }
    var pocetKolizi = Object.keys(kol).length;
    $('#stav').textContent = 'Uloženo: ' + plural(polozky.length, ['položka', 'položky', 'položek']) +
      (pocetKolizi ? '. Časové kolize: ' + plural(pocetKolizi, ['položka', 'položky', 'položek']) : ', bez časových kolizí') + '.';
    var dny = {};
    polozky.forEach(function (p) { (dny[p.den] = dny[p.den] || []).push(p); });
    vystup.innerHTML = Object.keys(dny).sort().map(function (d) {
      return '<section aria-labelledby="den-' + d + '"><h2 id="den-' + d + '">' + esc(C.dny[d]) + '</h2>' +
        '<ul class="seznam seznam--mrizka">' + dny[d].map(function (p) {
          var navic = (kol[p.id] || []).map(function (x) {
            var mekka = p.typ === 'pozorovani' || x.p.typ === 'pozorovani';
            return '<p class="kolize">Překrývá se s „' + esc(x.p.nazev) + '“ (' + hm(x.p.zacatek) + '–' + hm(x.p.konec) + ', ' + esc(SC[x.p.sceneId].nazev) + ') o ' + x.min + ' min.' +
              (mekka ? ' Na pozorování můžete přijít i později, běží průběžně.' : '') + '</p>';
          }).join('');
          if (cas(p.konec) >= cas(p.den + 'T23:00:00+02:00')) navic += '<p><a href="prakticke-informace.html#doprava">Doprava domů po skončení</a></p>';
          return '<li>' + karta(p, 3, { navic: navic }) + '</li>';
        }).join('') + '</ul></section>';
    }).join('');
  }

  function icsText(s) { return String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n'); }
  function icsCas(iso) { return new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); }
  function icsZalom(radek) { // RFC 5545: max 75 oktetů na řádek
    var enc = new TextEncoder(), out = [], akt = '', delka = 0;
    Array.from(radek).forEach(function (ch) {
      var b = enc.encode(ch).length;
      if (delka + b > (out.length ? 74 : 75)) { out.push(akt); akt = ''; delka = 0; }
      akt += ch; delka += b;
    });
    out.push(akt);
    return out.join('\r\n ');
  }
  function stahniIcs() {
    var ids = ulozeno.nacti(), ted = icsCas(new Date().toISOString());
    var r = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Orbita 2027//Muj program//CS', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Orbita 2027 – Můj program'];
    PROGRAM.filter(function (p) { return ids.indexOf(p.id) !== -1; }).forEach(function (p) {
      r.push('BEGIN:VEVENT', 'UID:' + p.id + '@orbita-festival.example', 'DTSTAMP:' + ted,
        'DTSTART:' + icsCas(p.zacatek), 'DTEND:' + icsCas(p.konec),
        'SUMMARY:' + icsText(p.nazev),
        'LOCATION:' + icsText(SC[p.sceneId].nazev + ', ' + D.festival.kontakt.adresa),
        'DESCRIPTION:' + icsText(p.popis), 'URL:' + WEB + odkazNaPolozku(p), 'END:VEVENT');
    });
    r.push('END:VCALENDAR');
    var blob = new Blob([r.map(icsZalom).join('\r\n') + '\r\n'], { type: 'text/calendar;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'orbita-2027-muj-program.ics';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    oznam('Soubor orbita-2027-muj-program.ics se stahuje.');
  }

  // ---------- E) Teď a za chvíli (úvod) ----------
  function prazskyCas(d) { // "YYYY-MM-DDTHH:MM" v čase Europe/Prague
    return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Prague', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .format(d).replace(' ', 'T');
  }
  function obloha(datum) { return D.obloha.filter(function (o) { return o.datum === datum; })[0]; }
  function uvod() {
    var sekce = $('#ted'), input = $('#simulovany-cas'), vystup = $('#ted-vysledky'), info = $('#ted-info');
    sekce.hidden = false;
    var ted = prazskyCas(new Date());
    var behem = ted >= input.min && ted <= input.max;
    input.value = behem ? ted : '2027-08-13T21:00';
    info.textContent = behem ? 'Zobrazuje se aktuální čas. Můžete jej změnit.' : 'Festival teď neprobíhá, proto ukazujeme simulovaný čas. Můžete jej změnit.';

    function radek(p, kdy) {
      return '<li><a href="' + odkazNaPolozku(p) + '">' + esc(p.nazev) + '</a> – ' + esc(SC[p.sceneId].nazev) + ', ' + kdy + '</li>';
    }
    function render() {
      if (!input.value) return;
      var t = cas(input.value + ':00+02:00'), za = t + 3600000;
      var bezi = PROGRAM.filter(function (p) { return cas(p.zacatek) <= t && t < cas(p.konec); });
      var brzy = PROGRAM.filter(function (p) { return t < cas(p.zacatek) && cas(p.zacatek) <= za; });
      // večer, ke kterému patří noc (před 6:00 ráno = předchozí den)
      var d = new Date(t - (6 - 2) * 3600000).toISOString().slice(0, 10), o = obloha(d);
      vystup.innerHTML =
        '<h3>Právě probíhá</h3>' + (bezi.length ? '<ul>' + bezi.map(function (p) { return radek(p, 'do ' + hm(p.konec)); }).join('') + '</ul>' : '<p>V tuto chvíli nic neprobíhá.</p>') +
        '<h3>Začíná do hodiny</h3>' + (brzy.length ? '<ul>' + brzy.map(function (p) { return radek(p, 'od ' + hm(p.zacatek)); }).join('') + '</ul>' : '<p>V příští hodině nic nezačíná.</p>') +
        (o ? '<h3>Obloha tento večer</h3><p>Úplná tma od ' + o.konecAstronomickehoSoumraku + ', Měsíc zapadá v ' + o.mesic.zapad +
          ', odhad až ' + o.perseidyOdhadZHR + ' meteorů za hodinu. Podmínky: ' + C.hodnoceni[o.hodnoceni].toLowerCase() +
          '. <a href="obloha.html#vecer-' + o.datum + '">Podrobnosti</a></p>' : '');
    }
    input.addEventListener('change', render);
    render();
  }

  // ---------- E2) Dnešní obloha ----------
  function oblohaStranka() {
    var dnes = prazskyCas(new Date()).slice(0, 10), vystup = $('#obloha-tabulka');
    vystup.innerHTML = '<div class="tabulka" role="region" aria-labelledby="obloha-titulek" tabindex="0"><table>' +
      '<caption id="obloha-titulek">Podmínky pro pozorování po festivalových večerech</caption>' +
      '<thead><tr><th scope="col">Večer</th><th scope="col">Západ Slunce</th><th scope="col">Úplná tma</th><th scope="col">Měsíc</th>' +
      '<th scope="col">Začátek pozorování</th><th scope="col">Meteorů za hodinu (ZHR)</th><th scope="col">Podmínky</th></tr></thead><tbody>' +
      D.obloha.map(function (o) {
        return '<tr id="vecer-' + o.datum + '"' + (o.datum === dnes ? ' class="dnes"' : '') + '>' +
          '<th scope="row"><time datetime="' + o.datum + '">' + esc(C.dny[o.datum]) + '</time></th>' +
          '<td>' + o.zapadSlunce + '</td><td>' + o.konecAstronomickehoSoumraku + '</td>' +
          '<td>' + esc(o.mesic.faze) + ', osvětlen z ' + o.mesic.osvetleniProcent + ' %, zapadá v ' + o.mesic.zapad + '</td>' +
          '<td><a href="program.html?den=' + o.datum + '&amp;typ=pozorovani">' + o.zacatekPozorovani + '</a></td>' +
          '<td>až ' + o.perseidyOdhadZHR + '</td>' +
          '<td><strong>' + C.hodnoceni[o.hodnoceni] + '.</strong> ' + esc(o.poznamka) + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      (D.obloha.some(function (o) { return !o.overeno; }) ? '<p class="meta">Časy jsou orientační a mohou se o několik minut lišit.</p>' : '');
    prejdiNaKotvu();
  }

  // ---------- ovládání množství (− / +), Vstupenky i Košík ----------
  function omez(input) {
    var min = Number(input.min) || 0, max = Number(input.max) || 10, n = parseInt(input.value, 10);
    return Math.max(min, Math.min(max, isNaN(n) ? min : n));
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.mnozstvi [data-krok]');
    if (!b) return;
    var input = $('input', b.parentNode), puvodni = input.value;
    input.value = omez(input) + Number(b.getAttribute('data-krok'));
    input.value = omez(input);
    if (input.value !== puvodni) input.dispatchEvent(new Event('change', { bubbles: true }));
    oznam('Počet: ' + input.value);
  });

  // ---------- validace formulářů (účet, pokladna) ----------
  var EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  // pravidla: [{el, test: fn(hodnota, el) -> chybová hláška nebo ''}]; vrací true, když je vše v pořádku
  function over(pravidla) {
    var prvni = null;
    pravidla.forEach(function (r) {
      var hlaska = r.test(r.el.type === 'checkbox' ? r.el.checked : r.el.value.trim(), r.el);
      nastavChybu(r.el, hlaska);
      if (hlaska && !prvni) prvni = r.el;
    });
    if (prvni) prvni.focus();
    return !prvni;
  }
  function nastavChybu(el, hlaska) {
    var p = document.getElementById(el.id + '-chyba');
    if (hlaska) el.setAttribute('aria-invalid', 'true'); else el.removeAttribute('aria-invalid');
    if (p) p.textContent = hlaska || '';
  }
  // po opravě pole chybu hned schovat (nová se ukáže až při dalším odeslání)
  document.addEventListener('input', function (e) {
    if (e.target.getAttribute && e.target.getAttribute('aria-invalid') === 'true') nastavChybu(e.target, '');
  });
  document.addEventListener('change', function (e) {
    if (e.target.type === 'checkbox' && e.target.checked && e.target.getAttribute('aria-invalid') === 'true') nastavChybu(e.target, '');
  });
  var test = {
    jmeno: function (v) { return !v ? 'Vyplňte jméno.' : v.length < 2 ? 'Jméno musí mít alespoň 2 znaky.' : ''; },
    email: function (v) { return !v ? 'Vyplňte e-mail.' : !EMAIL.test(v) ? 'Zadejte e-mail ve tvaru jmeno@domena.cz.' : ''; },
    heslo: function (v) { return !v ? 'Vyplňte heslo.' : v.length < 8 ? 'Heslo musí mít alespoň 8 znaků (teď má ' + v.length + ').' : ''; },
    telefon: function (v) { return v && !/^\+?[\d\s]{9,16}$/.test(v) ? 'Telefon zadejte číslicemi, např. +420 777 123 456, nebo pole nechte prázdné.' : ''; }
  };

  // ---------- vstupenky (přidání do košíku) ----------
  function vstupenky() {
    var stav = $('#stav');
    if (!window.Kosik) return;
    $$('form.do-kosiku').forEach(function (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var typ = form.getAttribute('data-typ'), den = form.den ? form.den.value : null, n = omez(form.pocet);
        form.pocet.value = n;
        var r = window.Kosik.pridej(typ, den, n);
        stav.innerHTML = r === null
          ? 'Přidání se nezdařilo: prohlížeč nepovoluje ukládání dat (např. v anonymním režimu).'
          : 'Přidáno do košíku: ' + n + '× ' + esc(window.Kosik.nazev(typ, den)).replace(/\.?$/, '.') +
            (r.omezeno ? ' Jedné položky lze mít v košíku nejvýš ' + window.Kosik.MAX + ' kusů.' : '') +
            ' <a href="kosik.html">Přejít do košíku</a>';
        form.pocet.value = 1;
      });
    });
  }

  // ---------- košík a pokladna ----------
  function kosikStranka() {
    var K = window.Kosik, obsah = $('#kosik-obsah');
    if (!K) return;
    var polozky = K.polozky();
    if (!$('#krok-hotovo').hidden) return; // po dokončení objednávky zůstává potvrzení
    if (!polozky.length) {
      $('#krok-pokladna').hidden = true;
      $('#krok-kosik').hidden = false;
      obsah.innerHTML = '<p>Košík je prázdný. Vyberte si na stránce <a href="vstupenky.html">Vstupenky</a>.</p>';
      return;
    }
    obsah.innerHTML = '<ul class="kosik">' + polozky.map(function (p) {
      var id = 'k-' + p.klic.replace(/[^a-z0-9-]/gi, '-');
      return '<li class="kosik__polozka">' +
        '<div class="kosik__nazev"><strong>' + esc(p.nazev) + '</strong><span class="meta">' + K.kc(p.cena) + ' / ks</span></div>' +
        '<div class="mnozstvi" data-klic="' + esc(p.klic) + '">' +
        '<button type="button" data-krok="-1"><span aria-hidden="true">−</span><span class="vh">Ubrat kus: ' + esc(p.nazev) + '</span></button>' +
        '<label class="vh" for="' + id + '">Počet kusů: ' + esc(p.nazev) + '</label>' +
        '<input type="number" id="' + id + '" min="1" max="' + K.MAX + '" value="' + p.pocet + '" inputmode="numeric">' +
        '<button type="button" data-krok="1"><span aria-hidden="true">+</span><span class="vh">Přidat kus: ' + esc(p.nazev) + '</span></button></div>' +
        '<p class="kosik__mezisoucet"><span class="vh">Mezisoučet: </span>' + K.kc(p.mezisoucet) + '</p>' +
        '<button type="button" class="kosik__odebrat" data-odebrat="' + esc(p.klic) + '">Odebrat<span class="vh"> ' + esc(p.nazev) + '</span></button>' +
        '</li>';
    }).join('') + '</ul>' +
      '<p class="kosik__celkem">Celkem: <strong>' + K.kc(K.celkem()) + '</strong></p>' +
      '<p class="akce"><button type="button" id="k-pokladne" class="tlacitko--hlavni">Pokračovat k pokladně</button> <a class="tlacitko" href="vstupenky.html">Přidat další vstupenky</a></p>';
    if (!$('#krok-pokladna').hidden) shrnuti();
  }
  function shrnuti() {
    var K = window.Kosik;
    $('#shrnuti').innerHTML = '<ul class="shrnuti">' + K.polozky().map(function (p) {
      return '<li><span>' + p.pocet + '× ' + esc(p.nazev) + '</span><span>' + K.kc(p.mezisoucet) + '</span></li>';
    }).join('') + '</ul><p class="kosik__celkem">Celkem: <strong>' + K.kc(K.celkem()) + '</strong></p>';
  }
  function kosik() {
    var K = window.Kosik;
    if (!K) return;
    var form = $('#form-pokladna');
    function ukazKrok(id) {
      ['#krok-kosik', '#krok-pokladna', '#krok-hotovo'].forEach(function (k) { $(k).hidden = k !== id; });
      var h = $(id + ' h2');
      if (h && id !== '#krok-kosik') h.focus();
    }
    $('#kosik-obsah').addEventListener('change', function (e) {
      var box = e.target.closest('.mnozstvi');
      if (!box) return;
      var klic = box.getAttribute('data-klic'), id = e.target.id;
      var krok = document.activeElement && document.activeElement.getAttribute('data-krok');
      K.nastav(klic, omez(e.target));
      // seznam se překreslil – vrátit fokus na stejný prvek (tlačítko −/+ nebo pole)
      var znovu = krok ? $('.mnozstvi[data-klic="' + klic + '"] [data-krok="' + krok + '"]') : document.getElementById(id);
      if (znovu) znovu.focus();
      $('#stav').textContent = 'Košík upraven. Celkem ' + K.kc(K.celkem()) + '.';
    });
    $('#kosik-obsah').addEventListener('click', function (e) {
      var odebrat = e.target.closest('[data-odebrat]');
      if (odebrat) {
        var p = K.polozky().filter(function (x) { return x.klic === odebrat.getAttribute('data-odebrat'); })[0];
        K.odeber(odebrat.getAttribute('data-odebrat'));
        $('#stav').textContent = (p ? p.nazev + ' odebráno z košíku. ' : '') + (K.pocetKusu() ? 'Celkem ' + K.kc(K.celkem()) + '.' : 'Košík je prázdný.');
        $('h1').setAttribute('tabindex', '-1');
        $('h1').focus();
        return;
      }
      if (e.target.closest('#k-pokladne')) {
        var u = ucet.kdo();
        if (u) {
          if (!form.jmeno.value) form.jmeno.value = u.jmeno;
          if (!form.email.value) form.email.value = u.email;
        }
        shrnuti();
        ukazKrok('#krok-pokladna');
        $('#stav').textContent = u ? 'Kontaktní údaje jsou předvyplněné z vašeho účtu.' : '';
      }
    });
    document.addEventListener('kosik-zmena', kosikStranka);
    $('#zpet-do-kosiku').addEventListener('click', function () { ukazKrok('#krok-kosik'); $('#k-pokladne').focus(); });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var ok = over([
        { el: form.jmeno, test: test.jmeno },
        { el: form.email, test: test.email },
        { el: form.telefon, test: test.telefon },
        { el: form.souhlas, test: function (v) { return v ? '' : 'Potvrďte, že berete na vědomí, že jde o simulaci.'; } }
      ]);
      if (!ok) { $('#stav').textContent = 'Formulář obsahuje chyby, opravte prosím označená pole.'; return; }
      var o = K.dokonci({ jmeno: form.jmeno.value.trim(), email: form.email.value.trim(), telefon: form.telefon.value.trim() });
      if (!o) { $('#stav').textContent = 'Objednávku se nepodařilo uložit (košík je prázdný nebo prohlížeč nepovoluje ukládání dat).'; return; }
      $('#stav').textContent = '';
      $('#potvrzeni').innerHTML = '<div class="panel"><p>Děkujeme, ' + esc(o.jmeno) + '. Objednávka <strong>' + esc(o.cislo) + '</strong> je uložená jen v tomto prohlížeči.</p>' +
        '<ul class="shrnuti">' + o.polozky.map(function (p) { return '<li><span>' + p.pocet + '× ' + esc(p.nazev) + '</span><span>' + K.kc(p.mezisoucet) + '</span></li>'; }).join('') + '</ul>' +
        '<p class="kosik__celkem">Celkem: <strong>' + K.kc(o.celkem) + '</strong></p>' +
        '<p class="ukazka">Toto je studijní simulace: nic se nezaplatilo, žádný e-mail se neodeslal a vstupenky neplatí.</p>' +
        '<p class="akce">' + (ucet.kdo() && ucet.kdo().email === o.email ? '<a class="tlacitko" href="ucet.html#vstupenky">Moje vstupenky</a> ' : '') +
        '<a class="tlacitko" href="program.html">Prohlédnout program</a></p></div>';
      ukazKrok('#krok-hotovo');
    });
    kosikStranka();
  }

  // ---------- účet: přihlášení / registrace (maketa) ----------
  function ucetStranka() {
    var u = ucet.kdo();
    $('#ucet-prihlasen').hidden = !u;
    $('#ucet-formulare').hidden = !!u;
    $('h1').textContent = u ? 'Můj účet' : 'Přihlášení';
    if (!u) return;
    $('#ucet-kdo').innerHTML = 'Přihlášeni jako <strong>' + esc(u.jmeno) + '</strong> (' + esc(u.email) + ').';
    var obj = window.Kosik ? window.Kosik.objednavky(u.email) : [];
    $('#moje-vstupenky').innerHTML = obj.length ? '<ul class="seznam">' + obj.map(function (o) {
      return '<li><article class="karta">' +
        '<p class="meta">Objednávka ' + esc(o.cislo) + ' · <time datetime="' + esc(o.datum) + '">' + new Date(o.datum).toLocaleDateString('cs-CZ') + '</time></p>' +
        '<ul>' + o.polozky.map(function (p) { return '<li>' + Number(p.pocet) + '× ' + esc(p.nazev) + '</li>'; }).join('') + '</ul>' +
        '<p>Celkem ' + window.Kosik.kc(Number(o.celkem)) + ' (ukázka, nezaplaceno)</p></article></li>';
    }).join('') + '</ul>' : '<p>Zatím žádné vstupenky. <a href="vstupenky.html">Vybrat vstupenky</a></p>';
  }
  function ucetFormulare() {
    var taby = $$('[role="tab"]');
    function vyber(tab, fokus) {
      taby.forEach(function (t) {
        var on = t === tab;
        t.setAttribute('aria-selected', String(on));
        t.tabIndex = on ? 0 : -1;
        document.getElementById(t.getAttribute('aria-controls')).hidden = !on;
      });
      if (fokus) tab.focus();
    }
    taby.forEach(function (t, i) {
      t.addEventListener('click', function () { vyber(t, false); });
      t.addEventListener('keydown', function (e) {
        var dalsi = e.key === 'ArrowRight' ? taby[(i + 1) % taby.length] : e.key === 'ArrowLeft' ? taby[(i - 1 + taby.length) % taby.length] :
          e.key === 'Home' ? taby[0] : e.key === 'End' ? taby[taby.length - 1] : null;
        if (dalsi) { e.preventDefault(); vyber(dalsi, true); }
      });
    });
    if (location.hash === '#registrace') vyber($('#tab-registrace'), false);

    function hotovo(jmeno, email, zprava) {
      if (!ucet.prihlas(jmeno, email)) { oznam('Přihlášení se nezdařilo: prohlížeč nepovoluje ukládání dat.'); return; }
      ucetStranka();
      oznam(zprava);
      var h = $('h1'); h.setAttribute('tabindex', '-1'); h.focus();
    }
    var fp = $('#form-prihlaseni');
    fp.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!over([{ el: fp.email, test: test.email }, { el: fp.heslo, test: test.heslo }])) return;
      var email = fp.email.value.trim();
      fp.heslo.value = '';
      hotovo(ucet.jmenoPro(email) || email.split('@')[0], email, 'Přihlášení proběhlo (ukázka).');
    });
    var fr = $('#form-registrace');
    fr.addEventListener('submit', function (e) {
      e.preventDefault();
      var ok = over([
        { el: fr.jmeno, test: test.jmeno },
        { el: fr.email, test: test.email },
        { el: fr.heslo, test: test.heslo },
        { el: fr.heslo2, test: function (v) { return !v ? 'Zopakujte heslo.' : v !== fr.heslo.value.trim() ? 'Hesla se neshodují.' : ''; } },
        { el: fr.souhlas, test: function (v) { return v ? '' : 'Pro registraci je potřeba souhlasit s podmínkami.'; } }
      ]);
      if (!ok) return;
      var jmeno = fr.jmeno.value.trim(), email = fr.email.value.trim();
      fr.heslo.value = ''; fr.heslo2.value = ''; // heslo se nikam neukládá
      ucet.registruj(jmeno, email);
      hotovo(jmeno, email, 'Registrace proběhla (ukázka). Jste přihlášeni.');
    });
    $('#google-maketa').addEventListener('click', function () {
      hotovo('Ukázkový Uživatel', 'ukazka@orbita-festival.example', 'Přihlášeno ukázkovým účtem (maketa, bez spojení s Googlem).');
    });
    ucetStranka();
    if (location.hash === '#vstupenky' && ucet.kdo()) $('#vstupenky').focus();
  }

  // ---------- spuštění ----------
  aktualizujPocet();
  pocetKosiku();
  hlavickaUctu();
  var q = new URLSearchParams(location.search).get('q');
  if (q && $('#q')) $('#q').value = q;

  var stranky = {
    'program': program, 'ucinkujici': ucinkujici, 'ucinkujici-detail': detail, 'filmy': filmy, 'hledat': hledat,
    'muj-program': function () { mujProgram(); $('#stahnout-ics').addEventListener('click', stahniIcs); $('#tisk').addEventListener('click', function () { window.print(); }); },
    'uvod': uvod, 'obloha': oblohaStranka, 'vstupenky': vstupenky, 'kosik': kosik, 'ucet': ucetFormulare
  };
  if (stranky[stranka]) stranky[stranka]();
})();
