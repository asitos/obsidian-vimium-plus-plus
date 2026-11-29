import { App, Notice, Platform } from "obsidian";
import { VimiumSettings } from "../settings";
import { generateHintStrings } from "./labels";

export type HintMode = "click" | "new-tab" | "queue" | "copy-url" | "copy-text";

interface Hint {
	label: string;
	el: HTMLElement;
	marker: HTMLElement;
}

/**
 * Copy text to system clipboard with textarea fallback, returning true if written.
 */
export async function copyToClipboard(text: string): Promise<boolean> {
	try {
		await navigator.clipboard.writeText(text);
		return true;
	} catch {
		const ta = activeDocument.createElement("textarea");
		ta.value = text;
		ta.style.position = "fixed";
		ta.style.opacity = "0";
		activeDocument.body.appendChild(ta);
		ta.focus();
		ta.select();
		try {
			return activeDocument.execCommand("copy");
		} finally {
			ta.remove();
		}
	}
}

export function showYankNotice(text: string): void {
	const cleaned = text.replace(/\s+/g, " ").trim();
	const preview = cleaned.length > 48 ? `${cleaned.slice(0, 45)}...` : cleaned;
	new Notice(`Yanked: ${preview}`);
}

/**
 * Renders Vimium-style click hints over visible, clickable elements and routes
 * typed characters to activate, open, queue, or yank the matching target.
 */
export class HintEngine {
	private container: HTMLElement | null = null;
	private hints: Hint[] = [];
	private typed = "";
	private mode: HintMode = "click";
	private remaining = 1;

	constructor(
		private readonly app: App,
		private readonly settings: VimiumSettings,
		private readonly onStateChange: () => void
	) {}

	get active(): boolean {
		return this.container !== null;
	}

	/** Collect targets, render markers, and enter hint capture. */
	show(mode: HintMode | boolean = "click", count = 1): void {
		const resolvedMode: HintMode =
			typeof mode === "boolean" ? (mode ? "new-tab" : "click") : mode;
		this.hide();
		this.mode = resolvedMode;
		this.remaining = Math.max(1, count);

		const targets = this.collectTargets(resolvedMode);
		if (targets.length === 0) {
			if (resolvedMode === "copy-url") new Notice("No links to yank.");
			else if (resolvedMode === "copy-text") new Notice("No link text to yank.");
			this.onStateChange();
			return;
		}

		const labels = generateHintStrings(targets.length, this.settings.hintChars);

		const container = activeDocument.body.createDiv({
			cls: "vimium-hint-container",
		});
		container.style.setProperty(
			"--vimium-hint-font-size",
			`${this.settings.hintFontSize}px`
		);
		this.container = container;
		this.typed = "";

		targets.forEach((el, i) => {
			const label = labels[i];
			const rect = el.getBoundingClientRect();
			const marker = container.createSpan({ cls: "vimium-hint-marker" });
			marker.dataset.label = label;
			marker.setText(label);
			marker.style.left = `${Math.max(0, rect.left)}px`;
			marker.style.top = `${Math.max(0, rect.top)}px`;
			this.hints.push({ label, el, marker });
		});

		this.onStateChange();
	}

	/** Remove markers and reset state. */
	hide(): void {
		this.container?.remove();
		this.container = null;
		this.hints = [];
		this.typed = "";
	}

	/**
	 * Feed a keydown to the active hint session. Returns true if the event was
	 * consumed (caller should preventDefault/stopPropagation).
	 */
	handleKey(e: KeyboardEvent): boolean {
		if (!this.active) return false;

		if (e.key === "Escape") {
			this.cancel();
			return true;
		}

		if (e.key === "Backspace") {
			this.typed = this.typed.slice(0, -1);
			this.refilter();
			return true;
		}

		if (e.ctrlKey || e.metaKey || e.altKey) {
			return false;
		}

		// Only single printable letters are hint input.
		if (e.key.length !== 1 || !/[a-zA-Z]/.test(e.key)) {
			return false;
		}

		const ch = e.key.toLowerCase();
		const candidate = this.typed + ch;
		const stillMatches = this.hints.some((h) => h.label.startsWith(candidate));
		if (!stillMatches) {
			return true;
		}

		this.typed = candidate;
		const exact = this.hints.find((h) => h.label === this.typed);
		if (exact) {
			const effectiveMode: HintMode =
				this.mode === "click" && e.shiftKey ? "new-tab" : this.mode;
			this.activate(exact.el, effectiveMode);
			return true;
		}

		this.refilter();
		return true;
	}

	private cancel(): void {
		this.hide();
		this.onStateChange();
	}

	private refilter(): void {
		for (const hint of this.hints) {
			const matches = hint.label.startsWith(this.typed);
			hint.marker.toggleClass("vimium-hint-filtered", !matches);
			if (matches && this.typed.length > 0) {
				hint.marker.empty();
				hint.marker.createSpan({
					cls: "vimium-hint-typed",
					text: this.typed,
				});
				hint.marker.appendText(hint.label.slice(this.typed.length));
			} else {
				hint.marker.setText(hint.label);
			}
		}
	}

	private activate(el: HTMLElement, mode: HintMode): void {
		const sessionMode = this.mode;
		const nextRemaining = this.remaining - 1;
		this.hide();

		if (mode === "copy-url") {
			const value = this.extractLinkValue(el);
			if (value) {
				void copyToClipboard(value).then((ok) => {
					if (ok) showYankNotice(value);
					else new Notice("Failed to copy to clipboard.");
				});
			} else {
				new Notice("No link to yank.");
			}
		} else if (mode === "copy-text") {
			const text = el.textContent?.trim() ?? "";
			if (text) {
				void copyToClipboard(text).then((ok) => {
					if (ok) showYankNotice(text);
					else new Notice("Failed to copy to clipboard.");
				});
			} else {
				new Notice("No text to yank.");
			}
		} else if (mode === "new-tab") {
			this.activateNewTab(el, true);
		} else if (mode === "queue") {
			this.activateNewTab(el, false);
		} else if (isTextEditableTarget(el)) {
			el.focus();
		} else {
			el.click();
		}

		if (sessionMode === "queue" || nextRemaining > 0) {
			activeWindow.requestAnimationFrame(() => {
				this.show(sessionMode, Math.max(1, nextRemaining));
			});
		} else {
			this.onStateChange();
		}
	}

	private activateNewTab(el: HTMLElement, makeActive: boolean): void {
		const linktext = el.getAttribute("data-href") ?? el.getAttribute("href");
		const isInternal =
			el.classList.contains("internal-link") ||
			el.classList.contains("markdown-embed-link") ||
			(el.tagName === "A" &&
				linktext != null &&
				!/^[a-z][a-z0-9+.-]*:/i.test(linktext) &&
				!linktext.startsWith("#"));

		if (isInternal && linktext) {
			const sourcePath = this.app.workspace.getActiveFile()?.path ?? "";
			void this.app.workspace.openLinkText(linktext, sourcePath, "tab", {
				active: makeActive,
			});
			return;
		}

		// File explorer / tree items with data-path
		const dataPath = el.getAttribute("data-path");
		if (dataPath && el.classList.contains("nav-file-title")) {
			void this.app.workspace.openLinkText(dataPath, "", "tab", {
				active: makeActive,
			});
			return;
		}

		const prevLeaf = !makeActive
			? this.app.workspace.getMostRecentLeaf()
			: null;
		el.dispatchEvent(
			new MouseEvent("click", {
				bubbles: true,
				cancelable: true,
				view: activeWindow,
				ctrlKey: !Platform.isMacOS,
				metaKey: Platform.isMacOS,
			})
		);
		if (prevLeaf && this.app.workspace.getMostRecentLeaf() !== prevLeaf) {
			this.app.workspace.setActiveLeaf(prevLeaf, { focus: true });
		}
	}

	/** Extract copyable URL, resolved vault path, file path, or tag from an element. */
	private extractLinkValue(el: HTMLElement): string | null {
		const dataPath = el.getAttribute("data-path");
		if (dataPath) return dataPath;

		const rawHref = el.getAttribute("href");
		const dataHref = el.getAttribute("data-href");

		if (el.classList.contains("tag") && (rawHref || el.textContent)) {
			return (rawHref || el.textContent || "").trim() || null;
		}

		if (
			el.classList.contains("internal-link") ||
			el.classList.contains("markdown-embed-link") ||
			dataHref
		) {
			const target = (dataHref ?? rawHref ?? "").trim();
			if (!target) return null;
			const hashIdx = target.indexOf("#");
			const notePart = hashIdx >= 0 ? target.slice(0, hashIdx) : target;
			const subpath = hashIdx >= 0 ? target.slice(hashIdx) : "";
			const sourcePath = this.app.workspace.getActiveFile()?.path ?? "";
			if (!notePart) {
				return sourcePath ? `${sourcePath}${subpath}` : subpath;
			}
			const resolved = this.app.metadataCache.getFirstLinkpathDest(
				notePart,
				sourcePath
			);
			return resolved ? `${resolved.path}${subpath}` : target;
		}

		if (rawHref) {
			if (/^javascript:/i.test(rawHref)) return null;
			if (/^mailto:/i.test(rawHref)) return rawHref.slice(7);
			if (rawHref.startsWith("#")) return rawHref;
			const abs = (el as HTMLAnchorElement).href;
			if (abs && !abs.startsWith("app://obsidian.md/")) return abs;
			return rawHref;
		}

		return null;
	}

	private collectTargets(mode: HintMode): HTMLElement[] {
		const seen = new Set<Element>();
		const targets: HTMLElement[] = [];

		for (const selector of this.settings.selectors) {
			let matches: NodeListOf<Element>;
			try {
				matches = activeDocument.querySelectorAll(selector);
			} catch {
				continue;
			}
			matches.forEach((node) => {
				if (!node.instanceOf(HTMLElement)) return;
				if (seen.has(node)) return;
				if (!isVisible(node)) return;
				if (mode === "copy-url" && !this.extractLinkValue(node)) return;
				if (mode === "copy-text" && !(node.textContent?.trim())) return;
				seen.add(node);
				targets.push(node);
			});
		}

		return targets;
	}
}

function isTextEditableTarget(el: HTMLElement): boolean {
	const tag = el.tagName;
	if (tag === "TEXTAREA" || tag === "SELECT") return true;
	if (el.isContentEditable) return true;
	if (tag === "INPUT") {
		const type = (el as HTMLInputElement).type;
		return !/^(button|submit|reset|checkbox|radio|file|image|color|range)$/.test(
			type
		);
	}
	return false;
}

function isVisible(el: HTMLElement): boolean {
	if (
		typeof el.checkVisibility === "function" &&
		!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
	) {
		return false;
	}
	const rect = el.getBoundingClientRect();
	if (rect.width === 0 || rect.height === 0) return false;
	if (
		rect.bottom < 0 ||
		rect.right < 0 ||
		rect.top > activeWindow.innerHeight ||
		rect.left > activeWindow.innerWidth
	) {
		return false;
	}
	const style = activeWindow.getComputedStyle(el);
	if (
		style.visibility === "hidden" ||
		style.display === "none" ||
		style.opacity === "0"
	) {
		return false;
	}
	return true;
}
