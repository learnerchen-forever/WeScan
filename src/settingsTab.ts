import { App, Notice, PluginSettingTab, Setting } from "obsidian";
import { t } from "./i18n";
import type WeScanPlugin from "./main";

/**
 * Structural subset of Obsidian 1.13's SettingDefinition API. The installed
 * obsidian typings (1.12.x) predate declarative settings, so the tab models
 * the definitions locally; the shapes match the runtime API. Obsidian 1.13+
 * renders `getSettingDefinitions()` (which makes settings searchable), while
 * older versions still call `display()`; both paths share `buildGroups()`.
 */
interface WeScanSettingDefBase {
	name: string;
	desc?: string | DocumentFragment;
	aliases?: string[];
	visible?: boolean | (() => boolean);
}

interface WeScanRenderSettingDef extends WeScanSettingDefBase {
	render: (setting: Setting) => void;
}

interface WeScanSettingGroupDef {
	type: "group";
	heading?: string;
	visible?: boolean | (() => boolean);
	items: WeScanRenderSettingDef[];
}

type WeScanSettingDef = WeScanSettingGroupDef | WeScanRenderSettingDef;

/** Input elements that the discover action fills in after a successful scan. */
interface SettingRefs {
	hostInputEl: HTMLInputElement | null;
	portInputEl: HTMLInputElement | null;
}

export class WeScanSettingTab extends PluginSettingTab {
	constructor(
		app: App,
		private readonly wescan: WeScanPlugin,
	) {
		super(app, wescan);
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();
		containerEl.addClass("wescan-settings");

		new Setting(containerEl).setName(t("settings.title")).setHeading();

		const refs: SettingRefs = { hostInputEl: null, portInputEl: null };
		for (const group of this.buildGroups(refs)) {
			if (group.heading) {
				new Setting(containerEl).setName(group.heading).setHeading();
			}
			for (const item of group.items) {
				const setting = new Setting(containerEl).setName(item.name);
				if (item.desc) setting.setDesc(item.desc);
				item.render(setting);
			}
		}
	}

	/**
	 * Declarative path used by Obsidian 1.13+. `display()` above iterates the
	 * exact same definitions for older versions.
	 */
	getSettingDefinitions(): WeScanSettingDef[] {
		this.containerEl.addClass("wescan-settings");
		const refs: SettingRefs = { hostInputEl: null, portInputEl: null };
		return this.buildGroups(refs);
	}

	private buildGroups(refs: SettingRefs): WeScanSettingGroupDef[] {
		const plugin = this.wescan;
		return [
			{
				type: "group",
				heading: t("settings.sec.connection"),
				items: [
					{
						name: t("settings.host.name"),
						desc: t("settings.host.desc"),
						render: (setting) => {
							setting.addText((text) => {
								refs.hostInputEl = text.inputEl;
								text
									.setPlaceholder("192.168.1.50")
									.setValue(plugin.settings.penHost)
									.onChange(async (value) => {
										await plugin.updateSettings({ penHost: value.trim() });
									});
							});
						},
					},
					{
						name: t("settings.port.name"),
						desc: t("settings.port.desc"),
						render: (setting) => {
							setting.addText((text) => {
								refs.portInputEl = text.inputEl;
								text.inputEl.type = "number";
								text.inputEl.min = "1";
								text.inputEl.max = "65535";
								text.setValue(String(plugin.settings.penPort)).onChange(async (value) => {
									const port = Number(value);
									if (Number.isInteger(port) && port > 0 && port < 65536) {
										await plugin.updateSettings({ penPort: port });
									}
								});
							});
						},
					},
					{
						name: t("settings.discover.name"),
						desc: t("settings.discover.desc"),
						render: (setting) => {
							let discovering = false;
							const discoverResultEl = this.attachResultEl(setting);
							setting.addButton((button) => {
								button.setButtonText(t("settings.discover.btn")).onClick(async () => {
									if (discovering) return;
									discovering = true;
									button.setDisabled(true);
									button.setButtonText(t("settings.discover.searching"));
									discoverResultEl.removeClass("wescan-result-ok", "wescan-result-error");
									discoverResultEl.setText("");
									try {
										const pen = await plugin.locatePen((kind, detail) => {
											if (kind === "scanning" && detail) {
												button.setButtonText(
													t("settings.discover.progress", {
														done: detail.done,
														total: detail.total,
													}),
												);
											} else {
												button.setButtonText(t("settings.discover.verifying"));
											}
										});
										if (refs.hostInputEl) refs.hostInputEl.value = plugin.settings.penHost;
										if (refs.portInputEl) refs.portInputEl.value = String(plugin.settings.penPort);
										const message = t("settings.discover.found", {
											host: pen.host,
											port: String(pen.port),
											model: pen.info?.device_model ?? "?",
										});
										discoverResultEl.addClass("wescan-result-ok");
										discoverResultEl.setText(message);
										new Notice(message, 6000);
									} catch {
										const message = t("notice.penNotFound");
										discoverResultEl.addClass("wescan-result-error");
										discoverResultEl.setText(message);
										new Notice(message, 8000);
									} finally {
										discovering = false;
										button.setDisabled(false);
										button.setButtonText(t("settings.discover.btn"));
									}
								});
							});
						},
					},
					{
						name: t("settings.test.name"),
						desc: t("settings.test.desc"),
						render: (setting) => {
							const resultEl = this.attachResultEl(setting);
							setting.addButton((button) => {
								button
									.setButtonText(t("settings.test.btn"))
									.setCta()
									.onClick(async () => {
										const host = plugin.settings.penHost.trim();
										const port = plugin.settings.penPort;
										if (!host) {
											new Notice(t("notice.penNotFound"));
											return;
										}
										button.setDisabled(true);
										button.setButtonText(t("settings.test.testing"));
										resultEl.setText("");
										const result = await plugin.testConnection(host, port);
										button.setDisabled(false);
										button.setButtonText(t("settings.test.btn"));
										if (result.ok) {
											const info = result.info ?? {};
											const states = result.states ?? [];
											const countOf = (type: number): number =>
												states.find((s) => s.type === type)?.count ?? 0;
											const hasInfo = Boolean(info.device_model || info.firmware_version || info.sn);
											const message = hasInfo
												? t("notice.testSuccess", {
														model: info.device_model ?? "?",
														fw: info.firmware_version ?? "?",
														sn: info.sn ?? "?",
														excerpts: countOf(0),
														vocabulary: countOf(1),
														recordings: countOf(2),
													})
												: t("notice.testSuccessNoInfo", { host: `${host}:${port}` });
											resultEl.removeClass("wescan-result-error");
											resultEl.addClass("wescan-result-ok");
											resultEl.setText(message);
											new Notice(message, 6000);
										} else {
											const message = t("settings.test.failed", { msg: result.error ?? "" });
											resultEl.removeClass("wescan-result-ok");
											resultEl.addClass("wescan-result-error");
											resultEl.setText(message);
											new Notice(message, 8000);
										}
									});
							});
						},
					},
				],
			},
			{
				type: "group",
				heading: t("settings.sec.import"),
				items: [
					{
						name: t("settings.importDir.name"),
						desc: t("settings.importDir.desc"),
						render: (setting) => {
							setting.addText((text) => {
								text
									.setPlaceholder("WeScan")
									.setValue(plugin.settings.importDir)
									.onChange(async (value) => {
										await plugin.updateSettings({ importDir: value });
									});
							});
						},
					},
				],
			},
			{
				type: "group",
				heading: t("settings.sec.realtime"),
				items: [
					{
						name: t("settings.dedupe.name"),
						desc: t("settings.dedupe.desc"),
						render: (setting) => {
							setting.addToggle((toggle) => {
								toggle.setValue(plugin.settings.realtimeDedupe).onChange(async (value) => {
									await plugin.updateSettings({ realtimeDedupe: value });
								});
							});
						},
					},
					{
						name: t("settings.lineBreak.name"),
						desc: t("settings.lineBreak.desc"),
						render: (setting) => {
							setting.addToggle((toggle) => {
								toggle.setValue(plugin.settings.realtimeLineBreak).onChange(async (value) => {
									await plugin.updateSettings({ realtimeLineBreak: value });
								});
							});
						},
					},
					{
						name: t("settings.about", { version: plugin.manifest.version }),
						render: (setting) => {
							setting.settingEl.addClass("wescan-about");
						},
					},
				],
			},
		];
	}

	/**
	 * A result line directly below a setting row. It lives inside the Setting's
	 * own element: Obsidian's declarative renderer moves the `.setting-item`
	 * node into place and would leave a sibling created during render behind.
	 * CSS makes the row wrap so the line spans the full width under the control.
	 */
	private attachResultEl(setting: Setting): HTMLElement {
		setting.settingEl.addClass("wescan-has-result");
		return setting.settingEl.createDiv({ cls: "wescan-test-result" });
	}
}
