import { App, Modal } from "obsidian";
import { BUILTIN_SPECS, BindGroup } from "./keys";
import { VimiumSettings } from "./settings";

const GROUP_TITLES: Record<BindGroup, string> = {
	navigation: "page navigation & scrolling",
	hints: "link hints",
	find: "find in view",
	omnibar: "omnibar & switchers",
	history: "history",
	tabs: "tabs, splits & zoom",
	marks: "marks",
	visual: "visual & caret mode",
	misc: "misc",
};

const GROUP_ORDER: BindGroup[] = [
	"navigation",
	"hints",
	"tabs",
	"omnibar",
	"find",
	"history",
	"marks",
	"visual",
	"misc",
];

/** Vimium-style `?` help dialog listing active built-ins, custom bindings, and shell commands. */
export class HelpModal extends Modal {
	private static instance: HelpModal | null = null;

	static toggle(app: App, settings: VimiumSettings): void {
		if (HelpModal.instance) {
			HelpModal.instance.close();
			return;
		}
		const modal = new HelpModal(app, settings);
		HelpModal.instance = modal;
		modal.open();
	}

	private constructor(app: App, private readonly settings: VimiumSettings) {
		super(app);
	}

	onOpen(): void {
		this.modalEl.addClass("vimium-help-modal");
		this.titleEl.setText("Vimium+ keybindings");

		this.scope.register([], "?", () => {
			this.close();
			return false;
		});

		const grid = this.contentEl.createDiv({ cls: "vimium-help-grid" });

		for (const group of GROUP_ORDER) {
			const specs = BUILTIN_SPECS.filter((s) => s.group === group);
			if (specs.length === 0) continue;
			this.renderSection(
				grid,
				GROUP_TITLES[group],
				specs.map((s) => ({ key: s.seq, desc: s.desc }))
			);
		}

		const custom = this.settings.keyBindings
			.filter((b) => b.key && b.commandId)
			.map((b) => ({ key: b.key, desc: b.commandName || b.commandId }));
		if (custom.length > 0) {
			this.renderSection(grid, "custom key bindings", custom);
		}

		const terminal = this.settings.terminalCommands
			.filter((t) => t.key && t.command)
			.map((t) => ({ key: t.key, desc: t.command }));
		if (terminal.length > 0) {
			this.renderSection(grid, "terminal commands", terminal);
		}

		this.contentEl.createDiv({
			cls: "vimium-help-footer",
			text: "tip: prefix motions/tab keys with digits (e.g. 5j, 2gt). in visual mode: h/j/k/l, w/b/e, 0/$, gg/G, o, y, p/P, v/V/c, Esc.",
		});
	}

	onClose(): void {
		if (HelpModal.instance === this) HelpModal.instance = null;
		this.contentEl.empty();
	}

	private renderSection(
		parent: HTMLElement,
		heading: string,
		rows: { key: string; desc: string }[]
	): void {
		const section = parent.createDiv({ cls: "vimium-help-section" });
		section.createEl("h4", { text: heading });
		const table = section.createEl("table", { cls: "vimium-help-table" });
		for (const row of rows) {
			const tr = table.createEl("tr");
			const tdKey = tr.createEl("td", { cls: "vimium-help-key" });
			tdKey.createEl("kbd", { text: row.key });
			tr.createEl("td", { cls: "vimium-help-desc", text: row.desc });
		}
	}
}
