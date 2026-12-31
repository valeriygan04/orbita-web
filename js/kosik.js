/* Orbita 2027 – logika košíku a ukázkových objednávek (studijní simulace, nic se neodesílá ani neplatí).
   Klasický skript (ne ES modul), aby fungoval i z file://. Vystavuje window.Kosik.
   Jen data a výpočty – vykreslení stránek je v app.js. Po každé změně vyšle na document událost „kosik-zmena“. */
(function () {
  'use strict';

  var KLIC = 'orbita.kosik.v1', KLIC_OBJ = 'orbita.objednavky.v1', MAX = 10;
  // Ceník musí odpovídat stránce vstupenky.html (statický text a JSON-LD).
  var TYPY = {
    permanentka: { nazev: 'Permanentka', platnost: 'všechny 4 dny', cena: 1290 },
    jednodenni: { nazev: 'Jednodenní vstupenka', platnost: '1 den dle výběru', cena: 490, sDnem: true },
    rodinna: { nazev: 'Rodinná permanentka', platnost: '2 dospělí a až 3 děti do 15 let, 4 dny', cena: 2990 },
    snizena: { nazev: 'Snížená permanentka', platnost: 'studenti, senioři 65+, držitelé ZTP, 4 dny', cena: 890 },
    tabor: { nazev: 'Tábořiště', platnost: 'místo pro stan na celý festival, 1 osoba', cena: 350 }
  };
  var DNY = (window.FESTIVAL_DATA && window.FESTIVAL_DATA.ciselniky.dny) || {};

  function cti(k, vychozi) { try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? vychozi : v; } catch (e) { return vychozi; } }
  function pis(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function zmena() { document.dispatchEvent(new CustomEvent('kosik-zmena')); }
  function klic(typ, den) { return den ? typ + '@' + den : typ; }
  function platnyDen(typ, den) { return TYPY[typ].sDnem ? Object.prototype.hasOwnProperty.call(DNY, den) : !den; }
  function cislo(n) { n = Math.floor(Number(n)); return isFinite(n) ? n : 0; }

  // uložené řádky {typ, den, pocet}; cokoli neplatného (ručně upravené úložiště, starý ceník) se zahodí
  function radky() {
    var a = cti(KLIC, []);
    return (Array.isArray(a) ? a : []).filter(function (r) {
      return r && TYPY[r.typ] && platnyDen(r.typ, r.den) && cislo(r.pocet) >= 1;
    }).map(function (r) { return { typ: r.typ, den: r.den || null, pocet: Math.min(MAX, cislo(r.pocet)) }; });
  }
  function uloz(a) { var ok = pis(KLIC, a); if (ok) zmena(); return ok; }

  function kc(n) { return n.toLocaleString('cs-CZ') + '\u00a0Kč'; }

  var Kosik = {
    KLIC: KLIC, MAX: MAX, TYPY: TYPY,
    kc: kc,
    nazev: function (typ, den) { return TYPY[typ].nazev + (den ? ' – ' + DNY[den] : ''); },
    polozky: function () {
      return radky().map(function (r) {
        var t = TYPY[r.typ];
        return { klic: klic(r.typ, r.den), typ: r.typ, den: r.den, pocet: r.pocet, nazev: Kosik.nazev(r.typ, r.den),
          platnost: t.platnost, cena: t.cena, mezisoucet: t.cena * r.pocet };
      });
    },
    pocetKusu: function () { return radky().reduce(function (s, r) { return s + r.pocet; }, 0); },
    celkem: function () { return this.polozky().reduce(function (s, p) { return s + p.mezisoucet; }, 0); },
    // přidá n kusů; vrací {pocet: nový počet v řádku, omezeno: narazilo na MAX} nebo null (neplatný vstup / úložiště)
    pridej: function (typ, den, n) {
      n = cislo(n);
      if (!TYPY[typ] || !platnyDen(typ, den || null) || n < 1) return null;
      var a = radky(), k = klic(typ, den), r = a.filter(function (x) { return klic(x.typ, x.den) === k; })[0];
      if (!r) { r = { typ: typ, den: den || null, pocet: 0 }; a.push(r); }
      var chtene = r.pocet + n;
      r.pocet = Math.min(MAX, chtene);
      return uloz(a) ? { pocet: r.pocet, omezeno: chtene > MAX } : null;
    },
    // nastaví počet v řádku (1–MAX); 0 nebo méně řádek odebere
    nastav: function (k, n) {
      n = cislo(n);
      var a = radky().filter(function (r) { return n >= 1 || klic(r.typ, r.den) !== k; });
      a.forEach(function (r) { if (klic(r.typ, r.den) === k) r.pocet = Math.min(MAX, n); });
      return uloz(a);
    },
    odeber: function (k) { return this.nastav(k, 0); },
    vyprazdni: function () { return uloz([]); },

    // ---------- ukázkové objednávky („Moje vstupenky“) ----------
    // kontakt: {jmeno, email, telefon}; žádné platební údaje se nesbírají
    dokonci: function (kontakt) {
      var p = this.polozky();
      if (!p.length) return null;
      var obj = {
        cislo: 'ORB-' + Date.now().toString(36).toUpperCase(),
        datum: new Date().toISOString(),
        jmeno: kontakt.jmeno, email: kontakt.email, telefon: kontakt.telefon || '',
        polozky: p.map(function (x) { return { nazev: x.nazev, pocet: x.pocet, cena: x.cena, mezisoucet: x.mezisoucet }; }),
        celkem: this.celkem()
      };
      var vse = cti(KLIC_OBJ, []);
      vse = Array.isArray(vse) ? vse : [];
      vse.push(obj);
      if (!pis(KLIC_OBJ, vse)) return null;
      this.vyprazdni();
      return obj;
    },
    objednavky: function (email) {
      var vse = cti(KLIC_OBJ, []);
      return (Array.isArray(vse) ? vse : []).filter(function (o) { return o && o.email === email && Array.isArray(o.polozky); }).reverse();
    }
  };
  window.Kosik = Kosik;
})();
