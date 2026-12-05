/**
 * The one language of the platform: a value with its type, written in JSON exactly as the service writes it
 * (`{"type": "imageref", "value": {…}}`), and named values as an object of them by name. The value is always of the form its type
 * says (an image an {@link ImageRef}, a file a {@link FileRef}, a number a number…); another form is refused, never turned into that
 * type: an image is not a file.
 */

/** The types of the platform, by the name they are written with. */
export const ARGUMENT_TYPES = [
  "text",
  "number",
  "boolean",
  "date",
  "datetime",
  "choice",
  "textlist",
  "imageref",
  "imagesref",
  "audioref",
  "fileref",
  "filesref",
  "structured",
  "assetref",
  "credentials",
] as const;

export type ArgumentTypeName = (typeof ARGUMENT_TYPES)[number];

/** A reference to an image: by its id (where the workspace keeps it), its url (public or `data:`), or an old local path. */
export interface ImageRef {
  id: string;
  url?: string | null;
  local_path?: string | null;
  file_name?: string | null;
  mime_type?: string | null;
  width?: number | null;
  height?: number | null;
  file_size_bytes?: number | null;
  desired_size?: string | null;
  cached_at?: string | null;
}

/** A reference to a sound. */
export interface AudioRef {
  id: string;
  url?: string | null;
  local_path?: string | null;
  file_name?: string | null;
  mime_type?: string | null;
  duration_seconds?: number | null;
  file_size_bytes?: number | null;
  cached_at?: string | null;
}

/** A file of the workspace, by its id (or a public url for a file that is not ours). */
export interface FileRef {
  id: string;
  area?: string | null;
  name?: string | null;
  mime_type?: string | null;
  size_bytes?: number | null;
  width?: number | null;
  height?: number | null;
  url?: string | null;
  execution_id?: string | null;
}

/** An asset of the workspace (a Data Table…), by its id; its kind when known. */
export interface AssetReference {
  id: string;
  kind?: string | null;
}

/** A connection of the workspace, by its id: never its secrets. */
export interface CredentialsReference {
  id: string;
}

export type JsonStructure = { [key: string]: unknown } | unknown[];

/** A value with its type. Days are written yyyy-MM-dd, instants in ISO 8601 with their offset. */
export type TypedValue =
  | { type: "text"; value: string }
  | { type: "number"; value: number }
  | { type: "boolean"; value: boolean }
  | { type: "date"; value: string }
  | { type: "datetime"; value: string }
  | { type: "choice"; value: string }
  | { type: "textlist"; value: string[] }
  | { type: "imageref"; value: ImageRef }
  | { type: "imagesref"; value: { images: ImageRef[] } }
  | { type: "audioref"; value: AudioRef }
  | { type: "fileref"; value: FileRef }
  | { type: "filesref"; value: FileRef[] }
  | { type: "structured"; value: JsonStructure }
  | { type: "assetref"; value: AssetReference }
  | { type: "credentials"; value: CredentialsReference };

/** The form of the value of a type (`ValueOf<'imageref'>` is an {@link ImageRef}). */
export type ValueOf<T extends ArgumentTypeName> = Extract<
  TypedValue,
  { type: T }
>["value"];

/** Named values, each name once whatever its case, in their order. */
export type TypedValues = Record<string, TypedValue>;

/** A value that is not of the form its type says, a value missing, or of another type than the one expected: said plainly. */
export class TypedValueError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TypedValueError";
  }
}

const FORMS: Record<ArgumentTypeName, string> = {
  text: "a text",
  number: "a number",
  boolean: "a yes/no",
  date: "a day (yyyy-MM-dd)",
  datetime: "an instant (ISO 8601 with its offset)",
  choice: "the option chosen (a text)",
  textlist: "a list of texts",
  imageref: "an image (ImageRef)",
  imagesref: "several images (ImagesRef)",
  audioref: "a sound (AudioRef)",
  fileref: "a file (FileRef)",
  filesref: "a list of files (FileRef)",
  structured: "a JSON object or array",
  assetref: "an asset of the workspace",
  credentials: "a connection",
};

const IMAGE_KEYS = [
  "id",
  "url",
  "local_path",
  "file_name",
  "mime_type",
  "width",
  "height",
  "file_size_bytes",
  "desired_size",
  "cached_at",
];
const AUDIO_KEYS = [
  "id",
  "url",
  "local_path",
  "file_name",
  "mime_type",
  "duration_seconds",
  "file_size_bytes",
  "cached_at",
];
const FILE_KEYS = [
  "id",
  "area",
  "name",
  "mime_type",
  "size_bytes",
  "width",
  "height",
  "url",
  "execution_id",
];

/** What a value of a type is, said plainly. */
export function formOf(type: ArgumentTypeName): string {
  return FORMS[type];
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function describe(value: unknown): string {
  if (typeof value === "string") return "a text";
  if (typeof value === "number") return "a number";
  if (typeof value === "boolean") return "a yes/no";
  if (Array.isArray(value)) return "a list";
  if (isObject(value)) return "an object";
  return "nothing";
}

// A reference, read strictly: a key it does not have says it is another reference (a file read as an image), and it names what
// it refers to by one of its keys.
function reference<T>(
  value: unknown,
  type: ArgumentTypeName,
  keys: string[],
  names: string[],
): T {
  if (!isObject(value))
    throw new TypedValueError(
      `A value of type ${type} is ${formOf(type)}; ${describe(value)} was given.`,
    );
  for (const key of Object.keys(value)) {
    if (!keys.includes(key))
      throw new TypedValueError(
        `A value of type ${type} is ${formOf(type)}; '${key}' is not part of one.`,
      );
  }
  if (
    !names.some(
      (n) => typeof value[n] === "string" && (value[n] as string).trim() !== "",
    )
  ) {
    throw new TypedValueError(
      `A value of type ${type} names what it refers to by its ${names.join(" or its ")}.`,
    );
  }
  return value as T;
}

function isDay(text: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return false;
  const [year, month, day] = [
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
  ];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function isInstant(text: string): boolean {
  const time = text.indexOf("T");
  const hasOffset =
    time > 0 &&
    (/[zZ]$/.test(text) ||
      Math.max(text.lastIndexOf("+"), text.lastIndexOf("-")) > time);
  return hasOffset && !Number.isNaN(Date.parse(text));
}

/** The value written as `json` (`{"type": …, "value": …}`); a value whose form is not its type's is refused. */
export function parseTypedValue(json: unknown): TypedValue {
  if (!isObject(json))
    throw new TypedValueError(
      'A value is written as an object {"type": …, "value": …}.',
    );
  for (const key of Object.keys(json)) {
    if (key !== "type" && key !== "value")
      throw new TypedValueError(
        `A value is written {"type": …, "value": …}; '${key}' is not part of it.`,
      );
  }
  const name =
    typeof json.type === "string" ? json.type.toLowerCase() : json.type;
  if (!(ARGUMENT_TYPES as readonly unknown[]).includes(name)) {
    throw new TypedValueError(
      `'${String(json.type)}' is not a type of the platform; the types are ${ARGUMENT_TYPES.join(", ")}.`,
    );
  }
  const type = name as ArgumentTypeName;
  const value = json.value;
  if (value === null || value === undefined) {
    throw new TypedValueError(
      'A value carries its value: {"type": …, "value": …}; a value that is not given is left out.',
    );
  }
  const expected = () =>
    new TypedValueError(
      `A value of type ${type} is ${formOf(type)}; ${describe(value)} was given.`,
    );

  switch (type) {
    case "text":
      if (typeof value === "string") return { type, value };
      throw expected();
    case "number":
      if (typeof value === "number" && Number.isFinite(value))
        return { type, value };
      throw expected();
    case "boolean":
      if (typeof value === "boolean") return { type, value };
      throw expected();
    case "date":
      if (typeof value !== "string") throw expected();
      if (!isDay(value))
        throw new TypedValueError(
          `A day is written yyyy-MM-dd (2026-12-05); '${value}' was given.`,
        );
      return { type, value };
    case "datetime":
      if (typeof value !== "string") throw expected();
      if (!isInstant(value))
        throw new TypedValueError(
          `An instant is written in ISO 8601 with its offset (2026-12-05T14:30:00+01:00 or …Z); '${value}' was given.`,
        );
      return { type, value };
    case "choice":
      if (typeof value !== "string") throw expected();
      if (value.trim() === "")
        throw new TypedValueError(
          "A choice names the option chosen: it cannot be empty.",
        );
      return { type, value };
    case "textlist":
      if (!Array.isArray(value)) throw expected();
      if (!value.every((t) => typeof t === "string"))
        throw new TypedValueError("A list of texts holds texts only.");
      return { type, value: [...(value as string[])] };
    case "imageref":
      return {
        type,
        value: reference<ImageRef>(value, type, IMAGE_KEYS, [
          "id",
          "url",
          "local_path",
        ]),
      };
    case "imagesref": {
      if (
        !isObject(value) ||
        Object.keys(value).some((k) => k !== "images") ||
        !Array.isArray(value.images)
      ) {
        throw new TypedValueError(
          'Several images are written {"images": [ … ]}.',
        );
      }
      return {
        type,
        value: {
          images: value.images.map((i) =>
            reference<ImageRef>(i, "imageref", IMAGE_KEYS, [
              "id",
              "url",
              "local_path",
            ]),
          ),
        },
      };
    }
    case "audioref":
      return {
        type,
        value: reference<AudioRef>(value, type, AUDIO_KEYS, [
          "id",
          "url",
          "local_path",
        ]),
      };
    case "fileref":
      return {
        type,
        value: reference<FileRef>(value, type, FILE_KEYS, ["id", "url"]),
      };
    case "filesref":
      if (!Array.isArray(value)) throw expected();
      return {
        type,
        value: value.map((f) =>
          reference<FileRef>(f, "fileref", FILE_KEYS, ["id", "url"]),
        ),
      };
    case "structured":
      if (!isObject(value) && !Array.isArray(value)) throw expected();
      return {
        type,
        value: JSON.parse(JSON.stringify(value)) as JsonStructure,
      };
    case "assetref":
      return {
        type,
        value: reference<AssetReference>(value, type, ["id", "kind"], ["id"]),
      };
    case "credentials":
      return {
        type,
        value: reference<CredentialsReference>(value, type, ["id"], ["id"]),
      };
  }
}

/** Named values written as an object of values by name; a refused value is named, a name given twice is refused. */
export function parseTypedValues(json: unknown): TypedValues {
  if (!isObject(json))
    throw new TypedValueError(
      'Named values are written as an object: {"photo": {"type": "imageref", "value": …}, …}.',
    );
  const values: TypedValues = {};
  const names = new Set<string>();
  for (const [name, raw] of Object.entries(json)) {
    if (name.trim() === "")
      throw new TypedValueError("Every value has a name.");
    if (names.has(name.toLowerCase()))
      throw new TypedValueError(`The value '${name}' is given twice.`);
    names.add(name.toLowerCase());
    try {
      values[name] = parseTypedValue(raw);
    } catch (error) {
      throw new TypedValueError(
        `The value '${name}': ${(error as Error).message}`,
      );
    }
  }
  return values;
}

/**
 * The value named `name`, of the type expected: a value that is missing, or of another type, is said plainly; it is never turned
 * into the type asked.
 */
export function typedValueOf<T extends ArgumentTypeName>(
  values: TypedValues,
  name: string,
  expected: T,
): ValueOf<T> {
  const key = Object.keys(values).find(
    (k) => k.toLowerCase() === name.toLowerCase(),
  );
  const value = key === undefined ? undefined : values[key];
  if (value === undefined)
    throw new TypedValueError(`No value '${name}' was given.`);
  if (value.type !== expected)
    throw new TypedValueError(
      `The value '${name}' is ${formOf(value.type)}, not ${formOf(expected)}.`,
    );
  return value.value as ValueOf<T>;
}
