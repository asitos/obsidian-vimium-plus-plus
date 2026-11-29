import {
	App,
	FileSystemAdapter,
	MarkdownView,
	Notice,
	WorkspaceLeaf,
} from "obsidian";
import * as path from "path";
import { copyToClipboard, showYankNotice } from "./hints/hint-engine";
import { openTargetString } from "./omnibar";
import { Scroller } from "./scroll";

const { join: joinPath } = path as {
	join: (...parts: string[]) => string;
};

interface ElectronSurface {
	shell?: {
		openExternal(url: string): Promise<void>;
		openPath(fullPath: string): Promise<string>;
	};
	webFrame?: {
		getZoomLevel(): number;
		setZoomLevel(level: number): void;
	};
}

function getElectron(): ElectronSurface {
	try {
		// eslint-disable-next-line @typescript-eslint/no-var-requires
		return require("electron") as ElectronSurface;
	} catch {
		return {};
	}
}

interface LayoutNode {
	id?: string;
	type?: string;
	currentTab?: number;
	children?: LayoutNode[];
}

/**
 * Obsidian workspace, tab, split, clipboard, URI, zoom, and heading actions
 * used across Reading mode and Web viewer tabs.
 */
export class WorkspaceActions {
	private leafHistory: WorkspaceLeaf[] = [];

	constructor(
		private readonly app: App,
		private readonly scroller: Scroller
	) {}

	/** Track MRU root leaves so `^` jumps to previously visited tabs. */
	recordLeafVisit(leaf: WorkspaceLeaf | null): void {
		if (!leaf) return;
		if (leaf.getRoot() !== this.app.workspace.rootSplit) return;
		this.leafHistory = [
			leaf,
			...this.leafHistory.filter((l) => l !== leaf && this.isLeafAlive(l)),
		].slice(0, 30);
	}

	/** Repeat a command palette command `count` times. */
	repeatCommand(commandId: string, count = 1): void {
		const times = Math.max(1, Math.min(count, 50));
		for (let i = 0; i < times; i++) {
			this.app.commands.executeCommandById(commandId);
		}
	}

	/** `^`: Jump to previously visited root tab. */
	visitPreviousTab(count = 1): void {
		const active = this.app.workspace.getMostRecentLeaf();
		const candidates = this.leafHistory.filter(
			(l) => l !== active && this.isLeafAlive(l)
		);
		if (candidates.length === 0) return;
		const idx = (Math.max(1, count) - 1) % candidates.length;
		const target = candidates[idx];
		this.app.workspace.setActiveLeaf(target, { focus: true });
		void this.app.workspace.revealLeaf(target);
	}

	/** `g0`: Focus the first tab in the active tab group. */
	firstTab(count = 1): void {
		const active = this.app.workspace.getMostRecentLeaf();
		if (!active) return;
		const group = this.getTabGroupLeaves(active);
		if (group.length === 0) return;
		const target = group[Math.min(group.length - 1, Math.max(0, count - 1))];
		this.app.workspace.setActiveLeaf(target, { focus: true });
	}

	/** `g$`: Focus the last tab in the active tab group. */
	lastTab(count = 1): void {
		const active = this.app.workspace.getMostRecentLeaf();
		if (!active) return;
		const group = this.getTabGroupLeaves(active);
		if (group.length === 0) return;
		const target = group[Math.max(0, group.length - Math.max(1, count))];
		this.app.workspace.setActiveLeaf(target, { focus: true });
	}

	/** `<<` / `>>`: Move active tab left or right within its tab group. */
	async moveTab(delta: -1 | 1, count = 1): Promise<void> {
		const active = this.app.workspace.getMostRecentLeaf();
		if (!active) return;
		const layout = this.app.workspace.getLayout() as unknown as LayoutNode;
		const tabsNode = this.findTabsNodeForLeaf(layout, active);
		if (!tabsNode || !Array.isArray(tabsNode.children)) return;

		const idx = tabsNode.children.findIndex(
			(c) => c.id && this.app.workspace.getLeafById(c.id) === active
		);
		if (idx < 0) return;

		const targetIdx = Math.max(
			0,
			Math.min(tabsNode.children.length - 1, idx + delta * Math.max(1, count))
		);
		if (targetIdx === idx) return;

		const [moved] = tabsNode.children.splice(idx, 1);
		tabsNode.children.splice(targetIdx, 0, moved);
		tabsNode.currentTab = targetIdx;

		await this.app.workspace.changeLayout(layout);
		if (moved.id) {
			const fresh = this.app.workspace.getLeafById(moved.id);
			if (fresh) this.app.workspace.setActiveLeaf(fresh, { focus: true });
		}
	}

	/** `yt`: Duplicate active tab `count` times. */
	async duplicateTab(count = 1): Promise<void> {
		const active = this.app.workspace.getMostRecentLeaf();
		if (!active) return;
		const times = Math.max(1, Math.min(count, 20));
		for (let i = 0; i < times; i++) {
			await this.app.workspace.duplicateLeaf(active, "tab");
		}
	}

	/** `W`: Move active tab to a popout window. */
	moveTabToNewWindow(): void {
		const active = this.app.workspace.getMostRecentLeaf();
		if (!active) return;
		try {
			this.app.workspace.moveLeafToPopout(active);
		} catch (err) {
			new Notice(
				`Unable to move tab to window: ${
					err instanceof Error ? err.message : String(err)
				}`
			);
		}
	}

	/** `<a-p>` / `gp`: Toggle pin on active tab. */
	togglePinTab(): void {
		const active = this.app.workspace.getMostRecentLeaf();
		if (!active) return;
		active.togglePinned();
		const pinned = active.getViewState().pinned;
		new Notice(pinned ? "Tab pinned" : "Tab unpinned");
	}

	/** Close unpinned tabs to the left, right, or all other tabs in the group. */
	closeTabsRelative(direction: "left" | "right" | "other"): void {
		const active = this.app.workspace.getMostRecentLeaf();
		if (!active) return;
		const group = this.getTabGroupLeaves(active);
		const activeIdx = group.indexOf(active);
		if (activeIdx < 0) return;

		for (let i = 0; i < group.length; i++) {
			const leaf = group[i];
			if (leaf === active || leaf.getViewState().pinned) continue;
			const shouldClose =
				(direction === "left" && i < activeIdx) ||
				(direction === "right" && i > activeIdx) ||
				(direction === "other" && i !== activeIdx);
			if (shouldClose) leaf.detach();
		}
	}

	/** `gf`: Cycle to the next visible split pane. */
	cyclePane(count = 1): void {
		const visible = this.getVisibleRootLeaves();
		if (visible.length <= 1) return;
		const active = this.app.workspace.getMostRecentLeaf();
		const idx = active ? visible.indexOf(active) : -1;
		const nextIdx = (Math.max(0, idx) + Math.max(1, count)) % visible.length;
		this.app.workspace.setActiveLeaf(visible[nextIdx], { focus: true });
	}

	/** `gF`: Focus the primary (top-left) visible pane. */
	focusMainPane(): void {
		const visible = this.getVisibleRootLeaves();
		if (visible.length > 0) {
			this.app.workspace.setActiveLeaf(visible[0], { focus: true });
		}
	}

	/** `gh` / `gj` / `gk` / `gl`: Focus split pane spatially. */
	focusPaneDirection(direction: "left" | "down" | "up" | "right"): void {
		const active = this.app.workspace.getMostRecentLeaf();
		if (!active) return;
		const activeRect = active.view?.containerEl?.getBoundingClientRect();
		if (!activeRect) return;
		const ax = activeRect.left + activeRect.width / 2;
		const ay = activeRect.top + activeRect.height / 2;

		let bestLeaf: WorkspaceLeaf | null = null;
		let bestScore = Infinity;

		for (const leaf of this.getVisibleRootLeaves()) {
			if (leaf === active) continue;
			const rect = leaf.view.containerEl.getBoundingClientRect();
			const cx = rect.left + rect.width / 2;
			const cy = rect.top + rect.height / 2;
			const dx = cx - ax;
			const dy = cy - ay;

			let primary = 0;
			let ortho = 0;
			if (direction === "left" && dx < -10) {
				primary = -dx;
				ortho = Math.abs(dy);
			} else if (direction === "right" && dx > 10) {
				primary = dx;
				ortho = Math.abs(dy);
			} else if (direction === "up" && dy < -10) {
				primary = -dy;
				ortho = Math.abs(dx);
			} else if (direction === "down" && dy > 10) {
				primary = dy;
				ortho = Math.abs(dx);
			} else {
				continue;
			}

			const score = primary + ortho * 2;
			if (score < bestScore) {
				bestScore = score;
				bestLeaf = leaf;
			}
		}

		if (bestLeaf) {
			this.app.workspace.setActiveLeaf(bestLeaf, { focus: true });
		}
	}

	/** `zi` / `zo` / `z0`: Zoom the active Obsidian window. */
	zoom(direction: "in" | "out" | "reset", count = 1): void {
		const cmd =
			direction === "in"
				? "window:zoom-in"
				: direction === "out"
					? "window:zoom-out"
					: "window:reset-zoom";
		const times = direction === "reset" ? 1 : Math.max(1, Math.min(count, 10));
		let handled = false;
		for (let i = 0; i < times; i++) {
			handled = this.app.commands.executeCommandById(cmd) || handled;
		}
		if (handled) return;

		const { webFrame } = getElectron();
		if (!webFrame) return;
		if (direction === "reset") {
			webFrame.setZoomLevel(0);
		} else {
			const delta = (direction === "in" ? 0.5 : -0.5) * times;
			webFrame.setZoomLevel(webFrame.getZoomLevel() + delta);
		}
	}

	/** `yy`: Copy vault-relative file path for the active note. */
	async copyCurrentPath(): Promise<void> {
		const file = this.app.workspace.getActiveFile();
		if (!file) {
			new Notice("No active file to yank.");
			return;
		}
		if (await copyToClipboard(file.path)) showYankNotice(file.path);
	}

	/** `yu`: Copy `obsidian://open` URI for the active note. */
	async copyCurrentUri(): Promise<void> {
		const file = this.app.workspace.getActiveFile();
		if (!file) {
			new Notice("No active file to yank.");
			return;
		}
		const vault = encodeURIComponent(this.app.vault.getName());
		const fileParam = encodeURIComponent(file.path);
		const uri = `obsidian://open?vault=${vault}&file=${fileParam}`;
		if (await copyToClipboard(uri)) showYankNotice(uri);
	}

	/** `p` / `P`: Read clipboard and open URL, Obsidian URI, or note path. */
	async openCopiedTarget(
		newTab: boolean,
		webviewNavigate?: (url: string, newTab: boolean) => boolean
	): Promise<void> {
		let text = "";
		try {
			text = (await navigator.clipboard.readText()).trim();
		} catch {
			new Notice("Unable to read clipboard.");
			return;
		}
		if (!text) {
			new Notice("Clipboard is empty.");
			return;
		}
		openTargetString(this.app, text, newTab, webviewNavigate);
	}

	/** `gx`: Open active note/file in system default app, or external URL in browser. */
	openExternalUrl(url: string): void {
		if (!/^https?:\/\//i.test(url)) return;
		const { shell } = getElectron();
		if (shell?.openExternal) {
			void shell.openExternal(url);
			return;
		}
		window.open(url);
	}

	openCurrentFileExternally(): void {
		const file = this.app.workspace.getActiveFile();
		if (!file) {
			new Notice("No active file to open externally.");
			return;
		}
		if (typeof this.app.openWithDefaultApp === "function") {
			this.app.openWithDefaultApp(file.path);
			return;
		}
		const adapter = this.app.vault.adapter;
		const { shell } = getElectron();
		if (adapter instanceof FileSystemAdapter && shell?.openPath) {
			void shell.openPath(joinPath(adapter.getBasePath(), file.path));
			return;
		}
		new Notice("Cannot open file externally on this platform.");
	}

	/** `gs`: Toggle raw Markdown source mode vs Reading view. */
	async toggleViewSource(): Promise<void> {
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (!view) return;
		const state = view.leaf.getViewState();
		if (state.type !== "markdown") return;
		const isRawSource =
			state.state?.mode === "source" && state.state?.source === true;
		state.state = isRawSource
			? { ...state.state, mode: "preview", source: false }
			: { ...state.state, mode: "source", source: true };
		await view.leaf.setViewState(state);
	}

	/** `r` / `R`: Rerender active Reading view. */
	rerenderActiveNote(): void {
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (view?.getMode() === "preview") {
			view.previewMode.rerender(true);
		}
	}

	/** `gu` / `gU`: Reveal active file in explorer (or collapse tree on root). */
	goUpObsidian(toRoot: boolean): void {
		if (toRoot) {
			this.app.commands.executeCommandById("file-explorer:collapse-all");
			return;
		}
		this.app.commands.executeCommandById("file-explorer:reveal-active-file");
	}

	/** `]h` / `[h` / `]]` / `[[`: Jump to next/previous heading in Reading view. */
	jumpHeading(direction: 1 | -1, count = 1): boolean {
		const scroller = this.scroller.getScroller("y");
		if (!scroller) return false;
		const headings = Array.from(
			scroller.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6")
		).filter((h) => h.offsetHeight > 0);
		if (headings.length === 0) return false;

		const scrollerTop = scroller.getBoundingClientRect().top;
		const candidates =
			direction > 0
				? headings.filter(
						(h) => h.getBoundingClientRect().top > scrollerTop + 8
					)
				: headings
						.filter((h) => h.getBoundingClientRect().top < scrollerTop - 4)
						.reverse();

		if (candidates.length === 0) return false;
		const picked =
			candidates[Math.min(Math.max(1, count) - 1, candidates.length - 1)];
		const delta = picked.getBoundingClientRect().top - scrollerTop - 12;
		scroller.scrollBy({ top: delta, behavior: "instant" as ScrollBehavior });
		return true;
	}

	/** `gi`: Focus the first visible text input in the active leaf or document. */
	focusFirstInput(count = 1): void {
		const leafRoot =
			this.app.workspace.getMostRecentLeaf()?.view?.containerEl ??
			activeDocument.body;
		const selector =
			'input:not([type="hidden"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="checkbox"]):not([type="radio"]):not([disabled]):not([readonly]), textarea:not([disabled]):not([readonly]), [contenteditable="true"], [contenteditable=""]';

		const collect = (root: ParentNode): HTMLElement[] =>
			Array.from(root.querySelectorAll<HTMLElement>(selector)).filter((el) => {
				const rect = el.getBoundingClientRect();
				return (
					rect.width > 0 &&
					rect.height > 0 &&
					rect.bottom >= 0 &&
					rect.top <= activeWindow.innerHeight
				);
			});

		let inputs = collect(leafRoot);
		if (inputs.length === 0 && leafRoot !== activeDocument.body) {
			inputs = collect(activeDocument.body);
		}
		if (inputs.length === 0) {
			new Notice("No inputs to focus.");
			return;
		}
		const target =
			inputs[Math.min(Math.max(1, count) - 1, inputs.length - 1)];
		target.focus();
		if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
			target.select();
		}
	}

	// ---- helpers ------------------------------------------------------------

	private isLeafAlive(leaf: WorkspaceLeaf): boolean {
		return Boolean(leaf.parent && leaf.view?.containerEl?.isConnected);
	}

	private getTabGroupLeaves(active: WorkspaceLeaf): WorkspaceLeaf[] {
		const parent = active.parent as unknown as { children?: unknown };
		if (Array.isArray(parent?.children)) {
			const leaves = parent.children.filter(
				(c): c is WorkspaceLeaf => c instanceof WorkspaceLeaf
			);
			if (leaves.length > 0) return leaves;
		}
		const layout = this.app.workspace.getLayout() as unknown as LayoutNode;
		const tabsNode = this.findTabsNodeForLeaf(layout, active);
		if (!tabsNode?.children) return [];
		return tabsNode.children
			.map((c) => (c.id ? this.app.workspace.getLeafById(c.id) : null))
			.filter((l): l is WorkspaceLeaf => l !== null);
	}

	private findTabsNodeForLeaf(
		node: LayoutNode | undefined,
		target: WorkspaceLeaf
	): LayoutNode | null {
		if (!node) return null;
		if (node.type === "tabs" && Array.isArray(node.children)) {
			const found = node.children.some(
				(c) => c.id && this.app.workspace.getLeafById(c.id) === target
			);
			if (found) return node;
		}
		if (Array.isArray(node.children)) {
			for (const child of node.children) {
				const hit = this.findTabsNodeForLeaf(child, target);
				if (hit) return hit;
			}
		}
		for (const key of ["main", "left", "right", "floating"] as const) {
			const sub = (node as Record<string, unknown>)[key];
			if (sub && typeof sub === "object") {
				const hit = this.findTabsNodeForLeaf(sub as LayoutNode, target);
				if (hit) return hit;
			}
		}
		return null;
	}

	private getVisibleRootLeaves(): WorkspaceLeaf[] {
		const leaves: { leaf: WorkspaceLeaf; rect: DOMRect }[] = [];
		this.app.workspace.iterateRootLeaves((leaf) => {
			const rect = leaf.view?.containerEl?.getBoundingClientRect();
			if (rect && rect.width > 0 && rect.height > 0) {
				leaves.push({ leaf, rect });
			}
		});
		leaves.sort((a, b) => {
			const rowDiff = Math.round(a.rect.top / 20) - Math.round(b.rect.top / 20);
			return rowDiff !== 0 ? rowDiff : a.rect.left - b.rect.left;
		});
		return leaves.map((entry) => entry.leaf);
	}
}
