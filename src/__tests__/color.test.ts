import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  compositeOver,
  formatRgb,
  isDarkColor,
  isNonTransparent,
  parseCssColor,
  relativeLuminance,
} from "../utils/color";

describe("parseCssColor", () => {
  it("parses transparent and hex notations (3, 4, 6, and 8 digits)", () => {
    expect(parseCssColor("transparent")).toEqual({ r: 0, g: 0, b: 0, a: 0 });
    expect(parseCssColor(" TRANSPARENT ")).toEqual({ r: 0, g: 0, b: 0, a: 0 });
    expect(parseCssColor("#fff")).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(parseCssColor(" #ffffff ")).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(parseCssColor("#ffff")).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(parseCssColor("#fff0")).toEqual({ r: 255, g: 255, b: 255, a: 0 });
    expect(parseCssColor("#00000000")).toEqual({ r: 0, g: 0, b: 0, a: 0 });
    expect(parseCssColor("#19191980")).toMatchObject({ r: 25, g: 25, b: 25 });
    expect(parseCssColor("#19191980")?.a).toBeCloseTo(128 / 255, 5);
  });

  it("parses legacy comma and CSS Color 4 space/slash rgb() and rgba()", () => {
    expect(parseCssColor("rgb(255, 128, 0)")).toEqual({ r: 255, g: 128, b: 0, a: 1 });
    expect(parseCssColor("rgba(255, 128, 0, 0.5)")).toEqual({ r: 255, g: 128, b: 0, a: 0.5 });
    expect(parseCssColor("rgb(255 128 0 / 50%)")).toEqual({ r: 255, g: 128, b: 0, a: 0.5 });
    expect(parseCssColor("rgb(100% 100% 100%)")).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(parseCssColor("rgb(200.5, 200.5, 200.5)")).toEqual({ r: 200.5, g: 200.5, b: 200.5, a: 1 });
    expect(parseCssColor("rgb(none 255 255 / none)")).toEqual({ r: 0, g: 255, b: 255, a: 0 });
    expect(parseCssColor("rgb(300, -10, 128)")).toEqual({ r: 255, g: 0, b: 128, a: 1 });
  });

  it("parses hsl() and hsla() across angle units", () => {
    expect(parseCssColor("hsl(0, 0%, 100%)")).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    const red = parseCssColor("hsl(0deg 100% 50%)");
    expect(red?.r).toBeCloseTo(255, 3);
    expect(red?.g).toBeCloseTo(0, 3);
    expect(red?.b).toBeCloseTo(0, 3);

    const cyanTurn = parseCssColor("hsl(0.5turn 100% 50% / 50%)");
    expect(cyanTurn?.r).toBeCloseTo(0, 3);
    expect(cyanTurn?.g).toBeCloseTo(255, 3);
    expect(cyanTurn?.b).toBeCloseTo(255, 3);
    expect(cyanTurn?.a).toBeCloseTo(0.5, 5);

    const cyanGrad = parseCssColor("hsl(200grad 100% 50%)");
    expect(cyanGrad?.g).toBeCloseTo(255, 3);
    expect(cyanGrad?.b).toBeCloseTo(255, 3);

    const cyanRad = parseCssColor(`hsl(${Math.PI}rad 100% 50%)`);
    expect(cyanRad?.g).toBeCloseTo(255, 3);
    expect(cyanRad?.b).toBeCloseTo(255, 3);

    const negBlue = parseCssColor("hsl(-120deg 100% 50%)");
    expect(negBlue?.b).toBeCloseTo(255, 3);
    expect(negBlue?.r).toBeCloseTo(0, 3);

    expect(parseCssColor("hsl(none 0% 100%)")).toEqual({ r: 255, g: 255, b: 255, a: 1 });
  });

  it("parses oklab() and oklch() including Tailwind CSS v4 palette values", () => {
    const white = parseCssColor("oklch(1 0 0)");
    expect(white?.r).toBeCloseTo(255, 1);
    expect(white?.g).toBeCloseTo(255, 1);
    expect(white?.b).toBeCloseTo(255, 1);

    const lightLab = parseCssColor("oklab(90% 0 0 / 0.5)");
    expect(lightLab?.r).toBeGreaterThan(220);
    expect(lightLab?.a).toBeCloseTo(0.5, 5);

    // Negative chroma clamps to 0; out-of-gamut channels clamp cleanly without NaN
    const negChroma = parseCssColor("oklch(0.5 -0.2 120)");
    expect(negChroma).not.toBeNull();
    expect(negChroma!.r).toBeCloseTo(negChroma!.g, 3);

    const outOfGamut = parseCssColor("oklch(0.7 0.4 145)");
    expect(outOfGamut).not.toBeNull();
    expect(Number.isFinite(relativeLuminance(outOfGamut!))).toBe(true);
  });

  it("parses color() for srgb, srgb-linear, and display-p3 spaces", () => {
    const srgb = parseCssColor("color(srgb 0.96 0.96 0.96)");
    expect(srgb?.r).toBeCloseTo(244.8, 2);

    const linearMid = parseCssColor("color(srgb-linear 0.5 0.5 0.5)");
    expect(linearMid?.r).toBeGreaterThan(180);

    // Exercise the linear-segment branch (<= 0.0031308)
    const linearDark = parseCssColor("color(srgb-linear 0.001 0.001 0.001)");
    expect(linearDark?.r).toBeCloseTo(0.001 * 12.92 * 255, 3);

    const p3White = parseCssColor("color(display-p3 1 1 1)");
    expect(p3White?.r).toBeCloseTo(255, 1);
    expect(p3White?.g).toBeCloseTo(255, 1);
    expect(p3White?.b).toBeCloseTo(255, 1);

    const p3Red = parseCssColor("color(display-p3 1 0 0)");
    expect(p3Red?.r).toBeCloseTo(255, 5);
    expect(p3Red?.g).toBe(0);
    expect(p3Red?.b).toBe(0);
    expect(p3Red?.a).toBe(1);
  });

  it.each([
    undefined,
    "",
    "   ",
    "white",
    "#",
    "#12345",
    "#ggg",
    "rgb(1, 2)",
    "rgb(1, , 2)",
    "rgb(1, 2, 3,)",
    "rgb(1, 2, 3 / 0.5)",
    "rgb(1 2 3 / 0.5 / 0.5)",
    "rgb(1 2 3 /)",
    "rgb(1 2 3 / 0.5 0.5)",
    "rgb(1 2)",
    "rgb(a b c)",
    "rgb(1 2 3 / bad)",
    "rgb(1e999 0 0)",
    "hsl(1 2)",
    "hsl(bad 50% 50%)",
    "hsl(1e999 50% 50%)",
    "hsl(0 50% bad)",
    "oklab(0.9, 0, 0)",
    "oklab(0.9 0)",
    "oklab(0.9 bad 0)",
    "oklch(0.5, 0.1, 120)",
    "oklch(0.5 0.1)",
    "oklch(0.5 0.1 bad)",
    "color(srgb 1 1)",
    "color(srgb 1 bad 1)",
    "color(xyz 1 1 1)",
    "lab(50% 0 0)",
  ])("returns null for malformed or unsupported color %j", (input) => {
    expect(parseCssColor(input)).toBeNull();
  });
});

describe("isNonTransparent", () => {
  it.each([
    undefined,
    "",
    "   ",
    "transparent",
    "rgba(0,0,0,0)",
    "rgba(255, 255, 255, 0)",
    "rgb(0 0 0 / 0)",
    "rgb(255 255 255 / 0%)",
    "oklch(1 0 0 / 0)",
    "oklab(0 0 0 / 0)",
    "color(srgb 1 1 1 / 0)",
    "hsl(0 0% 100% / 0)",
    "#0000",
    "#ffffff00",
  ])("returns false for zero-alpha or empty value %j", (input) => {
    expect(isNonTransparent(input)).toBe(false);
  });

  it.each([
    "rgba(255, 255, 255, 0.05)",
    "rgb(0, 0, 0)",
    "oklch(0.208 0.042 265.755)",
    "white",
  ])("returns true for painted or unrecognized non-empty value %j", (input) => {
    expect(isNonTransparent(input)).toBe(true);
  });
});

describe("isDarkColor", () => {
  it.each([
    // Tailwind CSS v4 oklch palette
    ["oklch(0.208 0.042 265.755)", true], // slate-900
    ["oklch(0.145 0 0)", true], // neutral-950
    ["oklch(0.985 0.002 247.839)", false], // gray-50
    ["oklch(1 0 0)", false],
    ["oklch(0.9 0 0)", false],
    // oklab
    ["oklab(0.9 0 0)", false],
    ["oklab(0.2 0 0)", true],
    // color() spaces
    ["color(srgb 0.96 0.96 0.96)", false],
    ["color(srgb 0.205 0.205 0.205)", true],
    ["color(display-p3 1 1 1)", false],
    ["color(display-p3 0.1 0.1 0.1)", true],
    // Percentage and fractional rgb()
    ["rgb(100% 100% 100%)", false],
    ["rgb(200.5, 200.5, 200.5)", false],
    // hsl()
    ["hsl(0, 0%, 100%)", false],
    ["hsl(240, 100%, 10%)", true],
    // 4/8-digit and padded hex
    ["#ffffffff", false],
    ["#ffff", false],
    ["#000f", true],
    [" #ffffff ", false],
    // Transparent / unparseable default to dark
    ["rgba(255, 255, 255, 0)", true],
    ["transparent", true],
    ["white", true],
    [undefined, true],
  ] as const)("classifies %j as dark=%s", (input, expected) => {
    expect(isDarkColor(input)).toBe(expected);
  });
});

describe("compositeOver and formatRgb", () => {
  it("returns transparent when both layers have zero alpha", () => {
    expect(
      compositeOver({ r: 255, g: 255, b: 255, a: 0 }, { r: 0, g: 0, b: 0, a: 0 }),
    ).toEqual({ r: 0, g: 0, b: 0, a: 0 });
  });

  it("composites translucent layers via Porter-Duff source-over", () => {
    const tintOverDark = compositeOver(
      { r: 255, g: 255, b: 255, a: 0.05 },
      { r: 15, g: 15, b: 15, a: 1 },
    );
    expect(formatRgb(tintOverDark)).toBe("rgb(27, 27, 27)");

    const tintOverLight = compositeOver(
      { r: 0, g: 0, b: 0, a: 0.05 },
      { r: 255, g: 255, b: 255, a: 1 },
    );
    expect(formatRgb(tintOverLight)).toBe("rgb(242, 242, 242)");
  });
});

describe("color utility properties", () => {
  it("never throws on arbitrary strings and keeps relative luminance in [0, 1]", () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        const parsed = parseCssColor(s);
        if (parsed !== null) {
          const lum = relativeLuminance(parsed);
          expect(Number.isFinite(lum)).toBe(true);
          expect(lum).toBeGreaterThanOrEqual(0);
          expect(lum).toBeLessThanOrEqual(1);
        }
      }),
      { numRuns: 200 },
    );
  });

  it("agrees on dark vs light across hex, rgb(), percentage rgb(), and color(srgb)", () => {
    const channel = fc.integer({ min: 0, max: 255 });
    fc.assert(
      fc.property(channel, channel, channel, (r, g, b) => {
        const hex8 = `#${[r, g, b, 255].map((c) => c.toString(16).padStart(2, "0")).join("")}`;
        const rgb = `rgb(${r}, ${g}, ${b})`;
        const rgbSpace = `rgb(${r} ${g} ${b} / 100%)`;
        const srgb = `color(srgb ${r / 255} ${g / 255} ${b / 255})`;
        const expected = isDarkColor(rgb);
        expect(isDarkColor(hex8)).toBe(expected);
        expect(isDarkColor(rgbSpace)).toBe(expected);
        expect(isDarkColor(srgb)).toBe(expected);
      }),
      { numRuns: 100 },
    );
  });

  it("satisfies Porter-Duff identity laws for alpha=0 and alpha=1", () => {
    const byte = fc.integer({ min: 0, max: 255 });
    const rgbArb = fc.record({ r: byte, g: byte, b: byte });
    fc.assert(
      fc.property(rgbArb, rgbArb, (top, bottom) => {
        expect(compositeOver({ ...top, a: 1 }, { ...bottom, a: 1 })).toEqual({
          ...top,
          a: 1,
        });
        expect(compositeOver({ ...top, a: 0 }, { ...bottom, a: 1 })).toEqual({
          ...bottom,
          a: 1,
        });
      }),
      { numRuns: 100 },
    );
  });
});
