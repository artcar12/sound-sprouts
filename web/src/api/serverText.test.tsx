import { readFileSync } from "node:fs";
import { join } from "node:path";

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useEffect, useState } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { goal, reference } from "../test/fixtures";
import { mockSpeech } from "../test/media";
import { clinicalTerms, renderAt, signedInRoutes } from "../test/render";
import { clinical } from "../text/clinical";
import { common } from "../text/common";
import { type Bundle, makeText, type Terms, TextProvider, useText } from "../text";
import { plain } from "../text/plain";
import { ApiError, errorText, useAction } from "./hooks";
import { SERVER_CODES } from "./serverCodes";
import { type Coded, serverText, ServerTextReference } from "./serverText";

/**
 * Server text through the dictionary (SPEC 3.1, TASK-34.4): the server sends a code plus id
 * parameters next to its English, and the frontend words it in the active term set.
 */

afterEach(cleanup);

const FRONTING_TARGET = { kind: "pattern", process_id: "fronting", phoneme_id: null, position: null, in_cluster: null };
const S_TARGET = { kind: "sound", process_id: null, phoneme_id: "s", position: null, in_cluster: null };
const KIND_NOT: Coded = {
  code: "kind_not_in_approach",
  params: { approach: "traditional", kind: "pattern", approaches: ["minimal_pairs"] },
};

const words = (terms: Terms, coded: Coded, fallback = "ENGLISH") => serverText(makeText(terms), reference, coded, fallback);

describe("server codes in the dictionary", () => {
  it("has a server.<code> entry in both term sets for every code", () => {
    for (const code of SERVER_CODES) {
      const key = `server.${code}`;
      expect(key in common || (key in plain && key in clinical), key).toBe(true);
    }
  });

  it("no longer binds the dictionary at module load in the API hooks", () => {
    const source = readFileSync(join(__dirname, "hooks.ts"), "utf8");
    expect(source).not.toMatch(/defaultText/);
  });
});

describe("serverText", () => {
  it("names ids from the reference in each term set", () => {
    expect(words("plain", KIND_NOT)).toBe("One sound at a time doesn't work on a sound pattern. Ways that do: Word pairs (key and tea).");
    expect(words("clinical", KIND_NOT)).toBe(
      "Traditional articulation doesn't practise pattern targets (approaches that do: Minimal pairs).",
    );
  });

  it("words a recording need from its target, level and sounds", () => {
    const need: Coded = { code: "needs_recording", params: { target: S_TARGET, level: "isolation", sounds: ["s"] } };
    expect(words("plain", need)).toMatch(/^“s” anywhere in the word \(sound on its own\): record “s” on its own yourself first\./);
    expect(words("clinical", need)).toMatch(/^The isolation level for \/s\/ anywhere in the word needs your own recording of \/s\/ said on its own:/);
  });

  it("words a goal note with the parent's own words, levels and approach", () => {
    const note: Coded = {
      code: "note_level_moved",
      params: { target: FRONTING_TARGET, source: "reduce fronting", level: "sentence", to_level: "word", approach: "minimal_pairs", levels: ["word"] },
    };
    expect(words("plain", note)).toBe(
      "Saying t for k and d for g (“reduce fronting”): moved from sentences to words, because Word pairs (key and tea) practises words.",
    );
    expect(words("clinical", note)).toBe("Velar fronting (“reduce fronting”): sentence level moved to word; Minimal pairs runs word.");
    expect(words("plain", { ...note, params: { ...note.params, source: "" } })).toMatch(/^Saying t for k and d for g: moved/);
  });

  it("lists levels with and, says none for an empty list, and picks plurals by count", () => {
    const levels: Coded = { code: "level_not_in_approach", params: { approach: "minimal_pairs", level: "sentence", levels: ["word", "phrase"] } };
    expect(words("plain", levels)).toBe("Word pairs (key and tea) doesn't practise sentences. It practises words and phrases.");
    expect(words("plain", { ...KIND_NOT, params: { ...KIND_NOT.params, approaches: [] } })).toMatch(/Ways that do: none\.$/);
    const one: Coded = { code: "approach_change_confirm", params: { count: 1, approach: "cycles" } };
    expect(words("plain", one)).toMatch(/^One target doesn't fit cycles\./);
    expect(words("plain", { ...one, params: { count: 3, approach: "cycles" } })).toMatch(/^3 targets don't fit cycles\./);
  });

  it("lists the refused private probe words with a proper separator in both term sets", () => {
    const coded: Coded = { code: "probe_items_private", params: { words: ["Pipkin", "Mary Ann"] } };
    expect(serverText(makeText("plain"), reference, coded, "x")).toBe(
      "The listener sees these words, so leave out names and other private words: Pipkin and Mary Ann.",
    );
    expect(serverText(makeText("clinical"), reference, coded, "x")).toBe(
      "The rater sees the items, so names and other redacted terms are refused: Pipkin and Mary Ann.",
    );
    const three: Coded = { code: "probe_items_private", params: { words: ["Pipkin", "Mary Ann", "Tibbs"] } };
    expect(serverText(makeText("plain"), reference, three, "x")).toMatch(/: Pipkin, Mary Ann and Tibbs\.$/);
    const one: Coded = { code: "probe_items_private", params: { words: ["Pipkin"] } };
    expect(serverText(makeText("plain"), reference, one, "x")).toMatch(/words: Pipkin\.$/);
  });

  it("shows the English as sent for no code or a code this app doesn't know", () => {
    expect(words("plain", {}, "as sent")).toBe("as sent");
    expect(words("plain", { code: "from_a_newer_server", params: {} }, "as sent")).toBe("as sent");
  });
});

/** A screen holding an error from a failed call, as every useAction screen does. */
function FailingScreen() {
  const action = useAction(async () => {
    throw new ApiError(422, errorText({ detail: "approach 'traditional' doesn't practise 'pattern' targets", ...KIND_NOT }));
  });
  useEffect(() => {
    void action.run();
  }, []);
  return <p role="alert">{action.error}</p>;
}

function Harness({ initial, bundle }: { initial: Terms; bundle?: Bundle }) {
  const [terms, setTerms] = useState<Terms>(initial);
  return (
    <ServerTextReference.Provider value={reference}>
      <TextProvider terms={terms} {...(bundle ? { bundle } : {})}>
        <button type="button" onClick={() => setTerms(terms === "plain" ? "clinical" : "plain")}>
          switch
        </button>
        <FailingScreen />
      </TextProvider>
    </ServerTextReference.Provider>
  );
}

describe("server errors on screen", () => {
  it("rewords an error already on a mounted screen when the terms setting changes", async () => {
    render(<Harness initial="plain" />);
    const alert = await screen.findByRole("alert");
    await screen.findByText(/One sound at a time doesn't work on a sound pattern/);
    act(() => fireEvent.click(screen.getByRole("button", { name: "switch" })));
    expect(alert.textContent).toMatch(/^Traditional articulation doesn't practise pattern targets/);
    act(() => fireEvent.click(screen.getByRole("button", { name: "switch" })));
    expect(alert.textContent).toMatch(/^One sound at a time/);
  });

  it("follows a whole bundle swap too, since nothing is bound at module load", async () => {
    const bundle: Bundle = { common, plain: { ...plain, "server.kind_not_in_approach": "SWAPPED {approach}" }, clinical };
    render(<Harness initial="plain" bundle={bundle} />);
    expect(await screen.findByText("SWAPPED One sound at a time")).toBeTruthy();
  });
});

describe("client-written errors on screen", () => {
  /** A screen whose call never reached the server (fetch rejects with a TypeError). */
  function OfflineScreen() {
    const action = useAction(async () => {
      throw new TypeError("Failed to fetch");
    });
    useEffect(() => {
      void action.run();
    }, []);
    return <p role="alert">{action.error}</p>;
  }

  it("follow a whole bundle swap on a mounted screen, since nothing binds error.* at module load (TASK-42)", async () => {
    let swap: (b: Bundle) => void = () => undefined;
    function Swapper() {
      const [bundle, setBundle] = useState<Bundle>({ common, plain, clinical });
      swap = setBundle;
      return (
        <TextProvider terms="plain" bundle={bundle}>
          <OfflineScreen />
        </TextProvider>
      );
    }
    render(<Swapper />);
    const alert = await screen.findByRole("alert");
    await screen.findByText(common["error.unreachable"]);
    act(() => swap({ common: { ...common, "error.unreachable": "SWAPPED unreachable" }, plain, clinical }));
    expect(alert.textContent).toBe("SWAPPED unreachable");
  });
});

describe("nested TextProvider", () => {
  function Show() {
    const { terms, t } = useText();
    return (
      <p>
        {terms}: {t("term.levelShort.isolation")}
      </p>
    );
  }

  it("inherits the terms and bundle a provider leaves out from the one above", () => {
    const bundle: Bundle = {
      common,
      plain: { ...plain, "term.levelShort.isolation": "OUTER PLAIN" },
      clinical: { ...clinical, "term.levelShort.isolation": "OUTER BUNDLE" },
    };
    render(
      <TextProvider terms="clinical" bundle={bundle}>
        <TextProvider>
          <Show />
        </TextProvider>
      </TextProvider>,
    );
    expect(screen.getByText("clinical: OUTER BUNDLE")).toBeTruthy();
    cleanup();

    render(
      <TextProvider terms="clinical" bundle={bundle}>
        <TextProvider terms="plain">
          <Show />
        </TextProvider>
      </TextProvider>,
    );
    // The inner provider swaps only the terms; the plain line still comes from the outer bundle.
    expect(screen.getByText("plain: OUTER PLAIN")).toBeTruthy();
  });
});

describe("planner skip reasons in kid mode", () => {
  const SKIPS = [
    { activity_id: "*", target_id: null, reason: "no active targets", code: "no_active_targets", params: {} },
    {
      activity_id: "say_it",
      target_id: "21",
      reason: "Isolation level for /s/ needs your own recording of /s/ said on its own.",
      code: "needs_recording",
      params: { target: S_TARGET, level: "isolation", sounds: ["s"] },
    },
  ];
  const routes = { "POST /api/children/{child_id}/sessions": { status: 409, body: { detail: { message: "nothing to practice", skipped: SKIPS }, code: "nothing_to_practice", params: {} } } } as const;

  it("shows them in everyday words by default and in clinical terms when chosen", async () => {
    mockSpeech();
    renderAt("/kid/3", { ...signedInRoutes(), ...routes });
    fireEvent.click(await screen.findByRole("button", { name: /let's play/i }));
    expect(await screen.findByText("Nothing is being practised yet. Add a goal and approve it.")).toBeTruthy();
    expect(screen.getByText(/^Say it: “s” anywhere in the word \(sound on its own\): record “s” on its own/)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/\/s\/|no active targets/);
    cleanup();

    renderAt("/kid/3", { ...signedInRoutes(), ...clinicalTerms(), ...routes });
    fireEvent.click(await screen.findByRole("button", { name: /let's play/i }));
    expect(await screen.findByText("No active targets.")).toBeTruthy();
    expect(screen.getByText(/^Say it: The isolation level for \/s\/ anywhere in the word needs your own recording/)).toBeTruthy();
  });
});

describe("goal review: notes and unmapped items", () => {
  const coded = goal({
    notes: [
      {
        text: "Velar fronting ('reduce fronting'): level sentence moved to word; approach 'minimal_pairs' runs word",
        code: "note_level_moved",
        params: { target: FRONTING_TARGET, source: "reduce fronting", level: "sentence", to_level: "word", approach: "minimal_pairs", levels: ["word"] },
      },
    ],
    unmapped: [
      {
        text: "reduce fronting",
        reason: "maps to Velar fronting, a pattern target, which approach 'traditional' doesn't practise",
        code: "unmapped_kind",
        params: { target: FRONTING_TARGET, kind: "pattern", approach: "traditional", approaches: ["minimal_pairs"] },
      },
    ],
  });

  it("words them from the dictionary in the active term set", async () => {
    renderAt("/parent/goals/11", { ...signedInRoutes(), "GET /api/goals/{goal_id}": { body: coded } });
    const changed = await screen.findByRole("region", { name: /what the app changed/i });
    expect(within(changed).getByRole("listitem").textContent).toBe(
      "Saying t for k and d for g (“reduce fronting”): moved from sentences to words, because Word pairs (key and tea) practises words.",
    );
    const unmapped = screen.getByRole("region", { name: /not turned into practice/i });
    expect(unmapped.textContent).toContain(
      "This is about Saying t for k and d for g, a sound pattern, and One sound at a time doesn't work on that. Ways that do: Word pairs (key and tea).",
    );
    cleanup();

    renderAt("/parent/goals/11", { ...signedInRoutes(), ...clinicalTerms(), "GET /api/goals/{goal_id}": { body: coded } });
    const changedClinical = await screen.findByRole("region", { name: /what the app changed/i });
    expect(changedClinical.textContent).toContain("Velar fronting (“reduce fronting”): sentence level moved to word; Minimal pairs runs word.");
    expect(screen.getByRole("region", { name: /not turned into practice/i }).textContent).toContain(
      "Maps to Velar fronting, a pattern target, which Traditional articulation doesn't practise (approaches that do: Minimal pairs).",
    );
  });
});
