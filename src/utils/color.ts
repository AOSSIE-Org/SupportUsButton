/**
 * CSS Color Module Level 4 parsing, Porter-Duff alpha compositing, and WCAG 2.x
 * relative luminance helpers shared by auto-theme detection.
 */

export interface RgbaColor {
  /** Red channel in [0, 255]. */
  r: number;
  /** Green channel in [0, 255]. */
  g: number;
  /** Blue channel in [0, 255]. */
  b: number;
  /** Alpha channel in [0, 1]. */
  a: number;
}

/** Relative luminance below which a host background is treated as dark. */
export const DARK_LUMINANCE_THRESHOLD = 0.179;

const NUMBER_OR_PERCENT_RE =
  /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(%)?$/i;
const HUE_RE =
  /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(deg|rad|grad|turn)?$/i;
const FUNC_COLOR_RE = /^([a-z]+)\(([^()]+)\)$/;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function parseNumberOrPercent(
  token: string,
  percentScale: number,
): number | null {
  if (token === "none") return 0;
  const match = NUMBER_OR_PERCENT_RE.exec(token);
  if (!match) return null;
  const num = Number(match[1]);
  if (!Number.isFinite(num)) return null;
  return match[2] ? (num / 100) * percentScale : num;
}

function parseHueDegrees(token: string): number | null {
  if (token === "none") return 0;
  const match = HUE_RE.exec(token);
  if (!match) return null;
  const num = Number(match[1]);
  if (!Number.isFinite(num)) return null;
  const unit = match[2];
  let deg = num;
  if (unit === "rad") deg = (num * 180) / Math.PI;
  else if (unit === "grad") deg = num * 0.9;
  else if (unit === "turn") deg = num * 360;
  return ((deg % 360) + 360) % 360;
}

function parseAlpha(token?: string): number | null {
  if (token === undefined) return 1;
  const val = parseNumberOrPercent(token, 1);
  return val === null ? null : clamp(val, 0, 1);
}

function splitFuncArgs(
  body: string,
  allowComma: boolean,
): { channels: string[]; alpha?: string } | null {
  if (body.includes(",")) {
    if (!allowComma || body.includes("/")) return null;
    const parts = body.split(",").map((part) => part.trim());
    if (
      (parts.length !== 3 && parts.length !== 4) ||
      parts.some((part) => part === "")
    ) {
      return null;
    }
    return { channels: parts.slice(0, 3), alpha: parts[3] };
  }

  const slashParts = body.split("/");
  if (slashParts.length > 2) return null;
  const channels = slashParts[0].trim().split(/\s+/).filter(Boolean);
  if (slashParts.length === 2) {
    const alpha = slashParts[1].trim();
    if (!alpha || /\s/.test(alpha)) return null;
    return { channels, alpha };
  }
  return { channels };
}

function parseHex(raw: string): RgbaColor | null {
  if (!/^[0-9a-f]+$/.test(raw)) return null;
  if (raw.length === 3 || raw.length === 4) {
    return {
      r: parseInt(raw[0] + raw[0], 16),
      g: parseInt(raw[1] + raw[1], 16),
      b: parseInt(raw[2] + raw[2], 16),
      a: raw.length === 4 ? parseInt(raw[3] + raw[3], 16) / 255 : 1,
    };
  }
  if (raw.length === 6 || raw.length === 8) {
    return {
      r: parseInt(raw.slice(0, 2), 16),
      g: parseInt(raw.slice(2, 4), 16),
      b: parseInt(raw.slice(4, 6), 16),
      a: raw.length === 8 ? parseInt(raw.slice(6, 8), 16) / 255 : 1,
    };
  }
  return null;
}

/** Converts a gamma-encoded sRGB channel in [0, 255] to linear-light [0, 1]. */
export function srgbChannelToLinear(c: number): number {
  const norm = clamp(c, 0, 255) / 255;
  return norm <= 0.04045
    ? norm / 12.92
    : Math.pow((norm + 0.055) / 1.055, 2.4);
}

/** Converts a linear-light sRGB channel in [0, 1] to gamma-encoded [0, 255]. */
function linearToSrgbChannel(c: number): number {
  const clamped = clamp(c, 0, 1);
  const encoded =
    clamped <= 0.0031308
      ? 12.92 * clamped
      : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
  return encoded * 255;
}

/** Converts Oklab (L in [0, 1], a, b) to clamped sRGB channels in [0, 255]. */
function oklabToRgba(L: number, a: number, b: number, alpha: number): RgbaColor {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  const linR = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const linG = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const linB = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;

  return {
    r: linearToSrgbChannel(linR),
    g: linearToSrgbChannel(linG),
    b: linearToSrgbChannel(linB),
    a: alpha,
  };
}

/** Converts CSS Color 4 HSL (h in [0, 360), s & l in [0, 1]) to sRGB [0, 255]. */
function hslToRgba(h: number, s: number, l: number, alpha: number): RgbaColor {
  const chroma = s * Math.min(l, 1 - l);
  const channel = (n: number) => {
    const k = (n + h / 30) % 12;
    return (l - chroma * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255;
  };
  return { r: channel(0), g: channel(8), b: channel(4), a: alpha };
}

function parseColorFunction(channels: string[], alpha: number): RgbaColor | null {
  if (channels.length !== 4) return null;
  const [space, c1Token, c2Token, c3Token] = channels;
  const c1 = parseNumberOrPercent(c1Token, 1);
  const c2 = parseNumberOrPercent(c2Token, 1);
  const c3 = parseNumberOrPercent(c3Token, 1);
  if (c1 === null || c2 === null || c3 === null) return null;

  if (space === "srgb") {
    return {
      r: clamp(c1, 0, 1) * 255,
      g: clamp(c2, 0, 1) * 255,
      b: clamp(c3, 0, 1) * 255,
      a: alpha,
    };
  }
  if (space === "srgb-linear") {
    return {
      r: linearToSrgbChannel(c1),
      g: linearToSrgbChannel(c2),
      b: linearToSrgbChannel(c3),
      a: alpha,
    };
  }
  if (space === "display-p3") {
    // Display P3 uses the sRGB transfer function before matrix conversion to linear sRGB.
    const pr = srgbChannelToLinear(c1 * 255);
    const pg = srgbChannelToLinear(c2 * 255);
    const pb = srgbChannelToLinear(c3 * 255);
    const linR = 1.2249401763 * pr - 0.2249401763 * pg;
    const linG = -0.0420569547 * pr + 1.0420569547 * pg;
    const linB = -0.0196375546 * pr - 0.0786360456 * pg + 1.0982736002 * pb;
    return {
      r: linearToSrgbChannel(linR),
      g: linearToSrgbChannel(linG),
      b: linearToSrgbChannel(linB),
      a: alpha,
    };
  }
  return null;
}

/**
 * Parses a CSS Color string into sRGB RGBA channels, or returns `null` if
 * unrecognized or malformed.
 *
 * Supports `transparent`, 3/4/6/8-digit hex, `rgb()`/`rgba()`, `hsl()`/`hsla()`,
 * `oklab()`, `oklch()`, and `color(srgb | srgb-linear | display-p3 ...)`.
 */
export function parseCssColor(colorStr?: string): RgbaColor | null {
  if (!colorStr) return null;
  const normalized = colorStr.trim().toLowerCase();
  if (!normalized) return null;
  if (normalized === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
  if (normalized.startsWith("#")) return parseHex(normalized.slice(1));

  const fnMatch = FUNC_COLOR_RE.exec(normalized);
  if (!fnMatch) return null;

  const fn = fnMatch[1];
  const body = fnMatch[2].trim();
  const allowComma =
    fn === "rgb" || fn === "rgba" || fn === "hsl" || fn === "hsla";
  const args = splitFuncArgs(body, allowComma);
  if (!args) return null;

  const alpha = parseAlpha(args.alpha);
  if (alpha === null) return null;

  if (fn === "rgb" || fn === "rgba") {
    if (args.channels.length !== 3) return null;
    const r = parseNumberOrPercent(args.channels[0], 255);
    const g = parseNumberOrPercent(args.channels[1], 255);
    const b = parseNumberOrPercent(args.channels[2], 255);
    if (r === null || g === null || b === null) return null;
    return {
      r: clamp(r, 0, 255),
      g: clamp(g, 0, 255),
      b: clamp(b, 0, 255),
      a: alpha,
    };
  }

  if (fn === "hsl" || fn === "hsla") {
    if (args.channels.length !== 3) return null;
    const h = parseHueDegrees(args.channels[0]);
    const s = parseNumberOrPercent(args.channels[1], 100);
    const l = parseNumberOrPercent(args.channels[2], 100);
    if (h === null || s === null || l === null) return null;
    return hslToRgba(h, clamp(s, 0, 100) / 100, clamp(l, 0, 100) / 100, alpha);
  }

  if (fn === "oklab") {
    if (args.channels.length !== 3) return null;
    const L = parseNumberOrPercent(args.channels[0], 1);
    const a = parseNumberOrPercent(args.channels[1], 0.4);
    const b = parseNumberOrPercent(args.channels[2], 0.4);
    if (L === null || a === null || b === null) return null;
    return oklabToRgba(clamp(L, 0, 1), a, b, alpha);
  }

  if (fn === "oklch") {
    if (args.channels.length !== 3) return null;
    const L = parseNumberOrPercent(args.channels[0], 1);
    const C = parseNumberOrPercent(args.channels[1], 0.4);
    const H = parseHueDegrees(args.channels[2]);
    if (L === null || C === null || H === null) return null;
    const chroma = Math.max(0, C);
    const rad = (H * Math.PI) / 180;
    return oklabToRgba(
      clamp(L, 0, 1),
      chroma * Math.cos(rad),
      chroma * Math.sin(rad),
      alpha,
    );
  }

  if (fn === "color") {
    return parseColorFunction(args.channels, alpha);
  }

  return null;
}

/**
 * Returns true if a CSS color value is visibly painted (non-empty and non-zero
 * alpha). Unrecognized non-empty values are treated as opaque so callers keep
 * their fallback behavior.
 */
export function isNonTransparent(colorStr?: string): boolean {
  if (!colorStr || !colorStr.trim()) return false;
  const parsed = parseCssColor(colorStr);
  return parsed === null ? true : parsed.a > 0;
}

/** Porter-Duff `source-over` compositing of `top` over `bottom` in sRGB. */
export function compositeOver(top: RgbaColor, bottom: RgbaColor): RgbaColor {
  const outA = top.a + bottom.a * (1 - top.a);
  if (outA <= 0) return { r: 0, g: 0, b: 0, a: 0 };
  return {
    r: (top.r * top.a + bottom.r * bottom.a * (1 - top.a)) / outA,
    g: (top.g * top.a + bottom.g * bottom.a * (1 - top.a)) / outA,
    b: (top.b * top.a + bottom.b * bottom.a * (1 - top.a)) / outA,
    a: outA,
  };
}

/** Formats an sRGB color as an integer `rgb(r, g, b)` string. */
export function formatRgb(color: RgbaColor): string {
  return `rgb(${Math.round(clamp(color.r, 0, 255))}, ${Math.round(clamp(color.g, 0, 255))}, ${Math.round(clamp(color.b, 0, 255))})`;
}

/** Computes WCAG 2.x relative luminance in [0, 1] for an sRGB color. */
export function relativeLuminance(color: RgbaColor): number {
  return (
    0.2126 * srgbChannelToLinear(color.r) +
    0.7152 * srgbChannelToLinear(color.g) +
    0.0722 * srgbChannelToLinear(color.b)
  );
}

/**
 * Returns true when the given CSS color has WCAG relative luminance below
 * `DARK_LUMINANCE_THRESHOLD`, or cannot be parsed / is fully transparent.
 */
export function isDarkColor(colorStr?: string): boolean {
  const parsed = parseCssColor(colorStr);
  if (!parsed || parsed.a <= 0) return true;
  return relativeLuminance(parsed) < DARK_LUMINANCE_THRESHOLD;
}
