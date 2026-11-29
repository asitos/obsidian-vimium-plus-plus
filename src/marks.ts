import { App, MarkdownView, Notice, WorkspaceLeaf } from "obsidian";
import { ScrollPosition, Scroller } from "./scroll";

const GLOBAL_MARKS_KEY = "vimium-plus-global-marks";

type MarkPendingMode = "create" | "goto" | null;

interface GlobalMark {
	kind: "file" | "url";
	target: string;
	top: number;
	left: number;
}

/**
 * Vimium-style local (`a-z`, `` ` ``, `'`) and global (`A-Z`) scroll marks.
 * Local marks live in memory per note/URL; global marks persist per vault.
 */
export class MarkManager {
	private localMarks = new Map<string, Map<string, ScrollPosition>>();
	private pending: MarkPendingMode = null;

	constructor(
		private readonly app: App,
		private readonly scroller: Scroller,
		private readonly onStateChange: () => void,
		private readonly openWebUrl?: (url: string) => void
	) {}

	get active(): boolean {
		return this.pending !== null;
	}

	beginCreate(): void {
		this.pending = "create";
		this.onStateChange();
	}

	beginGoto(): void {
		this.pending = "goto";
		this.onStateChange();
	}

	cancel(): void {
		if (!this.pending) return;
		this.pending = null;
		this.onStateChange();
	}

	/** Record current scroll offset in `` ` `` / `'` before large jumps. */
	savePreviousPosition(locationKey?: string, pos?: ScrollPosition | null): void {
		const key = locationKey ?? this.getActiveLocationKey();
		const current = pos ?? this.scroller.getPosition();
		if (!key || !current) return;
		const map = this.getLocalMap(key);
		map.set("`", current);
		map.set("'", current);
	}

	handleKey(
		token: string,
		webviewContext?: {
			url: string;
			getPos: () => Promise<ScrollPosition | null>;
			setPos: (pos: ScrollPosition) => void;
		}
	): boolean {
		if (!this.pending) return false;
		const mode = this.pending;
		this.pending = null;
		this.onStateChange();

		if (token === "Escape" || token === "<c-[>") return true;
		if (token.length !== 1) return false;

		if (mode === "create") {
			void this.createMark(token, webviewContext);
		} else {
			void this.gotoMark(token, webviewContext);
		}
		return true;
	}

	/** Handle a mark create/goto forwarded from an injected Web viewer guest. */
	applyWebMark(
		mode: "create" | "goto",
		ch: string,
		url: string,
		pos: ScrollPosition,
		setPos: (pos: ScrollPosition) => void
	): void {
		const ctx = {
			url,
			getPos: () => Promise.resolve(pos),
			setPos,
		};
		if (mode === "create") void this.createMark(ch, ctx);
		else void this.gotoMark(ch, ctx);
	}

	private async createMark(
		ch: string,
		webviewContext?: {
			url: string;
			getPos: () => Promise<ScrollPosition | null>;
		}
	): Promise<void> {
		const pos = webviewContext
			? await webviewContext.getPos()
			: this.scroller.getPosition();
		const scroll = pos ?? { top: 0, left: 0 };

		if (isGlobalMarkChar(ch)) {
			const globalMark = this.buildGlobalMark(scroll, webviewContext?.url);
			if (!globalMark) return;
			const all = this.loadGlobalMarks();
			all[ch] = globalMark;
			this.app.saveLocalStorage(GLOBAL_MARKS_KEY, all);
			new Notice(`Set global mark "${ch}"`);
			return;
		}

		const loc = webviewContext
			? baseUrl(webviewContext.url)
			: this.getActiveLocationKey();
		if (!loc) return;
		this.getLocalMap(loc).set(ch, scroll);
		new Notice(`Set local mark "${ch}"`);
	}

	private async gotoMark(
		ch: string,
		webviewContext?: {
			url: string;
			getPos: () => Promise<ScrollPosition | null>;
			setPos: (pos: ScrollPosition) => void;
		}
	): Promise<void> {
		if (isGlobalMarkChar(ch)) {
			const all = this.loadGlobalMarks();
			const mark = all[ch];
			if (!mark) {
				new Notice(`Global mark "${ch}" not set`);
				return;
			}
			await this.jumpToGlobalMark(mark);
			new Notice(`Jumped to global mark "${ch}"`);
			return;
		}

		const loc = webviewContext
			? baseUrl(webviewContext.url)
			: this.getActiveLocationKey();
		if (!loc) return;
		const map = this.localMarks.get(loc);
		const target = map?.get(ch);
		if (!target) {
			new Notice(`Local mark "${ch}" not set`);
			return;
		}

		const current = webviewContext
			? await webviewContext.getPos()
			: this.scroller.getPosition();
		if (current) this.savePreviousPosition(loc, current);

		if (webviewContext) webviewContext.setPos(target);
		else this.scroller.setPosition(target);
	}

	private async jumpToGlobalMark(mark: GlobalMark): Promise<void> {
		if (mark.kind === "url") {
			let existing: WorkspaceLeaf | null = null;
			this.app.workspace.iterateRootLeaves((leaf) => {
				if (existing) return;
				const url = leaf.getViewState().state?.url;
				if (typeof url === "string" && baseUrl(url) === mark.target) {
					existing = leaf;
				}
			});
			if (existing) {
				this.app.workspace.setActiveLeaf(existing, { focus: true });
			} else {
				this.openWebUrl?.(mark.target);
			}
			return;
		}

		let existingFileLeaf: WorkspaceLeaf | null = null;
		this.app.workspace.iterateRootLeaves((leaf) => {
			if (existingFileLeaf) return;
			const viewFile =
				leaf.view instanceof MarkdownView ? leaf.view.file?.path : null;
			const stateFile = leaf.getViewState().state?.file;
			if (viewFile === mark.target || stateFile === mark.target) {
				existingFileLeaf = leaf;
			}
		});

		if (existingFileLeaf) {
			this.app.workspace.setActiveLeaf(existingFileLeaf, { focus: true });
			this.scroller.setPosition({ top: mark.top, left: mark.left });
			return;
		}

		await this.app.workspace.openLinkText(mark.target, "", false);
		window.setTimeout(() => {
			this.scroller.setPosition({ top: mark.top, left: mark.left });
		}, 120);
	}

	private buildGlobalMark(
		pos: ScrollPosition,
		webviewUrl?: string
	): GlobalMark | null {
		if (webviewUrl) {
			return {
				kind: "url",
				target: baseUrl(webviewUrl),
				top: pos.top,
				left: pos.left,
			};
		}
		const file = this.app.workspace.getActiveFile();
		if (!file) return null;
		return {
			kind: "file",
			target: file.path,
			top: pos.top,
			left: pos.left,
		};
	}

	private getActiveLocationKey(): string | null {
		const file = this.app.workspace.getActiveFile();
		if (file) return `file:${file.path}`;
		const leaf = this.app.workspace.getMostRecentLeaf();
		return leaf ? `leaf:${leaf.getViewState().type}` : null;
	}

	private getLocalMap(loc: string): Map<string, ScrollPosition> {
		let map = this.localMarks.get(loc);
		if (!map) {
			map = new Map();
			this.localMarks.set(loc, map);
		}
		return map;
	}

	private loadGlobalMarks(): Record<string, GlobalMark> {
		const raw = this.app.loadLocalStorage(GLOBAL_MARKS_KEY);
		return raw && typeof raw === "object"
			? (raw as Record<string, GlobalMark>)
			: {};
	}
}

function isGlobalMarkChar(ch: string): boolean {
	return /^[A-Z]$/.test(ch);
}

function baseUrl(url: string): string {
	return url.split("#")[0];
}
