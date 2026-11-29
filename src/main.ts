import { MarkdownView, Platform, Plugin } from "obsidian";
import { runTerminalCommand } from "./exec";
import { FindController } from "./find";
import { HelpModal } from "./help";
import { HintEngine, HintMode } from "./hints/hint-engine";
import {
	KeyChordEngine,
	SequenceTarget,
	isVimEscape,
	normalizeKeyEvent,
	tokenizeSequence,
} from "./keys";
import { MarkManager } from "./marks";
import { ModeManager } from "./mode";
import {
	OmniOpenModal,
	TabSwitcherModal,
	collectAllOmniItems,
	collectBookmarkItems,
} from "./omnibar";
import { Scroller } from "./scroll";
import {
	DEFAULT_SETTINGS,
	VimiumSettings,
	VimiumSettingTab,
} from "./settings";
import { VisualController } from "./visual";
import { WebviewBridge } from "./webview";
import { WorkspaceActions } from "./workspace-actions";

export default class VimiumPlugin extends Plugin {
	settings!: VimiumSettings;

	private modeManager!: ModeManager;
	private hintEngine!: HintEngine;
	private scroller!: Scroller;
	private actions!: WorkspaceActions;
	private marks!: MarkManager;
	private find!: FindController;
	private visual!: VisualController;
	private webviewBridge!: WebviewBridge;
	private chordEngine!: KeyChordEngine;

	private indicatorEl: HTMLElement | null = null;
	private vimInsert = false;
	private vimBoundCms = new Set<VimAwareCm>();

	private vimModeChanged = false;
	private prevVimMode: unknown = false;
	private viewModeChanged = false;
	private prevDefaultViewMode: unknown = "source";

	async onload(): Promise<void> {
		await this.loadSettings();

		this.modeManager = new ModeManager(this.app, this.settings, () =>
			this.refreshModeIndicator()
		);
		this.hintEngine = new HintEngine(this.app, this.settings, () =>
			this.refreshModeIndicator()
		);
		this.scroller = new Scroller(this.app);
		this.actions = new WorkspaceActions(this.app, this.scroller);
		this.marks = new MarkManager(
			this.app,
			this.scroller,
			() => this.refreshModeIndicator(),
			(url) => this.webviewBridge.openUrl(null, url, true)
		);
		this.find = new FindController(this.scroller, this.marks, () =>
			this.refreshModeIndicator()
		);
		this.visual = new VisualController(
			this.app,
			this.scroller,
			this.find,
			() => this.refreshModeIndicator(),
			(url, newTab) => this.navigateWebviewIfActive(url, newTab)
		);
		this.webviewBridge = new WebviewBridge(this.app, () => this.settings, {
			onGuestStateChange: () => this.refreshModeIndicator(),
			onTabAction: (action, count) => this.handleTabAction(action, count),
			onPaneAction: (action, count) => this.handlePaneAction(action, count),
			onUiAction: (target, url) => this.handleUiAction(target, url),
			onOpenExternal: (url) => this.actions.openExternalUrl(url),
			onPaste: (newTab) =>
				void this.actions.openCopiedTarget(newTab, (u, nt) =>
					this.navigateWebviewIfActive(u, nt)
				),
			onMark: (mode, ch, url, pos) => {
				const wv = this.webviewBridge.activeWebview();
				this.marks.applyWebMark(mode, ch, url, pos, (targetPos) => {
					if (wv) this.webviewBridge.setScroll(wv, targetPos);
				});
			},
		});
		this.chordEngine = new KeyChordEngine(
			() => this.sequenceTargets(),
			() => this.refreshModeIndicator()
		);

		this.applyEditorConfig();
		this.addSettingTab(new VimiumSettingTab(this.app, this));

		this.bindWindow(activeDocument);
		this.registerEvent(
			this.app.workspace.on("window-open", (win) => this.bindWindow(win.doc))
		);

		this.registerEvent(
			this.app.workspace.on("active-leaf-change", (leaf) => {
				this.chordEngine.reset();
				this.marks.cancel();
				this.visual.exit(false);
				this.find.destroy();
				this.actions.recordLeafVisit(leaf);
				this.watchVimMode();
				this.webviewBridge.ensureAll();
				this.refreshModeIndicator();
				void this.modeManager
					.forceReading(leaf)
					.then(() => this.modeManager.syncFromView());
			})
		);
		this.registerEvent(
			this.app.workspace.on("layout-change", () => {
				this.watchVimMode();
				this.webviewBridge.ensureAll();
				this.modeManager.syncFromView();
			})
		);
		this.registerEvent(
			this.app.workspace.on("file-open", () => {
				void this.modeManager.forceReading(
					this.app.workspace.getMostRecentLeaf()
				);
			})
		);

		this.registerCommands();

		this.app.workspace.onLayoutReady(() => {
			this.actions.recordLeafVisit(this.app.workspace.getMostRecentLeaf());
			this.watchVimMode();
			this.webviewBridge.ensureAll();
			this.refreshModeIndicator();
		});
	}

	onunload(): void {
		this.webviewBridge?.destroy();
		this.hintEngine?.hide();
		this.find?.destroy();
		this.visual?.exit(false);
		this.indicatorEl?.remove();
		this.indicatorEl = null;
		for (const cm of this.vimBoundCms) {
			cm.off("vim-mode-change", this.onVimModeChange);
		}
		this.vimBoundCms.clear();
		this.chordEngine?.reset();
		this.restoreEditorConfig();
	}

	// ---- settings -----------------------------------------------------------

	async loadSettings(): Promise<void> {
		const data = (await this.loadData()) as Partial<VimiumSettings> | null;
		this.settings = Object.assign({}, DEFAULT_SETTINGS, data);
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
		this.webviewBridge?.reinjectAll();
	}

	private applyEditorConfig(): void {
		if (this.settings.enableNativeVim) this.applyNativeVim(true);
		if (this.settings.forceReadingView) this.applyForceReadingView(true);
	}

	private restoreEditorConfig(): void {
		this.applyNativeVim(false);
		this.applyForceReadingView(false);
	}

	applyNativeVim(enabled: boolean): void {
		const vault = this.app.vault;
		if (enabled) {
			if (this.vimModeChanged) return;
			this.prevVimMode = vault.getConfig("vimMode") ?? false;
			this.vimModeChanged = true;
			vault.setConfig("vimMode", true);
		} else if (this.vimModeChanged) {
			this.vimModeChanged = false;
			vault.setConfig("vimMode", this.prevVimMode);
		}
	}

	applyForceReadingView(enabled: boolean): void {
		const vault = this.app.vault;
		if (enabled) {
			if (this.viewModeChanged) return;
			this.prevDefaultViewMode =
				vault.getConfig("defaultViewMode") ?? "source";
			this.viewModeChanged = true;
			vault.setConfig("defaultViewMode", "preview");
		} else if (this.viewModeChanged) {
			this.viewModeChanged = false;
			vault.setConfig("defaultViewMode", this.prevDefaultViewMode);
		}
	}

	applyWebviewIntegration(enabled: boolean): void {
		this.webviewBridge?.setEnabled(enabled);
		this.refreshModeIndicator();
	}

	private bindWindow(doc: Document): void {
		this.registerDomEvent(doc, "keydown", (e) => this.onKeyDown(e), {
			capture: true,
		});
		this.registerDomEvent(
			doc,
			"mousedown",
			() => {
				if (this.visual.active) this.visual.exit(false);
			},
			{ capture: true }
		);
	}

	// ---- commands -----------------------------------------------------------

	private registerCommands(): void {
		const cmd = (id: string, name: string, callback: () => void) =>
			this.addCommand({ id, name, callback });

		cmd("show-hints", "Show click hints", () => this.showHints("click"));
		cmd("show-hints-new-tab", "Show click hints (open in new tab)", () =>
			this.showHints("new-tab")
		);
		cmd("show-hints-queue", "Show click hints (open multiple in new tabs)", () =>
			this.showHints("queue")
		);
		cmd("copy-link-hints", "Copy link URL via hints (yf)", () =>
			this.showHints("copy-url")
		);
		cmd("copy-link-text-hints", "Copy link text via hints (yl)", () =>
			this.showHints("copy-text")
		);
		cmd("copy-current-path", "Copy current note path or page URL (yy)", () =>
			void this.copyCurrentTarget()
		);
		cmd("copy-obsidian-uri", "Copy Obsidian URI or page URL (yu)", () =>
			void this.copyCurrentUriOrUrl()
		);
		cmd("open-copied-current-tab", "Open copied link in current tab (p)", () =>
			void this.actions.openCopiedTarget(false, (u, nt) =>
				this.navigateWebviewIfActive(u, nt)
			)
		);
		cmd("open-copied-new-tab", "Open copied link in new tab (P)", () =>
			void this.actions.openCopiedTarget(true, (u, nt) =>
				this.navigateWebviewIfActive(u, nt)
			)
		);
		cmd("open-external", "Open active page or file externally (gx)", () =>
			void this.openExternally()
		);
		cmd("omnibar-current-tab", "Open omnibar in current tab (o)", () =>
			this.openOmnibar(false)
		);
		cmd("omnibar-new-tab", "Open omnibar in new tab (O)", () =>
			this.openOmnibar(true)
		);
		cmd("tab-switcher", "Switch open tabs (T)", () =>
			new TabSwitcherModal(this.app).open()
		);
		cmd("bookmark-search", "Open bookmark search (b)", () =>
			this.openBookmarkSearch(false)
		);
		cmd("bookmark-search-new-tab", "Open bookmark search in new tab (B)", () =>
			this.openBookmarkSearch(true)
		);
		cmd("duplicate-tab", "Duplicate current tab (yt)", () =>
			void this.actions.duplicateTab(1)
		);
		cmd("toggle-pin-tab", "Pin or unpin current tab", () =>
			this.actions.togglePinTab()
		);
		cmd("move-tab-left", "Move tab left (<<)", () =>
			void this.actions.moveTab(-1, 1)
		);
		cmd("move-tab-right", "Move tab right (>>)", () =>
			void this.actions.moveTab(1, 1)
		);
		cmd("move-tab-new-window", "Move tab to new window (W)", () =>
			this.actions.moveTabToNewWindow()
		);
		cmd("first-tab", "Go to first tab (g0)", () => this.actions.firstTab(1));
		cmd("last-tab", "Go to last tab (g$)", () => this.actions.lastTab(1));
		cmd("visit-previous-tab", "Go to previously visited tab (^)", () =>
			this.actions.visitPreviousTab(1)
		);
		cmd("close-tabs-left", "Close tabs on the left", () =>
			this.actions.closeTabsRelative("left")
		);
		cmd("close-tabs-right", "Close tabs on the right", () =>
			this.actions.closeTabsRelative("right")
		);
		cmd("close-other-tabs", "Close other tabs", () =>
			this.actions.closeTabsRelative("other")
		);
		cmd("focus-pane-left", "Focus split pane left (gh)", () =>
			this.actions.focusPaneDirection("left")
		);
		cmd("focus-pane-down", "Focus split pane below (gj)", () =>
			this.actions.focusPaneDirection("down")
		);
		cmd("focus-pane-up", "Focus split pane above (gk)", () =>
			this.actions.focusPaneDirection("up")
		);
		cmd("focus-pane-right", "Focus split pane right (gl)", () =>
			this.actions.focusPaneDirection("right")
		);
		cmd("next-pane", "Focus next pane (gf)", () => this.actions.cyclePane(1));
		cmd("toggle-view-source", "Toggle raw source view (gs)", () =>
			void this.actions.toggleViewSource()
		);
		cmd("enter-visual-mode", "Enter reading visual / caret mode (v)", () =>
			this.visual.enter(false)
		);
		cmd("enter-visual-line-mode", "Enter reading visual line mode (V)", () =>
			this.visual.enter(true)
		);
		cmd("find-in-view", "Find in current view (/)", () => this.find.open());
		cmd("show-help", "Show Vimium+ keybindings help (?)", () =>
			HelpModal.toggle(this.app, this.settings)
		);
		cmd("enter-editing", "Enter editing mode", () =>
			void this.modeManager.enterEditing()
		);
		cmd("return-to-reading", "Return to reading mode", () =>
			void this.modeManager.exitToReading()
		);
	}

	// ---- key routing --------------------------------------------------------

	private onKeyDown(e: KeyboardEvent): void {
		if (this.hintEngine.active) {
			if (this.hintEngine.handleKey(e)) {
				e.preventDefault();
				e.stopPropagation();
			}
			return;
		}

		if (this.webviewBridge.hintRelayActive) {
			if (this.webviewBridge.relayHintKey(e.key)) {
				e.preventDefault();
				e.stopPropagation();
			}
			return;
		}

		if (this.find.active) return;

		const webview = this.webviewBridge.activeWebview();
		if (!webview && this.modeManager.mode === "editing") {
			if (isVimEscape(e, Platform.isMacOS)) {
				if (this.modeManager.handleEditingEscape(this.vimInsert)) {
					e.preventDefault();
					e.stopPropagation();
				}
			}
			return;
		}

		if (isEditableTarget()) return;

		const token = normalizeKeyEvent(e, Platform.isMacOS);
		if (!token) return;

		if (this.marks.active) {
			const ctx = webview
				? {
						url: webview.getURL?.() ?? "",
						getPos: () => this.webviewBridge.getScroll(webview),
						setPos: (p: { top: number; left: number }) =>
							this.webviewBridge.setScroll(webview, p),
					}
				: undefined;
			if (this.marks.handleKey(token, ctx)) {
				e.preventDefault();
				e.stopPropagation();
			}
			return;
		}

		if (this.visual.active) {
			if (this.visual.handleKey(token)) {
				e.preventDefault();
				e.stopPropagation();
			}
			return;
		}

		if (this.chordEngine.feed(token)) {
			e.preventDefault();
			e.stopPropagation();
		}
	}

	private sequenceTargets(): SequenceTarget[] {
		const targets: SequenceTarget[] = [];

		for (const b of this.settings.keyBindings) {
			if (!b.key || !b.commandId) continue;
			const tokens = tokenizeSequence(b.key);
			if (tokens.length > 0) {
				targets.push({
					tokens,
					run: () => void this.app.commands.executeCommandById(b.commandId),
				});
			}
		}

		for (const cmd of this.settings.terminalCommands) {
			if (!cmd.key || !cmd.command) continue;
			const tokens = tokenizeSequence(cmd.key);
			if (tokens.length > 0) {
				targets.push({
					tokens,
					run: () => runTerminalCommand(this.app, cmd.command),
				});
			}
		}

		targets.push(...this.builtinTargets());
		return targets;
	}

	private builtinTargets(): SequenceTarget[] {
		const wv = () => this.webviewBridge.activeWebview();
		const hostOrGuest = (
			guestAction: Parameters<WebviewBridge["run"]>[1],
			hostFn: (count: number) => void
		) => (count: number) => {
			const webview = wv();
			if (webview) this.webviewBridge.run(webview, guestAction, count);
			else hostFn(count);
		};

		const seq = (s: string, run: (count: number) => void): SequenceTarget => ({
			tokens: tokenizeSequence(s),
			run,
		});

		return [
			// Scrolling & page navigation
			seq("j", hostOrGuest("scrollDown", (c) => this.scroller.lineDown(this.settings.scrollStep, c))),
			seq("k", hostOrGuest("scrollUp", (c) => this.scroller.lineUp(this.settings.scrollStep, c))),
			seq("h", hostOrGuest("scrollLeft", (c) => this.scroller.lineLeft(this.settings.scrollStep, c))),
			seq("l", hostOrGuest("scrollRight", (c) => this.scroller.lineRight(this.settings.scrollStep, c))),
			seq("<c-y>", hostOrGuest("scrollUp", (c) => this.scroller.lineUp(this.settings.scrollStep, c))),
			seq("d", hostOrGuest("halfDown", (c) => this.scroller.halfPageDown(c))),
			seq("u", hostOrGuest("halfUp", (c) => this.scroller.halfPageUp(c))),
			seq("<c-d>", hostOrGuest("halfDown", (c) => this.scroller.halfPageDown(c))),
			seq("<c-u>", hostOrGuest("halfUp", (c) => this.scroller.halfPageUp(c))),
			seq(
				"gg",
				hostOrGuest("top", (c) => {
					this.marks.savePreviousPosition();
					this.scroller.toTop(this.settings.scrollStep, c);
				})
			),
			seq(
				"G",
				hostOrGuest("bottom", () => {
					this.marks.savePreviousPosition();
					this.scroller.toBottom();
				})
			),
			seq("0", hostOrGuest("scrollToLeft", () => this.scroller.toLeft())),
			seq("$", hostOrGuest("scrollToRight", () => this.scroller.toRight())),
			seq("zH", hostOrGuest("scrollToLeft", () => this.scroller.toLeft())),
			seq("zL", hostOrGuest("scrollToRight", () => this.scroller.toRight())),
			seq("zh", hostOrGuest("scrollLeft", (c) => this.scroller.lineLeft(this.settings.scrollStep, c))),
			seq("zl", hostOrGuest("scrollRight", (c) => this.scroller.lineRight(this.settings.scrollStep, c))),
			seq("zz", hostOrGuest("center", () => this.scroller.center())),
			seq("r", () => {
				const webview = wv();
				if (webview) this.webviewBridge.reload(webview, false);
				else this.actions.rerenderActiveNote();
			}),
			seq("R", () => {
				const webview = wv();
				if (webview) this.webviewBridge.reload(webview, true);
				else this.actions.rerenderActiveNote();
			}),
			seq("yy", () => void this.copyCurrentTarget()),
			seq("yu", () => void this.copyCurrentUriOrUrl()),
			seq("p", () =>
				void this.actions.openCopiedTarget(false, (u, nt) =>
					this.navigateWebviewIfActive(u, nt)
				)
			),
			seq("P", () =>
				void this.actions.openCopiedTarget(true, (u, nt) =>
					this.navigateWebviewIfActive(u, nt)
				)
			),
			seq("gx", () => void this.openExternally()),
			seq("gi", hostOrGuest("focusInput", (c) => this.actions.focusFirstInput(c))),
			seq(
				"[[",
				hostOrGuest("goPrevious", (c) => {
					this.marks.savePreviousPosition();
					this.actions.jumpHeading(-1, c);
				})
			),
			seq(
				"]]",
				hostOrGuest("goNext", (c) => {
					this.marks.savePreviousPosition();
					this.actions.jumpHeading(1, c);
				})
			),
			seq("[h", (c) => {
				this.marks.savePreviousPosition();
				this.actions.jumpHeading(-1, c);
			}),
			seq("]h", (c) => {
				this.marks.savePreviousPosition();
				this.actions.jumpHeading(1, c);
			}),
			seq("gu", hostOrGuest("goUp", () => this.actions.goUpObsidian(false))),
			seq("gU", hostOrGuest("goToRoot", () => this.actions.goUpObsidian(true))),
			seq("gs", hostOrGuest("toggleViewSource", () => void this.actions.toggleViewSource())),
			seq("i", () => void this.modeManager.enterEditing()),

			// Link hints
			seq("f", (c) => this.showHints("click", c)),
			seq("F", (c) => this.showHints("new-tab", c)),
			seq("<a-f>", () => this.showHints("queue", 1)),
			seq("yf", () => this.showHints("copy-url", 1)),
			seq("yl", () => this.showHints("copy-text", 1)),

			// Find
			seq("/", hostOrGuest("enterFind", () => this.find.open())),
			seq("n", hostOrGuest("findNext", (c) => this.find.findNext(false, c))),
			seq("N", hostOrGuest("findPrev", (c) => this.find.findNext(true, c))),
			seq("*", hostOrGuest("findSelected", (c) => this.find.findSelected(false, c))),
			seq("#", hostOrGuest("findSelectedBackwards", (c) => this.find.findSelected(true, c))),

			// Omnibar & switchers
			seq("o", () => this.openOmnibar(false)),
			seq("O", () => this.openOmnibar(true)),
			seq("b", () => this.openBookmarkSearch(false)),
			seq("B", () => this.openBookmarkSearch(true)),
			seq("T", () => new TabSwitcherModal(this.app).open()),
			seq(":", () => this.app.commands.executeCommandById("command-palette:open")),
			seq("ge", () => void this.openEditUrl(false)),
			seq("gE", () => void this.openEditUrl(true)),

			// History
			seq("H", hostOrGuest("historyBack", (c) => this.actions.repeatCommand("app:go-back", c))),
			seq("L", hostOrGuest("historyForward", (c) => this.actions.repeatCommand("app:go-forward", c))),

			// Tabs, splits & zoom (J = prev, K = next, matching Vimium)
			seq("J", (c) => this.actions.repeatCommand("workspace:previous-tab", c)),
			seq("K", (c) => this.actions.repeatCommand("workspace:next-tab", c)),
			seq("gT", (c) => this.actions.repeatCommand("workspace:previous-tab", c)),
			seq("gt", (c) => this.actions.repeatCommand("workspace:next-tab", c)),
			seq("^", (c) => this.actions.visitPreviousTab(c)),
			seq("g0", (c) => this.actions.firstTab(c)),
			seq("g$", (c) => this.actions.lastTab(c)),
			seq("<<", (c) => void this.actions.moveTab(-1, c)),
			seq(">>", (c) => void this.actions.moveTab(1, c)),
			seq("t", (c) => this.actions.repeatCommand("workspace:new-tab", c)),
			seq("yt", (c) => void this.actions.duplicateTab(c)),
			seq("x", (c) => this.actions.repeatCommand("workspace:close", c)),
			seq("X", (c) => this.actions.repeatCommand("workspace:undo-close-pane", c)),
			seq("W", () => this.actions.moveTabToNewWindow()),
			seq("<a-p>", () => this.actions.togglePinTab()),
			seq("gp", () => this.actions.togglePinTab()),
			seq("<a-m>", () => {
				const webview = wv();
				if (webview) this.webviewBridge.toggleMute(webview);
			}),
			seq("gf", (c) => this.actions.cyclePane(c)),
			seq("gF", () => this.actions.focusMainPane()),
			seq("gh", () => this.actions.focusPaneDirection("left")),
			seq("gj", () => this.actions.focusPaneDirection("down")),
			seq("gk", () => this.actions.focusPaneDirection("up")),
			seq("gl", () => this.actions.focusPaneDirection("right")),
			seq("zi", (c) => this.zoomActive("in", c)),
			seq("zo", (c) => this.zoomActive("out", c)),
			seq("z0", () => this.zoomActive("reset", 1)),

			// Marks
			seq("m", () => this.marks.beginCreate()),
			seq("`", () => this.marks.beginGoto()),
			seq("'", () => this.marks.beginGoto()),

			// Visual & caret mode
			seq("v", hostOrGuest("enterVisual", () => this.visual.enter(false))),
			seq("V", hostOrGuest("enterVisualLine", () => this.visual.enter(true))),

			// Help
			seq("?", () => HelpModal.toggle(this.app, this.settings)),
		];
	}

	// ---- shared dispatchers -------------------------------------------------

	private showHints(mode: HintMode, count = 1): void {
		const webview = this.webviewBridge.activeWebview();
		if (webview) this.webviewBridge.startHints(webview, mode, count);
		else this.hintEngine.show(mode, count);
	}

	private async copyCurrentTarget(): Promise<void> {
		const webview = this.webviewBridge.activeWebview();
		if (webview) {
			this.webviewBridge.run(webview, "copyUrl");
			return;
		}
		await this.actions.copyCurrentPath();
	}

	private async copyCurrentUriOrUrl(): Promise<void> {
		const webview = this.webviewBridge.activeWebview();
		if (webview) {
			this.webviewBridge.run(webview, "copyUrl");
			return;
		}
		await this.actions.copyCurrentUri();
	}

	private async openExternally(): Promise<void> {
		const webview = this.webviewBridge.activeWebview();
		if (webview) {
			const url = await this.webviewBridge.getUrl(webview);
			if (url) this.actions.openExternalUrl(url);
			return;
		}
		this.actions.openCurrentFileExternally();
	}

	private zoomActive(direction: "in" | "out" | "reset", count: number): void {
		const webview = this.webviewBridge.activeWebview();
		if (webview) this.webviewBridge.zoom(webview, direction, count);
		else this.actions.zoom(direction, count);
	}

	private navigateWebviewIfActive(url: string, newTab: boolean): boolean {
		const webview = this.webviewBridge.activeWebview();
		if (!webview) return false;
		return this.webviewBridge.navigate(webview, url, newTab);
	}

	private openBookmarkSearch(newTab: boolean): void {
		new OmniOpenModal(
			this.app,
			collectBookmarkItems(this.app),
			newTab,
			false
		).open();
	}

	private openOmnibar(newTab: boolean, initialQuery = ""): void {
		const items = collectAllOmniItems(this.app, (url, nt) =>
			this.navigateWebviewIfActive(url, nt)
		);
		new OmniOpenModal(
			this.app,
			items,
			newTab,
			true,
			initialQuery,
			(url, nt) => this.navigateWebviewIfActive(url, nt)
		).open();
	}

	private async openEditUrl(newTab: boolean, prefilledUrl?: string): Promise<void> {
		let initial = prefilledUrl ?? "";
		if (!initial) {
			const webview = this.webviewBridge.activeWebview();
			if (webview) {
				initial = await this.webviewBridge.getUrl(webview);
			} else {
				initial = this.app.workspace.getActiveFile()?.path ?? "";
			}
		}
		this.openOmnibar(newTab, initial);
	}

	private handleTabAction(action: string, count: number): void {
		switch (action) {
			case "next":
				this.actions.repeatCommand("workspace:next-tab", count);
				break;
			case "prev":
				this.actions.repeatCommand("workspace:previous-tab", count);
				break;
			case "first":
				this.actions.firstTab(count);
				break;
			case "last":
				this.actions.lastTab(count);
				break;
			case "prevVisited":
				this.actions.visitPreviousTab(count);
				break;
			case "moveLeft":
				void this.actions.moveTab(-1, count);
				break;
			case "moveRight":
				void this.actions.moveTab(1, count);
				break;
			case "new":
				this.actions.repeatCommand("workspace:new-tab", count);
				break;
			case "duplicate":
				void this.actions.duplicateTab(count);
				break;
			case "close":
				this.actions.repeatCommand("workspace:close", count);
				break;
			case "restore":
				this.actions.repeatCommand("workspace:undo-close-pane", count);
				break;
			case "pin":
				this.actions.togglePinTab();
				break;
			case "popout":
				this.actions.moveTabToNewWindow();
				break;
		}
	}

	private handlePaneAction(action: string, count: number): void {
		switch (action) {
			case "next":
				this.actions.cyclePane(count);
				break;
			case "main":
				this.actions.focusMainPane();
				break;
			case "left":
				this.actions.focusPaneDirection("left");
				break;
			case "down":
				this.actions.focusPaneDirection("down");
				break;
			case "up":
				this.actions.focusPaneDirection("up");
				break;
			case "right":
				this.actions.focusPaneDirection("right");
				break;
		}
	}

	private handleUiAction(target: string, url?: string): void {
		switch (target) {
			case "omniCurrent":
				this.openOmnibar(false);
				break;
			case "omniNew":
				this.openOmnibar(true);
				break;
			case "bookmarksCurrent":
				this.openBookmarkSearch(false);
				break;
			case "bookmarksNew":
				this.openBookmarkSearch(true);
				break;
			case "tabSwitcher":
				new TabSwitcherModal(this.app).open();
				break;
			case "commandPalette":
				this.app.commands.executeCommandById("command-palette:open");
				break;
			case "editUrl":
				void this.openEditUrl(false, url);
				break;
			case "editUrlNew":
				void this.openEditUrl(true, url);
				break;
			case "help":
				HelpModal.toggle(this.app, this.settings);
				break;
		}
	}

	// ---- mode indicator -----------------------------------------------------

	refreshModeIndicator(): void {
		if (!this.settings.showModeIndicator) {
			this.indicatorEl?.remove();
			this.indicatorEl = null;
			return;
		}
		if (!this.indicatorEl) {
			this.indicatorEl = this.addStatusBarItem();
			this.indicatorEl.addClass("vimium-mode-indicator");
		}

		const resetMods = () => {
			this.indicatorEl?.toggleClass("mod-normal", false);
			this.indicatorEl?.toggleClass("mod-insert", false);
			this.indicatorEl?.toggleClass("mod-visual", false);
			this.indicatorEl?.toggleClass("mod-find", false);
		};

		if (this.marks?.active) {
			resetMods();
			this.indicatorEl.toggleClass("mod-find", true);
			this.indicatorEl.setText("MARK");
			return;
		}
		if (this.find?.active) {
			resetMods();
			this.indicatorEl.toggleClass("mod-find", true);
			this.indicatorEl.setText("FIND");
			return;
		}
		if (this.visual?.active) {
			resetMods();
			this.indicatorEl.toggleClass("mod-visual", true);
			const label =
				this.visual.mode === "line"
					? "V-LINE"
					: this.visual.mode === "caret"
						? "CARET"
						: "VISUAL";
			const pending = this.visual.pendingLabel;
			this.indicatorEl.setText(pending ? `${label} · ${pending}` : label);
			return;
		}
		if (this.webviewBridge?.activeWebview()) {
			resetMods();
			const pending = this.chordEngine?.pendingLabel;
			this.indicatorEl.setText(pending ? `WEB · ${pending}` : "WEB");
			return;
		}

		const editing = this.modeManager.mode === "editing";
		const insert = editing && this.vimInsert;
		resetMods();
		this.indicatorEl.toggleClass("mod-normal", editing && !insert);
		this.indicatorEl.toggleClass("mod-insert", insert);
		const base = insert ? "INSERT" : editing ? "NORMAL" : "READING";
		const pending = !editing ? this.chordEngine?.pendingLabel : "";
		this.indicatorEl.setText(pending ? `${base} · ${pending}` : base);
	}

	private watchVimMode(): void {
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		const cm = (
			view as unknown as {
				editMode?: { editor?: { cm?: { cm?: VimAwareCm } } };
			} | null
		)?.editMode?.editor?.cm?.cm;
		if (!cm?.on || this.vimBoundCms.has(cm)) return;
		this.vimBoundCms.add(cm);
		cm.on("vim-mode-change", this.onVimModeChange);
	}

	private readonly onVimModeChange = (modeObj?: { mode?: string }): void => {
		const insert = modeObj?.mode === "insert";
		if (insert === this.vimInsert) return;
		this.vimInsert = insert;
		this.refreshModeIndicator();
	};
}

interface VimAwareCm {
	on(
		event: "vim-mode-change",
		handler: (modeObj?: { mode?: string }) => void
	): void;
	off(
		event: "vim-mode-change",
		handler: (modeObj?: { mode?: string }) => void
	): void;
}

function isEditableTarget(): boolean {
	const el = activeDocument.activeElement as HTMLElement | null;
	if (!el) return false;
	const tag = el.tagName;
	if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
	if (el.isContentEditable) return true;
	return false;
}
