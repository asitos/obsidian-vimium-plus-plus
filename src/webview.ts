import { App, Notice, Platform, WorkspaceLeaf } from "obsidian";
import { copyToClipboard, showYankNotice } from "./hints/hint-engine";
import { KeyChordEngine } from "./keys";
import { ScrollPosition } from "./scroll";
import { VimiumSettings } from "./settings";
import {
	GuestAction,
	GuestHintMode,
	WebviewGuestConfig,
	initWebviewVimium,
} from "./webview-inject";

/**
 * Structural typing for Electron's `<webview>` element (no electron types import needed).
 */
export interface WebviewTag extends HTMLElement {
	executeJavaScript(code: string, userGesture?: boolean): Promise<unknown>;
	getURL?(): string;
	loadURL?(url: string): Promise<void>;
	reload?(): void;
	reloadIgnoringCache?(): void;
	setZoomLevel?(level: number): void;
	getZoomLevel?(): number;
	isAudioMuted?(): boolean;
	setAudioMuted?(muted: boolean): void;
}

function isWebview(el: Element | null | undefined): el is WebviewTag {
	return (
		!!el &&
		typeof (el as WebviewTag).executeJavaScript === "function"
	);
}

interface TrackedWebview {
	leaf: WorkspaceLeaf;
	onDomReady: () => void;
	onConsole: (e: Event) => void;
}

const MESSAGE_PREFIX = "__vimium_plus__:";

function generateNonce(): string {
	try {
		const bytes = new Uint8Array(16);
		crypto.getRandomValues(bytes);
		return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
	} catch {
		return String(Math.random()).slice(2) + String(Date.now());
	}
}

export interface WebviewHostCallbacks {
	onGuestStateChange: () => void;
	onTabAction: (action: string, count: number) => void;
	onPaneAction: (action: string, count: number) => void;
	onUiAction: (target: string, url?: string) => void;
	onOpenExternal: (url: string) => void;
	onPaste: (newTab: boolean) => void;
	onMark: (
		mode: "create" | "goto",
		ch: string,
		url: string,
		pos: ScrollPosition
	) => void;
}

/**
 * Host side of the Web viewer integration: injects `initWebviewVimium` into
 * every `<webview>`, forwards Reading-mode keys/hints, and enforces a strict
 * whitelist + per-injection nonce on guest console messages.
 */
export class WebviewBridge {
	private tracked = new Map<WebviewTag, TrackedWebview>();
	private relayWebview: WebviewTag | null = null;
	private reinjectTimer: number | null = null;
	private readonly nonce = generateNonce();

	constructor(
		private readonly app: App,
		private readonly getSettings: () => VimiumSettings,
		private readonly callbacks: WebviewHostCallbacks
	) {}

	activeWebview(): WebviewTag | null {
		if (!this.getSettings().enableWebviewIntegration) return null;
		return this.findWebview(this.app.workspace.getMostRecentLeaf());
	}

	get hintRelayActive(): boolean {
		if (!this.relayWebview) return false;
		if (this.relayWebview !== this.activeWebview()) {
			this.relayWebview = null;
			return false;
		}
		return true;
	}

	ensureAll(): void {
		if (!this.getSettings().enableWebviewIntegration) return;
		this.sweep();
		this.app.workspace.iterateAllLeaves((leaf) => {
			const webview = this.findWebview(leaf);
			if (!webview || this.tracked.has(webview)) return;
			const onDomReady = () => {
				if (this.relayWebview === webview) this.relayWebview = null;
				this.inject(webview);
			};
			const onConsole = (e: Event) => this.onConsoleMessage(webview, e);
			webview.addEventListener("dom-ready", onDomReady);
			webview.addEventListener("console-message", onConsole);
			this.tracked.set(webview, { leaf, onDomReady, onConsole });
			this.inject(webview);
		});
	}

	run(webview: WebviewTag, action: GuestAction, count = 1): void {
		void this.callGuest(
			webview,
			`.run(${JSON.stringify(action)}, ${JSON.stringify(count)})`
		);
	}

	startHints(webview: WebviewTag, mode: GuestHintMode | boolean, count = 1): void {
		this.callGuest(
			webview,
			`.startHints(${JSON.stringify(mode)}, ${JSON.stringify(count)})`
		)
			.then((rendered) => {
				if (typeof rendered === "number" && rendered > 0) {
					this.relayWebview = webview;
					webview.focus();
				}
			})
			.catch(() => {});
	}

	relayHintKey(key: string): boolean {
		const webview = this.relayWebview;
		if (!webview) return false;
		if (key !== "Escape" && key !== "Backspace" && !/^[a-zA-Z]$/.test(key)) {
			return false;
		}
		if (key === "Escape") this.relayWebview = null;
		void this.callGuest(webview, `.feedHintKey(${JSON.stringify(key)})`);
		return true;
	}

	async getUrl(webview: WebviewTag): Promise<string> {
		const direct = webview.getURL?.();
		if (direct) return direct;
		const res = await this.callGuest(webview, ".getUrl()");
		return typeof res === "string" ? res : "";
	}

	async getScroll(webview: WebviewTag): Promise<ScrollPosition | null> {
		const res = await this.callGuest(webview, ".getScroll()");
		if (
			res &&
			typeof res === "object" &&
			typeof (res as ScrollPosition).top === "number"
		) {
			return res as ScrollPosition;
		}
		return null;
	}

	setScroll(webview: WebviewTag, pos: ScrollPosition): void {
		void this.callGuest(webview, `.setScroll(${JSON.stringify(pos)})`);
	}

	navigate(webview: WebviewTag, url: string, newTab: boolean): boolean {
		if (!/^https?:\/\//i.test(url)) return false;
		if (newTab) {
			this.openUrl(webview, url, true);
			return true;
		}
		if (typeof webview.loadURL === "function") {
			void webview.loadURL(url);
			return true;
		}
		void webview.executeJavaScript(
			`window.location.href = ${JSON.stringify(url)}`,
			false
		);
		return true;
	}

	openUrl(webview: WebviewTag | null, url: unknown, active = true): void {
		if (typeof url !== "string" || url.length > 2048) return;
		if (!/^(https?:|view-source:https?:)/i.test(url)) return;
		const type = webview
			? this.tracked.get(webview)?.leaf.getViewState().type
			: "webviewer";
		if (type) {
			try {
				void this.app.workspace
					.getLeaf("tab")
					.setViewState({ type, state: { url }, active });
				return;
			} catch {
				// Fall through to window.open.
			}
		}
		window.open(url);
	}

	zoom(webview: WebviewTag, direction: "in" | "out" | "reset", count = 1): void {
		if (
			typeof webview.getZoomLevel === "function" &&
			typeof webview.setZoomLevel === "function"
		) {
			if (direction === "reset") {
				webview.setZoomLevel(0);
			} else {
				const delta = (direction === "in" ? 0.5 : -0.5) * Math.max(1, count);
				webview.setZoomLevel(webview.getZoomLevel() + delta);
			}
		}
	}

	toggleMute(webview: WebviewTag): void {
		if (
			typeof webview.isAudioMuted === "function" &&
			typeof webview.setAudioMuted === "function"
		) {
			const next = !webview.isAudioMuted();
			webview.setAudioMuted(next);
			new Notice(next ? "Tab muted" : "Tab unmuted");
		}
	}

	reload(webview: WebviewTag, hard: boolean): void {
		if (hard && typeof webview.reloadIgnoringCache === "function") {
			webview.reloadIgnoringCache();
			return;
		}
		if (typeof webview.reload === "function") {
			webview.reload();
			return;
		}
		this.run(webview, "reload");
	}

	reinjectAll(): void {
		if (this.reinjectTimer !== null) window.clearTimeout(this.reinjectTimer);
		this.reinjectTimer = window.setTimeout(() => {
			this.reinjectTimer = null;
			if (!this.getSettings().enableWebviewIntegration) return;
			this.sweep();
			for (const webview of this.tracked.keys()) this.inject(webview);
		}, 250);
	}

	setEnabled(enabled: boolean): void {
		if (enabled) this.ensureAll();
		else this.releaseAll();
	}

	destroy(): void {
		if (this.reinjectTimer !== null) {
			window.clearTimeout(this.reinjectTimer);
			this.reinjectTimer = null;
		}
		this.releaseAll();
	}

	// ---- internals ----------------------------------------------------------

	private findWebview(leaf: WorkspaceLeaf | null): WebviewTag | null {
		const el = leaf?.view?.containerEl?.querySelector("webview");
		return isWebview(el) ? el : null;
	}

	private sweep(): void {
		for (const [webview, entry] of this.tracked) {
			if (webview.isConnected) continue;
			webview.removeEventListener("dom-ready", entry.onDomReady);
			webview.removeEventListener("console-message", entry.onConsole);
			this.tracked.delete(webview);
			if (this.relayWebview === webview) this.relayWebview = null;
		}
	}

	private releaseAll(): void {
		this.relayWebview = null;
		for (const [webview, entry] of this.tracked) {
			void this.callGuest(webview, ".destroy()");
			webview.removeEventListener("dom-ready", entry.onDomReady);
			webview.removeEventListener("console-message", entry.onConsole);
		}
		this.tracked.clear();
	}

	private inject(webview: WebviewTag): void {
		const code =
			"(" +
			initWebviewVimium.toString() +
			")(" +
			JSON.stringify(this.buildConfig()) +
			");";
		webview.executeJavaScript(code, false).catch(() => {});
	}

	private callGuest(webview: WebviewTag, call: string): Promise<unknown> {
		return webview
			.executeJavaScript(
				"window.__vimiumPlusWebview && window.__vimiumPlusWebview" + call,
				false
			)
			.catch(() => undefined);
	}

	private buildConfig(): WebviewGuestConfig {
		const settings = this.getSettings();
		const keys: Record<string, GuestAction> = {
			j: "scrollDown",
			k: "scrollUp",
			h: "scrollLeft",
			l: "scrollRight",
			"<c-e>": "scrollDown",
			"<c-y>": "scrollUp",
			"<c-d>": "halfDown",
			"<c-u>": "halfUp",
			d: "halfDown",
			u: "halfUp",
			gg: "top",
			G: "bottom",
			"0": "scrollToLeft",
			$: "scrollToRight",
			zH: "scrollToLeft",
			zL: "scrollToRight",
			zh: "scrollLeft",
			zl: "scrollRight",
			zz: "center",
			f: "hints",
			F: "hintsNewTab",
			"<a-f>": "hintsQueue",
			yf: "hintsCopyUrl",
			yl: "hintsCopyText",
			H: "historyBack",
			L: "historyForward",
			gu: "goUp",
			gU: "goToRoot",
			r: "reload",
			R: "reloadHard",
			gs: "toggleViewSource",
			yy: "copyUrl",
			yu: "copyUrl",
			gx: "openExternal",
			p: "pasteCurrent",
			P: "pasteNewTab",
			"[[": "goPrevious",
			"]]": "goNext",
			gi: "focusInput",
			"/": "enterFind",
			n: "findNext",
			N: "findPrev",
			"*": "findSelected",
			"#": "findSelectedBackwards",
			v: "enterVisual",
			V: "enterVisualLine",
			m: "markCreate",
			"`": "markGoto",
			"'": "markGoto",
			J: "tabPrev",
			K: "tabNext",
			gt: "tabNext",
			gT: "tabPrev",
			"^": "tabPrevVisited",
			g0: "tabFirst",
			g$: "tabLast",
			"<<": "tabMoveLeft",
			">>": "tabMoveRight",
			t: "tabNew",
			yt: "tabDuplicate",
			x: "tabClose",
			X: "tabRestore",
			W: "tabPopout",
			"<a-p>": "tabPin",
			gp: "tabPin",
			"<a-m>": "muteToggle",
			gf: "paneNext",
			gF: "paneMain",
			gh: "paneLeft",
			gj: "paneDown",
			gk: "paneUp",
			gl: "paneRight",
			zi: "zoomIn",
			zo: "zoomOut",
			z0: "zoomReset",
			o: "omniCurrent",
			O: "omniNew",
			b: "bookmarksCurrent",
			B: "bookmarksNew",
			T: "tabSwitcher",
			":": "commandPalette",
			ge: "editUrl",
			gE: "editUrlNew",
			"?": "help",
		};
		for (const binding of settings.keyBindings) {
			if (binding.key && binding.commandId) delete keys[binding.key];
		}
		for (const cmd of settings.terminalCommands) {
			if (cmd.key && cmd.command) delete keys[cmd.key];
		}
		return {
			scrollStep: settings.scrollStep,
			hintChars: settings.hintChars,
			hintFontSize: settings.hintFontSize,
			chordTimeoutMs: KeyChordEngine.CHORD_TIMEOUT_MS,
			nonce: this.nonce,
			isMac: Platform.isMacOS,
			keys,
		};
	}

	private onConsoleMessage(webview: WebviewTag, e: Event): void {
		const raw = (e as Event & { message?: unknown }).message;
		if (typeof raw !== "string" || !raw.startsWith(MESSAGE_PREFIX)) return;
		let msg: Record<string, unknown>;
		try {
			msg = JSON.parse(raw.slice(MESSAGE_PREFIX.length)) as Record<
				string,
				unknown
			>;
		} catch {
			return;
		}

		const count =
			typeof msg.count === "number" && msg.count > 0 ? msg.count : 1;

		switch (msg.type) {
			case "hints":
				if (msg.active !== true && this.relayWebview === webview) {
					this.relayWebview = null;
				}
				this.callbacks.onGuestStateChange();
				break;
			case "focus-host":
				webview.blur();
				break;
			case "open-url":
				this.openUrl(webview, msg.url, msg.active !== false);
				break;
			case "tab":
				if (typeof msg.action === "string") {
					this.callbacks.onTabAction(msg.action, count);
				}
				break;
			case "pane":
				if (typeof msg.action === "string") {
					this.callbacks.onPaneAction(msg.action, count);
				}
				break;
			case "ui":
				if (typeof msg.target === "string") {
					this.callbacks.onUiAction(
						msg.target,
						typeof msg.url === "string" ? msg.url : undefined
					);
				}
				break;
			// Privileged messages require the per-session injection nonce.
			case "copy":
				if (msg.nonce === this.nonce && typeof msg.text === "string") {
					void copyToClipboard(msg.text).then((ok) => {
						if (ok) showYankNotice(msg.text as string);
					});
				}
				break;
			case "open-external":
				if (msg.nonce === this.nonce && typeof msg.url === "string") {
					this.callbacks.onOpenExternal(msg.url);
				}
				break;
			case "paste":
				if (msg.nonce === this.nonce) {
					this.callbacks.onPaste(msg.newTab === true);
				}
				break;
			case "mark":
				if (
					msg.nonce === this.nonce &&
					(msg.mode === "create" || msg.mode === "goto") &&
					typeof msg.ch === "string" &&
					typeof msg.url === "string"
				) {
					this.callbacks.onMark(msg.mode, msg.ch, msg.url, {
						top: typeof msg.top === "number" ? msg.top : 0,
						left: typeof msg.left === "number" ? msg.left : 0,
					});
				}
				break;
			case "webview-op":
				if (msg.nonce !== this.nonce) break;
				if (msg.op === "muteToggle") this.toggleMute(webview);
				else if (msg.op === "reloadHard") this.reload(webview, true);
				else if (msg.op === "zoomIn") this.zoom(webview, "in", count);
				else if (msg.op === "zoomOut") this.zoom(webview, "out", count);
				else if (msg.op === "zoomReset") this.zoom(webview, "reset", 1);
				break;
		}
	}
}
