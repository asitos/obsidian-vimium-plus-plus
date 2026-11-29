export type BindGroup =
	| "navigation"
	| "hints"
	| "find"
	| "omnibar"
	| "history"
	| "tabs"
	| "marks"
	| "visual"
	| "misc";

export interface BuiltinBindSpec {
	seq: string;
	desc: string;
	group: BindGroup;
}

/**
 * Single source of truth for all built-in reading-mode keybindings.
 * Used by settings collision checks, help dialog, and chord dispatch.
 */
export const BUILTIN_SPECS: BuiltinBindSpec[] = [
	// Page navigation & scrolling
	{ seq: "j", desc: "scroll down", group: "navigation" },
	{ seq: "k", desc: "scroll up", group: "navigation" },
	{ seq: "h", desc: "scroll left", group: "navigation" },
	{ seq: "l", desc: "scroll right", group: "navigation" },
	{ seq: "<c-y>", desc: "scroll up", group: "navigation" },
	{ seq: "d", desc: "scroll half-page down", group: "navigation" },
	{ seq: "u", desc: "scroll half-page up", group: "navigation" },
	{ seq: "<c-d>", desc: "scroll half-page down", group: "navigation" },
	{ seq: "<c-u>", desc: "scroll half-page up", group: "navigation" },
	{ seq: "gg", desc: "jump to top", group: "navigation" },
	{ seq: "G", desc: "jump to bottom", group: "navigation" },
	{ seq: "0", desc: "scroll to far left", group: "navigation" },
	{ seq: "$", desc: "scroll to far right", group: "navigation" },
	{ seq: "zH", desc: "scroll to far left", group: "navigation" },
	{ seq: "zL", desc: "scroll to far right", group: "navigation" },
	{ seq: "zh", desc: "scroll left", group: "navigation" },
	{ seq: "zl", desc: "scroll right", group: "navigation" },
	{ seq: "zz", desc: "center scroll view", group: "navigation" },
	{ seq: "r", desc: "reload / rerender current view", group: "navigation" },
	{ seq: "R", desc: "hard reload current view", group: "navigation" },
	{ seq: "yy", desc: "copy current note path or page URL", group: "navigation" },
	{ seq: "yu", desc: "copy Obsidian URI or page URL", group: "navigation" },
	{ seq: "p", desc: "open copied path/URL in current tab", group: "navigation" },
	{ seq: "P", desc: "open copied path/URL in new tab", group: "navigation" },
	{ seq: "gx", desc: "open active page or file externally", group: "navigation" },
	{ seq: "gi", desc: "focus first text input", group: "navigation" },
	{ seq: "[[", desc: "previous heading / previous link", group: "navigation" },
	{ seq: "]]", desc: "next heading / next link", group: "navigation" },
	{ seq: "[h", desc: "previous heading", group: "navigation" },
	{ seq: "]h", desc: "next heading", group: "navigation" },
	{ seq: "gu", desc: "go up (reveal file or parent URL)", group: "navigation" },
	{ seq: "gU", desc: "go to root (vault or URL origin)", group: "navigation" },
	{ seq: "gs", desc: "toggle raw source view", group: "navigation" },
	{ seq: "i", desc: "enter editing mode", group: "navigation" },

	// Link hints
	{ seq: "f", desc: "open link/control in current tab", group: "hints" },
	{ seq: "F", desc: "open link/control in new tab", group: "hints" },
	{ seq: "<a-f>", desc: "open multiple links in new tabs", group: "hints" },
	{ seq: "yf", desc: "copy link URL or path to clipboard", group: "hints" },
	{ seq: "yl", desc: "copy link text to clipboard", group: "hints" },

	// Find
	{ seq: "/", desc: "find in current view", group: "find" },
	{ seq: "n", desc: "next find match", group: "find" },
	{ seq: "N", desc: "previous find match", group: "find" },
	{ seq: "*", desc: "find selected text forward", group: "find" },
	{ seq: "#", desc: "find selected text backward", group: "find" },

	// Omnibar & switchers
	{ seq: "o", desc: "omnibar in current tab", group: "omnibar" },
	{ seq: "O", desc: "omnibar in new tab", group: "omnibar" },
	{ seq: "b", desc: "open bookmark in current tab", group: "omnibar" },
	{ seq: "B", desc: "open bookmark in new tab", group: "omnibar" },
	{ seq: "T", desc: "switch between open tabs", group: "omnibar" },
	{ seq: ":", desc: "open command palette", group: "omnibar" },
	{ seq: "ge", desc: "edit current path/URL in current tab", group: "omnibar" },
	{ seq: "gE", desc: "edit current path/URL in new tab", group: "omnibar" },

	// History
	{ seq: "H", desc: "go back in history", group: "history" },
	{ seq: "L", desc: "go forward in history", group: "history" },

	// Tabs, panes & zoom
	{ seq: "J", desc: "previous tab", group: "tabs" },
	{ seq: "K", desc: "next tab", group: "tabs" },
	{ seq: "gT", desc: "previous tab", group: "tabs" },
	{ seq: "gt", desc: "next tab", group: "tabs" },
	{ seq: "^", desc: "go to previously visited tab", group: "tabs" },
	{ seq: "g0", desc: "first tab in group", group: "tabs" },
	{ seq: "g$", desc: "last tab in group", group: "tabs" },
	{ seq: "<<", desc: "move tab left", group: "tabs" },
	{ seq: ">>", desc: "move tab right", group: "tabs" },
	{ seq: "t", desc: "new tab", group: "tabs" },
	{ seq: "yt", desc: "duplicate current tab", group: "tabs" },
	{ seq: "x", desc: "close current tab", group: "tabs" },
	{ seq: "X", desc: "restore closed tab", group: "tabs" },
	{ seq: "W", desc: "move tab to new window", group: "tabs" },
	{ seq: "<a-p>", desc: "pin or unpin current tab", group: "tabs" },
	{ seq: "gp", desc: "pin or unpin current tab", group: "tabs" },
	{ seq: "<a-m>", desc: "mute or unmute web viewer tab", group: "tabs" },
	{ seq: "gf", desc: "focus next pane / frame", group: "tabs" },
	{ seq: "gF", desc: "focus main pane / top frame", group: "tabs" },
	{ seq: "gh", desc: "focus split pane left", group: "tabs" },
	{ seq: "gj", desc: "focus split pane below", group: "tabs" },
	{ seq: "gk", desc: "focus split pane above", group: "tabs" },
	{ seq: "gl", desc: "focus split pane right", group: "tabs" },
	{ seq: "zi", desc: "zoom in", group: "tabs" },
	{ seq: "zo", desc: "zoom out", group: "tabs" },
	{ seq: "z0", desc: "reset zoom", group: "tabs" },

	// Marks
	{ seq: "m", desc: "create mark (a-z local, A-Z global)", group: "marks" },
	{ seq: "`", desc: "jump to mark (`` for previous)", group: "marks" },
	{ seq: "'", desc: "jump to mark ('' for previous)", group: "marks" },

	// Visual & caret mode
	{ seq: "v", desc: "enter visual / caret mode", group: "visual" },
	{ seq: "V", desc: "enter visual line mode", group: "visual" },

	// Misc
	{ seq: "?", desc: "show keybindings help", group: "misc" },
];

export const BUILTIN_KEYS: Record<string, string> = Object.fromEntries(
	BUILTIN_SPECS.map((s) => [s.seq, s.desc])
);

const MODIFIER_KEYS = new Set([
	"Shift",
	"Control",
	"Alt",
	"Meta",
	"OS",
	"AltGraph",
]);

const NAMED_KEY_ALIASES: Record<string, string> = {
	ArrowLeft: "left",
	ArrowUp: "up",
	ArrowRight: "right",
	ArrowDown: "down",
	" ": "space",
};

const BARE_NAMED_KEYS = new Set([
	"Escape",
	"Enter",
	"Backspace",
	"Tab",
	"Delete",
	"Insert",
	"Home",
	"End",
	"PageUp",
	"PageDown",
	"ArrowLeft",
	"ArrowUp",
	"ArrowRight",
	"ArrowDown",
	"Space",
]);

const US_CODE_MAP: Record<string, [string, string]> = {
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

function resolveBaseKey(e: KeyboardEvent, isMac: boolean): string {
	let key = e.key;
	// On macOS, Alt+letter produces unicode glyphs (e.g. Option+f -> ƒ). Use
	// physical US code so <a-f>, <a-p>, <a-m> match reliably.
	if (isMac && e.altKey && e.code && !e.code.startsWith("Numpad")) {
		const code = e.code;
		if (code.startsWith("Key") && code.length === 4) {
			const letter = code.slice(3);
			key = e.shiftKey ? letter.toUpperCase() : letter.toLowerCase();
		} else if (US_CODE_MAP[code]) {
			key = e.shiftKey ? US_CODE_MAP[code][1] : US_CODE_MAP[code][0];
		}
	}
	if (!key) return "";
	return key;
}

/**
 * Normalize a KeyboardEvent into a Vimium-style key token:
 * - Single printable keys stay as-is ("j", "G", "?", "/")
 * - Bare special keys stay as event.key ("Escape", "Backspace", "ArrowDown")
 * - Modified keys become "<a-f>", "<c-d>", "<c-[>", "<s-space>", etc.
 * Returns null for standalone modifier presses.
 */
export function normalizeKeyEvent(e: KeyboardEvent, isMac: boolean): string | null {
	if (MODIFIER_KEYS.has(e.key)) return null;
	const raw = resolveBaseKey(e, isMac);
	if (!raw) return null;

	const hasMods = e.altKey || e.ctrlKey || e.metaKey;
	if (!hasMods) return raw;

	let keyPart = NAMED_KEY_ALIASES[raw] ?? raw;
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

	return `<${mods.concat(keyPart).join("-")}>`;
}

export function isVimEscape(e: KeyboardEvent, isMac: boolean): boolean {
	if (e.key === "Escape" && e.keyCode !== 229) return true;
	return normalizeKeyEvent(e, isMac) === "<c-[>";
}

/** Canonicalize a `<...>` key token into sorted lowercase modifiers. */
function canonicalizeAngleToken(inner: string): string {
	const parts = inner.split("-");
	if (parts.length === 1) {
		const single = parts[0].toLowerCase();
		if (single === "space") return " ";
		return `<${single}>`;
	}
	const keyRaw = parts[parts.length - 1];
	const mods = parts
		.slice(0, -1)
		.map((m) => m.toLowerCase())
		.sort();
	const keyPart = keyRaw.length === 1 ? keyRaw : keyRaw.toLowerCase();
	return `<${mods.concat(keyPart).join("-")}>`;
}

/**
 * Split a key sequence string into normalized key tokens.
 * Supports plain sequences ("gg", "gT"), bare key names ("ArrowDown"), and
 * Vimium angle-bracket keys ("<a-f>", "<c-d>", "<c-a>b").
 */
export function tokenizeSequence(seq: string): string[] {
	if (!seq) return [];
	if (BARE_NAMED_KEYS.has(seq)) {
		return [seq === "Space" ? " " : seq];
	}
	const tokens: string[] = [];
	let i = 0;
	while (i < seq.length) {
		if (seq[i] === "<") {
			const end = seq.indexOf(">", i + 1);
			if (end > i + 1) {
				const inner = seq.slice(i + 1, end);
				// Avoid treating "<<" or "<>" as an angle-bracket modifier token.
				if (!inner.includes("<") && /^[a-zA-Z0-9-]+$/.test(inner) && (inner.includes("-") || inner.length > 1)) {
					tokens.push(canonicalizeAngleToken(inner));
					i = end + 1;
					continue;
				}
			}
		}
		tokens.push(seq[i]);
		i++;
	}
	return tokens;
}

export interface SequenceTarget {
	tokens: string[];
	run: (count: number) => void;
}

/**
 * Count + multi-key chord state machine matching Vimium's normal mode rules:
 * - Digits [1-9] (and subsequent 0s) build a count prefix unless a custom
 *   sequence starts with that digit while no count is buffered.
 * - Multi-key chords buffer until unambiguous or CHORD_TIMEOUT_MS expires.
 */
export class KeyChordEngine {
	static readonly CHORD_TIMEOUT_MS = 600;
	static readonly MAX_COUNT = 9999;

	private pendingTokens: string[] = [];
	private countBuffer = "";
	private timer: number | null = null;

	constructor(
		private readonly getTargets: () => SequenceTarget[],
		private readonly onStateChange?: () => void
	) {}

	get pendingLabel(): string {
		return this.countBuffer + this.pendingTokens.join("");
	}

	get hasPending(): boolean {
		return this.countBuffer.length > 0 || this.pendingTokens.length > 0;
	}

	reset(): void {
		const hadState = this.hasPending;
		this.pendingTokens = [];
		this.countBuffer = "";
		this.clearTimer();
		if (hadState) this.onStateChange?.();
	}

	/**
	 * Feed one normalized key token. Returns true if consumed.
	 * Pass `allowCancel` = true when caller wants Escape to clear buffers.
	 */
	feed(token: string): boolean {
		if (token === "Escape" || token === "<c-[>") {
			if (!this.hasPending) return false;
			this.reset();
			return true;
		}

		const targets = this.getTargets();

		// Accumulate numeric count prefix when no chord keys are buffered.
		if (this.pendingTokens.length === 0) {
			if (this.countBuffer.length > 0 && /^[0-9]$/.test(token)) {
				this.countBuffer = (this.countBuffer + token).slice(0, 4);
				this.onStateChange?.();
				return true;
			}
			if (this.countBuffer.length === 0 && /^[1-9]$/.test(token)) {
				const claimedBySequence = targets.some((t) => t.tokens[0] === token);
				if (!claimedBySequence) {
					this.countBuffer = token;
					this.onStateChange?.();
					return true;
				}
			}
		}

		const hadPending = this.pendingTokens.length > 0;
		const candidate = [...this.pendingTokens, token];
		const exact = targets.find((t) => tokensEqual(t.tokens, candidate));
		const extendable = targets.some(
			(t) => t.tokens.length > candidate.length && tokensStartWith(t.tokens, candidate)
		);

		if (extendable) {
			this.clearTimer();
			this.pendingTokens = candidate;
			const countSnapshot = this.consumeCountValue();
			this.timer = window.setTimeout(() => {
				this.timer = null;
				this.pendingTokens = [];
				this.countBuffer = "";
				this.onStateChange?.();
				if (exact) exact.run(countSnapshot);
			}, KeyChordEngine.CHORD_TIMEOUT_MS);
			this.onStateChange?.();
			return true;
		}

		this.clearTimer();
		this.pendingTokens = [];

		if (exact) {
			const count = this.consumeCountValue();
			this.countBuffer = "";
			this.onStateChange?.();
			exact.run(count);
			return true;
		}

		if (hadPending) {
			// Dead-end chord: drop buffered keys (keep count? No, Vim drops count
			// on invalid chord or starts fresh) and retry current token fresh.
			this.countBuffer = "";
			this.onStateChange?.();
			return this.feed(token);
		}

		if (this.countBuffer.length > 0) {
			// Unknown key after a count prefix cancels the count.
			this.countBuffer = "";
			this.onStateChange?.();
			return false;
		}

		return false;
	}

	private consumeCountValue(): number {
		if (!this.countBuffer) return 1;
		const parsed = parseInt(this.countBuffer, 10);
		return Number.isFinite(parsed) && parsed > 0
			? Math.min(parsed, KeyChordEngine.MAX_COUNT)
			: 1;
	}

	private clearTimer(): void {
		if (this.timer !== null) {
			window.clearTimeout(this.timer);
			this.timer = null;
		}
	}
}

export function tokensEqual(a: string[], b: string[]): boolean {
	if (a.length !== b.length) return false;
	for (let i = 0; i < a.length; i++) {
		if (a[i] !== b[i]) return false;
	}
	return true;
}

export function tokensStartWith(full: string[], prefix: string[]): boolean {
	if (prefix.length > full.length) return false;
	for (let i = 0; i < prefix.length; i++) {
		if (full[i] !== prefix[i]) return false;
	}
	return true;
}
