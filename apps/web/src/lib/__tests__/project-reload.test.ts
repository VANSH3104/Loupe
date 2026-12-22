import { expect, it } from "vitest";
import { deserializeProject } from "@/lib/elements/project-serialization";

it("keeps captions, transcript, comments and revision through a reload", () => {
  const saved = {
    id: "p1",
    name: "p",
    aspectRatio: "16:9",
    clips: [],
    revision: 7,
    captionCues: [{ id: "q1", start: 0, end: 2, text: "hi" }],
    captionStyleId: "boxed",
    transcriptWords: [{ word: "hi", start: 0, end: 1 }],
    timelineComments: [{ id: "c1", time: 1, text: "note" }],
  };
  const { project } = deserializeProject(JSON.parse(JSON.stringify(saved)));
  expect(project).toMatchObject({
    revision: 7,
    captionCues: saved.captionCues,
    captionStyleId: "boxed",
    transcriptWords: saved.transcriptWords,
    timelineComments: saved.timelineComments,
  });
});
