import { describe, expect, it } from "vitest";
import {
  ARGUMENT_TYPES,
  TypedValueError,
  parseTypedValue,
  parseTypedValues,
  typedValueOf,
} from "../src/client/domain/typed-value.js";

const id = "a".repeat(32);

// One value of every type, written as the service writes them (its references say their empty fields as null).
const service = {
  note: { type: "text", value: "Check the ceiling\nand the walls" },
  budget: { type: "number", value: 1200 },
  urgent: { type: "boolean", value: true },
  visit: { type: "date", value: "2026-12-05" },
  at: { type: "datetime", value: "2026-12-05T14:30:00.0000000+01:00" },
  room: { type: "choice", value: "kitchen" },
  flags: { type: "textlist", value: ["damp", "crack"] },
  photo: {
    type: "imageref",
    value: {
      id,
      url: null,
      local_path: null,
      file_name: "ceiling 2.jpg",
      mime_type: "image/jpeg",
      cached_at: "2026-12-05T10:00:00+00:00",
    },
  },
  photos: {
    type: "imagesref",
    value: {
      images: [
        { id: "b".repeat(32), file_name: "a.jpg" },
        { id: "x", url: "https://example.com/b.png" },
      ],
    },
  },
  voice: {
    type: "audioref",
    value: {
      id: "c".repeat(32),
      file_name: "note.m4a",
      duration_seconds: 12.5,
    },
  },
  report: {
    type: "fileref",
    value: {
      id: "d".repeat(32),
      area: "uploads",
      name: "report.pdf",
      mime_type: "application/pdf",
    },
  },
  annexes: { type: "filesref", value: [{ id: "e".repeat(32), name: "a.pdf" }] },
  findings: {
    type: "structured",
    value: { room: "kitchen", defects: ["damp", 2] },
  },
  table: { type: "assetref", value: { id: "t1", kind: "datatable" } },
  smtp: { type: "credentials", value: { id: "c1" } },
};

/** The one language of the platform, as the React SDK speaks it: what the service writes reads as the same types; another form is refused. */
describe("typed values", () => {
  it("reads every type the service writes as itself, and writes it back the same", () => {
    const values = parseTypedValues(JSON.parse(JSON.stringify(service)));

    expect(new Set(Object.values(values).map((v) => v.type))).toEqual(
      new Set(ARGUMENT_TYPES),
    );
    expect(typedValueOf(values, "photo", "imageref").id).toBe(id);
    expect(typedValueOf(values, "report", "fileref").name).toBe("report.pdf");
    expect(typedValueOf(values, "budget", "number")).toBe(1200);
    expect(parseTypedValues(JSON.parse(JSON.stringify(values)))).toEqual(
      values,
    );
  });

  it.each([
    // A file written where an image is said, and an image where a file is said.
    {
      type: "imageref",
      value: { id: "aaaa", area: "uploads", name: "photo.jpg" },
    },
    {
      type: "fileref",
      value: { id: "aaaa", file_name: "photo.jpg", local_path: "c:/x.jpg" },
    },
    { type: "imageref", value: { mime_type: "image/jpeg" } },
    { type: "number", value: "12" },
    { type: "text", value: 12 },
    { type: "boolean", value: "yes" },
    { type: "date", value: "05/12/2026" },
    { type: "date", value: "2026-02-30" },
    { type: "datetime", value: "2026-12-05T14:30:00" },
    { type: "textlist", value: ["a", 1] },
    { type: "structured", value: '{"a":1}' },
    { type: "picture", value: "x" },
    { type: "text" },
    { type: "text", value: "x", label: "y" },
    "just a text",
  ])("refuses %j", (json) => {
    expect(() => parseTypedValue(json)).toThrow(TypedValueError);
  });

  it("says which value is missing, or which type it has, and names a refused value among several", () => {
    const values = parseTypedValues({
      photo: { type: "fileref", value: { id, name: "photo.jpg" } },
    });

    expect(() => typedValueOf(values, "photo", "imageref")).toThrow(
      "The value 'photo' is a file (FileRef), not an image (ImageRef).",
    );
    expect(() => typedValueOf(values, "budget", "number")).toThrow(
      "No value 'budget' was given.",
    );
    expect(typedValueOf(values, "PHOTO", "fileref").id).toBe(id);
    expect(() =>
      parseTypedValues({
        note: { type: "text", value: "a" },
        budget: { type: "number", value: "12" },
      }),
    ).toThrow(/^The value 'budget': /);
    expect(() =>
      parseTypedValues({
        photo: { type: "text", value: "a" },
        Photo: { type: "text", value: "b" },
      }),
    ).toThrow(TypedValueError);
  });
});
