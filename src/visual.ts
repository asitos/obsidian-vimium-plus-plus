import { App, Notice } from "obsidian";
import { FindController } from "./find";
import { copyToClipboard, showYankNotice } from "./hints/hint-engine";
import { KeyChordEngine, SequenceTarget } from "./keys";
import { openTargetString } from "./omnibar";
import { Scroller } from "./scroll";

export type VisualSubMode = "none" | "caret" | "visual" | "line";

const WORD_CHAR_RE = /[\p{L}\p{N}_]/u;

/**
 * Vimium-style Visual, Visual-Line, and Caret selection mode (`v`, `V`, `c`)
 * for Obsidian Reading view using DOM Selection.modify().
 */
export class VisualController {
	private _mode: VisualSubMode = "none";
	private readonly chordEngine: KeyChordEngine;

	constructor(
		private readonly app: App,
		private readonly scroller: Scroller,
		private readonly find: FindController,
		private readonly onStateChange: () => void,
		private readonly webviewNavigate?: (url: string, newTab: boolean) => boolean
	) {
		this.chordEngine = new KeyChordEngine(
			() => this.buildTargets(),
			() => this.onStateChange()
		);
	}

	get active(): boolean {
		return this._mode !== "none";
	}

	get mode(): VisualSubMode {
		return this._mode;
	}

	get pendingLabel(): string {
		return this.chordEngine.pendingLabel;
	}

	enter(lineMode = false): void {
		const sel = activeWindow.getSelection();
		if (!sel) return;

		if (lineMode) {
			if (!this.hasVisibleSelection(sel)) {
				if (!this.placeInitialCaret(sel)) {
					new Notice("No visible text to select.");
					return;
				}
			}
			this._mode = "line";
			this.extendToLineBoundary();
			this.scrollSelectionIntoView();
			this.onStateChange();
			return;
		}

		if (this.hasVisibleSelection(sel) && !sel.isCollapsed) {
			this._mode = "visual";
			this.onStateChange();
			return;
		}

		if (!this.hasVisibleSelection(sel)) {
			if (!this.placeInitialCaret(sel)) {
				new Notice("No visible text to select.");
				return;
			}
		}

		this._mode = "caret";
		this.collapseToAnchor(sel);
		sel.modify("extend", "forward", "character");
		this.scrollSelectionIntoView();
		this.onStateChange();
	}

	exit(collapse = true): void {
		if (this._mode === "none") return;
		this._mode = "none";
		this.chordEngine.reset();
		if (collapse) {
			const sel = activeWindow.getSelection();
			if (sel && sel.rangeCount > 0 && !sel.isCollapsed) {
				sel.collapseToStart();
			}
		}
		this.onStateChange();
	}

	handleKey(token: string): boolean {
		if (!this.active) return false;
		if (token === "Escape" || token === "<c-[>") {
			if (this.chordEngine.hasPending) {
				this.chordEngine.reset();
				return true;
			}
			this.exit(true);
			return true;
		}
		if (this.chordEngine.feed(token)) return true;
		// Let unbound Ctrl/Meta/Alt shortcuts (e.g. Ctrl+C, Ctrl+P) pass through.
		return !token.startsWith("<");
	}

	private buildTargets(): SequenceTarget[] {
		const move = (dir: "forward" | "backward", unit: string) => (count: number) =>
			this.applyMovement(dir, unit, count);

		return [
			{ tokens: ["h"], run: move("backward", "character") },
			{ tokens: ["ArrowLeft"], run: move("backward", "character") },
			{ tokens: ["l"], run: move("forward", "character") },
			{ tokens: ["ArrowRight"], run: move("forward", "character") },
			{ tokens: ["j"], run: move("forward", "line") },
			{ tokens: ["ArrowDown"], run: move("forward", "line") },
			{ tokens: ["k"], run: move("backward", "line") },
			{ tokens: ["ArrowUp"], run: move("backward", "line") },
			{ tokens: ["w"], run: (c) => this.applyVimWord(c) },
			{ tokens: ["W"], run: (c) => this.applyVimWord(c) },
			{ tokens: ["e"], run: move("forward", "word") },
			{ tokens: ["b"], run: move("backward", "word") },
			{ tokens: ["B"], run: move("backward", "word") },
			{ tokens: ["0"], run: move("backward", "lineboundary") },
			{ tokens: ["^"], run: move("backward", "lineboundary") },
			{ tokens: ["$"], run: move("forward", "lineboundary") },
			{ tokens: ["("], run: move("backward", "sentence") },
			{ tokens: [")"], run: move("forward", "sentence") },
			{ tokens: ["{"], run: move("backward", "paragraph") },
			{ tokens: ["}"], run: move("forward", "paragraph") },
			{ tokens: ["g", "g"], run: move("backward", "documentboundary") },
			{ tokens: ["G"], run: move("forward", "documentboundary") },
			{ tokens: ["a", "w"], run: (c) => this.selectEntity("word", c) },
			{ tokens: ["a", "s"], run: (c) => this.selectEntity("sentence", c) },
			{
				tokens: ["o"],
				run: () => {
					if (this._mode === "visual" || this._mode === "line") {
						this.reverseSelection();
					}
				},
			},
			{
				tokens: ["v"],
				run: () => {
					if (this._mode === "caret") this._mode = "visual";
					else if (this._mode === "visual") this.exit(true);
					else this._mode = "visual";
					this.onStateChange();
				},
			},
			{
				tokens: ["V"],
				run: () => {
					if (this._mode === "line") {
						this.exit(true);
					} else {
						this._mode = "line";
						this.extendToLineBoundary();
						this.onStateChange();
					}
				},
			},
			{
				tokens: ["c"],
				run: () => {
					const sel = activeWindow.getSelection();
					if (sel) {
						this.collapseToFocus(sel);
						sel.modify("extend", "forward", "character");
					}
					this._mode = "caret";
					this.onStateChange();
				},
			},
			{ tokens: ["y"], run: () => void this.yankAndExit() },
			{ tokens: ["Enter"], run: () => void this.yankAndExit() },
			{
				tokens: ["Y"],
				run: (c) => {
					this._mode = "line";
					this.extendToLineBoundary();
					for (let i = 1; i < c; i++) {
						this.applyMovement("forward", "line", 1);
					}
					void this.yankAndExit();
				},
			},
			{
				tokens: ["p"],
				run: () => void this.yankAndOpen(false),
			},
			{
				tokens: ["P"],
				run: () => void this.yankAndOpen(true),
			},
			{
				tokens: ["n"],
				run: (c) => {
					if (this.find.findNext(false, c) && this._mode === "caret") {
						this._mode = "visual";
						this.onStateChange();
					}
				},
			},
			{
				tokens: ["N"],
				run: (c) => {
					if (this.find.findNext(true, c) && this._mode === "caret") {
						this._mode = "visual";
						this.onStateChange();
					}
				},
			},
			{
				tokens: ["/"],
				run: () => {
					this.exit(false);
					this.find.open();
				},
			},
			{
				tokens: ["d"],
				run: (c) => this.scroller.halfPageDown(c),
			},
			{
				tokens: ["u"],
				run: (c) => this.scroller.halfPageUp(c),
			},
			{
				tokens: ["<c-d>"],
				run: (c) => this.scroller.halfPageDown(c),
			},
			{
				tokens: ["<c-u>"],
				run: (c) => this.scroller.halfPageUp(c),
			},
			{
				tokens: ["<c-y>"],
				run: (c) => this.scroller.lineUp(70, c),
			},
			{
				tokens: ["z", "z"],
				run: () => this.scroller.center(),
			},
		];
	}

	private applyMovement(
		dir: "forward" | "backward",
		unit: string,
		count: number
	): void {
		const sel = activeWindow.getSelection();
		if (!sel || sel.rangeCount === 0) return;

		if (this._mode === "caret") {
			this.collapseToAnchor(sel);
			for (let i = 0; i < count; i++) {
				sel.modify("move", dir, unit);
			}
			sel.modify("extend", "forward", "character");
			this.scrollSelectionIntoView();
			return;
		}

		for (let i = 0; i < count; i++) {
			sel.modify("extend", dir, unit);
			if (this._mode === "line" && sel.isCollapsed) {
				this.extendToLineBoundary();
				if (this.getDirection(sel) !== dir && unit === "line") {
					this.reverseSelection();
				}
				sel.modify("extend", dir, unit);
			}
		}

		if (this._mode === "line") {
			this.extendToLineBoundary();
		}
		this.scrollSelectionIntoView();
	}

	private applyVimWord(count: number): void {
		const sel = activeWindow.getSelection();
		if (!sel || sel.rangeCount === 0) return;
		if (this._mode === "caret") this.collapseToAnchor(sel);

		for (let i = 0; i < count; i++) {
			while (this.isWordChar(this.peekNextForwardChar(sel))) {
				if (this.extendChar(sel, "forward") === 0) break;
			}
			while (
				this.peekNextForwardChar(sel) &&
				!this.isWordChar(this.peekNextForwardChar(sel))
			) {
				if (this.extendChar(sel, "forward") === 0) break;
			}
		}
		if (this._mode === "caret") {
			sel.collapseToEnd();
			sel.modify("extend", "forward", "character");
		} else if (this._mode === "line") {
			this.extendToLineBoundary();
		}
		this.scrollSelectionIntoView();
	}

	private selectEntity(entity: "word" | "sentence", count: number): void {
		const sel = activeWindow.getSelection();
		if (!sel || sel.rangeCount === 0) return;
		this.collapseToFocus(sel);
		if (entity === "word") sel.modify("extend", "forward", "character");
		sel.modify("extend", "backward", entity);
		this.collapseToFocus(sel);
		for (let i = 0; i < count; i++) {
			sel.modify("extend", "forward", entity);
		}
		this._mode = "visual";
		this.scrollSelectionIntoView();
		this.onStateChange();
	}

	private async yankAndExit(): Promise<void> {
		const text = activeWindow.getSelection()?.toString() ?? "";
		this.exit(true);
		if (!text) return;
		if (await copyToClipboard(text)) showYankNotice(text);
	}

	private async yankAndOpen(newTab: boolean): Promise<void> {
		const text = (activeWindow.getSelection()?.toString() ?? "").trim();
		this.exit(true);
		if (!text) return;
		await copyToClipboard(text);
		openTargetString(this.app, text, newTab, this.webviewNavigate);
	}

	private extendToLineBoundary(): void {
		const sel = activeWindow.getSelection();
		if (!sel || sel.rangeCount === 0) return;
		const initialDir = this.getDirection(sel);
		for (const dir of [
			initialDir,
			initialDir === "forward" ? "backward" : "forward",
		] as const) {
			sel.modify("extend", dir, "lineboundary");
			this.reverseSelection();
		}
	}

	private reverseSelection(): void {
		const sel = activeWindow.getSelection();
		if (!sel || sel.rangeCount === 0) return;
		const dir = this.getDirection(sel);
		const original = sel.getRangeAt(0).cloneRange();
		const collapsed = original.cloneRange();
		collapsed.collapse(dir === "backward");
		sel.removeAllRanges();
		sel.addRange(collapsed);
		if (dir === "forward") {
			sel.extend(original.startContainer, original.startOffset);
		} else {
			sel.extend(original.endContainer, original.endOffset);
		}
	}

	private getDirection(sel: Selection): "forward" | "backward" {
		for (const dir of ["forward", "backward"] as const) {
			const delta = this.extendChar(sel, dir);
			if (delta !== 0) {
				this.extendChar(sel, dir === "forward" ? "backward" : "forward");
				return delta > 0 ? dir : dir === "forward" ? "backward" : "forward";
			}
		}
		return "forward";
	}

	private extendChar(sel: Selection, dir: "forward" | "backward"): number {
		const len = sel.toString().length;
		sel.modify("extend", dir, "character");
		return sel.toString().length - len;
	}

	private peekNextForwardChar(sel: Selection): string | undefined {
		const before = sel.toString();
		if (before.length === 0 || this.getDirection(sel) === "forward") {
			sel.modify("extend", "forward", "character");
			const after = sel.toString();
			if (after !== before) {
				sel.modify("extend", "backward", "character");
				return after[after.length - 1];
			}
			return undefined;
		}
		return before[0];
	}

	private isWordChar(ch: string | undefined): boolean {
		return ch !== undefined && WORD_CHAR_RE.test(ch);
	}

	private collapseToAnchor(sel: Selection): void {
		if (!sel.toString()) return;
		if (this.getDirection(sel) === "backward") sel.collapseToEnd();
		else sel.collapseToStart();
	}

	private collapseToFocus(sel: Selection): void {
		if (!sel.toString()) return;
		if (this.getDirection(sel) === "forward") sel.collapseToEnd();
		else sel.collapseToStart();
	}

	private hasVisibleSelection(sel: Selection): boolean {
		if (sel.rangeCount === 0 || sel.type === "None") return false;
		const rect = sel.getRangeAt(0).getBoundingClientRect();
		return (
			rect.bottom >= 0 &&
			rect.top <= activeWindow.innerHeight &&
			rect.right >= 0 &&
			rect.left <= activeWindow.innerWidth
		);
	}

	private placeInitialCaret(sel: Selection): boolean {
		const container = this.scroller.getActiveContainer();
		if (!container) return false;
		const walker = activeDocument.createTreeWalker(
			container,
			NodeFilter.SHOW_TEXT
		);
		let node: Node | null;
		while ((node = walker.nextNode())) {
			const textNode = node as Text;
			const trimmed = textNode.data.trim();
			if (trimmed.length === 0) continue;
			const parent = textNode.parentElement;
			if (!parent || parent.closest(".vimium-hint-container")) continue;
			const rect = parent.getBoundingClientRect();
			if (
				rect.height <= 0 ||
				rect.bottom < 0 ||
				rect.top > activeWindow.innerHeight
			) {
				continue;
			}
			const offset = textNode.data.search(/\S/);
			if (offset < 0) continue;
			const range = activeDocument.createRange();
			range.setStart(textNode, offset);
			range.setEnd(textNode, offset);
			sel.removeAllRanges();
			sel.addRange(range);
			return true;
		}
		return false;
	}

	private scrollSelectionIntoView(): void {
		const sel = activeWindow.getSelection();
		if (!sel || sel.rangeCount === 0) return;
		const range = sel.getRangeAt(0);
		const rect = range.getBoundingClientRect();
		const scroller = this.scroller.getScroller("y");
		if (!scroller || rect.height === 0) return;
		const sRect = scroller.getBoundingClientRect();
		if (rect.top < sRect.top + 16) {
			scroller.scrollBy({
				top: rect.top - (sRect.top + 24),
				behavior: "instant" as ScrollBehavior,
			});
		} else if (rect.bottom > sRect.bottom - 16) {
			scroller.scrollBy({
				top: rect.bottom - (sRect.bottom - 24),
				behavior: "instant" as ScrollBehavior,
			});
		}
	}
}
