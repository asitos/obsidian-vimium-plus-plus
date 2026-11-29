import { Notice } from "obsidian";
import { MarkManager } from "./marks";
import { ScrollPosition, Scroller } from "./scroll";

interface TextMatch {
	node: Text;
	start: number;
	end: number;
}

/**
 * Parse raw Vimium find query with smartcase and `\r` / `\R` regex toggle.
 */
export function parseFindQuery(raw: string): RegExp | null {
	let isRegex = false;
	const parsed = raw.replace(/(\\{1,2})([rR]?)/g, (match, slashes, flag) => {
		if (!flag || slashes.length !== 1) return match;
		if (flag === "r") isRegex = true;
		else if (flag === "R") isRegex = false;
		return "";
	});
	if (!parsed) return null;

	const ignoreCase = !/[A-Z]/.test(parsed);
	const source = isRegex
		? parsed
		: parsed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	try {
		return new RegExp(source, `g${ignoreCase ? "i" : ""}`);
	} catch {
		return null;
	}
}

/**
 * Scoped Vimium-style Find mode (`/`, `n`, `N`, `*`, `#`) for Reading view.
 * Highlights matches using CSS Custom Highlights (`CSS.highlights`) without
 * mutating note DOM, and syncs Selection on commit for seamless Visual mode.
 */
export class FindController {
	private hudEl: HTMLElement | null = null;
	private inputEl: HTMLInputElement | null = null;
	private countEl: HTMLElement | null = null;

	private lastQuery = "";
	private history: string[] = [];
	private historyIndex = -1;

	private matches: TextMatch[] = [];
	private activeIndex = -1;
	private initialScroll: ScrollPosition | null = null;

	constructor(
		private readonly scroller: Scroller,
		private readonly marks: MarkManager,
		private readonly onStateChange: () => void
	) {}

	get active(): boolean {
		return this.hudEl !== null;
	}

	open(prefill = ""): void {
		this.close(false);
		this.initialScroll = this.scroller.getPosition();
		this.marks.savePreviousPosition();
		this.historyIndex = -1;

		const hud = activeDocument.body.createDiv({ cls: "vimium-find-hud" });
		hud.createSpan({ cls: "vimium-find-prefix", text: "/" });
		const input = hud.createEl("input", {
			cls: "vimium-find-input",
			type: "text",
		});
		const countEl = hud.createSpan({ cls: "vimium-find-count" });

		this.hudEl = hud;
		this.inputEl = input;
		this.countEl = countEl;

		input.value = prefill;
		input.addEventListener("input", () => {
			this.runLiveSearch(input.value);
		});
		input.addEventListener("keydown", (e) => this.onInputKeyDown(e));

		this.onStateChange();
		input.focus();
		if (prefill) {
			input.select();
			this.runLiveSearch(prefill);
		}
	}

	findNext(backwards: boolean, count = 1): boolean {
		if (!this.lastQuery) {
			new Notice("No previous search query.");
			return false;
		}
		this.marks.savePreviousPosition();
		this.collectMatches(this.lastQuery);
		if (this.matches.length === 0) {
			new Notice(`No matches for "${this.lastQuery}"`);
			this.clearHighlights();
			return false;
		}
		const step = (backwards ? -1 : 1) * Math.max(1, count);
		if (this.activeIndex < 0) {
			this.activeIndex = backwards ? this.matches.length - 1 : 0;
		} else {
			this.activeIndex =
				(((this.activeIndex + step) % this.matches.length) +
					this.matches.length) %
				this.matches.length;
		}
		this.paintHighlights();
		this.selectAndScrollToActive(true);
		return true;
	}

	findSelected(backwards: boolean, count = 1): boolean {
		const selText = activeWindow.getSelection()?.toString().trim() ?? "";
		if (!selText) {
			new Notice("No selected text to search.");
			return false;
		}
		this.lastQuery = selText;
		this.saveHistory(selText);
		this.activeIndex = -1;
		return this.findNext(backwards, count);
	}

	destroy(): void {
		this.close(false);
		this.clearHighlights();
	}

	private onInputKeyDown(e: KeyboardEvent): void {
		if (e.key === "Escape") {
			e.preventDefault();
			e.stopPropagation();
			this.cancel();
			return;
		}
		if (e.key === "Enter") {
			e.preventDefault();
			e.stopPropagation();
			this.commit(e.shiftKey);
			return;
		}
		if (e.key === "ArrowUp" && this.history.length > 0) {
			e.preventDefault();
			this.historyIndex = Math.min(
				this.history.length - 1,
				this.historyIndex + 1
			);
			const q = this.history[this.historyIndex];
			if (this.inputEl) {
				this.inputEl.value = q;
				this.runLiveSearch(q);
			}
			return;
		}
		if (e.key === "ArrowDown" && this.historyIndex >= 0) {
			e.preventDefault();
			this.historyIndex--;
			const q =
				this.historyIndex >= 0 ? this.history[this.historyIndex] : "";
			if (this.inputEl) {
				this.inputEl.value = q;
				this.runLiveSearch(q);
			}
		}
	}

	private runLiveSearch(query: string): void {
		if (!query) {
			this.matches = [];
			this.activeIndex = -1;
			this.clearHighlights();
			if (this.initialScroll) this.scroller.setPosition(this.initialScroll);
			this.updateCountLabel();
			return;
		}
		this.collectMatches(query);
		this.activeIndex = this.matches.length > 0 ? this.pickNearestMatch() : -1;
		this.paintHighlights();
		this.selectAndScrollToActive(false);
		this.updateCountLabel();
	}

	private commit(backwards: boolean): void {
		const query = this.inputEl?.value ?? "";
		if (query) {
			this.lastQuery = query;
			this.saveHistory(query);
		}
		this.close(true);
		if (this.matches.length > 0) {
			if (backwards) {
				this.findNext(true, 1);
			} else {
				this.selectAndScrollToActive(true);
			}
		}
	}

	private cancel(): void {
		const scroll = this.initialScroll;
		this.close(false);
		this.clearHighlights();
		if (scroll) this.scroller.setPosition(scroll);
	}

	private close(keepHighlights: boolean): void {
		this.hudEl?.remove();
		this.hudEl = null;
		this.inputEl = null;
		this.countEl = null;
		if (!keepHighlights) {
			this.matches = [];
			this.activeIndex = -1;
		}
		this.onStateChange();
	}

	private collectMatches(query: string): void {
		this.matches = [];
		const regex = parseFindQuery(query);
		const container = this.scroller.getActiveContainer();
		if (!regex || !container) return;

		const walker = activeDocument.createTreeWalker(
			container,
			NodeFilter.SHOW_TEXT,
			{
				acceptNode: (node) => {
					const parent = node.parentElement;
					if (!parent) return NodeFilter.FILTER_REJECT;
					if (
						parent.closest(
							".vimium-hint-container, .vimium-find-hud, script, style"
						)
					) {
						return NodeFilter.FILTER_REJECT;
					}
					if (
						typeof parent.checkVisibility === "function" &&
						!parent.checkVisibility()
					) {
						return NodeFilter.FILTER_REJECT;
					}
					return NodeFilter.FILTER_ACCEPT;
				},
			}
		);

		let current: Node | null;
		while ((current = walker.nextNode())) {
			const textNode = current as Text;
			const text = textNode.data;
			if (!text) continue;
			regex.lastIndex = 0;
			let m: RegExpExecArray | null;
			while ((m = regex.exec(text)) !== null) {
				if (m[0].length === 0) {
					regex.lastIndex++;
					continue;
				}
				this.matches.push({
					node: textNode,
					start: m.index,
					end: m.index + m[0].length,
				});
			}
		}
	}

	private pickNearestMatch(): number {
		const scroller = this.scroller.getScroller("y");
		const topBound = scroller ? scroller.getBoundingClientRect().top : 0;
		for (let i = 0; i < this.matches.length; i++) {
			const range = this.createRange(this.matches[i]);
			const rect = range.getBoundingClientRect();
			if (rect.bottom >= topBound) return i;
		}
		return 0;
	}

	private createRange(match: TextMatch): Range {
		const range = activeDocument.createRange();
		range.setStart(match.node, match.start);
		range.setEnd(match.node, match.end);
		return range;
	}

	private selectAndScrollToActive(setSelection: boolean): void {
		if (this.activeIndex < 0 || this.activeIndex >= this.matches.length) return;
		const range = this.createRange(this.matches[this.activeIndex]);
		const rect = range.getBoundingClientRect();
		const scroller = this.scroller.getScroller("y");
		if (scroller && rect.height > 0) {
			const sRect = scroller.getBoundingClientRect();
			if (rect.top < sRect.top || rect.bottom > sRect.bottom) {
				const delta =
					rect.top + rect.height / 2 - (sRect.top + sRect.height / 2);
				scroller.scrollBy({
					top: delta,
					behavior: "instant" as ScrollBehavior,
				});
			}
		}
		if (setSelection) {
			const sel = activeWindow.getSelection();
			if (sel) {
				sel.removeAllRanges();
				sel.addRange(range);
			}
		}
	}

	private paintHighlights(): void {
		const cssHighlights = (
			globalThis as unknown as {
				CSS?: { highlights?: Map<string, unknown> };
				Highlight?: new (...ranges: Range[]) => unknown;
			}
		);
		if (!cssHighlights.CSS?.highlights || !cssHighlights.Highlight) return;

		const allRanges: Range[] = [];
		let currentRange: Range | null = null;
		this.matches.forEach((m, i) => {
			const r = this.createRange(m);
			if (i === this.activeIndex) currentRange = r;
			else allRanges.push(r);
		});

		const map = cssHighlights.CSS.highlights;
		if (allRanges.length > 0) {
			map.set("vimium-find-all", new cssHighlights.Highlight(...allRanges));
		} else {
			map.delete("vimium-find-all");
		}
		if (currentRange) {
			map.set("vimium-find-current", new cssHighlights.Highlight(currentRange));
		} else {
			map.delete("vimium-find-current");
		}
	}

	private clearHighlights(): void {
		const highlights = (
			globalThis as unknown as { CSS?: { highlights?: Map<string, unknown> } }
		).CSS?.highlights;
		highlights?.delete("vimium-find-all");
		highlights?.delete("vimium-find-current");
	}

	private updateCountLabel(): void {
		if (!this.countEl) return;
		if (!this.inputEl?.value) {
			this.countEl.setText("");
			return;
		}
		if (this.matches.length === 0) {
			this.countEl.setText("0/0");
			return;
		}
		this.countEl.setText(`${this.activeIndex + 1}/${this.matches.length}`);
	}

	private saveHistory(query: string): void {
		this.history = [query, ...this.history.filter((q) => q !== query)].slice(
			0,
			20
		);
	}
}
