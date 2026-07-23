import { setKeybindings } from "@earendil-works/pi-tui";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { KeybindingsManager } from "../../../src/core/keybindings.ts";
import { ScopedModelsSelectorComponent } from "../../../src/modes/interactive/components/scoped-models-selector.ts";
import { InteractiveMode } from "../../../src/modes/interactive/interactive-mode.ts";
import { initTheme } from "../../../src/modes/interactive/theme/theme.ts";
import { stripAnsi } from "../../../src/utils/ansi.ts";
import { createHarness, type Harness } from "../harness.ts";

describe("issue #6949 unavailable scoped models", () => {
	const harnesses: Harness[] = [];

	beforeAll(() => {
		initTheme("dark");
	});

	beforeEach(() => {
		setKeybindings(new KeybindingsManager());
	});

	afterEach(() => {
		while (harnesses.length > 0) {
			harnesses.pop()?.cleanup();
		}
	});

	it("shows an unavailable configured model and allows removing it", async () => {
		const harness = await createHarness({ models: [{ id: "available", name: "Available" }] });
		harnesses.push(harness);
		const availableId = `${harness.models[0].provider}/${harness.models[0].id}`;
		const unavailableId = `${harness.models[0].provider}/unavailable`;
		const changes: Array<string[] | null> = [];
		const persisted: Array<string[] | null> = [];
		const selector = new ScopedModelsSelectorComponent(
			{
				allModels: [...harness.models],
				enabledModelIds: [unavailableId, availableId],
			},
			{
				onChange: (enabledModelIds) => {
					changes.push(enabledModelIds);
				},
				onPersist: (enabledModelIds) => {
					persisted.push(enabledModelIds);
				},
				onCancel: () => {},
			},
		);

		const rendered = stripAnsi(selector.render(100).join("\n"));
		expect(rendered).toContain(unavailableId);
		expect(rendered).toContain("unavailable");

		selector.handleInput("\r");

		expect(changes).toEqual([[availableId]]);

		selector.handleInput("\x13");

		expect(persisted).toEqual([[availableId]]);
	});

	it("opens the selector and removes configured patterns when no models are available", async () => {
		const selectors: ScopedModelsSelectorComponent[] = [];
		const setEnabledModels = vi.fn();
		const context = {
			activeModelScope: { source: "settings" as const, patterns: ["fake/unavailable"] },
			session: {
				modelRuntime: {
					refresh: vi.fn(),
					getAvailable: vi.fn().mockResolvedValue([]),
				},
				scopedModels: [],
				setScopedModels: vi.fn(),
			},
			settingsManager: {
				getEnabledModels: () => ["fake/unavailable"],
				setEnabledModels,
			},
			showStatus: vi.fn(),
			showSelector: (factory: (done: () => void) => { component: ScopedModelsSelectorComponent }) => {
				selectors.push(factory(() => {}).component);
			},
			updateAvailableProviderCount: vi.fn(),
			ui: { requestRender: vi.fn() },
		};
		const showModelsSelector = Reflect.get(InteractiveMode.prototype, "showModelsSelector") as (
			this: typeof context,
		) => Promise<void>;

		await showModelsSelector.call(context);

		const selector = selectors[0];
		if (!selector) throw new Error("Expected scoped-model selector to open");
		expect(stripAnsi(selector.render(100).join("\n"))).toContain("fake/unavailable [unavailable] ✗");

		selector.handleInput("\r");
		await vi.waitFor(() => expect(context.activeModelScope.patterns).toEqual([]));
		expect(setEnabledModels).not.toHaveBeenCalled();

		await showModelsSelector.call(context);

		const reopenedSelector = selectors[1];
		if (!reopenedSelector) throw new Error("Expected scoped-model selector to reopen");
		expect(stripAnsi(reopenedSelector.render(100).join("\n"))).not.toContain("fake/unavailable");

		reopenedSelector.handleInput("\x13");
		expect(setEnabledModels).toHaveBeenCalledWith(undefined);
	});

	it("does not merge unresolved settings patterns into a CLI scope", async () => {
		const harness = await createHarness({ models: [{ id: "available", name: "Available" }] });
		harnesses.push(harness);
		const availableModel = harness.models[0];
		const availableId = `${availableModel.provider}/${availableModel.id}`;
		const staleSettingsPattern = `${availableModel.provider}/settings-only-unavailable`;
		let selector: ScopedModelsSelectorComponent | undefined;
		const context = {
			activeModelScope: { source: "cli" as const, patterns: [availableId] },
			session: {
				modelRuntime: {
					refresh: vi.fn(),
					getAvailable: vi.fn().mockResolvedValue([availableModel]),
				},
				scopedModels: [{ model: availableModel }],
				setScopedModels: vi.fn(),
			},
			settingsManager: {
				getEnabledModels: () => [staleSettingsPattern],
				setEnabledModels: vi.fn(),
			},
			showStatus: vi.fn(),
			showSelector: (factory: (done: () => void) => { component: ScopedModelsSelectorComponent }) => {
				selector = factory(() => {}).component;
			},
			updateAvailableProviderCount: vi.fn(),
			ui: { requestRender: vi.fn() },
		};
		const showModelsSelector = Reflect.get(InteractiveMode.prototype, "showModelsSelector") as (
			this: typeof context,
		) => Promise<void>;

		await showModelsSelector.call(context);

		if (!selector) throw new Error("Expected scoped-model selector to open");
		const rendered = stripAnsi(selector.render(100).join("\n"));
		expect(rendered).toContain(availableModel.id);
		expect(rendered).not.toContain(staleSettingsPattern);
	});
});
