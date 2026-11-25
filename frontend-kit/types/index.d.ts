// TypeScript definitions for @zhouyang/rtr-ui-kit

export type RtrFamily = "macro" | "company";
export type RtrThemeMode = "system" | "light" | "dark";
export type RtrResolvedTheme = "light" | "dark";
export type RtrSourceVariant = "official" | "company" | "guide" | "private";
export type RtrTimelineStance = "tailwind" | "headwind" | "manageable" | "easing" | "neutral";

export interface ShelfMarkData {
  code: string;
  label?: string;
  family?: RtrFamily;
  variant?: "badge" | "pill";
}

export interface SectionHeaderPoint {
  label: string;
  text: string;
}

export interface SectionHeaderData {
  step?: number | string;
  family?: RtrFamily;
  shelfMark?: ShelfMarkData;
  meta?: string;
  eyebrow?: string;
  title: string;
  points?: Array<SectionHeaderPoint | [string, string]>;
  zh?: string;
}

export interface FigureStripItem {
  value: string;
  what: string;
  period: string;
  type: string;
  source: string;
}

export interface FigureStripData {
  items: FigureStripItem[];
}

export interface VoiceStripItem {
  role: string;
  detail?: string;
  absent?: boolean;
}

export interface VoiceStripData {
  entity: string;
  ticker?: string;
  eventType?: string;
  voices: VoiceStripItem[];
}

export interface SourceSentence {
  id: string;
  text: string;
  omit_before?: boolean;
}

export interface SourceSheetData {
  id?: string;
  variant: RtrSourceVariant;
  family?: RtrFamily;
  srcLabel?: string;
  band?: string | string[];
  style?: "statement" | "note";
  entity?: string;
  entityMeta?: string;
  dateline?: string;
  title: string;
  meta?: string;
  headline?: string;
  sentences: SourceSentence[];
  after?: Array<[string, string]>;
  side?: string | Array<[string, string]>;
  table?: {
    caption?: string;
    head: string[];
    rows: string[][];
  };
  footer?: string;
}

export type GlossaryTermEntry =
  | [string, string, string?]
  | { term?: string; title?: string; definition?: string; en?: string; zh?: string };

export type GlossaryDict = Record<string, GlossaryTermEntry>;

export interface TimelinePoint {
  date: string;
  stance: RtrTimelineStance;
  label: string;
  figure?: string;
  condition?: string;
}

export interface TimelineData {
  factor: string;
  who?: string;
  points: TimelinePoint[];
  question?: string;
  zh?: string;
}

export interface ExhibitFrame {
  title: string;
  units: string;
  key: string;
  note: string;
  source: string;
  zh?: Partial<Record<"title" | "units" | "key" | "note" | "source", string>>;
}

export interface ExhibitFindTask {
  ask: string;
  target: string;
  right: string;
  hint: string;
}

export interface ExhibitBarLineSeries {
  key: string;
  label: string;
  mark: "bar" | "line";
  unit: string;
  values: number[];
  ratio?: [string, string];
}

export interface ExhibitBarLineData {
  id: string;
  number: string;
  page: number;
  type: "bar-line";
  category_label?: string;
  title: string;
  units: string;
  categories: string[];
  series: ExhibitBarLineSeries[];
  refs?: Array<{ label: string; unit: string; value: number; printed: boolean; from?: string }>;
  axes?: { bar?: [number, number]; line?: [number, number] };
  totals?: boolean;
  note?: string;
  source: string;
  frame: ExhibitFrame;
  find?: ExhibitFindTask[];
  zh?: string;
}

export interface ExhibitTableColumn {
  key: string;
  label: string;
  unit: string;
  ratio?: [string, string];
}

export interface ExhibitTableData {
  id: string;
  number: string;
  page: number;
  type: "table";
  title: string;
  units: string;
  row_label: string;
  rows: string[];
  periods: string[];
  columns: ExhibitTableColumn[];
  values: Record<string, Record<string, Array<number | null>>>;
  total?: { label: string; values: Record<string, Record<string, number | null>> };
  totals?: boolean;
  note?: string;
  source: string;
  frame: ExhibitFrame;
  find?: ExhibitFindTask[];
  zh?: string;
}

export interface ExhibitWaterfallStep {
  label: string;
  kind: "total" | "step";
  value: number;
}

export interface ExhibitWaterfallData {
  id: string;
  number: string;
  page: number;
  type: "waterfall";
  title: string;
  units: string;
  unit: string;
  steps: ExhibitWaterfallStep[];
  axes?: { bar?: [number, number] };
  note?: string;
  source: string;
  frame: ExhibitFrame;
  find?: ExhibitFindTask[];
  zh?: string;
}

export type ExhibitData = ExhibitBarLineData | ExhibitTableData | ExhibitWaterfallData;

export interface DestroyableElement<T extends HTMLElement = HTMLElement> {
  destroy(): void;
}

export type SourceSheetElement = HTMLElement & {
  setEvidence(sids: string | string[]): void;
};

export type TimelineElement = HTMLElement & {
  replay(): void;
  destroy(): void;
};

export type ExhibitElement = HTMLElement & {
  setEvidence(refs: string | string[]): void;
  setView(view: "chart" | "table"): void;
  setFocus(part: "title" | "units" | "key" | "note" | "source" | null): void;
  redraw(): void;
  destroy(): void;
};

export type ExhibitGroupElement = HTMLElement & {
  setEvidence(refs: string | string[]): void;
  redraw(): void;
  destroy(): void;
};

export const FOUC_INLINE_SCRIPT: string;
export function isBrowser(): boolean;
export function esc(value: unknown): string;
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs?: Record<string, string | number | boolean | null | undefined>,
  text?: string | number | null
): HTMLElementTagNameMap[K];
export function svgEl(
  tag: string,
  attrs?: Record<string, string | number | boolean | null | undefined>,
  text?: string | number | null
): SVGElement;
export function add<T extends Node>(parent: T, ...children: Array<Node | null | undefined | false>): T;
export function plainText(text: string): string;
export function parseRichText<T extends Node>(parent: T, text: string): T;
export function createDisclosure(summaryText: string, body: string | Node, options?: { className?: string; open?: boolean }): HTMLDetailsElement;
export function createZh(text: string, summaryLabel?: string): HTMLDetailsElement;
export function getSpeed(): number;
export function prefersReducedMotion(): boolean;
export function slugify(value: string): string;

export function getSystemTheme(): RtrResolvedTheme;
export function getTheme(options?: { storageKey?: string }): RtrThemeMode;
export function getResolvedTheme(options?: { storageKey?: string }): RtrResolvedTheme;
export function setTheme(mode?: RtrThemeMode, options?: { storageKey?: string; persist?: boolean }): RtrThemeMode;
export function toggleTheme(options?: { storageKey?: string; persist?: boolean }): RtrThemeMode;
export function syncThemeFromStorage(options?: { storageKey?: string }): () => void;
export function setFamily(targetOrFamily: HTMLElement | RtrFamily, maybeFamily?: RtrFamily): RtrFamily;
export function setRecordingSpeed(enabled?: boolean): boolean;

export function createShelfMark(data?: ShelfMarkData): HTMLElement;
export function createSectionHeader(data?: SectionHeaderData): HTMLElement;
export function createFigureStrip(data?: FigureStripData | FigureStripItem[] | FigureStripItem): HTMLElement;
export function createVoiceStrip(data?: VoiceStripData): HTMLElement;
export function createSourceSheet(data?: SourceSheetData, options?: { idPrefix?: string }): SourceSheetElement;
export function attachGlossary(root?: ParentNode | Document, termsDict?: GlossaryDict): { close(): void; destroy(): void };

export function createTimeline(data: TimelineData | { doc?: { timeline?: TimelineData } }, options?: { family?: RtrFamily; ariaLabel?: string; factorLabel?: string; replayLabel?: string; autoPlay?: boolean }): TimelineElement | null;
export function createExhibit(exhibitOrLesson: ExhibitData | { id?: string; source?: { institution?: string; published?: string }; doc?: { exhibits?: ExhibitData[] } }, options?: { idPrefix?: string; institution?: string; published?: string; bandLabel?: string; metaText?: string; family?: RtrFamily; siblingExhibits?: ExhibitData[] }): ExhibitElement | null;
export function createExhibitGroup(exhibitsOrLesson: ExhibitData[] | { id?: string; source?: { institution?: string; published?: string }; doc?: { exhibits?: ExhibitData[] } }, options?: { idPrefix?: string; institution?: string; published?: string; bandLabel?: string; family?: RtrFamily }): ExhibitGroupElement | null;

export function flyTo(fromEl: Element, toEl: Element, options?: { lift?: number }): void;
export function initReadingProgress(options?: { target?: HTMLElement }): { update(): void; destroy(): void };
export function initMotion(root?: ParentNode | Document, options?: { debug?: boolean; autoRec?: boolean }): {
  ripple(target: Element, x?: number, y?: number): void;
  observeEvidence(scope?: ParentNode | Document): void;
  flyTo: typeof flyTo;
  destroy(): void;
};

export function mount(container: Element | null, nodeOrNodes: Node | Node[]): () => void;
