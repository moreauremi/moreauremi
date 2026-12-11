// =============================================================================
// Générateur des images du README de profil, au style du portfolio remim.me
// -----------------------------------------------------------------------------
// Pourquoi un script : GitHub n'affiche dans un README ni CSS ni police ni
// script. Pour retrouver le style du portfolio (fond presque noir ou papier,
// trame de points, ordres de fabrication), tout est dessiné à l'avance en SVG,
// une version par thème, que le README choisit avec <picture> selon le thème
// GitHub du visiteur.
//
// Ce qu'il produit (chaque image en -sombre.svg et -clair.svg) :
//   assets/entete         carte « fiche employé » + trame de points de l'accueil
//   assets/presentation   texte de présentation
//   assets/titre-*        titres de section, façon portfolio (« ── Travail »)
//   assets/of-*           liste des réalisations en ordres de fabrication, une image par OF
//   assets/depot-*        cartes des dépôts de code
//   assets/stack          logos des technos des réalisations, en points
//   assets/certif-*       certifications et formations, une image par ligne
//   assets/veille, assets/bouton-*
//   README.md             assemblé ici : une image par lien, puisqu'une image
//                         SVG n'est pas cliquable à l'intérieur sur GitHub
//
// Lancement (depuis la racine du dépôt) :
//   npm i --no-save simple-icons playwright
//   node outils/generer.mjs ../moreauremi.github.io/public/captures/accueil/structure-lattes.webp
//
// Le navigateur (Playwright) sert seulement à « tramer » : lire l'image de
// l'accueil et les tracés des logos sur un canvas, puis en déduire la taille
// de chaque point, comme le fait la trame du portfolio (src/main.js, initHero).
// Logos : simple-icons (CC0) ; Windows et PowerShell, absents de simple-icons,
// sont dessinés ici en grille de points.
// =============================================================================

import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import * as si from 'simple-icons';

const image = process.argv[2];
if (!image) {
  console.error('Usage : node outils/generer.mjs <chemin de structure-lattes.webp>');
  process.exit(1);
}
const OUT = new URL('../assets/', import.meta.url);
const ecrire = (nom, svg) => writeFileSync(new URL(nom, OUT), svg.replace(/\n\s*\n/g, '\n'));

// --- Couleurs : celles des deux thèmes du portfolio (src/styles.css) --------
const THEMES = {
  sombre: {
    bg: '#0b0b0a', surface: '#131312', ink: '#f2efe9', soft: '#d6d1c9', muted: '#a39d94',
    line: '#262421', strong: '#3a3733', accent: '#f0894a', ok: '#4fd16b', busy: '#e0a43a',
    off: '#211f1c', dot: '242,239,233', vide: '#3a3733',
    poste: { homelab: '#f0894a', ecole: '#c48bff', entreprise: '#7aa2ff' },
  },
  clair: {
    bg: '#fbfaf7', surface: '#f3f1ec', ink: '#141413', soft: '#2e2d2a', muted: '#5f5b55',
    line: '#e2dfd8', strong: '#cbc6bd', accent: '#b83c0a', ok: '#1f7a36', busy: '#8a5600',
    off: '#e6e2da', dot: '20,20,19', vide: '#cbc6bd',
    poste: { homelab: '#b83c0a', ecole: '#8a3fd6', entreprise: '#2f5fd0' },
  },
};
const SANS = "Inter, 'Helvetica Neue', 'Segoe UI', Helvetica, Arial, sans-serif";
const MONO = "'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace";
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const r1 = (n) => Math.round(n * 10) / 10;

// Points de même rayon et même couleur regroupés en un seul tracé : un trait
// de longueur nulle à bouts ronds dessine un disque. Le fichier reste léger
// (quelques dizaines de Ko) malgré des milliers de points.
function tracer(points, attrs = '') {
  const groupes = new Map();
  for (const { x, y, r, c, a = 1 } of points) {
    const k = `${c}|${r}|${a}`;
    if (!groupes.has(k)) groupes.set(k, []);
    groupes.get(k).push(`M${r1(x)} ${r1(y)}h0`);
  }
  return [...groupes].map(([k, d]) => {
    const [c, r, a] = k.split('|');
    return `<path d="${d.join('')}" stroke="${c}" stroke-width="${r1(r * 2)}"${a !== '1' ? ` stroke-opacity="${a}"` : ''} stroke-linecap="round"${attrs}/>`;
  }).join('\n');
}

// --- Tramage dans le navigateur ----------------------------------------------
const navigateur = await chromium.launch();
const page = await navigateur.newPage();
await page.setContent('<canvas id="c"></canvas>');

// Luminance moyenne de chaque case d'une grille posée sur l'image (cadrage
// « cover » centré sur le point focal, comme data-focus dans le portfolio)
async function luminances(fichier, W, H, cell, focus) {
  const data = 'data:image/webp;base64,' + readFileSync(fichier).toString('base64');
  return page.evaluate(async ({ data, W, H, cell, focus }) => {
    const img = new Image();
    img.src = data;
    await img.decode();
    const cols = Math.ceil(W / cell), rows = Math.ceil(H / cell);
    const s = Math.max(W / img.width, H / img.height);
    const dw = img.width * s, dh = img.height * s;
    const dx = (W - dw) * focus[0], dy = (H - dh) * focus[1];
    const c = document.createElement('canvas');
    c.width = cols; c.height = rows;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, dx / cell, dy / cell, dw / cell, dh / cell);
    const px = g.getImageData(0, 0, cols, rows).data;
    const L = [];
    for (let i = 0; i < cols * rows; i++) L.push((0.2126 * px[i * 4] + 0.7152 * px[i * 4 + 1] + 0.0722 * px[i * 4 + 2]) / 255);
    return { cols, rows, L };
  }, { data, W, H, cell, focus });
}

// Taux de couverture de chaque case d'une grille N × N par un tracé de logo
// (viewBox 24 × 24) : rendu 8 fois plus fin, puis moyenné par case
async function couverture(d, N) {
  return page.evaluate(({ d, N }) => {
    const S = 8, c = document.createElement('canvas');
    c.width = c.height = N * S;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.scale((N * S) / 24, (N * S) / 24);
    g.fill(new Path2D(d));
    const px = g.getImageData(0, 0, N * S, N * S).data, out = [];
    for (let r = 0; r < N; r++) for (let q = 0; q < N; q++) {
      let a = 0;
      for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) a += px[((r * S + j) * N * S + q * S + i) * 4 + 3];
      out.push(a / (S * S * 255));
    }
    return out;
  }, { d, N });
}

// --- En-tête -----------------------------------------------------------------
const W = 960, H = 340;
const lisse = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };

async function entete(nom, T) {
  const sombre = nom === 'sombre';
  // Même réglage que la trame du portfolio : cases de 7 px (6 sur papier)
  const cell = sombre ? 7 : 6;
  const { cols, rows, L } = await luminances(image, W, H, cell, [0.6, 0.35]);
  const pts = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x = c * cell + cell / 2, y = r * cell + cell / 2;
    // La trame occupe la droite et s'efface vers le texte et vers le bas
    const wgt = lisse((x - 470) / 300) * lisse((H - 16 - y) / 70) * lisse((y - 10) / 30);
    const v = Math.min(1, Math.pow(L[r * cols + c] * wgt, 1.3) * 1.45);
    const rad = (cell / 2) * v * (sombre ? 0.86 : 0.74);
    if (rad < cell * 0.07) continue;
    // Rayons et opacités arrondis : moins de groupes, fichier plus léger
    const rq = Math.round(rad * 4) / 4;
    const a = sombre ? Math.round((0.16 + 0.6 * v) * 10) / 10 : 0.82;
    pts.push({ x, y, r: rq, c: `rgb(${T.dot})`, a });
  }

  const lignes = [
    ['Poste', 'Consultant ERP Open-Prod · 1Life (groupe Visiativ)'],
    ['Formation', 'BTS SIO option SLAM · MyDigitalSchool Nantes · 2026-2028'],
    ['Homelab', 'Proxmox · Dashu · ce portfolio · Hermès · Claude Code'],
    ['Veille', 'Cybersécurité · IA en entreprise · facturation électronique'],
  ];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="titre desc">
  <title id="titre">Rémi Moreau</title>
  <desc id="desc">Rémi Moreau, BTS SIO option SLAM, consultant ERP en alternance chez 1Life, Nantes. ${lignes.map(([k, v]) => `${k} : ${v}.`).join(' ')} Portfolio : remim.me.</desc>
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="16" fill="${T.bg}" stroke="${T.line}"/>
  <!-- Trame de points : « Structure en lattes », photo de Wu Yi sur Unsplash, comme l'accueil du portfolio -->
  <g>${'\n' + tracer(pts)}
  </g>
  <!-- Légende de la photo, en pastille comme sur le site -->
  <rect x="${W - 262}" y="18" width="242" height="22" rx="11" fill="${T.bg}" fill-opacity="0.82" stroke="${T.line}"/>
  <text x="${W - 141}" y="33" text-anchor="middle" font-family="${MONO}" font-size="10.5" fill="${T.muted}">Structure en lattes · Wu Yi, Unsplash</text>

  <!-- Fiche employé -->
  <path d="M40 46.5h18" stroke="${T.muted}"/>
  <text x="66" y="50" font-family="${MONO}" font-size="12" fill="${T.muted}">Fiche employé · en poste</text>
  <text x="38" y="104" font-family="${SANS}" font-size="50" font-weight="600" letter-spacing="-1.5" fill="${T.ink}">Rémi Moreau</text>
  <text x="40" y="132" font-family="${SANS}" font-size="15" fill="${T.muted}">BTS SIO SLAM · consultant ERP</text>
  <rect x="40.5" y="148.5" width="172" height="25" rx="12.5" fill="${T.bg}" stroke="${T.strong}"/>
  <circle cx="56" cy="161" r="3.5" fill="${T.ok}"/>
  <text x="66" y="165.5" font-family="${SANS}" font-size="12.5" fill="${T.soft}">En alternance · Nantes</text>

  <!-- Caractéristiques, façon fiche article d'ERP -->
  <path d="M40 196.5h${W - 80}" stroke="${T.line}"/>
${lignes.map(([k, v], i) => `  <text x="40" y="${222 + i * 25}" font-family="${MONO}" font-size="11.5" fill="${T.muted}">${esc(k)}</text>
  <text x="130" y="${222 + i * 25}" font-family="${SANS}" font-size="14" fill="${T.soft}">${esc(v)}</text>`).join('\n')}
  <rect x="${W - 132}" y="${222 + 3 * 25 - 17}" width="104" height="24" rx="12" fill="${T.bg}" fill-opacity="0.85"/>
  <text x="${W - 40}" y="${222 + 3 * 25}" text-anchor="end" font-family="${MONO}" font-size="13" fill="${T.accent}">remim.me →</text>
</svg>
`;
}

// --- Logos des technos ---------------------------------------------------------
// Les technos qui reviennent dans les fiches du portfolio (champ « technos »),
// rangées comme la nomenclature d'un article : par famille.
const FAMILLES = [
  ['Systèmes', ['ubuntu', 'debian', '~windows', 'linuxmint', 'kalilinux', 'proxmox', 'virtualbox', 'docker']],
  ['Réseau', ['tailscale', 'cloudflare', 'nginx', 'apache', 'cisco', 'wireshark', 'openid', '~powershell', 'gnubash']],
  ['ERP, données', ['odoo', 'postgresql', 'mariadb', 'sqlite', 'pandas', 'plotly', 'streamlit']],
  ['Développement', ['rust', 'htmx', 'python', 'php', 'javascript', 'html5', 'css', 'vite']],
  ['Outils', ['git', 'github', 'githubactions', 'claude', 'markdown', 'ffmpeg', 'lighthouse']],
];
// Noms affichés : ceux des fiches quand ils diffèrent du nom de la marque
const NOMS = { odoo: 'Odoo', html5: 'HTML', css: 'CSS', openid: 'OpenID', gnubash: 'Bash', claude: 'Claude Code', kalilinux: 'Kali', linuxmint: 'Mint', githubactions: 'Actions', virtualbox: 'VirtualBox', postgresql: 'PostgreSQL', javascript: 'JavaScript' };

// Logos absents de simple-icons, en grille 16 × 16 (« # » = point allumé)
const DESSINS = {
  windows: { title: 'Windows', hex: '0078D4', grille: [
    '................', '.#######.#######', '.#######.#######', '.#######.#######', '.#######.#######', '.#######.#######', '.#######.#######', '.#######.#######',
    '................', '.#######.#######', '.#######.#######', '.#######.#######', '.#######.#######', '.#######.#######', '.#######.#######', '.#######.#######'] },
  powershell: { title: 'PowerShell', hex: '5391FE', grille: [
    '................', '..############..', '..############..', '.#############..', '.##.##########..', '.###.#########..', '.####.########..', '.#####.#######..',
    '.####.########..', '.###.#########..', '.##.#####...##..', '.#############..', '.############...', '.############...', '................', '................'],
    // les trous du dessin (chevron et tiret) sont la couleur du fond
  },
};

// Luminance relative et contraste (WCAG) : une couleur de marque trop proche
// du fond est rapprochée de l'encre du thème, sinon le logo disparaît
const lum = (hex) => {
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contraste = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const melange = (a, b, t) => [0, 2, 4].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join('');
function couleur(hex, T) {
  const fond = T.surface.slice(1), encre = T.ink.slice(1);
  // Logo presque noir (GitHub, Rust, Markdown) : directement à l'encre du thème
  if (lum(hex) < 0.02 && lum(fond) < 0.5) return T.ink;
  let c = hex.toUpperCase(), t = 0;
  while (contraste(c, fond) < 3.5 && t < 1) { t += 0.1; c = melange(hex, encre, t); }
  return '#' + c.toLowerCase();
}

// Grille de 20 × 20 points par logo : assez fine pour les logos à traits fins
// (Kali, Cisco), assez grosse pour garder l'effet de trame
const N = 20, PAS = 2.6, TUILE = 64, PAD = (TUILE - N * PAS) / 2 + PAS / 2;
const iconesCache = new Map();
async function icone(slug) {
  if (iconesCache.has(slug)) return iconesCache.get(slug);
  let res;
  if (slug.startsWith('~')) {
    const d = DESSINS[slug.slice(1)];
    // Dessin en 16 × 16 agrandi à la grille N × N (case la plus proche)
    const g16 = d.grille.join('');
    const cov = [];
    for (let r = 0; r < N; r++) for (let q = 0; q < N; q++) cov.push(g16[Math.floor((r * 16) / N) * 16 + Math.floor((q * 16) / N)] === '#' ? 1 : 0);
    res = { title: d.title, hex: d.hex, cov };
  } else {
    const ic = Object.values(si).find((x) => x && x.slug === slug);
    if (!ic) throw new Error(`Logo introuvable dans simple-icons : ${slug}`);
    res = { title: ic.title, hex: ic.hex, cov: await couverture(ic.path, N) };
  }
  iconesCache.set(slug, res);
  return res;
}

async function stack(nom, T) {
  // Carte comme l'en-tête : le rendu ne dépend pas du fond de la page GitHub
  const M = 24, COL = 112, GAP = 10, LIGNE = TUILE + 30;
  const largeur = M * 2 + COL + Math.max(...FAMILLES.map(([, l]) => l.length)) * (TUILE + GAP) - GAP;
  const hauteur = M * 2 + FAMILLES.length * LIGNE - 8;
  // Grille éteinte d'une tuile, dessinée une fois et réutilisée (<use>) : fichier plus léger
  const eteinte = [];
  for (let r = 0; r < N; r++) for (let q = 0; q < N; q++) eteinte.push({ x: PAD + q * PAS, y: PAD + r * PAS, r: 0.45, c: T.off });
  const tuiles = [], pts = [], noms = [];
  let titres = [];
  for (const [f, [famille, slugs]] of FAMILLES.entries()) {
    const y0 = M + f * LIGNE;
    tuiles.push(`<text x="${M}" y="${y0 + TUILE / 2 + 4}" font-family="${MONO}" font-size="11.5" fill="${T.muted}">${esc(famille)}</text>`);
    for (const [i, slug] of slugs.entries()) {
      const { title, hex, cov } = await icone(slug);
      const x0 = M + COL + i * (TUILE + GAP);
      const c = couleur(hex, T);
      titres.push(title);
      tuiles.push(`<rect x="${x0 + 0.5}" y="${y0 + 0.5}" width="${TUILE - 1}" height="${TUILE - 1}" rx="10" fill="${T.surface}" stroke="${T.line}"/>`, `<use href="#eteinte" x="${x0}" y="${y0}"/>`);
      // Points allumés selon le logo, sur la grille éteinte (comme une matrice de LED)
      for (let r = 0; r < N; r++) for (let q = 0; q < N; q++) {
        const v = cov[r * N + q];
        if (v > 0.1) pts.push({ x: x0 + PAD + q * PAS, y: y0 + PAD + r * PAS, r: Math.round((0.6 + 0.6 * Math.min(1, v * 1.3)) * 4) / 4, c });
      }
      const label = NOMS[slug.replace('~', '')] || title;
      noms.push(`<text x="${x0 + TUILE / 2}" y="${y0 + TUILE + 15}" text-anchor="middle" font-family="${MONO}" font-size="${label.length > 11 ? 8.5 : 9.5}" fill="${T.muted}">${esc(label)}</text>`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${largeur}" height="${hauteur}" viewBox="0 0 ${largeur} ${hauteur}" role="img" aria-labelledby="titre">
  <title id="titre">Nomenclature : ${esc(titres.join(', '))}</title>
  <defs><g id="eteinte">${tracer(eteinte)}</g></defs>
  <rect x="0.5" y="0.5" width="${largeur - 1}" height="${hauteur - 1}" rx="16" fill="${T.bg}" stroke="${T.line}"/>
${tuiles.join('\n')}
${tracer(pts)}
${noms.join('\n')}
</svg>
`;
}

// =============================================================================
// Cartes du README : tout le contenu est dessiné, dans la DA du portfolio.
// Une image SVG n'est pas cliquable à l'intérieur sur GitHub : chaque élément
// qui mène quelque part (un OF, un dépôt, une certification, un bouton) est
// donc une image à part, entourée de son propre lien dans le README.
// =============================================================================

// --- Mesure et coupure du texte ------------------------------------------------
// Mesuré avec Arial et la police mono du navigateur, proches des polices de
// repli de GitHub, avec 8 % de marge (Inter, si le visiteur l'a, est plus large)
const mesures = new Map();
async function largeur(txt, font) {
  const k = font + '|' + txt;
  if (!mesures.has(k)) mesures.set(k, await page.evaluate(([t, f]) => { const g = document.createElement('canvas').getContext('2d'); g.font = f; return g.measureText(t).width; }, [txt, font]));
  return mesures.get(k) * 1.08;
}
const fSans = (px, w = 400) => `${w} ${px}px Arial`;
const fMono = (px) => `${px}px monospace`;

// Coupe un texte en lignes de largeur max. « **gras** » est gardé : chaque mot
// porte son style, rendu en <tspan>.
async function couper(texte, px, max) {
  const mots = [];
  // « colle » : mot accolé au précédent (ponctuation juste après un passage en gras)
  let finEspace = true;
  for (const [i, morceau] of texte.split('**').entries()) {
    for (const [j, m] of morceau.split(' ').entries()) if (m) mots.push({ m, gras: i % 2 === 1, colle: j === 0 && !finEspace });
    finEspace = morceau === '' ? finEspace : morceau.endsWith(' ');
  }
  const lignes = [[]];
  let w = 0;
  const espace = await largeur(' ', fSans(px));
  for (const mot of mots) {
    const lm = await largeur(mot.m, fSans(px, mot.gras ? 600 : 400));
    if (w + lm > max && lignes.at(-1).length && !mot.colle) { lignes.push([]); w = 0; }
    lignes.at(-1).push(mot);
    w += lm + (mot.colle ? 0 : espace);
  }
  return lignes;
}
const tspans = (ligne, T) => ligne.map((x, i) => (i > 0 && !x.colle ? ' ' : '') + (x.gras ? `<tspan font-weight="600" fill="${T.ink}">${esc(x.m)}</tspan>` : esc(x.m))).join('');

const svg = (w, h, label, corps) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}">
${corps}
</svg>
`;
const carte = (w, h, T, rx = 14) => `<rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="${rx}" fill="${T.bg}" stroke="${T.line}"/>`;
const sourcil = (x, y, txt, T) => `<path d="M${x} ${y - 3.5}h18" stroke="${T.muted}"/><text x="${x + 26}" y="${y}" font-family="${MONO}" font-size="12" fill="${T.muted}">${esc(txt)}</text>`;

// --- Titres de section (fond transparent : posés sur la page GitHub) ----------
async function titre(surtitre, texte, T) {
  return svg(W, 78, texte, `${sourcil(2, 30, surtitre, T)}
<text x="0" y="66" font-family="${SANS}" font-size="28" font-weight="600" letter-spacing="-0.6" fill="${T.ink}">${esc(texte)}</text>`);
}

// --- Présentation ----------------------------------------------------------------
const PRESENTATION = [
  "Bonjour, je suis Rémi. Étudiant en BTS SIO option SLAM à MyDigitalSchool Nantes, je suis en alternance comme **consultant ERP chez 1Life**, intégrateur d'Open-Prod pour les PME industrielles, au sein du groupe Visiativ.",
  "J'y fais le lien entre les besoins des utilisateurs et les outils qui y répondent. Chez moi, sur un **homelab Proxmox** joignable par VPN, j'héberge **Dashu**, mon espace de travail sauvegardé chaque nuit, mais aussi mon portfolio, mon agent IA Hermès et une instance de Claude Code.",
];
const PRINCIPE = "Mon portfolio est organisé comme l'outil que je paramètre au quotidien : chaque réalisation est un **ordre de fabrication**, avec son état, son poste de charge et sa nomenclature.";
async function presentation(T) {
  const px = 16, lh = 26, max = W - 80;
  let y = 44, corps = '';
  for (const p of PRESENTATION) {
    for (const l of await couper(p, px, max)) { corps += `<text x="40" y="${y}" font-family="${SANS}" font-size="${px}" fill="${T.soft}">${tspans(l, T)}</text>\n`; y += lh; }
    y += 12;
  }
  y += 4;
  corps += `<path d="M40 ${y - 22.5}h${W - 80}" stroke="${T.line}"/>\n`;
  y += 8;
  for (const l of await couper(PRINCIPE, 14, max - 30)) { corps += `<text x="40" y="${y}" font-family="${SANS}" font-size="14" fill="${T.muted}">${tspans(l, T)}</text>\n`; y += 22; }
  const h = y + 8;
  return svg(W, h, [...PRESENTATION, PRINCIPE].join(' ').replaceAll('**', ''), `${carte(W, h, T)}\n${corps}`);
}

// --- Ordres de fabrication ----------------------------------------------------------
// Mêmes données que la liste des réalisations de remim.me (numéro, poste de
// charge, état, nomenclature) : à tenir à jour avec le portfolio.
const POSTES = { homelab: 'Homelab', ecole: 'MyDigitalSchool', entreprise: '1Life · Open-Prod' };
const ETATS = { livre: ['Livré', 3, 'ok'], fabrication: ['En fabrication', 2, 'busy'], cours: ['En cours', 2, 'busy'], preparation: ['En préparation', 1, 'busy'] };
const OFS = [
  ['0010', 'Dashu', 'dashu', 'nov. 2026', 'homelab', 'fabrication', ['Rust', 'htmx', 'SQLite', 'ffmpeg', 'Proxmox', 'LXC', 'Debian', 'systemd', 'Cloudflare', 'Tailscale', 'Docker', 'OpenID Connect', 'GitHub Actions', 'Lighthouse', 'Claude Code']],
  ['0009', 'Dépannage des serveurs Proxmox de la salle de TP', 'depannage-serveurs-tp', '4 nov. 2026', 'ecole', 'livre', ['Cisco IOS', 'Proxmox', 'Debian', 'Wireshark', 'PowerShell', 'netsh', 'Windows', 'Claude']],
  ['0008', 'Environnement Open-Prod v10', 'environnement-open-prod', 'sept. – oct. 2026', 'entreprise', 'livre', ['Ubuntu 24.04', 'Open-Prod 10', 'Odoo', 'PostgreSQL', 'Python', 'PHP', 'Git', 'Git LFS', 'systemd', 'JasperReports', 'SSH']],
  ['0007', 'Portfolio RémiOS', 'portfolio-remios', 'sept. – oct. 2026', 'homelab', 'livre', ['JavaScript', 'HTML', 'CSS', 'Vite', 'Markdown', 'GitHub Pages', 'GitHub Actions', 'DNS', 'GoatCounter', 'GitHub Copilot', 'Google Apps Script', 'Docker', 'Nginx', 'Claude Code']],
  ['0006', 'Reprise de données dans Open-Prod', 'reprise-donnees-open-prod', 'oct. 2026', 'entreprise', 'livre', ['Open-Prod 10', 'Odoo', 'Excel', 'MCD']],
  ['0005', 'Réseau de six machines virtuelles sous VirtualBox', 'reseau-vm-virtualbox', 'oct. 2026', 'ecole', 'livre', ['VirtualBox', 'Windows 11', 'Windows Server 2025', 'Ubuntu', 'Linux Mint', 'Kali Linux', 'Nmap']],
  ['0004', 'RMutils', 'rmutils', 'oct. 2026', 'homelab', 'livre', ['Batch (cmd.exe)', 'PowerShell', 'Windows Update (API COM)', 'winget', 'DISM', 'SFC', 'netsh', 'GitHub', 'Claude Code']],
  ['0003', 'Flux de production avec sous-traitance dans Open-Prod', 'flux-production-sous-traitance', '16 oct. 2026', 'entreprise', 'livre', ['Open-Prod 10', 'Odoo', 'MES', 'QWeb', 'Lecteur de codes-barres']],
  ['0002', 'GLPI', 'glpi', 'sept. 2026', 'ecole', 'livre', ['Debian 13', 'VirtualBox', 'Apache', 'PHP', 'MariaDB', 'GLPI']],
  ['0001', 'Crypto Dashboard Pro', 'crypto-dashboard-pro', 'janv. 2026', 'homelab', 'livre', ['Python', 'Streamlit', 'Pandas', 'Plotly', 'Requests', 'API CoinGecko']],
];
// Colonnes, comme sur remim.me/realisations
const C = { of: 24, titre: 150, poste: 440, etat: 585, nomen: 750, fin: W - 28 };

const tirets = (x, y, n, couleur, T) => [0, 1, 2].map((i) => `<rect x="${x + i * 14}" y="${y}" width="11" height="3" rx="1.5" fill="${i < n ? couleur : T.vide}"/>`).join('');

async function enteteOF(T) {
  const cols = [['N° OF', C.of], ['Désignation', C.titre], ['Poste de charge', C.poste], ['État', C.etat], ['Nomenclature', C.nomen]];
  return svg(W, 30, 'Colonnes : N° OF, désignation, poste de charge, état, nomenclature', cols.map(([t, x]) => `<text x="${x}" y="20" font-family="${MONO}" font-size="11.5" fill="${T.muted}">${esc(t)}</text>`).join('\n'));
}

async function ligneOF([num, nom, , date, poste, etat, technos], T) {
  const h = 78;
  const lignes = await couper(nom, 15, C.poste - C.titre - 24);
  const l2 = lignes.slice(0, 2);
  const yT = h / 2 - ((l2.length - 1) * 19 + 17) / 2 + 12;
  let corps = `${carte(W, h, T, 12)}
<text x="${C.of}" y="${h / 2 + 4}" font-family="${MONO}" font-size="12" fill="${T.soft}">OF/2026/${num}</text>
${l2.map((l, i) => `<text x="${C.titre}" y="${yT + i * 19}" font-family="${SANS}" font-size="15" font-weight="600" fill="${T.ink}">${tspans(l, T)}</text>`).join('\n')}
<text x="${C.titre}" y="${yT + (l2.length - 1) * 19 + 19}" font-family="${SANS}" font-size="12.5" fill="${T.muted}">${esc(date)}</text>
<rect x="${C.poste}" y="${h / 2 - 3}" width="7" height="7" rx="1.5" fill="${T.poste[poste]}"/>
<text x="${C.poste + 15}" y="${h / 2 + 4.5}" font-family="${SANS}" font-size="13.5" fill="${T.soft}">${esc(POSTES[poste])}</text>
${tirets(C.etat, h / 2 - 1, ETATS[etat][1], T[ETATS[etat][2]], T)}
<text x="${C.etat + 50}" y="${h / 2 + 4.5}" font-family="${SANS}" font-size="13.5" fill="${T[ETATS[etat][2]]}">${esc(ETATS[etat][0])}</text>`;
  // Nomenclature : les premières technos qui tiennent, puis « +N »
  let x = C.nomen, montrees = 0;
  for (const t of technos) {
    const w = (await largeur(t, fMono(11))) + 14;
    if (x + w > C.fin - 52 && montrees > 0) break;
    corps += `\n<rect x="${x}" y="${h / 2 - 11}" width="${w}" height="22" rx="5" fill="${T.surface2}"/><text x="${x + 7}" y="${h / 2 + 4}" font-family="${MONO}" font-size="11" fill="${T.soft}">${esc(t)}</text>`;
    x += w + 6; montrees++;
  }
  if (montrees < technos.length) corps += `\n<text x="${x + 2}" y="${h / 2 + 4}" font-family="${MONO}" font-size="11" fill="${T.muted}">+${technos.length - montrees}</text>`;
  corps += `\n<text x="${W - 28}" y="${h / 2 + 5}" text-anchor="end" font-family="${SANS}" font-size="16" fill="${T.muted}">→</text>`;
  return svg(W, h, `OF/2026/${num} · ${nom} · ${date} · ${POSTES[poste]} · ${ETATS[etat][0]} · ${technos.join(', ')}`, corps);
}

// --- Dépôts de code ----------------------------------------------------------------
const DEPOTS = [
  ['dashu', 'Dashu', "Mon espace de travail auto-hébergé : notes, tâches, agenda Pronote et fichiers, rangés en espaces. Installable en une commande.", ['Rust', 'htmx', 'SQLite'], 'fabrication'],
  ['caffein', 'Caffein', "Logiciel libre qui automatise l'administratif des freelances et TPE : devis, factures, relances, TVA et URSSAF.", ['Docker', 'auto-hébergeable'], null],
  ['RMutils', 'RMutils', 'Ma boîte à outils de maintenance Windows sur clé USB, en un seul .bat : mise à jour, diagnostic, nettoyage, réparation.', ['Batch', 'PowerShell'], 'livre'],
  ['moreauremi.github.io', 'Portfolio', 'Le code de remim.me : générateur statique, veille automatisée, publication par git push sur mon homelab.', ['JavaScript', 'Node.js', 'nginx'], 'livre'],
  ['crypto-dashboard-pro', 'Crypto Dashboard Pro', 'Tableau de bord en temps réel de six cryptomonnaies, avec alertes personnalisées.', ['Python', 'Streamlit', 'Plotly'], 'livre'],
];
const WD = 474;
async function depot([repo, nom, desc, technos, etat], T) {
  const h = 150;
  let corps = `${carte(WD, h, T, 12)}
<text x="22" y="34" font-family="${MONO}" font-size="11.5" fill="${T.muted}">moreauremi/</text>
<text x="${22 + (await largeur('moreauremi/', fMono(11.5))) / 1.08}" y="34" font-family="${MONO}" font-size="11.5" fill="${T.accent}">${esc(repo)}</text>
<text x="${WD - 22}" y="34" text-anchor="end" font-family="${SANS}" font-size="14" fill="${T.muted}">↗</text>
<text x="22" y="62" font-family="${SANS}" font-size="17" font-weight="600" fill="${T.ink}">${esc(nom)}</text>`;
  const lignes = (await couper(desc, 13, WD - 44)).slice(0, 2);
  corps += lignes.map((l, i) => `\n<text x="22" y="${86 + i * 19}" font-family="${SANS}" font-size="13" fill="${T.soft}">${tspans(l, T)}</text>`).join('');
  let x = 22;
  for (const t of technos) {
    const w = (await largeur(t, fMono(10.5))) + 12;
    corps += `\n<rect x="${x}" y="${h - 32}" width="${w}" height="20" rx="5" fill="${T.surface2}"/><text x="${x + 6}" y="${h - 18}" font-family="${MONO}" font-size="10.5" fill="${T.soft}">${esc(t)}</text>`;
    x += w + 6;
  }
  if (etat) corps += `\n${tirets(WD - 150, h - 23.5, ETATS[etat][1], T[ETATS[etat][2]], T)}<text x="${WD - 22}" y="${h - 17}" text-anchor="end" font-family="${SANS}" font-size="12.5" fill="${T[ETATS[etat][2]]}">${esc(ETATS[etat][0])}</text>`;
  return svg(WD, h, `Dépôt ${repo} : ${nom}. ${desc}`, corps);
}

// --- Certifications et formations -----------------------------------------------------
const CERTIFS = [
  ['16 nov. 2026', 'Claude Code 101', 'Anthropic · Claude Academy', 'verifier', 'https://academy.claude.com/verify/50689eb47e290b9c3abc1fa18657c6f9'],
  ['16 nov. 2026', 'Claude Code in Action', 'Anthropic · Claude Academy', 'verifier', 'https://academy.claude.com/verify/00a04007e0c63aef2c341c1e5ca78024'],
  ['16 nov. 2026', 'Introduction to Model Context Protocol', 'Anthropic · Claude Academy', 'verifier', 'https://academy.claude.com/verify/31bc905f25153b6b1eb2cdc0407801a7'],
  ['15 oct. 2026', 'QWeb : rapports Open-Prod', '1Life · formation', 'cours', 'https://remim.me/#certifications'],
  ['oct. 2026', 'Indicateurs et tableaux de bord Open-Prod', '1Life · formation', 'suivie', 'https://remim.me/#certifications'],
  ['oct. 2026', 'MCD et reprise de données Open-Prod', '1Life · formation', 'suivie', 'https://remim.me/#certifications'],
  ['', 'GitHub Foundations', 'GitHub · certification', 'preparation', 'https://github.com/moreauremi/git-sandbox/blob/main/plan-revision.md'],
];
async function certif([date, nom, org, etat], T) {
  const h = 56;
  let corps = `${carte(W, h, T, 12)}
<text x="24" y="${h / 2 + 4}" font-family="${MONO}" font-size="12" fill="${T.muted}">${esc(date || '—')}</text>
<text x="168" y="${h / 2 + 5}" font-family="${SANS}" font-size="15" font-weight="600" fill="${T.ink}">${esc(nom)}</text>
<text x="560" y="${h / 2 + 4.5}" font-family="${SANS}" font-size="13.5" fill="${T.soft}">${esc(org)}</text>`;
  if (etat === 'verifier') corps += `\n<text x="${W - 28}" y="${h / 2 + 4.5}" text-anchor="end" font-family="${MONO}" font-size="12.5" fill="${T.accent}">Vérifier ↗</text>`;
  else if (etat === 'suivie') corps += `\n${tirets(W - 150, h / 2 - 1, 3, T.ok, T)}<text x="${W - 28}" y="${h / 2 + 4.5}" text-anchor="end" font-family="${SANS}" font-size="13.5" fill="${T.ok}">Suivie</text>`;
  else corps += `\n${tirets(W - 172, h / 2 - 1, ETATS[etat][1], T[ETATS[etat][2]], T)}<text x="${W - 28}" y="${h / 2 + 4.5}" text-anchor="end" font-family="${SANS}" font-size="13.5" fill="${T[ETATS[etat][2]]}">${esc(ETATS[etat][0])}</text>`;
  return svg(W, h, `${date} ${nom}, ${org}`, corps);
}

// --- Veille -------------------------------------------------------------------------
const VEILLE = [
  ['01', 'Cybersécurité', 'La cybersécurité des PME industrielles'],
  ['02', 'Intelligence artificielle', "L'IA dans les entreprises : usages, risques et encadrement"],
  ['03', 'Facturation électronique', 'La facturation électronique obligatoire (réforme 2026-2027)'],
];
async function veille(T) {
  const h = 196, tw = (W - 80 - 2 * 16) / 3;
  let corps = `${carte(W, h, T)}
<text x="40" y="40" font-family="${MONO}" font-size="12" fill="${T.muted}">Collecte chaque lundi · résumés par IA · synthèses commentées · sur mon homelab</text>
<text x="${W - 40}" y="40" text-anchor="end" font-family="${MONO}" font-size="12.5" fill="${T.accent}">remim.me/veille →</text>`;
  for (const [i, [n, nom, sujet]] of VEILLE.entries()) {
    const x = 40 + i * (tw + 16);
    corps += `\n<rect x="${x + 0.5}" y="60.5" width="${tw - 1}" height="${h - 92}" rx="10" fill="${T.surface}" stroke="${T.line}"/>
<text x="${x + 18}" y="88" font-family="${MONO}" font-size="11.5" fill="${T.accent}">${n}</text>
<text x="${x + 18}" y="114" font-family="${SANS}" font-size="16" font-weight="600" fill="${T.ink}">${esc(nom)}</text>`;
    corps += (await couper(sujet, 13, tw - 36)).slice(0, 2).map((l, j) => `\n<text x="${x + 18}" y="${138 + j * 19}" font-family="${SANS}" font-size="13" fill="${T.muted}">${tspans(l, T)}</text>`).join('');
  }
  return svg(W, h, `Veille technologique : ${VEILLE.map(([, n, s]) => `${n}, ${s}`).join(' ; ')}. Synthèses sur remim.me/veille.`, corps);
}

// --- Boutons de contact ----------------------------------------------------------------
const BOUTONS = [
  ['site', 'remim.me', '→', true],
  ['linkedin', 'LinkedIn', '↗', false],
  ['english', 'English version', '↗', false],
];
async function bouton([, txt, fleche, plein], T) {
  const w = Math.ceil((await largeur(`${txt}  ${fleche}`, fMono(13))) + 36), h = 42;
  return svg(w, h, txt, `<rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="21" fill="${plein ? T.accent : T.bg}" stroke="${plein ? T.accent : T.strong}"/>
<text x="${w / 2}" y="26" text-anchor="middle" font-family="${MONO}" font-size="13" font-weight="${plein ? 600 : 400}" fill="${plein ? T.bg : T.ink}">${esc(txt)}  ${fleche}</text>`);
}

// --- Écriture des images ----------------------------------------------------------------
THEMES.sombre.surface2 = '#1b1a18';
THEMES.clair.surface2 = '#ebe8e1';
const SECTIONS = { travail: ['Travail', 'Réalisations'], code: ['Code', 'Dépôts'], nomenclature: ['Nomenclature', 'Technos'], parcours: ['Parcours', 'Certifications et formations'], veille: ['Veille', 'Veille technologique'], contact: ['Contact', 'Me joindre'] };
for (const [nom, T] of Object.entries(THEMES)) {
  ecrire(`entete-${nom}.svg`, await entete(nom, T));
  ecrire(`stack-${nom}.svg`, await stack(nom, T));
  ecrire(`presentation-${nom}.svg`, await presentation(T));
  for (const [id, [s, t]] of Object.entries(SECTIONS)) ecrire(`titre-${id}-${nom}.svg`, await titre(s, t, T));
  ecrire(`of-colonnes-${nom}.svg`, await enteteOF(T));
  for (const of of OFS) ecrire(`of-${of[0]}-${nom}.svg`, await ligneOF(of, T));
  for (const d of DEPOTS) ecrire(`depot-${d[0].toLowerCase()}-${nom}.svg`, await depot(d, T));
  for (const [i, c] of CERTIFS.entries()) ecrire(`certif-${i + 1}-${nom}.svg`, await certif(c, T));
  ecrire(`veille-${nom}.svg`, await veille(T));
  for (const b of BOUTONS) ecrire(`bouton-${b[0]}-${nom}.svg`, await bouton(b, T));
}
await navigateur.close();

// --- README -------------------------------------------------------------------------------
// Image à deux thèmes : GitHub choisit la source selon le thème du visiteur
const pic = (base, alt, w = '100%') => `<picture><source media="(prefers-color-scheme: dark)" srcset="assets/${base}-sombre.svg"><img src="assets/${base}-clair.svg" alt="${esc(alt).replace(/"/g, '&quot;')}" width="${w}"></picture>`;
const lien = (href, base, alt, w) => `<a href="${href}">${pic(base, alt, w)}</a>`;
const altPresentation = [...PRESENTATION, PRINCIPE].join(' ').replaceAll('**', '');
const LIENS_BOUTONS = { site: 'https://remim.me', linkedin: 'https://www.linkedin.com/in/remi-moreau-dubois', english: 'https://remim.me/en/' };
const readme = `<!-- Généré par outils/generer.mjs : modifier le script, pas ce fichier -->

${lien('https://remim.me', 'entete', "Rémi Moreau, BTS SIO option SLAM, consultant ERP en alternance chez 1Life (groupe Visiativ) à Nantes. Ouvrir le portfolio remim.me.")}

${pic('presentation', altPresentation)}

${pic('titre-travail', '── Travail : Réalisations')}

${pic('of-colonnes', 'Colonnes : N° OF, désignation, poste de charge, état, nomenclature')}
${OFS.map(([num, nom, slug, date, poste, etat]) => lien(`https://remim.me/realisations/${slug}/`, `of-${num}`, `OF/2026/${num} · ${nom} · ${date} · ${POSTES[poste]} · ${ETATS[etat][0]}`)).join('\n')}

${pic('titre-code', '── Code : Dépôts')}

${DEPOTS.map((d) => lien(`https://github.com/moreauremi/${d[0]}`, `depot-${d[0].toLowerCase()}`, `${d[1]} : ${d[2]}`, '49%')).join('\n')}

${pic('titre-nomenclature', '── Nomenclature : Technos')}

${pic('stack', 'Technos de mes réalisations, par famille. Systèmes : Ubuntu, Debian, Windows, Linux Mint, Kali Linux, Proxmox, VirtualBox, Docker. Réseau : Tailscale, Cloudflare, Nginx, Apache, Cisco, Wireshark, OpenID, PowerShell, Bash. ERP et données : Odoo (Open-Prod), PostgreSQL, MariaDB, SQLite, pandas, Plotly, Streamlit. Développement : Rust, htmx, Python, PHP, JavaScript, HTML, CSS, Vite. Outils : Git, GitHub, GitHub Actions, Claude Code, Markdown, FFmpeg, Lighthouse.')}

${pic('titre-parcours', '── Parcours : Certifications et formations')}

${CERTIFS.map(([date, nom, org, , href], i) => lien(href, `certif-${i + 1}`, `${date} ${nom}, ${org}`)).join('\n')}

${pic('titre-veille', '── Veille : Veille technologique')}

${lien('https://remim.me/veille/', 'veille', `Veille technologique, collectée chaque lundi sur mon homelab : ${VEILLE.map(([, n, s]) => `${n} (${s})`).join(', ')}.`)}

${pic('titre-contact', '── Contact : Me joindre')}

${BOUTONS.map((b) => lien(LIENS_BOUTONS[b[0]], `bouton-${b[0]}`, b[1], '')).join('\n').replaceAll(' width=""', '')}
`;
writeFileSync(new URL('../README.md', import.meta.url), readme);
console.log('Images écrites dans assets/, README.md réécrit');
