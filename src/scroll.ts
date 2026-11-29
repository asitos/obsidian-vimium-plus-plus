import { App } from "obsidian";

export interface ScrollPosition {
	top: number;
	left: number;
}

/**
 * Scrolls the active view's scroll container. Works for Reading view
 * (`.markdown-preview-view`), the editor (`.cm-scroller`), and generic views.
 */
export class Scroller {
	constructor(private readonly app: App) {}

	lineDown(step: number, count = 1): void {
		this.scrollBy(0, step * count);
	}

	lineUp(step: number, count = 1): void {
		this.scrollBy(0, -step * count);
	}

	lineLeft(step: number, count = 1): void {
		this.scrollBy(-step * count, 0, "x");
	}

	lineRight(step: number, count = 1): void {
		this.scrollBy(step * count, 0, "x");
	}

	halfPageDown(count = 1): void {
		const el = this.getScroller("y");
		if (el) this.scrollByEl(el, 0, (el.clientHeight / 2) * count);
	}

	halfPageUp(count = 1): void {
		const el = this.getScroller("y");
		if (el) this.scrollByEl(el, 0, (-el.clientHeight / 2) * count);
	}

	fullPageDown(count = 1): void {
		const el = this.getScroller("y");
		if (el) this.scrollByEl(el, 0, el.clientHeight * count);
	}

	fullPageUp(count = 1): void {
		const el = this.getScroller("y");
		if (el) this.scrollByEl(el, 0, -el.clientHeight * count);
	}

	toTop(step = 70, count = 1): void {
		const el = this.getScroller("y");
		if (!el) return;
		const top = count > 1 ? Math.max(0, (count - 1) * step) : 0;
		el.scrollTo({ top, behavior: "instant" as ScrollBehavior });
	}

	toBottom(): void {
		const el = this.getScroller("y");
		if (el) {
			el.scrollTo({
				top: el.scrollHeight,
				behavior: "instant" as ScrollBehavior,
			});
		}
	}

	toLeft(): void {
		const el = this.getScroller("x");
		if (el) el.scrollTo({ left: 0, behavior: "instant" as ScrollBehavior });
	}

	toRight(): void {
		const el = this.getScroller("x");
		if (el) {
			el.scrollTo({
				left: el.scrollWidth,
				behavior: "instant" as ScrollBehavior,
			});
		}
	}

	center(): void {
		const el = this.getScroller("y");
		if (!el) return;
		const sel = activeWindow.getSelection();
		if (sel && sel.rangeCount > 0 && !sel.isCollapsed) {
			const rect = sel.getRangeAt(0).getBoundingClientRect();
			const elRect = el.getBoundingClientRect();
			if (rect.height > 0) {
				const delta =
					rect.top + rect.height / 2 - (elRect.top + elRect.height / 2);
				this.scrollByEl(el, 0, delta);
				return;
			}
		}
		// Without an active selection, snap to middle of current view if at an edge
		// or nudge current scroll to exact integer alignment.
		el.scrollTo({
			top: Math.max(0, (el.scrollHeight - el.clientHeight) / 2),
			behavior: "instant" as ScrollBehavior,
		});
	}

	getPosition(): ScrollPosition | null {
		const el = this.getScroller("y");
		if (!el) return null;
		return { top: el.scrollTop, left: el.scrollLeft };
	}

	setPosition(pos: ScrollPosition): void {
		const el = this.getScroller("y");
		if (!el) return;
		el.scrollTo({
			top: pos.top,
			left: pos.left,
			behavior: "instant" as ScrollBehavior,
		});
	}

	getActiveContainer(): HTMLElement | null {
		const leaf = this.app.workspace.getMostRecentLeaf();
		const root = leaf?.view?.containerEl ?? activeDocument.body;
		return (
			root.querySelector<HTMLElement>(".markdown-preview-view") ??
			root.querySelector<HTMLElement>(".view-content") ??
			root
		);
	}

	getScroller(axis: "x" | "y" = "y"): HTMLElement | null {
		const leaf = this.app.workspace.getMostRecentLeaf();
		const root = leaf?.view?.containerEl ?? activeDocument.body;
		const selectors = [".markdown-preview-view", ".cm-scroller", ".view-content"];
		for (const sel of selectors) {
			const el = root.querySelector<HTMLElement>(sel);
			if (!el) continue;
			if (axis === "y" && el.scrollHeight > el.clientHeight) return el;
			if (axis === "x" && el.scrollWidth > el.clientWidth) return el;
		}
		for (const sel of selectors) {
			const el = root.querySelector<HTMLElement>(sel);
			if (el) return el;
		}
		return null;
	}

	private scrollBy(left: number, top: number, axis: "x" | "y" = "y"): void {
		const el = this.getScroller(axis);
		if (el) this.scrollByEl(el, left, top);
	}

	private scrollByEl(el: HTMLElement, left: number, top: number): void {
		el.scrollBy({ left, top, behavior: "instant" as ScrollBehavior });
	}
}
