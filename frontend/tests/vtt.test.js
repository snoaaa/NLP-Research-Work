import { describe, expect, it } from "vitest";
import { buildVtt, cueText, formatTime, validateSegments } from "../src/lib/vtt.js";
import { cer, normalizeForCompare } from "../src/lib/text.js";

describe("formatTime", () => {
  it("uses HH:MM:SS.mmm", () => {
    expect(formatTime(0)).toBe("00:00:00.000");
    expect(formatTime(1.5)).toBe("00:00:01.500");
    expect(formatTime(61.234)).toBe("00:01:01.234");
    expect(formatTime(3725.05)).toBe("01:02:05.050");
  });
  it("never goes negative", () => {
    expect(formatTime(-3)).toBe("00:00:00.000");
  });
});

describe("cueText", () => {
  it("escapes characters WebVTT does not allow", () => {
    expect(cueText("a & b <c> --> d")).toBe("a &amp; b &lt;c&gt; --&gt; d");
  });
  it("removes blank lines inside a cue", () => {
    expect(cueText("one\n\n\ntwo")).toBe("one\ntwo");
  });
  it("keeps IPA letters and tone marks untouched", () => {
    const s = "ɔ̀ŋ ə́ ɛ̂";
    expect(cueText(s)).toBe(s);
  });
});

describe("buildVtt", () => {
  const segs = [
    { start: 2, end: 3.5, text: "second" },
    { start: 0, end: 1.25, text: "ɔ̀kɔ́ŋ" },
  ];
  it("starts with the WEBVTT header and numbers cues in time order", () => {
    const v = buildVtt(segs, 10);
    expect(v.startsWith("WEBVTT\n\n")).toBe(true);
    expect(v).toContain("1\n00:00:00.000 --> 00:00:01.250\nɔ̀kɔ́ŋ\n");
    expect(v).toContain("2\n00:00:02.000 --> 00:00:03.500\nsecond\n");
  });
  it("leaves out empty and zero-length cues", () => {
    const v = buildVtt([{ start: 0, end: 1, text: "  " }, { start: 1, end: 1, text: "x" }, { start: 1, end: 2, text: "ok" }], 5);
    expect(v.match(/-->/g)).toHaveLength(1);
    expect(v).toContain("ok");
  });
  it("clamps cue end to the audio length", () => {
    expect(buildVtt([{ start: 0, end: 30, text: "x" }], 1.32)).toContain("00:00:00.000 --> 00:00:01.320");
  });
  it("drops cues that start at or after audio duration", () => {
    expect(buildVtt([{ start: 2, end: 3, text: "x" }], 1.32)).toBe("WEBVTT\n\n");
  });
  it("is just the header when there are no captions", () => {
    expect(buildVtt([], 5)).toBe("WEBVTT\n\n");
  });
  it("every cue line matches the WebVTT timing syntax", () => {
    const v = buildVtt(segs, 10);
    const timing = v.split("\n").filter((l) => l.includes("-->"));
    timing.forEach((l) => expect(l).toMatch(/^\d{2}:\d{2}:\d{2}\.\d{3} --> \d{2}:\d{2}:\d{2}\.\d{3}$/));
  });
});

describe("validateSegments", () => {
  it("flags an end that is not after the start as blocking", () => {
    const issues = validateSegments([{ start: 2, end: 1, text: "x" }], 10);
    expect(issues.some((i) => i.blocking)).toBe(true);
  });
  it("warns about empty text without blocking", () => {
    const issues = validateSegments([{ start: 0, end: 1, text: "" }], 10);
    expect(issues).toHaveLength(1);
    expect(issues[0].blocking).toBe(false);
  });
  it("is clean for good captions", () => {
    expect(validateSegments([{ start: 0, end: 1, text: "a" }], 10)).toEqual([]);
  });
  it("flags start >= duration and non-finite times as blocking", () => {
    expect(validateSegments([{ start: 12, end: 15, text: "a" }], 10).some((i) => i.blocking)).toBe(true);
    expect(validateSegments([{ start: NaN, end: 1, text: "a" }], 10).some((i) => i.blocking)).toBe(true);
  });
});

describe("text comparison", () => {
  it("ignores case, punctuation and composition form", () => {
    expect(normalizeForCompare("  Ɔ́kɔ̀ŋ! ")).toBe(normalizeForCompare("ɔ́kɔ̀ŋ"));
    expect(normalizeForCompare("é")).toBe(normalizeForCompare("é"));
  });
  it("computes character error rate", () => {
    expect(cer("njok", "njok")).toBe(0);
    expect(cer("koy", "coi")).toBeCloseTo(2 / 3);
    expect(cer("", "x")).toBeNull();
  });
});
