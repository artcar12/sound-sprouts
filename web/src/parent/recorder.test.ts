import { afterEach, describe, expect, it, vi } from "vitest";

import { isIosSafari, pickRecorderMime } from "./recorder";

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";
const IPAD_DESKTOP_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15";
const CHROME =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36";

/** A MediaRecorder stand-in that supports the given types. */
function mockMediaRecorder(supported: string[]) {
  const isTypeSupported = vi.fn((m: string) => supported.includes(m));
  vi.stubGlobal("MediaRecorder", Object.assign(function MediaRecorder() {}, { isTypeSupported }));
  return isTypeSupported;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("recorder MIME selection", () => {
  it("records mp4/aac on iOS Safari even when webm is also supported", () => {
    mockMediaRecorder(["audio/webm", "audio/webm;codecs=opus", "audio/mp4"]);
    expect(pickRecorderMime({ userAgent: IPHONE, maxTouchPoints: 5 })).toBe("audio/mp4");
  });

  it("treats an iPad reporting a Mac user agent as iOS", () => {
    expect(isIosSafari(IPAD_DESKTOP_UA, 5)).toBe(true);
    expect(isIosSafari(IPAD_DESKTOP_UA, 0)).toBe(false);
    mockMediaRecorder(["audio/webm", "audio/mp4;codecs=mp4a.40.2", "audio/mp4"]);
    expect(pickRecorderMime({ userAgent: IPAD_DESKTOP_UA, maxTouchPoints: 5 })).toBe(
      "audio/mp4;codecs=mp4a.40.2",
    );
  });

  it("records webm elsewhere", () => {
    const isTypeSupported = mockMediaRecorder(["audio/webm;codecs=opus", "audio/webm", "audio/mp4"]);
    expect(pickRecorderMime({ userAgent: CHROME, maxTouchPoints: 0 })).toBe("audio/webm;codecs=opus");
    expect(isTypeSupported).toHaveBeenCalledWith("audio/webm;codecs=opus");
  });

  it("falls back to mp4 on a desktop browser without webm, and to the browser default with neither", () => {
    mockMediaRecorder(["audio/mp4"]);
    expect(pickRecorderMime({ userAgent: CHROME, maxTouchPoints: 0 })).toBe("audio/mp4");
    mockMediaRecorder([]);
    expect(pickRecorderMime({ userAgent: CHROME, maxTouchPoints: 0 })).toBeUndefined();
  });
});
