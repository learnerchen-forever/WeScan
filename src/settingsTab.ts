import { App, Notice, PluginSettingTab, Setting } from "obsidian";
import type { ButtonComponent } from "obsidian";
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
							setting.controlEl.addClass("wescan-addr-control");
							setting.addText((text) => {
								refs.hostInputEl = text.inputEl;
								text.inputEl.addClass("wescan-host-input");
								text
									.setPlaceholder("192.168.1.50")
									.setValue(plugin.settings.penHost)
									.onChange(async (value) => {
										await plugin.updateSettings({ penHost: value.trim() });
									});
							});
							setting.addText((text) => {
								refs.portInputEl = text.inputEl;
								text.inputEl.addClass("wescan-port-input");
								text.inputEl.type = "number";
								text.inputEl.min = "1";
								text.inputEl.max = "65535";
								text
									.setPlaceholder(t("settings.port.placeholder"))
									.setValue(String(plugin.settings.penPort))
									.onChange(async (value) => {
										const port = Number(value);
										if (Number.isInteger(port) && port > 0 && port < 65536) {
											await plugin.updateSettings({ penPort: port });
										}
									});
							});
						},
					},
					{
						name: t("settings.connect.name"),
						desc: t("settings.connect.desc"),
						render: (setting) => {
							let busy = false;
							let discoverBtn: ButtonComponent | null = null;
							let testBtn: ButtonComponent | null = null;
							const setBusy = (value: boolean): void => {
								busy = value;
								discoverBtn?.setDisabled(value);
								testBtn?.setDisabled(value);
							};
							const resultEl = this.attachResultEl(setting);

							setting.addButton((button) => {
								discoverBtn = button;
								button.setButtonText(t("settings.discover.btn")).setCta();
								button.onClick(() => {
									if (busy) return;
									void (async () => {
										setBusy(true);
										button.setButtonText(t("settings.discover.searching"));
										resultEl.removeClass("wescan-result-ok", "wescan-result-error");
										resultEl.setText("");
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
											resultEl.addClass("wescan-result-ok");
											resultEl.setText(message);
											new Notice(message, 6000);
										} catch {
											const message = t("notice.penNotFound");
											resultEl.addClass("wescan-result-error");
											resultEl.setText(message);
											new Notice(message, 8000);
										} finally {
											setBusy(false);
											button.setButtonText(t("settings.discover.btn"));
										}
									})();
								});
							});

							setting.addButton((button) => {
								testBtn = button;
								button.setButtonText(t("settings.test.btn"));
								button.onClick(() => {
									if (busy) return;
									const host = plugin.settings.penHost.trim();
									const port = plugin.settings.penPort;
									if (!host) {
										new Notice(t("notice.penNotFound"));
										return;
									}
									void (async () => {
										setBusy(true);
										button.setButtonText(t("settings.test.testing"));
										resultEl.removeClass("wescan-result-ok", "wescan-result-error");
										resultEl.setText("");
										try {
											const result = await plugin.testConnection(host, port);
											if (result.ok) {
												const info = result.info ?? {};
												const states = result.states ?? [];
												const countOf = (type: number): number =>
													states.find((state) => state.type === type)?.count ?? 0;
												const hasInfo = Boolean(
													info.device_model || info.firmware_version || info.sn,
												);
												const message = hasInfo
													? t("notice.testSuccess", {
															model: info.device_model ?? "?",
															excerpts: countOf(0),
															vocabulary: countOf(1),
															recordings: countOf(2),
														})
													: t("notice.testSuccessNoInfo", { host: `${host}:${port}` });
												resultEl.addClass("wescan-result-ok");
												resultEl.setText(message);
												new Notice(message, 6000);
											} else {
												const message = t("settings.test.failed", {
													msg: result.error ?? "",
												});
												resultEl.addClass("wescan-result-error");
												resultEl.setText(message);
												new Notice(message, 8000);
											}
										} finally {
											setBusy(false);
											button.setButtonText(t("settings.test.btn"));
										}
									})();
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
				],
			},
			{
				type: "group",
				items: [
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
