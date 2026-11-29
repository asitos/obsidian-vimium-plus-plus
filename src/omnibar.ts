import {
	App,
	BookmarkItem,
	SuggestModal,
	WorkspaceLeaf,
	prepareFuzzySearch,
} from "obsidian";

/** One openable entry in the omnibar: a bookmark, recent file, vault note, or URL. */
export interface OmniItem {
	title: string;
	/** Path or URL, shown muted under the title and used for deduping. */
	detail: string;
	open: (newTab: boolean) => void;
}

/**
 * Open a URL, wikilink, or vault path in Obsidian (or external browser for http/https).
 * When `webviewNavigate` is provided and target is http(s) in current tab, navigate
 * the active Web viewer instead of spawning an external window.
 */
export function openTargetString(
	app: App,
	rawTarget: string,
	newTab: boolean,
	webviewNavigate?: (url: string, newTab: boolean) => boolean
): boolean {
	const trimmed = rawTarget.trim();
	if (!trimmed) return false;

	if (/^([a-z][a-z0-9+.-]*:\/\/|www\.)/i.test(trimmed)) {
		const url = trimmed.startsWith("www.") ? `https://${trimmed}` : trimmed;
		if (/^https?:\/\//i.test(url) && webviewNavigate?.(url, newTab)) {
			return true;
		}
		window.open(url);
		return true;
	}

	// Strip [[wikilink|alias]] or [[wikilink]] syntax if pasted.
	let linktext = trimmed;
	const wikiMatch = linktext.match(/^\[\[([^\]|]+)(?:\|[^\]]*)?\]\]$/);
	if (wikiMatch) linktext = wikiMatch[1];

	const sourcePath = app.workspace.getActiveFile()?.path ?? "";
	void app.workspace.openLinkText(linktext, sourcePath, newTab);
	return true;
}

/** Flatten the Bookmarks core plugin's tree into openable items. */
export function collectBookmarkItems(app: App): OmniItem[] {
	const instance = app.internalPlugins.getEnabledPluginById("bookmarks");
	if (!instance) return [];

	const out: OmniItem[] = [];
	const walk = (items: BookmarkItem[]): void => {
		for (const item of items) {
			if (item.type === "group") {
				walk(item.items ?? []);
			} else if (item.type === "file" && item.path) {
				const linktext = item.path + (item.subpath ?? "");
				out.push({
					title: item.title || linktext,
					detail: linktext,
					open: (newTab) =>
						void app.workspace.openLinkText(linktext, "", newTab),
				});
			} else if (item.type === "url" && item.url) {
				const url = item.url;
				out.push({
					title: item.title || url,
					detail: url,
					open: () => window.open(url),
				});
			}
		}
	};
	walk(instance.items);
	return out;
}

/** Recently opened files, as history entries for the omnibar. */
export function collectRecentFileItems(app: App): OmniItem[] {
	return app.workspace.getLastOpenFiles().map((path) => ({
		title: path.replace(/\.md$/, ""),
		detail: path,
		open: (newTab: boolean) =>
			void app.workspace.openLinkText(path, "", newTab),
	}));
}

/** All files in the vault, for full Vimium-style `o`/`O` navigation. */
export function collectVaultFileItems(app: App): OmniItem[] {
	return app.vault.getFiles().map((file) => ({
		title: file.basename,
		detail: file.path,
		open: (newTab: boolean) =>
			void app.workspace.openLinkText(file.path, "", newTab),
	}));
}

/** Collect all deduplicated omnibar items: bookmarks -> recent files -> vault files. */
export function collectAllOmniItems(
	app: App,
	webviewNavigate?: (url: string, newTab: boolean) => boolean
): OmniItem[] {
	const items = collectBookmarkItems(app);
	const seen = new Set(items.map((i) => i.detail));
	for (const list of [collectRecentFileItems(app), collectVaultFileItems(app)]) {
		for (const item of list) {
			if (seen.has(item.detail)) continue;
			seen.add(item.detail);
			items.push(item);
		}
	}
	if (webviewNavigate) {
		return items.map((item) =>
			/^https?:\/\//i.test(item.detail)
				? {
						...item,
						open: (newTab: boolean) => {
							if (!webviewNavigate(item.detail, newTab)) {
								window.open(item.detail);
							}
						},
					}
				: item
		);
	}
	return items;
}

/**
 * Fuzzy picker over openable items. With `allowUrl`, any typed query that
 * looks like a URL or note path offers a direct open action on top.
 */
export class OmniOpenModal extends SuggestModal<OmniItem> {
	constructor(
		app: App,
		private readonly items: OmniItem[],
		private readonly newTab: boolean,
		private readonly allowUrl: boolean,
		private readonly initialQuery = "",
		private readonly webviewNavigate?: (url: string, newTab: boolean) => boolean
	) {
		super(app);
		this.setPlaceholder(
			allowUrl ? "Note, bookmark, or URL…" : "Open bookmark…"
		);
	}

	onOpen(): void {
		super.onOpen();
		if (this.initialQuery) {
			this.inputEl.value = this.initialQuery;
			this.inputEl.select();
			this.inputEl.dispatchEvent(new Event("input"));
		}
	}

	getSuggestions(query: string): OmniItem[] {
		const trimmed = query.trim();
		let matches: OmniItem[];
		if (trimmed === "") {
			matches = [...this.items];
		} else {
			const fuzzy = prepareFuzzySearch(trimmed);
			matches = this.items
				.map((item) => ({
					item,
					match: fuzzy(item.title) ?? fuzzy(item.detail),
				}))
				.filter((s) => s.match !== null)
				.sort((a, b) => (b.match?.score ?? 0) - (a.match?.score ?? 0))
				.map((s) => s.item);
		}

		if (
			this.allowUrl &&
			/^([a-z][a-z0-9+.-]*:\/\/|www\.)/i.test(trimmed)
		) {
			const url = trimmed.startsWith("www.") ? `https://${trimmed}` : trimmed;
			matches.unshift({
				title: `Open URL: ${url}`,
				detail: url,
				open: (newTab) => {
					if (!this.webviewNavigate?.(url, newTab)) window.open(url);
				},
			});
		} else if (this.allowUrl && this.initialQuery && trimmed && matches.length === 0) {
			matches.push({
				title: `Open: ${trimmed}`,
				detail: trimmed,
				open: (newTab) =>
					void openTargetString(this.app, trimmed, newTab, this.webviewNavigate),
			});
		}
		return matches;
	}

	renderSuggestion(item: OmniItem, el: HTMLElement): void {
		el.createDiv({ text: item.title });
		if (item.detail !== item.title) {
			el.createDiv({ cls: "vimium-omni-detail", text: item.detail });
		}
	}

	onChooseSuggestion(item: OmniItem): void {
		item.open(this.newTab);
	}
}

interface TabEntry {
	leaf: WorkspaceLeaf;
	title: string;
	detail: string;
	isActive: boolean;
}

/** Fuzzy switcher across all open root tabs (`T`). */
export class TabSwitcherModal extends SuggestModal<TabEntry> {
	private readonly entries: TabEntry[];

	constructor(app: App) {
		super(app);
		this.setPlaceholder("Switch to open tab…");
		const active = app.workspace.getMostRecentLeaf();
		const list: TabEntry[] = [];
		app.workspace.iterateRootLeaves((leaf) => {
			const state = leaf.getViewState();
			const filePath =
				typeof state.state?.file === "string" ? state.state.file : "";
			const url =
				typeof state.state?.url === "string" ? state.state.url : "";
			const title = leaf.getDisplayText() || state.type;
			const detail = filePath || url || state.type;
			list.push({
				leaf,
				title: leaf === active ? `${title} (active)` : title,
				detail,
				isActive: leaf === active,
			});
		});
		this.entries = list;
	}

	getSuggestions(query: string): TabEntry[] {
		const trimmed = query.trim();
		if (!trimmed) return this.entries;
		const fuzzy = prepareFuzzySearch(trimmed);
		return this.entries
			.map((entry) => ({
				entry,
				match: fuzzy(entry.title) ?? fuzzy(entry.detail),
			}))
			.filter((s) => s.match !== null)
			.sort((a, b) => (b.match?.score ?? 0) - (a.match?.score ?? 0))
			.map((s) => s.entry);
	}

	renderSuggestion(entry: TabEntry, el: HTMLElement): void {
		el.createDiv({ text: entry.title });
		if (entry.detail !== entry.title) {
			el.createDiv({ cls: "vimium-omni-detail", text: entry.detail });
		}
	}

	onChooseSuggestion(entry: TabEntry): void {
		this.app.workspace.setActiveLeaf(entry.leaf, { focus: true });
		void this.app.workspace.revealLeaf(entry.leaf);
	}
}
