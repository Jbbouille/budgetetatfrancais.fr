/* budgetetatfrancais.fr — camembert cliquable des dépenses publiques.
   Aucune dépendance externe : SVG construit à la main. */

(() => {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const SVGNS = 'http://www.w3.org/2000/svg';

  const nf = (n, d = 1) =>
    Number(n).toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
  const md = (n, d = 1) => nf(n, d) + ' Md€';
  const pct = (n, d = 1) => nf(n, d) + ' %';

  /* Palette catégorielle validée (séparation daltonisme sur paires adjacentes,
     ce qui est exactement le cas d'un camembert). Six parts au maximum : au-delà,
     le reste est replié dans « Autres », lui-même cliquable. */
  const SLOTS = 6;
  let COLORS = [];
  const readColors = () => {
    const cs = getComputedStyle(document.documentElement);
    COLORS = [1, 2, 3, 4, 5, 6].map((i) => cs.getPropertyValue(`--s${i}`).trim());
  };

  const svgEl = (tag, attrs = {}) => {
    const e = document.createElementNS(SVGNS, tag);
    for (const k in attrs) if (attrs[k] != null) e.setAttribute(k, attrs[k]);
    return e;
  };

  let DATA = null, DEFS = null;
  let comparer = null;     // poste de comparaison affiché dans l'encart, ou null
  let ENTREES = null;      // liste des postes pour la comparaison, calculée une fois

  const entreesComparaison = () => (ENTREES ??= Object.keys(DATA.apu)
    .filter((c) => c !== '_Z')
    .map((c) => ({ code: c, label: shortLabel(DATA.apu[c].label), emoji: emo(c),
                   ancetres: c.length > 4 ? [c.slice(0, 4)] : [] })));
  let stack = [];          // pile de navigation : [] = racine
  let hovered = null;
  let yi = 0;              // index de l'année affichée dans DATA.years
  let cellule = null;      // code du poste terminal dont on montre la cellule Excel

  const last = (a) => a[a.length - 1];
  const val = (code) => DATA.apu[code].v[yi] ?? 0;
  const year = () => DATA.years[yi];


  /* Un emoji par poste. Les sous-fonctions héritent de celui de leur fonction
     parente sauf mention explicite ci-dessous. L'emoji complète le libellé et
     la pastille de couleur, il ne les remplace pas. */
  const EMOJI = {
    GF01: '\u{1F3DB}️',  // services généraux
    GF02: '\u{1F6E1}️',  // défense
    GF03: '\u{1F693}',        // ordre et sécurité publics
    GF04: '\u{1F3D7}️',  // affaires économiques
    GF05: '\u{1F331}',        // environnement
    GF06: '\u{1F3E0}',        // logement et équipements collectifs
    GF07: '\u{1F3E5}',        // santé
    GF08: '\u{1F3AD}',        // loisirs, culture et culte
    GF09: '\u{1F393}',        // enseignement
    GF10: '\u{1F91D}',        // protection sociale
    // sous-fonctions notables
    GF0104: '\u{1F9EA}',       // recherche fondamentale
    GF0107: '\u{1F4B8}',       // opérations concernant la dette publique
    GF0405: '\u{1F69C}',       // agriculture, sylviculture, pêche
    GF0406: '⚡',          // combustibles et énergie
    GF0409: '\u{1F6E3}️', // transports
    GF0701: '\u{1F48A}',       // produits et appareils médicaux
    GF0703: '\u{1F6CF}️', // services hospitaliers
    GF0901: '\u{1F9F8}',       // enseignement préscolaire et primaire
    GF0902: '\u{1F4DA}',       // enseignement secondaire
    GF0904: '\u{1F3EB}',       // enseignement supérieur
    GF1001: '\u{1FA7A}',       // maladie et invalidité
    GF1002: '\u{1F475}',       // vieillesse
    GF1003: '\u{1F54A}️', // survivants
    GF1004: '\u{1F476}',       // famille et enfants
    GF1005: '\u{1F4BC}',       // chômage
    GF1006: '\u{1F3E0}',       // logement
    GF1007: '\u{1F91A}',       // exclusion sociale
    AUTRES: '\u{1F4E6}',
  };
  const emo = (code) =>
    code ? (EMOJI[code] || EMOJI[code.slice(0, 4)] || '') : EMOJI.AUTRES;

  /* Vocabulaire courant absent des libellés Insee, pour la recherche. Les
     définitions de data/definitions.json sont indexées en plus. */
  const MOTS_CLES = {
    GF01: 'administration parlement ministeres impots fonctionnement etat',
    GF0107: 'interets dette emprunt',
    GF02: 'armee militaire soldats',
    GF03: 'police gendarmerie justice prison tribunal pompiers securite',
    GF04: 'economie entreprises aides subventions',
    GF0409: 'routes trains sncf transports',
    GF05: 'ecologie environnement dechets pollution climat',
    GF06: 'logement eau eclairage urbanisme',
    GF07: 'sante soins medecins',
    GF0703: 'hopital hopitaux clinique',
    GF0701: 'medicaments pharmacie',
    GF08: 'culture sport loisirs audiovisuel',
    GF09: 'ecole education professeurs enseignants college lycee',
    GF0904: 'universite etudiants fac recherche',
    GF10: 'social aides sociales',
    GF1002: 'retraite retraites pensions retraites seniors personnes agees',
    GF1004: 'allocations familiales enfants creche',
    GF1005: 'chomage pole emploi france travail',
    GF1007: 'rsa pauvrete minima sociaux',
  };

  const shortLabel = (s) => s
    .replace('Services généraux des administrations publiques', 'Services généraux')
    .replace('Logements et équipements collectifs', 'Logement et équipements collectifs')
    .replace("Protection de l'environnement", 'Environnement');

  /* ---------- construction du niveau affiché ---------- */

  /* Les codes COFOG encodent la profondeur dans leur longueur : GF10 (niveau 1),
     GF1002 (niveau 2). Un enfant fait donc exactement deux caractères de plus
     que son parent — sans cette contrainte de longueur, un code se retrouverait
     dans sa propre liste d'enfants et on pourrait descendre indéfiniment. */
  function children(code) {
    const n = code ? code.length + 2 : 4;
    return Object.keys(DATA.apu)
      .filter((k) => k.length === n && (!code || k.startsWith(code)))
      .sort();
  }

  /* L'ordre des parts et leur couleur sont fixés par une année de référence (la
     dernière disponible), jamais par le classement de l'année affichée : sinon
     déplacer le curseur repeindrait les parts et une couleur ne désignerait plus
     la même fonction d'une année à l'autre. Seules les valeurs suivent l'année. */
  const REF = () => DATA.years.length - 1;
  const at = (code, i) => DATA.apu[code].v[i] ?? 0;
  const everPositive = (code) => DATA.apu[code].v.some((x) => x > 0);

  function slices() {
    const node = last(stack) || null;
    const codeOf = node && node.kind === 'fn' ? node.code : null;
    const ref = REF();

    let codes = node && node.kind === 'rest'
      ? node.codes.slice()
      : children(codeOf).filter(everPositive);

    codes.sort((a, b) => at(b, ref) - at(a, ref));

    let items;
    if (codes.length > SLOTS) {
      const tail = codes.slice(SLOTS - 1);
      items = codes.slice(0, SLOTS - 1)
        .map((c) => ({ code: c, label: shortLabel(DATA.apu[c].label), v: val(c) }));
      items.push({
        code: null, rest: tail, label: 'Autres',
        v: tail.reduce((a, c) => a + val(c), 0), count: tail.length,
      });
    } else {
      items = codes.map((c) => ({ code: c, label: shortLabel(DATA.apu[c].label), v: val(c) }));
    }

    const total = items.reduce((a, d) => a + d.v, 0);
    // Un poste nul l'année affichée (impôt supprimé, dispositif pas encore créé)
    // n'est pas une part : dessiné, il aurait un angle nul et n'existerait que
    // dans la légende. La couleur reste indexée sur le rang de l'année de
    // référence, pour qu'elle désigne toujours le même poste.
    return items
      .map((d, ci) => ({ ...d, ci }))
      .filter((d) => d.v > 0)
      .map((d, i) => ({ ...d, i, color: COLORS[d.ci], share: (d.v / total) * 100, total }));
  }

  const parentTotal = () => {
    const node = last(stack);
    if (!node) return val('_Z');
    if (node.kind === 'rest') return node.codes.reduce((a, c) => a + val(c), 0);
    return val(node.code);
  };

  const hasChildren = (code) => code && children(code).some((c) => val(c) > 0);

  /* ---------- rendu ---------- */


  /* ---------- état dans l'URL ---------- */

  /* Le hash porte le poste ouvert et l'année : #poste=GF1002&annee=2015. On y
     écrit avec replaceState pour ne pas remplir l'historique à chaque survol de
     curseur — le bouton « précédent » ramène donc à la page d'avant, pas à la
     part précédente. */
  const ancetres = (code) => {
    const out = [];
    for (let n = 4; n < code.length; n += 2) out.push(code.slice(0, n));
    return out;
  };

  /* Deux paramètres, parce qu'il y a deux états distincts :
       - `poste` : la part est SÉLECTIONNÉE dans le camembert de son parent,
         mise en avant, avec son encart — c'est ce qu'on attend d'un lien ;
       - `niveau` : la part est OUVERTE, le camembert montre ses composantes.
     Sans cette distinction, #poste=GF03 ouvrait la fonction au lieu de la
     désigner, et rien n'était surligné. */
  /* Reconstruit le chemin réel, étape par étape depuis la racine. À chaque
     niveau, si le code visé n'est pas dessiné (il est replié dans « Autres fonctions »),
     on ouvre d'abord ce repli : le fil d'Ariane doit montrer le même trajet que
     celui qu'on suivrait à la souris. */
  const parentDe = (c) => (c.length > 4 ? c.slice(0, c.length - 2) : null);

  function ouvrirRepli(code) {
    const parts = slices();
    if (parts.some((d) => d.code === code)) return;
    const repli = parts.find((d) => d.rest && d.rest.includes(code));
    if (repli) {
      stack.push({ kind: 'rest', codes: repli.rest, label: 'Autres fonctions', code: null });
    }
  }

  function lireURL() {
    const q = new URLSearchParams(location.hash.slice(1));
    const annee = parseInt(q.get('annee'), 10);
    if (annee) {
      const i = DATA.years.indexOf(annee);
      if (i >= 0) yi = i;
    }
    stack = []; cellule = null;
    comparer = q.get('comparer');
    if (!comparer || comparer === '_Z' || !DATA.apu[comparer]) comparer = null;
    readColors();

    const niveau = q.get('niveau');
    const poste = q.get('poste');
    const valide = (c) => c && DATA.apu[c];

    // Niveau à ouvrir : celui demandé, sinon celui qui contient le poste visé.
    const aOuvrir = valide(niveau) ? niveau : (valide(poste) ? parentDe(poste) : null);
    if (valide(aOuvrir)) {
      for (const a of ancetres(aOuvrir)) {
        if (!DATA.apu[a]) continue;
        ouvrirRepli(a);
        stack.push({ kind: 'fn', code: a, label: shortLabel(DATA.apu[a].label) });
      }
      ouvrirRepli(aOuvrir);
      stack.push({ kind: 'fn', code: aOuvrir, label: shortLabel(DATA.apu[aOuvrir].label) });
    }

    if (valide(poste)) {
      ouvrirRepli(poste);
      cellule = poste;
    }
  }

  function ecrireURL() {
    const node = last(stack);
    const q = new URLSearchParams();
    // Les deux sont écrits quand les deux ont un sens : `niveau` dit ce qui est
    // ouvert, `poste` ce qui est sélectionné. Un repli « Autres » n'a pas de
    // code ; il sera rouvert au chargement par le poste qu'il contient.
    if (node && node.kind === 'fn') q.set('niveau', node.code);
    if (cellule) q.set('poste', cellule);
    // La comparaison n'est écrite que si l'encart qui l'affiche est visible.
    if (comparer && (cellule || (node && node.kind === 'fn'))) q.set('comparer', comparer);
    if (yi !== DATA.years.length - 1) q.set('annee', DATA.years[yi]);
    const hash = q.toString();
    const url = location.pathname + location.search + (hash ? '#' + hash : '');
    if (url !== location.pathname + location.search + location.hash) {
      history.replaceState(null, '', url);
    }
  }

  let PARTS = [];

  function draw() {
    readColors();
    drawYear();
    const data = slices();
    PARTS = data;
    drawPie(data);
    drawKeys(data);
    drawCrumb();
    drawCellule();
    repaint();
    ecrireURL();
  }

  /* ---------- sélecteur d'année ---------- */

  function drawYear() {
    $('#y-out').textContent = year();
    $('#champ-annee').textContent = year();
    $('#sub').textContent =
      `${year()} · ${nf(val('_Z'), 1)} milliards d'euros · ensemble des administrations ` +
      `publiques (État, Sécurité sociale, collectivités locales)`;
    const r = $('#y-range');
    if (r.value !== String(yi)) r.value = String(yi);
    $('#y-prev').disabled = yi === 0;
    $('#y-next').disabled = yi === DATA.years.length - 1;
  }

  function setupYears() {
    const r = $('#y-range');
    r.max = String(DATA.years.length - 1);
    yi = DATA.years.length - 1;
    r.value = String(yi);
    $('#y-ticks').innerHTML = DATA.years
      .map((y, i) => (y % 5 === 0 ? `<option value="${i}" label="${y}"></option>` : ''))
      .join('');
    const go = (i) => {
      const n = Math.max(0, Math.min(DATA.years.length - 1, i));
      if (n === yi) return;
      yi = n; hovered = null; draw();
    };
    r.addEventListener('input', () => go(+r.value));
    $('#y-prev').addEventListener('click', () => go(yi - 1));
    $('#y-next').addEventListener('click', () => go(yi + 1));
  }

  /* Depliant : ce que recouvre un poste. Replie par defaut pour ne pas gener
     la lecture, et toujours accompagne du lien vers la definition de reference. */
  function definition(code) {
    if (!DEFS || !code) return '';
    // Une sous-catégorie sans définition propre reprend celle de sa catégorie
    // parente, en le disant : sans ce repli, le dépliant disparaissait pour la
    // plupart des sous-catégories, qui n'ont pas de définition rédigée.
    const parent = code.length > 4 ? code.slice(0, 4) : null;
    const source = DEFS.postes[code] ? code : (parent && DEFS.postes[parent] ? parent : null);
    if (!source) return '';
    const liens = (DEFS.liens[source] || [DEFS.source])
      .map((l) => `<a href="${l.url}">${l.label}</a>`).join(' · ');
    const titre = source === code
      ? 'Que recouvre ce poste&nbsp;?'
      : `Que recouvre la catégorie «&nbsp;${shortLabel(DATA.apu[source].label)}&nbsp;»&nbsp;?`;
    return `<details class="def"><summary>${titre}</summary>` +
      `<p>${DEFS.postes[source]}</p><p class="liens">${liens}</p>` +
      `<p class="src">${DEFS.source.note}</p></details>`;
  }

  /* Encart du bas. Il porte, selon le cas :
       - le poste terminal qu'on vient de cliquer : montant, part, cellule du
         classeur d'origine, puis sa définition ;
       - sinon le niveau ouvert : montant, part et définition, sans cellule,
         puisqu'on n'a pas désigné de chiffre précis.
     Rien à la racine. */
  /* Répartition d'une grande fonction par nature de dépense (salaires, achats,
     investissement…), pour l'année affichée. L'Insee ne la publie que pour les
     dix fonctions, pas pour leurs sous-catégories. */
  const NATURES = {
    D1: 'Rémunération des personnels',
    P2: 'Achats de biens et services',
    P5L: 'Investissement',
    D62: 'Prestations sociales en espèces',
    D632: 'Prestations sociales en nature',
    D3: 'Subventions',
    D4: 'Intérêts',
    D7: 'Autres transferts courants',
    D9: 'Transferts en capital',
    OED: 'Impôts payés',
  };

  function repartition(code) {
    if (!DATA.natures || !code || code.length !== 4) return '';
    const total = val(code);
    if (!(total > 0)) return '';
    const lignes = Object.entries(DATA.natures)
      .map(([k, n]) => ({ nom: NATURES[k] || n.label, v: (n.v[code] || [])[yi] ?? 0 }))
      .filter((l) => Math.abs(l.v) >= 0.05)
      .sort((a, b) => b.v - a.v);
    if (!lignes.length) return '';
    const corps = lignes.map((l) =>
      `<tr><th scope="row">${l.nom}</th><td>${md(l.v)}</td><td>${pct((l.v / total) * 100)}</td></tr>`).join('');
    return `<details class="def"><summary>Comment se répartit cette dépense&nbsp;?</summary>` +
      `<table class="natures"><tbody>${corps}</tbody></table>` +
      `<p class="src">La construction et la rénovation figurent dans l'investissement ; ` +
      `l'entretien et l'énergie dans les achats de biens et services. Source&nbsp;: Insee, ` +
      `<a href="${DATA.source.url}">tableau 3.301</a>, blocs par opération comptable.</p></details>`;
  }

  function drawCellule() {
    const el = $('#cellule');
    const node = last(stack);
    const code = cellule || (node && node.kind === 'fn' ? node.code : null);
    const p = code && DATA.apu[code];
    if (!p) { el.hidden = true; el.innerHTML = ''; return; }

    const montant = p.v[yi] ?? 0;
    const partTotale = (montant / val('_Z')) * 100;

    let ou = '';
    // La provenance est donnée pour tout poste lu dans le fichier, qu'il soit
    // sélectionné ou ouvert : une catégorie a sa propre ligne, son total.
    if (p.r != null) {
      const s = DATA.source;
      const ref = s.colonnes[yi] + p.r;
      ou = `<span class="ou"><a href="${s.url}">${s.fichier}</a> · feuille ` +
        `<code>${s.feuille}</code> · ligne <code>${p.r}</code> · colonne ` +
        `<code>${s.colonnes[yi]}</code> · cellule <code>${ref}</code></span>`;
    }

    el.hidden = false;
    el.innerHTML =
      `<span class="emo">${emo(code)}</span>` +
      `<b>${p.label}</b> — ${md(montant)} en ${year()}, soit ` +
      `<b>${pct(partTotale)}</b> de la dépense publique totale` +
      ou + definition(code) + repartition(code);
    el.appendChild(blocComparaison({
      code, cible: comparer, entrees: entreesComparaison(),
      valeur: (c) => DATA.apu[c].v[yi] ?? 0, annee: year(),
      surChange: (c) => { comparer = c; drawCellule(); ecrireURL(); },
    }));
  }

  function drawPie(data) {
    const node = $('#pie');
    node.innerHTML = '';
    const tip = document.createElement('div');
    tip.className = 'tooltip';
    node.appendChild(tip);

    const S = 320, cx = S / 2, cy = S / 2, R = 148, hole = 74;
    const svg = svgEl('svg', { viewBox: `0 0 ${S} ${S}`, role: 'img' });
    svg.setAttribute('aria-label',
      'Répartition de la dépense publique : ' + data.map((d) => `${d.label} ${pct(d.share)}`).join(', '));

    const pt = (a, r) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
    let a0 = -Math.PI / 2;

    data.forEach((d) => {
      const a1 = a0 + (d.share / 100) * Math.PI * 2;
      const big = a1 - a0 > Math.PI ? 1 : 0;
      const [x0, y0] = pt(a0, R), [x1, y1] = pt(a1, R);
      const [u0, v0] = pt(a0, hole), [u1, v1] = pt(a1, hole);
      const path = svgEl('path', {
        d: `M${x0},${y0}A${R},${R} 0 ${big} 1 ${x1},${y1}L${u1},${v1}A${hole},${hole} 0 ${big} 0 ${u0},${v0}Z`,
        fill: d.color,
        /* le liseré de 2px sépare les parts voisines */
        stroke: 'var(--bg)', 'stroke-width': 2,
      });
      path.setAttribute('tabindex', '0');
      path.setAttribute('role', 'button');
      path.setAttribute('aria-label', `${d.label}, ${md(d.v)}, ${pct(d.share)}`);

      const enter = () => { hovered = d.i; repaint(); showTip(d); };
      const leave = () => { hovered = null; repaint(); tip.classList.remove('on'); };
      path.addEventListener('pointerenter', enter);
      path.addEventListener('pointerleave', leave);
      path.addEventListener('focus', enter);
      path.addEventListener('blur', leave);
      path.addEventListener('click', () => open(d));
      path.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(d); }
      });
      svg.appendChild(path);
      a0 = a1;
    });

    const total = parentTotal();
    const kv = svgEl('text', { x: cx, y: cy - 2, class: 'center-v' });
    kv.textContent = nf(total, 0) + ' Md€';
    const kk = svgEl('text', { x: cx, y: cy + 16, class: 'center-k' });
    kk.textContent = stack.length ? 'ce poste' : 'dépense totale';
    svg.append(kv, kk);
    node.appendChild(svg);

    function paint() { repaint(); }

    function showTip(d) {
      const openable = d.rest || hasChildren(d.code);
      tip.innerHTML = `<strong>${emo(d.code)} ${d.label}</strong>
        <div class="r"><span>Montant</span><b>${md(d.v)}</b></div>
        <div class="r"><span>Part</span><b>${pct(d.share)}</b></div>
        <div class="r" style="margin-top:.3rem"><span>${openable ? 'Cliquer pour ouvrir' : 'Cliquer pour voir la cellule Excel'}</span></div>`;
      tip.classList.add('on');
      const r = node.getBoundingClientRect();
      tip.style.left = Math.max(0, r.width / 2 - 80) + 'px';
      tip.style.top = '0px';
    }
  }

  function drawKeys(data) {
    const ul = $('#keys');
    ul.innerHTML = '';
    data.forEach((d) => {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      const openable = d.rest || hasChildren(d.code);
      const suffix = d.rest ? ` <span class="leaf">(${d.count} postes)</span>` : '';
      b.innerHTML = `<i style="background:${d.color}"></i>
        <span class="name"><span class="emo">${emo(d.code)}</span>${d.label}${suffix}</span>
        <span class="md">${md(d.v)}</span>
        <span class="pc">${pct(d.share)}</span>`;
      b.addEventListener('pointerenter', () => { hovered = d.i; repaint(); });
      b.addEventListener('pointerleave', () => { hovered = null; repaint(); });
      b.addEventListener('click', () => open(d));
      if (!openable) b.style.cursor = 'default';
      li.appendChild(b);
      ul.appendChild(li);
    });
  }

  /* La part cliquée reste en avant, comme au survol : sans cela, l'encart du
     bas parle d'un poste qu'on ne distingue plus dans le camembert. */
  const actif = () => (hovered != null
    ? hovered
    : PARTS.findIndex((d) => d.code && d.code === cellule));

  function repaint() {
    const a = actif();
    [...document.querySelectorAll('#pie path')].forEach((p, i) =>
      p.classList.toggle('dim', a >= 0 && i !== a));
    [...document.querySelectorAll('#keys button')].forEach((b, i) =>
      b.classList.toggle('on', i === a));
  }

  function open(d) {
    if (d.rest) {
      stack.push({ kind: 'rest', codes: d.rest, label: 'Autres fonctions', code: null });
    } else if (hasChildren(d.code)) {
      stack.push({ kind: 'fn', code: d.code, label: d.label });
    } else {
      // Poste terminal : plus rien à ouvrir, on montre d'où vient le chiffre.
      cellule = cellule === d.code ? null : d.code;
      drawCellule();
      repaint();
      ecrireURL();   // cette branche ne repasse pas par draw()
      return;
    }
    cellule = null;
    hovered = null;
    draw();
  }

  function drawCrumb() {
    const c = $('#crumb');
    c.innerHTML = '';
    const add = (label, depth, isLast) => {
      if (isLast) {
        const s = document.createElement('span');
        s.className = 'here';
        s.textContent = label;
        c.appendChild(s);
      } else {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = label;
        b.addEventListener('click', () => { stack = stack.slice(0, depth); hovered = null; cellule = null; draw(); });
        c.appendChild(b);
        const sep = document.createElement('span');
        sep.className = 'sep';
        sep.textContent = '›';
        c.appendChild(sep);
      }
    };
    add('Toutes les fonctions', 0, stack.length === 0);
    stack.forEach((n, i) => add(`${emo(n.code)} ${n.label}`, i + 1, i === stack.length - 1));

  }

  /* ---------- démarrage ---------- */

  Promise.all([
    fetch('data/cofog.json').then((r) => r.json()),
    // Les definitions sont facultatives : si le fichier manque, la page
    // fonctionne, le depliant « que recouvre ce poste » ne s'affiche pas.
    fetch('data/definitions.json').then((r) => r.json()).catch(() => null),
  ])
    .then(([d, defs]) => {
      DATA = d; DEFS = defs;
      setupYears();
      lireURL();
      $('#maj').textContent = new Date(d.genere)
        .toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
      draw();
      installerRecherche({
        racine: $('#recherche'),
        // Toutes les fonctions et sous-fonctions COFOG, avec leur parent.
        entrees: Object.keys(DATA.apu).filter((c) => c !== '_Z').map((c) => ({
          code: c,
          label: shortLabel(DATA.apu[c].label),
          chemin: c.length > 4 ? shortLabel(DATA.apu[c.slice(0, 4)].label) : '',
          emoji: emo(c),
          ouvrable: children(c).some((k) => DATA.apu[k].v.some((x) => x > 0)),
          motsCles: `${MOTS_CLES[c] || ''} ${(DEFS && DEFS.postes[c]) || ''}`,
        })),
        annee: () => (yi !== DATA.years.length - 1 ? DATA.years[yi] : null),
        appliquer: () => { lireURL(); hovered = null; draw(); },
      });
      matchMedia('(prefers-color-scheme: dark)').addEventListener('change', draw);
      addEventListener('hashchange', () => { lireURL(); hovered = null; draw(); });
    })
    .catch((err) => {
      console.error(err);
      $('#pie').innerHTML =
        '<p style="color:var(--ink-2)">Les données n\'ont pas pu être chargées.</p>';
    });
})();
