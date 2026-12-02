import { Device, EquipmentShape, EquipmentType, GlobalSettings, Language, LinkSpeed, MapLink, MapNode, MediumType, NetworkMap, VisualNote } from '../types';
import { DudeOcrResponse, mapDudeOcrResponseToRecognitionResult, RecognitionResult, RecognizedLink, RecognizedNode, RecognizedNote } from '../types/dudeOcr';

export type { RecognitionResult, RecognizedLink, RecognizedNode, RecognizedNote } from '../types/dudeOcr';

// Levenshtein similarity (0 to 1)
function stringSimilarity(s1: string, s2: string): number {
  const longer = s1.length > s2.length ? s1.toLowerCase() : s2.toLowerCase();
  const shorter = s1.length > s2.length ? s2.toLowerCase() : s1.toLowerCase();
  if (longer.length === 0) return 1.0;

  const costs = new Array();
  for (let i = 0; i <= longer.length; i++) {
    let lastValue = i;
    for (let j = 0; j <= shorter.length; j++) {
      if (i === 0) costs[j] = j;
      else {
        if (j > 0) {
          let newValue = costs[j - 1];
          if (longer.charAt(i - 1) !== shorter.charAt(j - 1)) {
            newValue = Math.min(Math.min(newValue, lastValue), costs[j]) + 1;
          }
          costs[j - 1] = lastValue;
          lastValue = newValue;
        }
      }
    }
    if (i > 0) costs[shorter.length] = lastValue;
  }
  return (longer.length - costs[shorter.length]) / longer.length;
}

export interface ParsedDudeHostText {
  alias?: string;
  model?: string;
  spec?: string;
  fullIdentifier: string;
}

// In switch names (from model to end number), spaces CANNOT exist.
// Strips all spaces from switch portion (preserving alias before colon if present)
export function stripSpacesFromSwitchName(text: string): string {
  if (!text) return '';
  const trimmed = text.trim();
  const colonIdx = Math.max(trimmed.lastIndexOf(':'), trimmed.lastIndexOf(';'));
  if (colonIdx >= 0) {
    const alias = trimmed.slice(0, colonIdx).trim();
    const switchPart = trimmed.slice(colonIdx + 1).replace(/\s+/g, '');
    return alias ? `${alias}: ${switchPart}` : switchPart;
  }
  // Check if there is Cyrillic text at the start followed by Latin equipment name without a colon
  const cyrillicMatch = trimmed.match(/^([\u0400-\u04FF0-9\s№#\-_\.]+?)\s+([a-zA-Z0-9]+[\-_].*)$/);
  if (cyrillicMatch && cyrillicMatch[1].trim().length >= 2) {
    const alias = cyrillicMatch[1].trim();
    const switchPart = cyrillicMatch[2].replace(/\s+/g, '');
    return `${alias}: ${switchPart}`;
  }
  return trimmed.replace(/\s+/g, '');
}

// Regex extraction per dude-map-service-builder skill:
// ^(?:(?P<alias>[^:]+):\s*)?(?P<model>[a-zA-Z0-9]+)-(?P<spec>[a-zA-Z0-9_.-]+)$
export function parseDudeHostRegex(rawText: string): ParsedDudeHostText {
  if (!rawText) return { fullIdentifier: '' };
  const trimmed = rawText.trim();

  const colonIdx = Math.max(trimmed.lastIndexOf(':'), trimmed.lastIndexOf(';'));
  let alias: string | undefined;
  let switchPart = trimmed;
  if (colonIdx >= 0 && colonIdx < trimmed.length - 1) {
    alias = trimmed.slice(0, colonIdx).trim();
    switchPart = trimmed.slice(colonIdx + 1).trim();
  } else {
    const cyrillicMatch = trimmed.match(/^([\u0400-\u04FF0-9\s№#\-_\.]+?)\s+([a-zA-Z0-9]+[\-_].*)$/);
    if (cyrillicMatch && cyrillicMatch[1].trim().length >= 2) {
      alias = cyrillicMatch[1].trim();
      switchPart = cyrillicMatch[2].trim();
    }
  }
  // Strip all whitespace from switch part (spaces cannot exist in switch names)
  switchPart = switchPart.replace(/\s+/g, '').replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, '');

  const match = switchPart.match(/^([a-zA-Z0-9]+)-([a-zA-Z0-9_.-]+)$/);
  if (match) {
    const model = match[1]?.trim();
    const spec = match[2]?.trim();
    return {
      alias,
      model,
      spec,
      fullIdentifier: `${model}-${spec}`
    };
  }

  return {
    alias,
    fullIdentifier: switchPart
  };
}

// Cyrillic to Latin transliteration for matching Ukrainian/Russian text against DB equipment
export function cyrillicToLatin(s: string): string {
  if (!s) return '';
  const map: Record<string, string> = {
    'а':'a', 'б':'b', 'в':'v', 'г':'g', 'ґ':'g', 'д':'d', 'е':'e', 'є':'ye', 'ж':'zh', 'з':'z', 'и':'y', 'і':'i', 'ї':'yi', 'й':'y',
    'к':'k', 'л':'l', 'м':'m', 'н':'n', 'о':'o', 'п':'p', 'р':'r', 'с':'s', 'т':'t', 'у':'u', 'ф':'f', 'х':'kh', 'ц':'ts', 'ч':'ch',
    'ш':'sh', 'щ':'shch', 'ь':'', 'ю':'yu', 'я':'ya', 'ё':'yo', 'ъ':'', 'ы':'y', 'э':'e'
  };
  return s.toLowerCase().replace(/[\u0400-\u04FF]/gu, ch => map[ch] ?? ch);
}

// Search English words, digits and basic punctuation (with Cyrillic transliteration so "наб44" -> "nab44")
export function filterEnglishAndDigitsOnly(text: string): string {
  if (!text) return '';
  const transliterated = cyrillicToLatin(text);
  return transliterated
    .replace(/[^a-zA-Z0-9\s\-_\.,\/:\(\)\[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Canonicalize floor indicator: in Ukrainian/post-Soviet ISP switch naming,
// 'e2' and 'et2' (этаж / поверх) are completely interchangeable (e.g. hostel5-et2 == hostel5-e2).
export function canonicalizeFloorInName(s: string): string {
  if (!s) return '';
  return s
    // Separated by boundary, hyphen, underscore, dot, colon, slash or space: e.g. "-e2", "_e2", ".e2", " e2", or starts with "e2"
    .replace(/(^|[^a-z0-9])e(\d+)([^a-z0-9]|$)/gi, '$1et$2$3')
    // Compound after digits e.g. "hostel5e2" -> "hostel5et2"
    .replace(/(\d+)e(\d+)([^a-z0-9]|$)/gi, '$1et$2$3')
    // Compound after common building/floor prefixes e.g. "hostele2" -> "hostelet2"
    .replace(/(hostel|dom|korp|bldg|sw|fl|et)e(\d+)([^a-z0-9]|$)/gi, '$1et$2$3');
}

// Strip trailing OCR noise tokens (like " VE", " V", " II", " x", " IV", " VI", " E")
// caused by badge border / diamond pointy tip artifacts
export function cleanTrailingOcrArtifacts(text: string): string {
  if (!text) return '';
  let res = text.trim();

  let changed = true;
  while (changed) {
    changed = false;
    // Strip trailing noise punctuation
    const puncStripped = res.replace(/[^a-zA-Z0-9)\]]+$/, '').trim();
    if (puncStripped !== res) {
      res = puncStripped;
      changed = true;
    }

    // Check for trailing space followed by short token (1-4 chars)
    const spaceMatch = res.match(/^(.*?)\s+([a-zA-Z0-9]{1,4})$/);
    if (spaceMatch) {
      const head = spaceMatch[1].trim();
      const tail = spaceMatch[2].toLowerCase();
      // If head is a plausible switch name (length >= 5)
      if (head.length >= 5) {
        // If tail is a floor or switch suffix (e.g. "e2", "et2", "sw1"), re-attach with hyphen!
        if (/^(e\d+|et\d+|sw\d+|p\d+)$/.test(tail)) {
          res = `${head}-${tail}`;
        } else {
          // It's trailing OCR artifact noise like "VE", "V", "E", "II", "A", etc.
          res = head;
        }
        changed = true;
      }
    }
  }

  return res.trim();
}

function cleanAlphanumeric(s: string): string {
  const canon = canonicalizeFloorInName(s.toLowerCase());
  return canon.replace(/[^a-z0-9]/g, '');
}

function trigramSet(s: string): Set<string> {
  const set = new Set<string>();
  if (s.length < 3) {
    if (s) set.add(s);
    return set;
  }
  for (let i = 0; i <= s.length - 3; i++) set.add(s.substr(i, 3));
  return set;
}

// Name tokens (English letters/digits only), split on any separator with floor canonicalization
function splitNameTokens(s: string): string[] {
  const rawParts = filterEnglishAndDigitsOnly(s)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(t => t.length >= 1);

  const tokens: string[] = [];
  for (const part of rawParts) {
    if (part.length < 2 && !/^\d+$/.test(part)) continue;
    const canon = canonicalizeFloorInName(part);
    tokens.push(canon);
    // Decompose compound e.g. "street44" -> "street", "44"; "hostel2" -> "hostel", "2"; "et2" -> "et", "2"
    const m = canon.match(/^([a-z]+)(\d+)$/);
    if (m) {
      if (m[1].length >= 2) tokens.push(m[1]);
      tokens.push(m[2]);
    }
  }
  return tokens;
}

function tokenWeight(t: string): number {
  return (/\d/.test(t) ? 1.5 : 1) * Math.min(t.length, 8);
}

// How well one token is represented in a token list (0..1), tolerant to OCR errors and floor equivalence
function bestTokenMatch(tok: string, others: string[]): number {
  let best = 0;
  const digA = tok.replace(/\D/g, '');
  for (const d of others) {
    if (d === tok) return 1;
    let s = 0;
    if (tok.length >= 4 && d.length >= 4 && (d.includes(tok) || tok.includes(d))) {
      s = 0.8;
    } else if (tok.length >= 2 && d.length >= 2) {
      const sim = stringSimilarity(tok, d);
      if (sim >= 0.75) s = sim * 0.9;
    }
    // Digit comparison: allow tolerance for common OCR confusion in model numbers (e.g. 3020 vs 3028)
    const digB = d.replace(/\D/g, '');
    if (digA && digB) {
      if (digA === digB) {
        // Digits match exactly
      } else if (digA.length >= 3 && digB.length >= 3 && stringSimilarity(digA, digB) >= 0.7) {
        // Multi-digit model number OCR confusion (e.g. 3020 vs 3028, 3120 vs 3128)
        s = Math.max(s * 0.9, 0.82);
      } else {
        // Single digit difference (e.g. hostel1 vs hostel2, et2 vs et4)
        s = Math.min(s, 0.35);
      }
    }
    if (s > best) best = s;
  }
  return best;
}

// Symmetric weighted token-set similarity (0..1): order and extra/missing noise tokens tolerated
function tokenSetSimilarity(textTokens: string[], devTokens: string[]): number {
  if (!textTokens.length || !devTokens.length) return 0;
  let wText = 0, hitText = 0;
  for (const t of textTokens) {
    const w = tokenWeight(t);
    wText += w;
    hitText += w * bestTokenMatch(t, devTokens);
  }
  let wDev = 0, hitDev = 0;
  for (const d of devTokens) {
    const w = tokenWeight(d);
    wDev += w;
    hitDev += w * bestTokenMatch(d, textTokens);
  }
  return 0.5 * (hitText / wText) + 0.5 * (hitDev / wDev);
}

// Similarity (0..1) between OCR text and a device name: whole-string (Levenshtein + trigram Dice) + token-set
function textToDeviceSimilarity(candClean: string, textTokens: string[], dev: Device, devClean: string): number {
  if (!candClean || !devClean) return 0;
  if (candClean === devClean) return 1;
  const lev = stringSimilarity(candClean, devClean);
  const ta = trigramSet(candClean);
  const tb = trigramSet(devClean);
  let inter = 0;
  ta.forEach(g => { if (tb.has(g)) inter++; });
  const dice = (2 * inter) / ((ta.size + tb.size) || 1);
  const whole = 0.5 * lev + 0.5 * dice;
  const tok = tokenSetSimilarity(textTokens, splitNameTokens(dev.name || ''));
  return Math.max(whole, 0.65 * tok + 0.35 * whole);
}

export interface DeviceRank {
  dev: Device;
  score: number;
}

// Rank all devices by similarity to OCR text (English letters, digits, and IP matching)
export function rankDevicesByText(rawText: string, devices: Device[]): DeviceRank[] {
  if (!rawText || !devices.length) return [];

  // In switch names (from model to trailing port/index), spaces CANNOT exist.
  // Strip all spaces from switch portion before matching
  const textNoSpaces = stripSpacesFromSwitchName(rawText);

  // 1. IP address exact match (instant 100% match if found in raw text)
  const ipMatch = rawText.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/);
  if (ipMatch) {
    const foundByIp = devices.find(d => d.ip === ipMatch[0]);
    if (foundByIp) {
      const remaining = rankDevicesByText(rawText.replace(ipMatch[0], ' '), devices.filter(d => d.id !== foundByIp.id));
      return [{ dev: foundByIp, score: 1.0 }, ...remaining];
    }
  }

  // 2. Skill Regex Extraction: match model and spec directly
  const parsed = parseDudeHostRegex(textNoSpaces);
  if (parsed.fullIdentifier) {
    const directClean = cleanAlphanumeric(cyrillicToLatin(parsed.fullIdentifier));
    if (directClean.length >= 4) {
      const exactDev = devices.find(d => cleanAlphanumeric(cyrillicToLatin(d.name || '')) === directClean);
      if (exactDev) {
        const remaining = devices.filter(d => d.id !== exactDev.id);
        return [{ dev: exactDev, score: 1.0 }, ...rankDevicesByText(textNoSpaces, remaining)];
      }
    }
  }

  const filtered = filterEnglishAndDigitsOnly(textNoSpaces).toLowerCase();
  if (cleanAlphanumeric(filtered).length < 4) return [];

  // Variants: full text (without spaces in switch part), parsed.fullIdentifier, and text after colon/semicolon
  const variants = [filtered];
  if (parsed.fullIdentifier && parsed.fullIdentifier.toLowerCase() !== filtered) {
    variants.push(parsed.fullIdentifier.toLowerCase());
  }
  const colonIdx = Math.max(filtered.lastIndexOf(':'), filtered.lastIndexOf(';'));
  if (colonIdx >= 0) {
    const after = filtered.slice(colonIdx + 1);
    if (cleanAlphanumeric(after).length >= 4) variants.push(after);
  }
  const prepared = variants.map(v => ({ clean: cleanAlphanumeric(v), tokens: splitNameTokens(v) }));

  const ranks: DeviceRank[] = [];
  for (const dev of devices) {
    // In DB, switch names also don't have spaces:
    const devClean = cleanAlphanumeric(cyrillicToLatin(dev.name || ''));
    if (devClean.length < 4) continue;
    let best = 0;
    for (const p of prepared) {
      if (p.clean === devClean) {
        best = 1.0;
        break;
      }
      const s = textToDeviceSimilarity(p.clean, p.tokens, dev, devClean);
      if (s > best) best = s;
    }

    // Boost if model matches exactly
    if (parsed.model && dev.name) {
      const dModelMatch = dev.name.toLowerCase().replace(/\s+/g, '').startsWith(parsed.model.toLowerCase());
      if (dModelMatch && best >= 0.55) {
        best = Math.min(1.0, best + 0.15);
      }
    }

    if (dev.ip && filtered.includes(dev.ip)) {
      best = Math.max(best, 0.98);
    }
    if (best > 0) ranks.push({ dev, score: best });
  }
  ranks.sort((a, b) => b.score - a.score);
  return ranks;
}

const AUTO_MATCH_MIN_SCORE = 0.65;
const AUTO_MATCH_MIN_MARGIN = 0.03;
const SUGGEST_MIN_SCORE = 0.3;

// Strict auto-match: only when the match is both high and unambiguous
export function findBestDeviceMatch(rawText: string, devices: Device[]): Device | undefined {
  const ranks = rankDevicesByText(rawText, devices);
  if (ranks.length === 0) return undefined;
  const top = ranks[0];
  const second = ranks[1];
  if (top.score < AUTO_MATCH_MIN_SCORE) return undefined;
  if (second && top.score - second.score < AUTO_MATCH_MIN_MARGIN && top.score < 0.95) return undefined;
  return top.dev;
}

// Smart (non-exact) search across the equipment DB: any separators, partial tokens, OCR-like typos.
// "att-ngu-hostel1-et1-sw1" finds devices sharing most of those words.
export function smartSearchDevices(query: string, devices: Device[], limit: number = 40): Device[] {
  const q = query.trim().toLowerCase();
  if (!q) return devices.slice(0, limit);
  const qNoSpaces = stripSpacesFromSwitchName(q).toLowerCase();
  const rawTokens = q.split(/[\s\-_.,:;/]+/).filter(t => t.length >= 1);
  const qTokens = splitNameTokens(q);

  const scored: { dev: Device; s: number }[] = [];
  for (const dev of devices) {
    const name = (dev.name || '').toLowerCase();
    const nameNoSpaces = name.replace(/\s+/g, '');
    const substr = rawTokens.length
      ? rawTokens.filter(t => name.includes(t)).length / rawTokens.length
      : 0;
    const direct = (dev.ip && dev.ip.includes(q)) ||
                   (dev.model && dev.model.toLowerCase().includes(q)) ||
                   name.includes(q) ||
                   (qNoSpaces.length >= 3 && (nameNoSpaces.includes(qNoSpaces) || qNoSpaces.includes(nameNoSpaces))) ? 1 : 0;
    const tok = tokenSetSimilarity(qTokens, splitNameTokens(name));
    const s = Math.max(direct, substr, 0.9 * tok);
    if (s >= 0.3) scored.push({ dev, s });
  }
  scored.sort((a, b) => b.s - a.s || (a.dev.name || '').localeCompare(b.dev.name || ''));
  return scored.slice(0, limit).map(x => x.dev);
}

// Name prefixes of real equipment (des, dgs, bdcom, ...) from category regex filters and the DB itself
// Name prefixes of real equipment (des, dgs, bdcom, ...) from category regex filters and the DB itself
export function extractPrefixHints(settings: GlobalSettings | null | undefined, devices: Device[]): string[] {
  const set = new Set<string>([
    'des', 'dgs', 'dir', 'bdcom', 'cdata', 'c-data', 'ubiquiti', 'zte', 'cat', 'dlink', 'd-link',
    'hotspot', 'tplink', 'tp-link', 'cisco', 'mikrotik', 'edgeswitch', 'powerbeam', 'nanostation', 'airgrid'
  ]);
  const addFromRegex = (rx?: string) => {
    if (!rx) return;
    for (const part of rx.split('|')) {
      const cleaned = part.replace(/^[\^(\\]+/, '').replace(/[$\)\\]+$/, '').trim();
      const m = cleaned.match(/^[a-z0-9\-]+/i);
      if (m && m[0].length >= 3) {
        set.add(m[0].toLowerCase().replace(/[^a-z0-9]/g, ''));
      }
    }
  };
  const cr = settings?.categoryRegexes;
  if (cr) {
    [cr.managementSwitches, cr.semiManagementSwitches, cr.gpon, cr.hotspots, cr.accessServers, cr.customers].forEach(addFromRegex);
    (cr.customCategories || []).forEach(c => addFromRegex(c.regex));
  }
  for (const d of devices) {
    const raw = (d.name || '').toLowerCase().trim();
    const m = raw.match(/^[a-z0-9]+/);
    if (m && m[0].length >= 3) set.add(m[0]);
    const m2 = raw.match(/^[a-z]+[\-_]?\d+/);
    if (m2) set.add(m2[0].replace(/[^a-z0-9]/g, ''));
  }
  return Array.from(set).sort((a, b) => b.length - a.length);
}

function startsWithPrefixHint(text: string, hints: string[]): boolean {
  const clean = text.toLowerCase().replace(/[^a-z0-9]/g, '');
  return hints.some(h => clean.startsWith(h));
}

// Drop leading OCR noise or label before a known equipment prefix (e.g. "ДГАУ №2: des1210-..." -> "des1210-...")
function trimToPrefix(text: string, hints: string[]): string {
  if (!text) return '';
  const trimmed = text.trim();

  // 1. If there's a colon or semicolon (e.g. "ДГАУ №2: des1210..."), check the part after the colon
  const colonIdx = Math.max(trimmed.lastIndexOf(':'), trimmed.lastIndexOf(';'));
  if (colonIdx >= 0 && colonIdx < trimmed.length - 4) {
    const afterColon = trimmed.slice(colonIdx + 1).trim();
    if (afterColon.length >= 5) {
      const sub = trimToPrefix(afterColon, hints);
      return sub.length >= 5 ? cleanTrailingOcrArtifacts(sub) : cleanTrailingOcrArtifacts(afterColon);
    }
  }

  // 2. Search for any equipment prefix hint at word boundaries anywhere in the string
  for (const h of hints) {
    if (h.length < 3) continue;
    const idx = trimmed.toLowerCase().indexOf(h);
    if (idx >= 0) {
      if (idx === 0 || /[^a-z0-9]/i.test(trimmed[idx - 1])) {
        const candidate = trimmed.slice(idx).trim();
        return cleanTrailingOcrArtifacts(candidate);
      }
    }
  }

  return cleanTrailingOcrArtifacts(trimmed.replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, ''));
}

// Equipment-name prefixes (des, dgs, bdcom, ...) for the current recognition run
let activePrefixHints: string[] = [];

function sanitizeBadgeText(text: string): string {
  // Strip spaces from switch part first so prefix hints can match even if OCR broke words apart
  const noSpaces = stripSpacesFromSwitchName(text || '');
  const cleaned = filterEnglishAndDigitsOnly(noSpaces.replace(/[\r\n]+/g, ' '))
    .replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, '');
  const trimmed = trimToPrefix(cleaned, activePrefixHints);
  const withoutTrailing = cleanTrailingOcrArtifacts(trimmed);
  // Ensure no spaces remain in switch name part
  return stripSpacesFromSwitchName(withoutTrailing);
}

// -------------------------------------------------------------
// The Dude Vector Format Handlers: SVG & PDF
// -------------------------------------------------------------

async function loadSvgToCanvas(svgText: string): Promise<{ canvas: HTMLCanvasElement; width: number; height: number; img: HTMLImageElement }> {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgText, 'image/svg+xml');
  const svgEl = doc.querySelector('svg');

  let width = parseFloat(svgEl?.getAttribute('width') || '');
  let height = parseFloat(svgEl?.getAttribute('height') || '');
  const viewBox = svgEl?.getAttribute('viewBox');
  if (viewBox && (!width || !height)) {
    const parts = viewBox.split(/[\s,]+/).map(parseFloat);
    if (parts.length >= 4) {
      width = width || parts[2];
      height = height || parts[3];
    }
  }
  width = width || 1920;
  height = height || 1080;

  const svgBlob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
  const blobUrl = URL.createObjectURL(svgBlob);
  const img = new Image();
  try {
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => {
        img.onload = () => resolve();
        img.onerror = reject;
        img.src = `data:image/svg+xml;utf8,${encodeURIComponent(svgText)}`;
      };
      img.src = blobUrl;
    });
  } finally {
    URL.revokeObjectURL(blobUrl);
  }

  // Render SVG at 2x crisp resolution if width is small to ensure razor-sharp OCR text
  const renderScale = width < 2400 ? 2.0 : 1.0;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * renderScale);
  canvas.height = Math.round(height * renderScale);
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  }
  return { canvas, width: canvas.width, height: canvas.height, img };
}

function extractNodesAndLinksFromSvg(
  svgText: string,
  devices: Device[],
  hints: string[]
): {
  nodes: RecognizedNode[];
  notes: RecognizedNote[];
  links: RecognizedLink[];
} | null {
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(svgText, 'image/svg+xml');
    const textEls = Array.from(doc.querySelectorAll('text'));
    if (textEls.length === 0) return null;

    const rawItems: { text: string; x: number; y: number; fs: number; color: string }[] = [];
    for (const t of textEls) {
      const content = (t.textContent || '').trim();
      if (!content) continue;
      let x = parseFloat(t.getAttribute('x') || '0');
      let y = parseFloat(t.getAttribute('y') || '0');
      const transform = t.getAttribute('transform');
      if (transform) {
        const tm = transform.match(/translate\(\s*([\d.-]+)[\s,]+([\d.-]+)\s*\)/i);
        if (tm) {
          x += parseFloat(tm[1]) || 0;
          y += parseFloat(tm[2]) || 0;
        }
      }
      const fs = parseFloat(t.getAttribute('font-size') || '12') || 12;
      const fill = t.getAttribute('fill') || '#000000';
      rawItems.push({ text: content, x, y, fs, color: fill });
    }

    const recognizedNodes: RecognizedNode[] = [];
    const recognizedNotes: RecognizedNote[] = [];

    // Also look for status rects/polygons in SVG to detect green vs red
    const shapes = Array.from(doc.querySelectorAll('rect, polygon, path, circle'));
    const shapeColors: { x: number; y: number; color: string }[] = [];
    for (const s of shapes) {
      const fill = (s.getAttribute('fill') || '').toLowerCase();
      let isGreen = fill.includes('green') || fill === '#00ff00' || fill === '#00cc00' || fill === '#10b981' || fill === '#22c55e';
      let isRed = fill.includes('red') || fill === '#ff0000' || fill === '#cc0000' || fill === '#ef4444' || fill === '#dc2626';
      if (!isGreen && !isRed) {
        const rgb = fill.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/);
        if (rgb) {
          const r = parseInt(rgb[1]), g = parseInt(rgb[2]), b = parseInt(rgb[3]);
          if (g > 150 && r < 100 && b < 100) isGreen = true;
          if (r > 150 && g < 100 && b < 100) isRed = true;
        }
      }
      if (isGreen || isRed) {
        let sx = parseFloat(s.getAttribute('x') || '0');
        let sy = parseFloat(s.getAttribute('y') || '0');
        const bbox = (s as any).getBBox ? (s as any).getBBox() : null;
        if (bbox) {
          sx = bbox.x + bbox.width / 2;
          sy = bbox.y + bbox.height / 2;
        }
        shapeColors.push({ x: sx, y: sy, color: isGreen ? '#10b981' : '#ef4444' });
      }
    }

    for (let i = 0; i < rawItems.length; i++) {
      const item = rawItems[i];
      const sanitized = sanitizeBadgeText(item.text);
      const rawFirstLine = item.text.split(/[\r\n]+/)[0].trim();

      let detectedColor = '#10b981';
      let minDist = 9999;
      for (const sc of shapeColors) {
        const dist = Math.hypot(sc.x - item.x, sc.y - item.y);
        if (dist < minDist) {
          minDist = dist;
          detectedColor = sc.color;
        }
      }

      const hasNearbyBadge = minDist < 90;
      const hasIp = /\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/.test(item.text);
      // Check if it looks like a switch hostname, has IP, or is situated directly over a Dude status shape
      const isSwitch = (sanitized.length >= 3 && (
        startsWithPrefixHint(sanitized, hints) ||
        rankDevicesByText(sanitized, devices).some(r => r.score >= 0.50) ||
        /^[a-z0-9]+[\-_][a-z0-9\-_.]+$/i.test(sanitized) ||
        hasIp
      )) || (hasNearbyBadge && rawFirstLine.length >= 2);

      if (isSwitch) {
        const nodeLabel = sanitized.length >= 2 ? sanitized : rawFirstLine;
        recognizedNodes.push({
          tempId: `node_svg_${i}`,
          label: nodeLabel,
          rawOcrText: item.text,
          ocrConfidence: 100, // Exact vector text!
          detectedColor,
          x: Math.round(item.x),
          y: Math.round(item.y),
          shape: 'oval',
          type: 'switch',
          bbox: {
            x: Math.round(item.x - 50),
            y: Math.round(item.y - 15),
            w: 100,
            h: 30
          }
        });
      } else if (item.text.length >= 2) {
        recognizedNotes.push({
          tempId: `note_svg_${i}`,
          text: item.text,
          x: Math.round(item.x),
          y: Math.round(item.y),
          width: Math.max(60, item.text.length * 8),
          height: Math.round(item.fs * 1.5),
          bgColor: '#ffffff',
          textColor: item.color || '#333333',
          fontSize: Math.round(item.fs),
          bbox: {
            x: Math.round(item.x),
            y: Math.round(item.y),
            w: Math.max(60, item.text.length * 8),
            h: Math.round(item.fs * 1.5)
          }
        });
      }
    }

    // Parse SVG lines for links
    const recognizedLinks: RecognizedLink[] = [];
    const lines = Array.from(doc.querySelectorAll('line, polyline, path'));
    for (const lineEl of lines) {
      let x1 = 0, y1 = 0, x2 = 0, y2 = 0;
      if (lineEl.tagName.toLowerCase() === 'line') {
        x1 = parseFloat(lineEl.getAttribute('x1') || '0');
        y1 = parseFloat(lineEl.getAttribute('y1') || '0');
        x2 = parseFloat(lineEl.getAttribute('x2') || '0');
        y2 = parseFloat(lineEl.getAttribute('y2') || '0');
      } else if (lineEl.tagName.toLowerCase() === 'polyline') {
        const pts = (lineEl.getAttribute('points') || '').trim().split(/[\s,]+/);
        if (pts.length >= 4) {
          x1 = parseFloat(pts[0]);
          y1 = parseFloat(pts[1]);
          x2 = parseFloat(pts[pts.length - 2]);
          y2 = parseFloat(pts[pts.length - 1]);
        }
      } else if (lineEl.tagName.toLowerCase() === 'path') {
        const d = lineEl.getAttribute('d') || '';
        const m = d.match(/M\s*([\d.-]+)[\s,]+([\d.-]+).*?L\s*([\d.-]+)[\s,]+([\d.-]+)/i);
        if (m) {
          x1 = parseFloat(m[1]);
          y1 = parseFloat(m[2]);
          x2 = parseFloat(m[3]);
          y2 = parseFloat(m[4]);
        }
      }
      if (Math.hypot(x2 - x1, y2 - y1) < 20) continue;

      let bestFromIdx = -1, bestFromDist = 150;
      let bestToIdx = -1, bestToDist = 150;
      for (let n = 0; n < recognizedNodes.length; n++) {
        const node = recognizedNodes[n];
        const d1 = Math.hypot(node.x - x1, node.y - y1);
        const d2 = Math.hypot(node.x - x2, node.y - y2);
        if (d1 < bestFromDist) {
          bestFromDist = d1;
          bestFromIdx = n;
        }
        if (d2 < bestToDist) {
          bestToDist = d2;
          bestToIdx = n;
        }
      }

      if (bestFromIdx >= 0 && bestToIdx >= 0 && bestFromIdx !== bestToIdx) {
        const exists = recognizedLinks.some(
          l => (l.fromNodeIdx === bestFromIdx && l.toNodeIdx === bestToIdx) ||
               (l.fromNodeIdx === bestToIdx && l.toNodeIdx === bestFromIdx)
        );
        if (!exists) {
          const isDashed = (lineEl.getAttribute('stroke-dasharray') || '').length > 0;
          recognizedLinks.push({
            fromTempId: recognizedNodes[bestFromIdx].tempId,
            toTempId: recognizedNodes[bestToIdx].tempId,
            fromNodeIdx: bestFromIdx,
            toNodeIdx: bestToIdx,
            speed: '1G',
            lacpCount: 1,
            medium: isDashed ? 'optics' : 'twisted_pair',
            customStyle: isDashed ? 'dashed' : 'solid'
          });
        }
      }
    }

    if (recognizedNodes.length > 0) {
      return { nodes: recognizedNodes, notes: recognizedNotes, links: recognizedLinks };
    }
    return null;
  } catch (err) {
    console.warn('SVG extraction error:', err);
    return null;
  }
}

export function extractSvgLinks(
  svgText: string,
  nodes: RecognizedNode[],
  origSvgWidth: number,
  origSvgHeight: number,
  canvasWidth?: number,
  canvasHeight?: number
): RecognizedLink[] {
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(svgText, 'image/svg+xml');
    const svgEl = doc.querySelector('svg');

    let svgW = origSvgWidth || 1920;
    let svgH = origSvgHeight || 1080;
    const viewBox = svgEl?.getAttribute('viewBox');
    if (viewBox) {
      const parts = viewBox.split(/[\s,]+/).map(parseFloat);
      if (parts.length >= 4) {
        svgW = parts[2] || svgW;
        svgH = parts[3] || svgH;
      }
    }

    const cW = canvasWidth || svgW;
    const cH = canvasHeight || svgH;
    const scaleX = cW / (svgW || 1);
    const scaleY = cH / (svgH || 1);

    const recognizedLinks: RecognizedLink[] = [];
    const lines = Array.from(doc.querySelectorAll('line, polyline, path'));

    for (const lineEl of lines) {
      let x1 = 0, y1 = 0, x2 = 0, y2 = 0;
      const tag = lineEl.tagName.toLowerCase();

      if (tag === 'line') {
        x1 = parseFloat(lineEl.getAttribute('x1') || '0');
        y1 = parseFloat(lineEl.getAttribute('y1') || '0');
        x2 = parseFloat(lineEl.getAttribute('x2') || '0');
        y2 = parseFloat(lineEl.getAttribute('y2') || '0');
      } else if (tag === 'polyline') {
        const pts = (lineEl.getAttribute('points') || '').trim().split(/[\s,]+/);
        if (pts.length >= 4) {
          x1 = parseFloat(pts[0]);
          y1 = parseFloat(pts[1]);
          x2 = parseFloat(pts[pts.length - 2]);
          y2 = parseFloat(pts[pts.length - 1]);
        }
      } else if (tag === 'path') {
        const d = lineEl.getAttribute('d') || '';
        const m = d.match(/M\s*([\d.-]+)[\s,]+([\d.-]+).*?L\s*([\d.-]+)[\s,]+([\d.-]+)/i);
        if (m) {
          x1 = parseFloat(m[1]);
          y1 = parseFloat(m[2]);
          x2 = parseFloat(m[3]);
          y2 = parseFloat(m[4]);
        }
      }

      const tx1 = x1 * scaleX;
      const ty1 = y1 * scaleY;
      const tx2 = x2 * scaleX;
      const ty2 = y2 * scaleY;

      if (Math.hypot(tx2 - tx1, ty2 - ty1) < 20) continue;

      let bestFromIdx = -1, bestFromDist = 250;
      let bestToIdx = -1, bestToDist = 250;

      for (let n = 0; n < nodes.length; n++) {
        const node = nodes[n];
        const d1 = Math.hypot(node.x - tx1, node.y - ty1);
        const d2 = Math.hypot(node.x - tx2, node.y - ty2);
        if (d1 < bestFromDist) {
          bestFromDist = d1;
          bestFromIdx = n;
        }
        if (d2 < bestToDist) {
          bestToDist = d2;
          bestToIdx = n;
        }
      }

      if (bestFromIdx >= 0 && bestToIdx >= 0 && bestFromIdx !== bestToIdx) {
        const exists = recognizedLinks.some(
          l => (l.fromNodeIdx === bestFromIdx && l.toNodeIdx === bestToIdx) ||
               (l.fromNodeIdx === bestToIdx && l.toNodeIdx === bestFromIdx)
        );
        if (!exists) {
          const style = lineEl.getAttribute('style') || '';
          const dash = lineEl.getAttribute('stroke-dasharray') || '';
          const isDashed = dash.length > 0 || style.includes('stroke-dasharray');
          recognizedLinks.push({
            fromTempId: nodes[bestFromIdx].tempId,
            toTempId: nodes[bestToIdx].tempId,
            fromNodeIdx: bestFromIdx,
            toNodeIdx: bestToIdx,
            speed: '1G',
            lacpCount: 1,
            medium: isDashed ? 'optics' : 'twisted_pair',
            customStyle: isDashed ? 'dashed' : 'solid'
          });
        }
      }
    }

    return recognizedLinks;
  } catch (err) {
    console.warn('Error in extractSvgLinks:', err);
    return [];
  }
}

// PDF.js loader for The Dude PDF exports
async function loadPdfJs(): Promise<any> {
  if ((window as any).pdfjsLib) return (window as any).pdfjsLib;
  await new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => reject(new Error('PDF.js CDN unavailable'));
    document.head.appendChild(script);
  });
  const pdfjs = (window as any).pdfjsLib;
  if (pdfjs) {
    pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  }
  return pdfjs;
}

async function renderPdfToCanvas(
  pdfBlob: Blob,
  scale: number = 2.0
): Promise<{ canvas: HTMLCanvasElement; textItems: { text: string; x: number; y: number }[] }> {
  const pdfjs = await loadPdfJs();
  const arrayBuffer = await pdfBlob.arrayBuffer();
  const loadingTask = pdfjs.getDocument({ data: arrayBuffer, isEvalSupported: false });
  const pdf = await loadingTask.promise;
  const page = await pdf.getPage(1);
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Cannot get canvas 2d context for PDF rendering');
  await page.render({ canvasContext: ctx, viewport }).promise;

  const textItems: { text: string; x: number; y: number }[] = [];
  try {
    const textContent = await page.getTextContent();
    for (const item of textContent.items as any[]) {
      if (item.str && item.str.trim()) {
        const tx = item.transform ? item.transform[4] * scale : 0;
        const ty = item.transform ? (viewport.height - item.transform[5] * scale) : 0;
        textItems.push({ text: item.str.trim(), x: tx, y: ty });
      }
    }
  } catch (err) {
    console.debug('PDF textContent extraction optional error:', err);
  }

  return { canvas, textItems };
}

// Main Recognition Function
export async function recognizeDudeMap(
  imageSource: HTMLImageElement | File | Blob | string,
  devices: Device[],
  categories: { id: string; name: string }[],
  scaleFactor: number = 2.0,
  onProgress?: (msg: string, pct: number) => void,
  lang: Language = 'UA',
  settings?: GlobalSettings | null
): Promise<RecognitionResult> {
  // Progress must only move forward (0% -> 100%), regardless of how many OCR passes report
  const rawProgress = onProgress;
  let lastPct = 0;
  onProgress = (msg: string, pct: number) => {
    lastPct = Math.max(lastPct, Math.min(100, Math.round(pct)));
    rawProgress?.(msg, lastPct);
  };
  activePrefixHints = extractPrefixHints(settings, devices);

  onProgress?.(
    lang === 'UA' ? 'Підготовка та аналіз формату файлу...' :
    lang === 'RU' ? 'Подготовка и анализ формата файла...' :
    'Preparing and analyzing file format...',
    5
  );

  let canvas: HTMLCanvasElement;
  let width: number;
  let height: number;
  let previewUrl: string | undefined;

  // 1. Detect file type: SVG, PDF, BMP/PNG/JPG
  let isSvg = false;
  let svgText = '';
  let isPdf = false;
  let pdfBlob: Blob | null = null;

  if (imageSource instanceof File) {
    const name = imageSource.name.toLowerCase();
    if (name.endsWith('.svg') || imageSource.type === 'image/svg+xml') {
      isSvg = true;
      svgText = await imageSource.text();
    } else if (name.endsWith('.pdf') || imageSource.type === 'application/pdf') {
      isPdf = true;
      pdfBlob = imageSource;
    }
  } else if (imageSource instanceof Blob) {
    if (imageSource.type === 'image/svg+xml') {
      isSvg = true;
      svgText = await imageSource.text();
    } else if (imageSource.type === 'application/pdf') {
      isPdf = true;
      pdfBlob = imageSource;
    }
  } else if (typeof imageSource === 'string') {
    if (imageSource.includes('<svg') || imageSource.includes('image/svg+xml')) {
      isSvg = true;
      if (imageSource.includes('<svg')) {
        svgText = imageSource;
      } else {
        try {
          const r = await fetch(imageSource);
          svgText = await r.text();
        } catch {}
      }
    } else if (imageSource.startsWith('data:application/pdf') || imageSource.endsWith('.pdf')) {
      isPdf = true;
      try {
        const r = await fetch(imageSource);
        pdfBlob = await r.blob();
      } catch {}
    }
  }

  // Case A: The Dude SVG Export (Direct Vector Parsing - 100% accuracy, instant, zero OCR artifacts)
  if (isSvg && svgText) {
    onProgress?.(
      lang === 'UA' ? 'Обробка векторного SVG файлу The Dude...' :
      lang === 'RU' ? 'Обработка векторного SVG файла The Dude...' :
      'Processing The Dude vector SVG map...',
      15
    );
    const svgRes = await loadSvgToCanvas(svgText);
    canvas = svgRes.canvas;
    width = svgRes.width;
    height = svgRes.height;
    previewUrl = canvas.toDataURL('image/png');

    const svgExtracted = extractNodesAndLinksFromSvg(svgText, devices, activePrefixHints);
    if (svgExtracted && svgExtracted.nodes.length > 0) {
      onProgress?.(
        lang === 'UA' ? 'Зіставлення векторних хостів з базою пристроїв...' :
        lang === 'RU' ? 'Сопоставление векторных хостов с базой устройств...' :
        'Matching vector hosts with equipment database...',
        85
      );

      // Match extracted vector nodes with equipment database
      for (const node of svgExtracted.nodes) {
        const textToMatch = node.rawOcrText || node.label;
        const ranks = rankDevicesByText(textToMatch, devices);
        node.suggestedDevices = ranks.slice(0, 8).map(r => r.dev);
        const dev = findBestDeviceMatch(textToMatch, devices);
        if (dev) {
          node.deviceId = dev.id;
          node.matchedDevice = dev;
          node.label = dev.name;
        }
      }

      onProgress?.(
        lang === 'UA' ? 'Векторну карту успішно імпортовано!' :
        lang === 'RU' ? 'Векторная карта успешно импортирована!' :
        'Vector map successfully imported!',
        100
      );

      return {
        suggestedName: 'The Dude Map (SVG)',
        nodes: svgExtracted.nodes,
        notes: svgExtracted.notes,
        links: svgExtracted.links,
        imageWidth: width,
        imageHeight: height,
        previewUrl
      };
    }
  } else if (isPdf && pdfBlob) {
    // Case B: The Dude PDF Export (Rendered at 2x crisp scale via PDF.js)
    onProgress?.(
      lang === 'UA' ? 'Рендеринг PDF карти (2x Scale)...' :
      lang === 'RU' ? 'Рендеринг PDF карты (2x Scale)...' :
      'Rendering PDF map (2x Scale)...',
      15
    );
    const pdfRes = await renderPdfToCanvas(pdfBlob, 2.0);
    canvas = pdfRes.canvas;
    width = canvas.width;
    height = canvas.height;
    previewUrl = canvas.toDataURL('image/png');
  } else {
    // Case C: Raster image (BMP, PNG, JPG natively handled by browser Image)
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      if (typeof imageSource === 'string') {
        const i = new Image();
        i.crossOrigin = 'anonymous';
        i.onload = () => resolve(i);
        i.onerror = reject;
        i.src = imageSource;
      } else if (imageSource instanceof HTMLImageElement) {
        if (imageSource.complete && imageSource.naturalWidth > 0) resolve(imageSource);
        else {
          imageSource.onload = () => resolve(imageSource);
          imageSource.onerror = reject;
        }
      } else {
        const reader = new FileReader();
        reader.onload = (e) => {
          const i = new Image();
          i.onload = () => resolve(i);
          i.onerror = reject;
          i.src = e.target?.result as string;
        };
        reader.onerror = reject;
        reader.readAsDataURL(imageSource);
      }
    });

    width = img.naturalWidth || img.width;
    height = img.naturalHeight || img.height;

    canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Failed to get 2d context');
    ctx.drawImage(img, 0, 0);
  }

  if (canvas) {
    previewUrl = canvas.toDataURL('image/png');
  }

  // --- Step 4: High-precision backend The Dude OCR Service integration ---
  onProgress?.(
    lang === 'UA' ? 'Відправка карти до сервісу розпізнавання The Dude OCR...' :
    lang === 'RU' ? 'Отправка карты в сервис распознавания The Dude OCR...' :
    'Sending map to The Dude OCR service...',
    30
  );

  const token = (typeof localStorage !== 'undefined' ? (localStorage.getItem('nettopo_token') || localStorage.getItem('token')) : null) || '';
  const headers: Record<string, string> = {};
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  // Always prepare high-resolution PNG blob from canvas (already rendered at 2x scale by browser)
  // This guarantees 100% compatibility across Windows, Linux, and Docker
  // without needing headless Chrome or external SVG rasterizers on the server.
  let uploadBlob: Blob | null = null;
  if (canvas) {
    uploadBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  } else if (imageSource instanceof Blob) {
    uploadBlob = imageSource;
  }

  let apiResponse: Response;
  if (uploadBlob) {
    const formData = new FormData();
    formData.append('image', uploadBlob, 'dude_map.png');
    apiResponse = await fetch('/api/dude/recognize', {
      method: 'POST',
      headers,
      body: formData,
    });
  } else if (previewUrl) {
    headers['Content-Type'] = 'application/json';
    apiResponse = await fetch('/api/dude/recognize', {
      method: 'POST',
      headers,
      body: JSON.stringify({ base64Data: previewUrl }),
    });
  } else {
    throw new Error('Failed to prepare map image for OCR recognition');
  }

  if (!apiResponse.ok) {
    const errData = await apiResponse.json().catch(() => null);
    const mainMsg = errData?.error || `The Dude OCR service error (HTTP ${apiResponse.status})`;
    const reasonMsg = errData?.reason ? `: ${errData.reason}` : '';
    const customErr: any = new Error(`${mainMsg}${reasonMsg}`);
    customErr.error = errData?.error || mainMsg;
    customErr.reason = errData?.reason;
    customErr.recommendation = errData?.recommendation;
    customErr.missingType = errData?.missingType;
    customErr.details = errData?.details;
    customErr.status = apiResponse.status;
    throw customErr;
  }

  onProgress?.(
    lang === 'UA' ? 'Зіставлення розпізнаних хостів з базою комутаторів...' :
    lang === 'RU' ? 'Сопоставление распознанных хостов с базой коммутаторов...' :
    'Matching recognized hosts with switch database...',
    85
  );

  const ocrData: DudeOcrResponse = await apiResponse.json();

  let rawBaseName = 'The Dude Map';
  if (imageSource instanceof File && imageSource.name) {
    rawBaseName = imageSource.name
      .replace(/\.[^/.]+$/, '')
      .replace(/[\-_]?(?:network|dude|map)$/i, '')
      .trim();
  }

  // Extract SVG links if vector SVG source was provided
  let svgLinks: RecognizedLink[] = [];
  if (isSvg && svgText && ocrData?.hosts) {
    try {
      const interimNodes = mapDudeOcrResponseToRecognitionResult(ocrData, rawBaseName, devices).nodes;
      svgLinks = extractSvgLinks(svgText, interimNodes, width, height, canvas?.width, canvas?.height);
    } catch (e) {
      console.warn('Error extracting SVG links for OCR hosts:', e);
    }
  }

  const result = mapDudeOcrResponseToRecognitionResult(ocrData, rawBaseName, devices, [], svgLinks);
  result.previewUrl = previewUrl || (canvas ? canvas.toDataURL('image/png') : undefined);
  result.suggestedCategoryId = categories[0]?.id || 'uncategorized';

  onProgress?.(
    lang === 'UA' ? 'Карту успішно імпортовано через бекенд-сервіс!' :
    lang === 'RU' ? 'Карта успешно импортирована через бэкенд-сервис!' :
    'Map successfully recognized by backend service!',
    100
  );

  return result;
}
