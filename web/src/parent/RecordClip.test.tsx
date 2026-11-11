import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RecordClip } from "./RecordClip";

/**
 * The shared recorder control (TASK-66): start, stop, preview, save, record again, whose voice
 * it records, a refused microphone and a failed upload that keeps the clip.
 */

let said = 0;
class FakeRecorder {
  static isTypeSupported = () => true;
  state = "inactive";
  mimeType = "audio/webm";
  stream = { getTracks: () => [] };
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  start() {
    this.state = "recording";
  }
  stop() {
    this.state = "inactive";
    said += 1;
    this.ondataavailable?.({ data: new Blob([`take ${said}`], { type: "audio/webm" }) });
    this.onstop?.();
  }
}

function microphone(getUserMedia: () => Promise<unknown> = async () => ({ getTracks: () => [] })) {
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia } });
}

const objectUrls = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
beforeEach(() => {
  said = 0;
  let n = 0;
  URL.createObjectURL = () => `blob:clip-${++n}`;
  URL.revokeObjectURL = () => undefined;
});

afterEach(() => {
  URL.createObjectURL = objectUrls.create;
  URL.revokeObjectURL = objectUrls.revoke;
  cleanup();
  vi.unstubAllGlobals();
  delete (navigator as { mediaDevices?: unknown }).mediaDevices;
});

const button = (name: string | RegExp) => screen.findByRole("button", { name });

async function recordOne() {
  fireEvent.click(await button("Start recording"));
  expect(await screen.findByText("Recording… tap Stop when done.")).toBeTruthy();
  fireEvent.click(await button("Stop recording"));
  return screen.findByLabelText("Play the recording");
}

describe("the shared recorder control", () => {
  it("records, plays back and saves, then offers to record again", async () => {
    microphone();
    const save = vi.fn(async () => undefined);
    render(<RecordClip voice="you" save={save} />);
    expect(screen.getByText("Records your voice.")).toBeTruthy();

    expect((await recordOne()).getAttribute("src")).toBe("blob:clip-1");
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(await button("Save the recording"));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(await (save.mock.calls[0] as unknown as [Blob])[0].text()).toBe("take 1");
    expect(await screen.findByText("Recording saved.")).toBeTruthy();
    expect(screen.queryByLabelText("Play the recording")).toBeNull();
    expect(await button("Record again")).toBeTruthy();
  });

  it("says whose voice it records", () => {
    microphone();
    const save = async () => undefined;
    const { rerender } = render(<RecordClip voice={{ child: "Pip" }} save={save} />);
    expect(screen.getByText("Records Pip's voice.")).toBeTruthy();
    rerender(<RecordClip voice={{ child: null }} save={save} />);
    expect(screen.getByText("Records your child's voice.")).toBeTruthy();
  });

  it("replaces the clip with a new take only once the new one is stopped", async () => {
    microphone();
    const save = vi.fn(async () => undefined);
    render(<RecordClip voice="you" save={save} />);
    await recordOne();
    fireEvent.click(await button("Record again"));
    fireEvent.click(await button("Stop recording"));
    expect((await screen.findByLabelText("Play the recording")).getAttribute("src")).toBe("blob:clip-2");
    fireEvent.click(await button("Save the recording"));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(await (save.mock.calls[0] as unknown as [Blob])[0].text()).toBe("take 2");
  });

  it("can remove a clip without saving it", async () => {
    microphone();
    const save = vi.fn(async () => undefined);
    render(<RecordClip voice="you" save={save} />);
    await recordOne();
    fireEvent.click(await button("Remove recording"));
    expect(screen.queryByLabelText("Play the recording")).toBeNull();
    expect(await button("Start recording")).toBeTruthy();
    expect(save).not.toHaveBeenCalled();
  });

  it("says when the microphone is refused, and keeps an earlier clip", async () => {
    let refuse = false;
    microphone(async () => {
      if (refuse) throw new DOMException("denied", "NotAllowedError");
      return { getTracks: () => [] };
    });
    render(<RecordClip voice="you" save={async () => undefined} />);
    await recordOne();
    refuse = true;
    fireEvent.click(await button("Record again"));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Microphone access was refused/);
    expect(screen.getByLabelText("Play the recording").getAttribute("src")).toBe("blob:clip-1");
    expect(screen.queryByRole("button", { name: "Stop recording" })).toBeNull();
  });

  it("says when the microphone is refused on the first try", async () => {
    microphone(async () => {
      throw new DOMException("denied", "NotAllowedError");
    });
    render(<RecordClip voice="you" save={async () => undefined} />);
    fireEvent.click(await button("Start recording"));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Microphone access was refused/);
    expect(await button("Start recording")).toBeTruthy();
  });

  it("keeps the clip when the upload fails and saves it on a second try", async () => {
    microphone();
    const save = vi
      .fn<(b: Blob) => Promise<unknown>>()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(undefined);
    render(<RecordClip voice="you" save={save} />);
    await recordOne();
    fireEvent.click(await button("Save the recording"));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByLabelText("Play the recording").getAttribute("src")).toBe("blob:clip-1");

    fireEvent.click(await button("Try saving again"));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save.mock.calls[1]?.[0]).toBe(save.mock.calls[0]?.[0]);
    expect(await screen.findByText("Recording saved.")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("in form mode hands the clip to the form and has no Save of its own", async () => {
    microphone();
    const seen: (Blob | null)[] = [];
    function Form() {
      const [clip, setClip] = useState<Blob | null>(null);
      return (
        <RecordClip
          voice={{ child: "Pip" }}
          startLabel="Record it (optional)"
          clip={clip}
          onClip={(b) => {
            seen.push(b);
            setClip(b);
          }}
        />
      );
    }
    render(<Form />);
    fireEvent.click(await button("Record it (optional)"));
    fireEvent.click(await button("Stop recording"));
    expect(await screen.findByLabelText("Play the recording")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /save/i })).toBeNull();
    expect(seen).toHaveLength(1);
    fireEvent.click(await button("Remove recording"));
    expect(seen.at(-1)).toBeNull();
  });

  it("says when the browser can't record, or hides itself when asked", () => {
    const { rerender, container } = render(<RecordClip voice="you" save={async () => undefined} />);
    expect(screen.getByText("This browser can't record audio.")).toBeTruthy();
    rerender(<RecordClip voice="you" save={async () => undefined} unsupported="hide" />);
    expect(container.textContent).toBe("");
  });

});
