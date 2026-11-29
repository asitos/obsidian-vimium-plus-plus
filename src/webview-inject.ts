/**
 * Self-contained script injected into Web viewer guests (Electron `<webview>` pages).
 *
 * SERIALIZATION CONTRACT: `initWebviewVimium` is serialized with `.toString()`.
 * Zero external imports or module-scope variable references are permitted inside
 * its body. Stick to ES2018 syntax so esbuild does not emit runtime helpers.
 */

export type GuestHintMode =
	| "click"
	| "new-tab"
	| "queue"
	| "copy-url"
	| "copy-text";

export type GuestAction =
	| "scrollDown"
	| "scrollUp"
	| "scrollLeft"
	| "scrollRight"
	| "halfDown"
	| "halfUp"
	| "top"
	| "bottom"
	| "scrollToLeft"
	| "scrollToRight"
	| "center"
	| "hints"
	| "hintsNewTab"
	| "hintsQueue"
	| "hintsCopyUrl"
	| "hintsCopyText"
	| "historyBack"
	| "historyForward"
	| "goUp"
	| "goToRoot"
	| "reload"
	| "reloadHard"
	| "toggleViewSource"
	| "copyUrl"
	| "openExternal"
	| "pasteCurrent"
	| "pasteNewTab"
	| "goPrevious"
	| "goNext"
	| "focusInput"
	| "enterFind"
	| "findNext"
	| "findPrev"
	| "findSelected"
	| "findSelectedBackwards"
	| "enterVisual"
	| "enterVisualLine"
	| "markCreate"
	| "markGoto"
	| "tabNext"
	| "tabPrev"
	| "tabFirst"
	| "tabLast"
	| "tabPrevVisited"
	| "tabMoveLeft"
	| "tabMoveRight"
	| "tabNew"
	| "tabDuplicate"
	| "tabClose"
	| "tabRestore"
	| "tabPin"
	| "tabPopout"
	| "muteToggle"
	| "paneNext"
	| "paneMain"
	| "paneLeft"
	| "paneDown"
	| "paneUp"
	| "paneRight"
	| "zoomIn"
	| "zoomOut"
	| "zoomReset"
	| "omniCurrent"
	| "omniNew"
	| "bookmarksCurrent"
	| "bookmarksNew"
	| "tabSwitcher"
	| "commandPalette"
	| "editUrl"
	| "editUrlNew"
	| "help";

export interface WebviewGuestConfig {
	scrollStep: number;
	hintChars: string;
	hintFontSize: number;
	chordTimeoutMs: number;
	nonce: string;
	isMac: boolean;
	keys: Record<string, GuestAction>;
}

interface GuestHint {
	label: string;
	el: HTMLElement;
	marker: HTMLElement;
}

interface GuestController {
	version: number;
	run(action: GuestAction, count?: number): void;
	startHints(mode: GuestHintMode | boolean, count?: number): number;
	feedHintKey(key: string): boolean;
	getScroll(): { top: number; left: number };
	setScroll(pos: { top: number; left: number }): void;
	getUrl(): string;
	destroy(): void;
}

export function initWebviewVimium(config: WebviewGuestConfig): void {
	const FLAG = "__vimiumPlusWebview";
	const win = window as unknown as Record<string, unknown>;

	const prev = win[FLAG] as GuestController | undefined;
	if (prev && typeof prev.destroy === "function") {
		try {
			prev.destroy();
		} catch {
			// Ignore broken prior state.
		}
	}

	function send(msg: Record<string, unknown>, privileged = false): void {
		try {
			const payload = privileged
				? Object.assign({}, msg, { nonce: config.nonce })
				: msg;
			console.log("__vimium_plus__:" + JSON.stringify(payload));
		} catch {
			// Best-effort bridge.
		}
	}

	function copyText(text: string): void {
		try {
			if (navigator.clipboard && navigator.clipboard.writeText) {
				void navigator.clipboard.writeText(text);
			}
		} catch {
			// Host fallback handles copy via nonce-authenticated message.
		}
		send({ type: "copy", text }, true);
	}

	// ---- focus / editable detection ---------------------------------------
	function deepActiveElement(): Element | null {
		let el: Element | null = document.activeElement;
		while (el && el.shadowRoot && el.shadowRoot.activeElement) {
			el = el.shadowRoot.activeElement;
		}
		return el;
	}

	function isEditable(el: Element | null): boolean {
		if (!el) return false;
		const tag = el.tagName;
		if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
		return (el as HTMLElement).isContentEditable === true;
	}

	// ---- key normalization -------------------------------------------------
	const MODIFIER_KEYS: Record<string, boolean> = {
		Shift: true,
		Control: true,
		Alt: true,
		Meta: true,
		OS: true,
		AltGraph: true,
	};
	const NAMED_ALIASES: Record<string, string> = {
		ArrowLeft: "left",
		ArrowUp: "up",
		ArrowRight: "right",
		ArrowDown: "down",
		" ": "space",
	};
	const US_CODES: Record<string, [string, string]> = {
		Backquote: ["`", "~"],
		Minus: ["-", "_"],
		Equal: ["=", "+"],
		Backslash: ["\\", "|"],
		IntlBackslash: ["\\", "|"],
		BracketLeft: ["[", "{"],
		BracketRight: ["]", "}"],
		Semicolon: [";", ":"],
		Quote: ["'", '"'],
		Comma: [",", "<"],
		Period: [".", ">"],
		Slash: ["/", "?"],
		Space: [" ", " "],
		Digit0: ["0", ")"],
		Digit1: ["1", "!"],
		Digit2: ["2", "@"],
		Digit3: ["3", "#"],
		Digit4: ["4", "$"],
		Digit5: ["5", "%"],
		Digit6: ["6", "^"],
		Digit7: ["7", "&"],
		Digit8: ["8", "*"],
		Digit9: ["9", "("],
	};

	function normalizeKey(e: KeyboardEvent): string | null {
		if (MODIFIER_KEYS[e.key]) return null;
		let raw = e.key;
		if (config.isMac && e.altKey && e.code && e.code.indexOf("Numpad") !== 0) {
			if (e.code.indexOf("Key") === 0 && e.code.length === 4) {
				const ch = e.code.slice(3);
				raw = e.shiftKey ? ch.toUpperCase() : ch.toLowerCase();
			} else if (US_CODES[e.code]) {
				raw = e.shiftKey ? US_CODES[e.code][1] : US_CODES[e.code][0];
			}
		}
		if (!raw) return null;
		if (!e.altKey && !e.ctrlKey && !e.metaKey) return raw;

		let keyPart = NAMED_ALIASES[raw] || raw;
		if (keyPart.length === 1) {
			keyPart = e.shiftKey ? keyPart.toUpperCase() : keyPart.toLowerCase();
		} else {
			keyPart = keyPart.toLowerCase();
		}
		const mods: string[] = [];
		if (e.altKey) mods.push("a");
		if (e.ctrlKey) mods.push("c");
		if (e.metaKey) mods.push("m");
		if (e.shiftKey && keyPart.length > 1) mods.push("s");
		return "<" + mods.concat(keyPart).join("-") + ">";
	}

	// ---- scrolling ----------------------------------------------------------
	let cachedScrollRoot: Element | null = null;

	function isScrollable(el: Element, axis: "x" | "y"): boolean {
		const style = window.getComputedStyle(el);
		if (axis === "x") {
			if (el.scrollWidth <= el.clientWidth + 8) return false;
			return style.overflowX === "auto" || style.overflowX === "scroll";
		}
		if (el.scrollHeight <= el.clientHeight + 8) return false;
		return style.overflowY === "auto" || style.overflowY === "scroll";
	}

	function getScrollRoot(axis: "x" | "y" = "y"): Element {
		const root = document.scrollingElement || document.documentElement;
		if (root) {
			if (axis === "y" && root.scrollHeight > root.clientHeight + 4) return root;
			if (axis === "x" && root.scrollWidth > root.clientWidth + 4) return root;
		}
		if (
			cachedScrollRoot &&
			cachedScrollRoot.isConnected &&
			isScrollable(cachedScrollRoot, axis)
		) {
			return cachedScrollRoot;
		}
		const all = document.querySelectorAll("*");
		const limit = Math.min(all.length, 2000);
		let best: Element | null = null;
		let bestArea = 0;
		for (let i = 0; i < limit; i++) {
			const el = all[i];
			if (!isScrollable(el, axis)) continue;
			const rect = el.getBoundingClientRect();
			const area = rect.width * rect.height;
			if (area > bestArea) {
				bestArea = area;
				best = el;
			}
		}
		if (best && axis === "y") cachedScrollRoot = best;
		return best || root || document.body;
	}

	function scrollByXY(dx: number, dy: number, axis: "x" | "y" = "y"): void {
		getScrollRoot(axis).scrollBy({ left: dx, top: dy, behavior: "instant" });
	}

	function scrollHalfPage(direction: 1 | -1, count: number): void {
		const el = getScrollRoot("y");
		el.scrollBy({
			top: (direction * el.clientHeight * count) / 2,
			behavior: "instant",
		});
	}

	function scrollToEnd(
		axis: "x" | "y",
		target: "start" | "end",
		count = 1
	): void {
		const el = getScrollRoot(axis);
		if (axis === "y") {
			const top =
				target === "start"
					? count > 1
						? Math.max(0, (count - 1) * config.scrollStep)
						: 0
					: el.scrollHeight;
			el.scrollTo({ top, behavior: "instant" });
		} else {
			el.scrollTo({
				left: target === "start" ? 0 : el.scrollWidth,
				behavior: "instant",
			});
		}
	}

	function centerScroll(): void {
		const el = getScrollRoot("y");
		const sel = window.getSelection();
		if (sel && sel.rangeCount > 0 && !sel.isCollapsed) {
			const rect = sel.getRangeAt(0).getBoundingClientRect();
			if (rect.height > 0) {
				el.scrollBy({
					top: rect.top + rect.height / 2 - window.innerHeight / 2,
					behavior: "instant",
				});
				return;
			}
		}
		el.scrollTo({
			top: Math.max(0, (el.scrollHeight - el.clientHeight) / 2),
			behavior: "instant",
		});
	}

	// ---- hint labels --------------------------------------------------------
	function generateHintStrings(count: number, chars: string): string[] {
		const seen: Record<string, boolean> = {};
		const unique: string[] = [];
		for (const ch of chars.split("")) {
			if (!seen[ch]) {
				seen[ch] = true;
				unique.push(ch);
			}
		}
		const alphabet = unique.length > 1 ? unique : ["s", "a", "d", "f"];
		if (count <= 0) return [];

		const hints: string[] = [""];
		let offset = 0;
		while (hints.length - offset < count || hints.length === 1) {
			const hint = hints[offset++];
			for (const ch of alphabet) hints.push(ch + hint);
		}
		return hints
			.slice(offset, offset + count)
			.map((s) => s.split("").reverse().join(""))
			.sort();
	}

	const HINT_SELECTORS = [
		"a[href]",
		"area[href]",
		"button",
		"input",
		"select",
		"textarea",
		"summary",
		"[onclick]",
		'[role="button"]',
		'[role="link"]',
		'[role="tab"]',
		'[role="menuitem"]',
		'[contenteditable=""]',
		'[contenteditable="true"]',
	].join(", ");

	function isVisible(el: HTMLElement): boolean {
		const rect = el.getBoundingClientRect();
		if (rect.width === 0 || rect.height === 0) return false;
		if (
			rect.bottom < 0 ||
			rect.right < 0 ||
			rect.top > window.innerHeight ||
			rect.left > window.innerWidth
		) {
			return false;
		}
		const style = window.getComputedStyle(el);
		return (
			style.visibility !== "hidden" &&
			style.display !== "none" &&
			style.opacity !== "0"
		);
	}

	function extractUrl(el: HTMLElement): string | null {
		const link = el.closest("a[href], area[href]") as
			| HTMLAnchorElement
			| HTMLAreaElement
			| null;
		if (!link || !link.href) return null;
		if (/^javascript:/i.test(link.href)) return null;
		return link.href.indexOf("mailto:") === 0 ? link.href.slice(7) : link.href;
	}

	function collectTargets(mode: GuestHintMode): HTMLElement[] {
		const targets: HTMLElement[] = [];
		const selector =
			mode === "copy-url" ? "a[href], area[href]" : HINT_SELECTORS;
		document.querySelectorAll(selector).forEach((node) => {
			if (!(node instanceof HTMLElement)) return;
			if ((node as unknown as { disabled?: boolean }).disabled === true) return;
			if (!isVisible(node)) return;
			if (mode === "copy-url" && !extractUrl(node)) return;
			if (mode === "copy-text" && !(node.textContent || "").trim()) return;
			targets.push(node);
		});
		return targets;
	}

	const MARKER_STYLE: Partial<CSSStyleDeclaration> = {
		position: "fixed",
		display: "inline-block",
		padding: "0 3px",
		border: "1px solid #c08a00",
		borderRadius: "3px",
		background: "linear-gradient(#fff785, #ffc542)",
		color: "#302505",
		fontFamily: "monospace",
		fontSize: config.hintFontSize + "px",
		fontWeight: "700",
		lineHeight: "1.4",
		textTransform: "uppercase",
		boxShadow: "0 2px 4px rgba(0, 0, 0, 0.3)",
		whiteSpace: "nowrap",
		pointerEvents: "none",
	};

	interface HintSession {
		container: HTMLElement;
		hints: GuestHint[];
		typed: string;
		mode: GuestHintMode;
		remaining: number;
	}
	let hintSession: HintSession | null = null;

	function renderMarkerText(hint: GuestHint, typed: string): void {
		hint.marker.textContent = "";
		if (typed.length > 0 && hint.label.indexOf(typed) === 0) {
			const typedSpan = document.createElement("span");
			typedSpan.textContent = typed;
			typedSpan.style.color = "#d4a017";
			typedSpan.style.opacity = "0.55";
			hint.marker.appendChild(typedSpan);
			hint.marker.appendChild(
				document.createTextNode(hint.label.slice(typed.length))
			);
		} else {
			hint.marker.textContent = hint.label;
		}
	}

	function refilterHints(): void {
		if (!hintSession) return;
		for (const hint of hintSession.hints) {
			const matches = hint.label.indexOf(hintSession.typed) === 0;
			hint.marker.style.display = matches ? "inline-block" : "none";
			renderMarkerText(hint, matches ? hintSession.typed : "");
		}
	}

	function endHints(): void {
		if (!hintSession) return;
		hintSession.container.remove();
		hintSession = null;
		send({ type: "hints", active: false });
	}

	function startHints(modeArg: GuestHintMode | boolean, count = 1): number {
		const mode: GuestHintMode =
			typeof modeArg === "boolean"
				? modeArg
					? "new-tab"
					: "click"
				: modeArg;
		if (hintSession) {
			hintSession.container.remove();
			hintSession = null;
		}
		const targets = collectTargets(mode);
		if (targets.length === 0) return 0;

		const labels = generateHintStrings(targets.length, config.hintChars);
		const container = document.createElement("div");
		container.setAttribute("data-vimium-plus-hints", "");
		Object.assign(container.style, {
			position: "fixed",
			inset: "0",
			pointerEvents: "none",
			zIndex: "2147483647",
		});

		const hints: GuestHint[] = [];
		targets.forEach((el, i) => {
			const rect = el.getBoundingClientRect();
			const marker = document.createElement("span");
			Object.assign(marker.style, MARKER_STYLE);
			marker.style.left = Math.max(0, rect.left) + "px";
			marker.style.top = Math.max(0, rect.top) + "px";
			const hint: GuestHint = { label: labels[i], el, marker };
			renderMarkerText(hint, "");
			container.appendChild(marker);
			hints.push(hint);
		});

		(document.body || document.documentElement).appendChild(container);
		hintSession = {
			container,
			hints,
			typed: "",
			mode,
			remaining: Math.max(1, count),
		};
		send({ type: "hints", active: true });
		return targets.length;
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

	function activateHint(
		el: HTMLElement,
		effectiveMode: GuestHintMode,
		sessionMode: GuestHintMode,
		remaining: number
	): void {
		endHints();
		if (effectiveMode === "copy-url") {
			const url = extractUrl(el);
			if (url) copyText(url);
		} else if (effectiveMode === "copy-text") {
			const text = (el.textContent || "").trim();
			if (text) copyText(text);
		} else if (effectiveMode === "new-tab" || effectiveMode === "queue") {
			const url = extractUrl(el);
			if (url && /^https?:\/\//i.test(url)) {
				send({
					type: "open-url",
					url,
					active: effectiveMode === "new-tab",
				});
			} else {
				el.click();
			}
		} else if (isTextEditableTarget(el)) {
			el.focus();
		} else {
			el.click();
		}

		if (sessionMode === "queue" || remaining > 1) {
			window.requestAnimationFrame(() => {
				startHints(sessionMode, Math.max(1, remaining - 1));
			});
		}
	}

	function feedHintKey(key: string): boolean {
		if (!hintSession) return false;
		if (key === "Escape") {
			endHints();
			return true;
		}
		if (key === "Backspace") {
			hintSession.typed = hintSession.typed.slice(0, -1);
			refilterHints();
			return true;
		}
		if (key.length !== 1 || !/[a-zA-Z]/.test(key)) return false;

		const shiftFinal = key !== key.toLowerCase();
		const candidate = hintSession.typed + key.toLowerCase();
		const stillMatches = hintSession.hints.some(
			(h) => h.label.indexOf(candidate) === 0
		);
		if (!stillMatches) return true;

		hintSession.typed = candidate;
		const exact = hintSession.hints.find((h) => h.label === candidate);
		if (exact) {
			const eff: GuestHintMode =
				hintSession.mode === "click" && shiftFinal
					? "new-tab"
					: hintSession.mode;
			activateHint(exact.el, eff, hintSession.mode, hintSession.remaining);
			return true;
		}
		refilterHints();
		return true;
	}

	// ---- pagination & focusInput -------------------------------------------
	function followRelative(rel: "prev" | "next"): void {
		const linkEl = document.querySelector(
			`link[rel="${rel}"], a[rel="${rel}"], area[rel="${rel}"]`
		) as HTMLLinkElement | HTMLAnchorElement | null;
		if (linkEl && linkEl.href) {
			if (linkEl.tagName.toLowerCase() === "link") {
				window.location.href = linkEl.href;
			} else {
				linkEl.click();
			}
			return;
		}
		const patterns =
			rel === "prev"
				? ["prev", "previous", "back", "older", "<", "←", "«"]
				: ["next", "more", "newer", "forward", ">", "→", "»"];
		const candidates = Array.from(
			document.querySelectorAll<HTMLElement>("a, button, [role='link']")
		);
		for (let i = candidates.length - 1; i >= 0; i--) {
			const el = candidates[i];
			const style = window.getComputedStyle(el);
			if (style.display === "none" || style.visibility === "hidden") continue;
			const label = (
				el.innerText ||
				el.getAttribute("aria-label") ||
				el.getAttribute("title") ||
				""
			)
				.trim()
				.toLowerCase();
			if (!label || label.length > 32) continue;
			for (const p of patterns) {
				if (label === p || label.indexOf(p) >= 0) {
					el.click();
					return;
				}
			}
		}
	}

	function focusInput(count: number): void {
		const sel =
			'input:not([type="hidden"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="checkbox"]):not([type="radio"]):not([disabled]):not([readonly]), textarea:not([disabled]):not([readonly]), [contenteditable="true"], [contenteditable=""]';
		const visible: HTMLElement[] = [];
		document.querySelectorAll<HTMLElement>(sel).forEach((el) => {
			if (isVisible(el)) visible.push(el);
		});
		if (visible.length === 0) return;
		const target =
			visible[Math.min(Math.max(1, count) - 1, visible.length - 1)];
		target.focus();
		if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
			target.select();
		}
	}

	function goUpUrl(toRoot: boolean, count: number): void {
		if (toRoot) {
			window.location.href = window.location.origin;
			return;
		}
		let url = window.location.href;
		if (url.endsWith("/")) url = url.slice(0, -1);
		const parts = url.split("/");
		if (parts.length > 3) {
			window.location.href = parts
				.slice(0, Math.max(3, parts.length - Math.max(1, count)))
				.join("/");
		}
	}

	// ---- scoped guest find mode --------------------------------------------
	interface GuestMatch {
		node: Text;
		start: number;
		end: number;
	}
	let findHud: HTMLElement | null = null;
	let findHighlightLayer: HTMLElement | null = null;
	let findLastQuery = "";
	let findHistory: string[] = [];
	let findMatches: GuestMatch[] = [];
	let findIndex = -1;
	let findInitialScroll: { top: number; left: number } | null = null;

	function parseFindRegex(raw: string): RegExp | null {
		let isRegex = false;
		const parsed = raw.replace(
			/(\\{1,2})([rR]?)/g,
			(m, slashes: string, flag: string) => {
				if (!flag || slashes.length !== 1) return m;
				if (flag === "r") isRegex = true;
				else if (flag === "R") isRegex = false;
				return "";
			}
		);
		if (!parsed) return null;
		const ignoreCase = !/[A-Z]/.test(parsed);
		const src = isRegex
			? parsed
			: parsed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
		try {
			return new RegExp(src, "g" + (ignoreCase ? "i" : ""));
		} catch {
			return null;
		}
	}

	function clearFindOverlays(): void {
		if (findHighlightLayer) {
			findHighlightLayer.remove();
			findHighlightLayer = null;
		}
	}

	function collectGuestMatches(query: string): void {
		findMatches = [];
		const regex = parseFindRegex(query);
		if (!regex || !document.body) return;
		const walker = document.createTreeWalker(
			document.body,
			NodeFilter.SHOW_TEXT
		);
		let node: Node | null;
		while ((node = walker.nextNode())) {
			const textNode = node as Text;
			const parent = textNode.parentElement;
			if (!parent) continue;
			if (
				parent.closest(
					"[data-vimium-plus-hints], [data-vimium-plus-find], script, style"
				)
			) {
				continue;
			}
			const style = window.getComputedStyle(parent);
			if (style.display === "none" || style.visibility === "hidden") continue;
			regex.lastIndex = 0;
			let m: RegExpExecArray | null;
			while ((m = regex.exec(textNode.data)) !== null) {
				if (m[0].length === 0) {
					regex.lastIndex++;
					continue;
				}
				findMatches.push({
					node: textNode,
					start: m.index,
					end: m.index + m[0].length,
				});
			}
		}
	}

	function paintGuestFindOverlays(selectMatch: boolean): void {
		clearFindOverlays();
		if (findMatches.length === 0) return;

		if (findIndex >= 0 && findIndex < findMatches.length) {
			const active = findMatches[findIndex];
			const range = document.createRange();
			range.setStart(active.node, active.start);
			range.setEnd(active.node, active.end);
			const rect = range.getBoundingClientRect();
			if (rect.top < 0 || rect.bottom > window.innerHeight) {
				getScrollRoot("y").scrollBy({
					top: rect.top + rect.height / 2 - window.innerHeight / 2,
					behavior: "instant",
				});
			}
			if (selectMatch) {
				const sel = window.getSelection();
				if (sel) {
					sel.removeAllRanges();
					sel.addRange(range);
				}
			}
		}

		const layer = document.createElement("div");
		layer.setAttribute("data-vimium-plus-find", "");
		Object.assign(layer.style, {
			position: "fixed",
			inset: "0",
			pointerEvents: "none",
			zIndex: "2147483646",
		});
		const maxPaint = Math.min(findMatches.length, 250);
		for (let i = 0; i < maxPaint; i++) {
			const m = findMatches[i];
			const r = document.createRange();
			r.setStart(m.node, m.start);
			r.setEnd(m.node, m.end);
			const rects = r.getClientRects();
			for (let j = 0; j < rects.length; j++) {
				const rc = rects[j];
				if (
					rc.width === 0 ||
					rc.height === 0 ||
					rc.bottom < 0 ||
					rc.top > window.innerHeight
				) {
					continue;
				}
				const box = document.createElement("div");
				Object.assign(box.style, {
					position: "fixed",
					left: rc.left + "px",
					top: rc.top + "px",
					width: rc.width + "px",
					height: rc.height + "px",
					background:
						i === findIndex
							? "rgba(255, 150, 50, 0.55)"
							: "rgba(255, 225, 0, 0.35)",
					borderRadius: "2px",
					pointerEvents: "none",
				});
				layer.appendChild(box);
			}
		}
		document.documentElement.appendChild(layer);
		findHighlightLayer = layer;
	}

	function closeFindHud(restoreScroll: boolean): void {
		if (findHud) {
			findHud.remove();
			findHud = null;
		}
		clearFindOverlays();
		if (restoreScroll && findInitialScroll) {
			const root = getScrollRoot("y");
			root.scrollTo({
				top: findInitialScroll.top,
				left: findInitialScroll.left,
				behavior: "instant",
			});
		}
		findInitialScroll = null;
	}

	function openFindHud(): void {
		closeFindHud(false);
		const root = getScrollRoot("y");
		findInitialScroll = { top: root.scrollTop, left: root.scrollLeft };
		let histIdx = -1;

		const hud = document.createElement("div");
		hud.setAttribute("data-vimium-plus-find", "");
		Object.assign(hud.style, {
			position: "fixed",
			right: "14px",
			bottom: "10px",
			display: "flex",
			alignItems: "center",
			gap: "6px",
			padding: "4px 8px",
			background: "#1e1e1e",
			color: "#f0f0f0",
			border: "1px solid #555",
			borderRadius: "6px",
			fontFamily: "monospace",
			fontSize: "13px",
			zIndex: "2147483647",
			boxShadow: "0 4px 12px rgba(0,0,0,0.4)",
		});

		const slash = document.createElement("span");
		slash.textContent = "/";
		const input = document.createElement("input");
		input.type = "text";
		Object.assign(input.style, {
			background: "transparent",
			border: "none",
			outline: "none",
			color: "#fff",
			fontFamily: "monospace",
			fontSize: "13px",
			width: "220px",
		});
		const countEl = document.createElement("span");
		Object.assign(countEl.style, { color: "#aaa", fontSize: "12px" });

		hud.appendChild(slash);
		hud.appendChild(input);
		hud.appendChild(countEl);
		document.documentElement.appendChild(hud);
		findHud = hud;

		const runQuery = (q: string) => {
			if (!q) {
				findMatches = [];
				findIndex = -1;
				clearFindOverlays();
				countEl.textContent = "";
				return;
			}
			collectGuestMatches(q);
			findIndex = findMatches.length > 0 ? 0 : -1;
			paintGuestFindOverlays(false);
			countEl.textContent =
				findMatches.length > 0
					? findIndex + 1 + "/" + findMatches.length
					: "0/0";
		};

		input.addEventListener("input", () => runQuery(input.value));
		input.addEventListener("keydown", (e) => {
			if (e.key === "Escape") {
				e.preventDefault();
				e.stopPropagation();
				closeFindHud(true);
				return;
			}
			if (e.key === "Enter") {
				e.preventDefault();
				e.stopPropagation();
				if (input.value) {
					findLastQuery = input.value;
					findHistory = [
						findLastQuery,
						...findHistory.filter((x) => x !== findLastQuery),
					].slice(0, 20);
				}
				const back = e.shiftKey;
				closeFindHud(false);
				if (back) runFindNext(true, 1);
				else if (findMatches.length > 0) paintGuestFindOverlays(true);
				clearFindOverlays();
				return;
			}
			if (e.key === "ArrowUp" && findHistory.length > 0) {
				e.preventDefault();
				histIdx = Math.min(findHistory.length - 1, histIdx + 1);
				input.value = findHistory[histIdx];
				runQuery(input.value);
			} else if (e.key === "ArrowDown" && histIdx >= 0) {
				e.preventDefault();
				histIdx--;
				input.value = histIdx >= 0 ? findHistory[histIdx] : "";
				runQuery(input.value);
			}
		});
		input.focus();
	}

	function runFindNext(backwards: boolean, count: number): void {
		if (!findLastQuery) return;
		collectGuestMatches(findLastQuery);
		if (findMatches.length === 0) return;
		const step = (backwards ? -1 : 1) * Math.max(1, count);
		if (findIndex < 0) {
			findIndex = backwards ? findMatches.length - 1 : 0;
		} else {
			findIndex =
				(((findIndex + step) % findMatches.length) + findMatches.length) %
				findMatches.length;
		}
		paintGuestFindOverlays(true);
		clearFindOverlays();
	}

	function runFindSelected(backwards: boolean, count: number): void {
		const txt = (window.getSelection()?.toString() || "").trim();
		if (!txt) return;
		findLastQuery = txt;
		findIndex = -1;
		runFindNext(backwards, count);
	}

	// ---- guest visual & caret mode -----------------------------------------
	let visualMode: "none" | "caret" | "visual" | "line" = "none";
	let visualPendingG = false;

	function enterGuestVisual(lineMode: boolean): void {
		const sel = window.getSelection();
		if (!sel) return;
		visualPendingG = false;
		if (sel.rangeCount === 0 || sel.type === "None") {
			const walker = document.createTreeWalker(
				document.body || document.documentElement,
				NodeFilter.SHOW_TEXT
			);
			let node: Node | null;
			while ((node = walker.nextNode())) {
				const t = node as Text;
				if (!t.data.trim()) continue;
				const p = t.parentElement;
				if (!p || !isVisible(p)) continue;
				const idx = t.data.search(/\S/);
				if (idx < 0) continue;
				const r = document.createRange();
				r.setStart(t, idx);
				r.setEnd(t, idx);
				sel.removeAllRanges();
				sel.addRange(r);
				break;
			}
		}
		if (sel.rangeCount === 0) return;
		if (lineMode) {
			visualMode = "line";
			sel.modify("extend", "backward", "lineboundary");
			sel.modify("extend", "forward", "lineboundary");
		} else if (sel.isCollapsed) {
			visualMode = "caret";
			sel.modify("extend", "forward", "character");
		} else {
			visualMode = "visual";
		}
	}

	function exitGuestVisual(collapse = true): void {
		if (visualMode === "none") return;
		visualMode = "none";
		visualPendingG = false;
		if (collapse) {
			const sel = window.getSelection();
			if (sel && sel.rangeCount > 0 && !sel.isCollapsed) sel.collapseToStart();
		}
	}

	function handleVisualKey(key: string): boolean {
		const sel = window.getSelection();
		if (!sel || visualMode === "none") return false;
		if (key === "Escape" || key === "<c-[>") {
			exitGuestVisual(true);
			return true;
		}
		const alter = visualMode === "caret" ? "move" : "extend";
		const move = (dir: "forward" | "backward", unit: string) => {
			if (visualMode === "caret") sel.collapseToStart();
			sel.modify(alter, dir, unit);
			if (visualMode === "caret") sel.modify("extend", "forward", "character");
			else if (visualMode === "line") {
				sel.modify("extend", "forward", "lineboundary");
			}
		};
		if (visualPendingG) {
			visualPendingG = false;
			if (key === "g") {
				move("backward", "documentboundary");
				return true;
			}
		}
		switch (key) {
			case "g":
				visualPendingG = true;
				return true;
			case "h":
			case "ArrowLeft":
				move("backward", "character");
				return true;
			case "l":
			case "ArrowRight":
				move("forward", "character");
				return true;
			case "j":
			case "ArrowDown":
				move("forward", "line");
				return true;
			case "k":
			case "ArrowUp":
				move("backward", "line");
				return true;
			case "w":
			case "W":
			case "e":
				move("forward", "word");
				return true;
			case "b":
			case "B":
				move("backward", "word");
				return true;
			case "0":
			case "^":
				move("backward", "lineboundary");
				return true;
			case "$":
				move("forward", "lineboundary");
				return true;
			case "{":
				move("backward", "paragraph");
				return true;
			case "}":
				move("forward", "paragraph");
				return true;
			case "(":
				move("backward", "sentence");
				return true;
			case ")":
				move("forward", "sentence");
				return true;
			case "G":
				move("forward", "documentboundary");
				return true;
			case "o":
				if (sel.rangeCount > 0 && !sel.isCollapsed) {
					const orig = sel.getRangeAt(0).cloneRange();
					const atEnd =
						sel.focusNode === orig.endContainer &&
						sel.focusOffset === orig.endOffset;
					const col = orig.cloneRange();
					col.collapse(!atEnd);
					sel.removeAllRanges();
					sel.addRange(col);
					if (atEnd) sel.extend(orig.startContainer, orig.startOffset);
					else sel.extend(orig.endContainer, orig.endOffset);
				}
				return true;
			case "v":
				visualMode = visualMode === "caret" ? "visual" : "caret";
				return true;
			case "V":
				visualMode = "line";
				sel.modify("extend", "backward", "lineboundary");
				sel.modify("extend", "forward", "lineboundary");
				return true;
			case "c":
				sel.collapseToEnd();
				sel.modify("extend", "forward", "character");
				visualMode = "caret";
				return true;
			case "y":
			case "Enter": {
				const txt = sel.toString();
				exitGuestVisual(true);
				if (txt) copyText(txt);
				return true;
			}
			case "Y": {
				sel.modify("extend", "backward", "lineboundary");
				sel.modify("extend", "forward", "lineboundary");
				const txt = sel.toString();
				exitGuestVisual(true);
				if (txt) copyText(txt);
				return true;
			}
			case "d":
			case "<c-d>":
				scrollHalfPage(1, 1);
				return true;
			case "u":
			case "<c-u>":
				scrollHalfPage(-1, 1);
				return true;
			case "<c-y>":
				scrollByXY(0, -config.scrollStep, "y");
				return true;
			case "zz":
				centerScroll();
				return true;
			case "n":
				runFindNext(false, 1);
				return true;
			case "N":
				runFindNext(true, 1);
				return true;
			case "/":
				exitGuestVisual(false);
				openFindHud();
				return true;
		}
		return key.charAt(0) !== "<";
	}

	// ---- mark second-key capture -------------------------------------------
	let pendingMarkMode: "create" | "goto" | null = null;

	function handleMarkKey(key: string): boolean {
		if (!pendingMarkMode) return false;
		const mode = pendingMarkMode;
		pendingMarkMode = null;
		if (key === "Escape" || key === "<c-[>" || key.length !== 1) return true;
		const root = getScrollRoot("y");
		send(
			{
				type: "mark",
				mode,
				ch: key,
				url: window.location.href,
				top: root.scrollTop,
				left: root.scrollLeft,
			},
			true
		);
		return true;
	}

	// ---- actions ------------------------------------------------------------
	function runAction(action: GuestAction, count = 1): void {
		switch (action) {
			case "scrollDown":
				scrollByXY(0, config.scrollStep * count, "y");
				break;
			case "scrollUp":
				scrollByXY(0, -config.scrollStep * count, "y");
				break;
			case "scrollLeft":
				scrollByXY(-config.scrollStep * count, 0, "x");
				break;
			case "scrollRight":
				scrollByXY(config.scrollStep * count, 0, "x");
				break;
			case "halfDown":
				scrollHalfPage(1, count);
				break;
			case "halfUp":
				scrollHalfPage(-1, count);
				break;
			case "top":
				scrollToEnd("y", "start", count);
				break;
			case "bottom":
				scrollToEnd("y", "end", count);
				break;
			case "scrollToLeft":
				scrollToEnd("x", "start");
				break;
			case "scrollToRight":
				scrollToEnd("x", "end");
				break;
			case "center":
				centerScroll();
				break;
			case "hints":
				startHints("click", count);
				break;
			case "hintsNewTab":
				startHints("new-tab", count);
				break;
			case "hintsQueue":
				startHints("queue", 1);
				break;
			case "hintsCopyUrl":
				startHints("copy-url", 1);
				break;
			case "hintsCopyText":
				startHints("copy-text", 1);
				break;
			case "historyBack":
				history.go(-Math.max(1, count));
				break;
			case "historyForward":
				history.go(Math.max(1, count));
				break;
			case "goUp":
				goUpUrl(false, count);
				break;
			case "goToRoot":
				goUpUrl(true, 1);
				break;
			case "reload":
				window.location.reload();
				break;
			case "reloadHard":
				send({ type: "webview-op", op: "reloadHard" }, true);
				break;
			case "toggleViewSource": {
				const href = window.location.href;
				const next =
					href.indexOf("view-source:") === 0
						? href.slice(12)
						: "view-source:" + href;
				send({ type: "open-url", url: next, active: true });
				break;
			}
			case "copyUrl":
				copyText(window.location.href);
				break;
			case "openExternal":
				send({ type: "open-external", url: window.location.href }, true);
				break;
			case "pasteCurrent":
				send({ type: "paste", newTab: false }, true);
				break;
			case "pasteNewTab":
				send({ type: "paste", newTab: true }, true);
				break;
			case "goPrevious":
				followRelative("prev");
				break;
			case "goNext":
				followRelative("next");
				break;
			case "focusInput":
				focusInput(count);
				break;
			case "enterFind":
				openFindHud();
				break;
			case "findNext":
				runFindNext(false, count);
				break;
			case "findPrev":
				runFindNext(true, count);
				break;
			case "findSelected":
				runFindSelected(false, count);
				break;
			case "findSelectedBackwards":
				runFindSelected(true, count);
				break;
			case "enterVisual":
				enterGuestVisual(false);
				break;
			case "enterVisualLine":
				enterGuestVisual(true);
				break;
			case "markCreate":
				pendingMarkMode = "create";
				break;
			case "markGoto":
				pendingMarkMode = "goto";
				break;
			case "tabNext":
				send({ type: "tab", action: "next", count });
				break;
			case "tabPrev":
				send({ type: "tab", action: "prev", count });
				break;
			case "tabFirst":
				send({ type: "tab", action: "first", count });
				break;
			case "tabLast":
				send({ type: "tab", action: "last", count });
				break;
			case "tabPrevVisited":
				send({ type: "tab", action: "prevVisited", count });
				break;
			case "tabMoveLeft":
				send({ type: "tab", action: "moveLeft", count });
				break;
			case "tabMoveRight":
				send({ type: "tab", action: "moveRight", count });
				break;
			case "tabNew":
				send({ type: "tab", action: "new", count });
				break;
			case "tabDuplicate":
				send({ type: "tab", action: "duplicate", count });
				break;
			case "tabClose":
				send({ type: "tab", action: "close", count });
				break;
			case "tabRestore":
				send({ type: "tab", action: "restore", count });
				break;
			case "tabPin":
				send({ type: "tab", action: "pin" });
				break;
			case "tabPopout":
				send({ type: "tab", action: "popout" });
				break;
			case "muteToggle":
				send({ type: "webview-op", op: "muteToggle" }, true);
				break;
			case "paneNext":
				send({ type: "pane", action: "next", count });
				break;
			case "paneMain":
				send({ type: "pane", action: "main" });
				break;
			case "paneLeft":
				send({ type: "pane", action: "left" });
				break;
			case "paneDown":
				send({ type: "pane", action: "down" });
				break;
			case "paneUp":
				send({ type: "pane", action: "up" });
				break;
			case "paneRight":
				send({ type: "pane", action: "right" });
				break;
			case "zoomIn":
				send({ type: "webview-op", op: "zoomIn", count }, true);
				break;
			case "zoomOut":
				send({ type: "webview-op", op: "zoomOut", count }, true);
				break;
			case "zoomReset":
				send({ type: "webview-op", op: "zoomReset" }, true);
				break;
			case "omniCurrent":
				send({ type: "ui", target: "omniCurrent" });
				break;
			case "omniNew":
				send({ type: "ui", target: "omniNew" });
				break;
			case "bookmarksCurrent":
				send({ type: "ui", target: "bookmarksCurrent" });
				break;
			case "bookmarksNew":
				send({ type: "ui", target: "bookmarksNew" });
				break;
			case "tabSwitcher":
				send({ type: "ui", target: "tabSwitcher" });
				break;
			case "commandPalette":
				send({ type: "ui", target: "commandPalette" });
				break;
			case "editUrl":
				send({ type: "ui", target: "editUrl", url: window.location.href });
				break;
			case "editUrlNew":
				send({ type: "ui", target: "editUrlNew", url: window.location.href });
				break;
			case "help":
				send({ type: "ui", target: "help" });
				break;
		}
	}

	// ---- chord + count state machine ---------------------------------------
	let pendingKeys = "";
	let countBuffer = "";
	let pendingTimer: number | null = null;

	function clearPending(): void {
		pendingKeys = "";
		if (pendingTimer !== null) {
			window.clearTimeout(pendingTimer);
			pendingTimer = null;
		}
	}

	function setPending(
		candidate: string,
		exact: GuestAction | undefined,
		countSnapshot: number
	): void {
		clearPending();
		pendingKeys = candidate;
		pendingTimer = window.setTimeout(() => {
			pendingKeys = "";
			countBuffer = "";
			pendingTimer = null;
			if (exact) runAction(exact, countSnapshot);
		}, config.chordTimeoutMs);
	}

	function feedKey(key: string): boolean {
		if (key === "Escape" || key === "<c-[>") {
			if (pendingKeys || countBuffer) {
				clearPending();
				countBuffer = "";
				return true;
			}
			return false;
		}

		if (pendingKeys === "") {
			if (countBuffer.length > 0 && /^[0-9]$/.test(key)) {
				countBuffer = (countBuffer + key).slice(0, 4);
				return true;
			}
			if (countBuffer.length === 0 && /^[1-9]$/.test(key)) {
				countBuffer = key;
				return true;
			}
		}

		const hadPending = pendingKeys.length > 0;
		const candidate = pendingKeys + key;
		const exact = config.keys[candidate];
		let extendable = false;
		for (const seq in config.keys) {
			if (seq.length > candidate.length && seq.indexOf(candidate) === 0) {
				extendable = true;
				break;
			}
		}
		if (extendable) {
			const snap = countBuffer ? parseInt(countBuffer, 10) : 1;
			setPending(candidate, exact, Math.max(1, snap));
			return true;
		}
		clearPending();
		const count = countBuffer ? Math.max(1, parseInt(countBuffer, 10)) : 1;
		countBuffer = "";

		if (exact) {
			runAction(exact, count);
			return true;
		}
		if (hadPending) return feedKey(key);
		return false;
	}

	function onKeyDown(e: KeyboardEvent): void {
		if (hintSession) {
			if (feedHintKey(e.key)) {
				e.preventDefault();
				e.stopImmediatePropagation();
			}
			return;
		}
		if (findHud) return;
		if (pendingMarkMode) {
			const tok = normalizeKey(e);
			if (tok && handleMarkKey(tok)) {
				e.preventDefault();
				e.stopImmediatePropagation();
			}
			return;
		}
		if (visualMode !== "none") {
			const tok = normalizeKey(e);
			if (tok && handleVisualKey(tok)) {
				e.preventDefault();
				e.stopImmediatePropagation();
			}
			return;
		}

		const target = deepActiveElement();
		if (isEditable(target)) {
			if (e.key === "Escape") {
				(target as HTMLElement).blur();
				e.preventDefault();
				e.stopImmediatePropagation();
			}
			return;
		}

		const token = normalizeKey(e);
		if (!token) return;

		if (token === "Escape" && !pendingKeys && !countBuffer) {
			send({ type: "focus-host" });
			return;
		}

		if (feedKey(token)) {
			e.preventDefault();
			e.stopImmediatePropagation();
		}
	}

	window.addEventListener("keydown", onKeyDown, { capture: true });

	const controller: GuestController = {
		version: 2,
		run: runAction,
		startHints,
		feedHintKey,
		getScroll: () => {
			const root = getScrollRoot("y");
			return { top: root.scrollTop, left: root.scrollLeft };
		},
		setScroll: (pos) => {
			getScrollRoot("y").scrollTo({
				top: pos.top,
				left: pos.left,
				behavior: "instant",
			});
		},
		getUrl: () => window.location.href,
		destroy: () => {
			window.removeEventListener("keydown", onKeyDown, { capture: true });
			clearPending();
			endHints();
			closeFindHud(false);
			exitGuestVisual(false);
			delete win[FLAG];
		},
	};
	win[FLAG] = controller;
}
