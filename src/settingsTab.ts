import { App, Notice, PluginSettingTab, Setting } from "obsidian";
import { t } from "./i18n";
import type WeScanPlugin from "./main";

export class WeScanSettingTab extends PluginSettingTab {
	constructor(
		app: App,
		private readonly wescan: WeScanPlugin,
	) {
		super(app, wescan);
	}

	display(): void {
		const { containerEl } = this;
		const plugin = this.wescan;
		containerEl.empty();
		containerEl.addClass("wescan-settings");

		containerEl.createEl("h2", { text: t("settings.title") });

		// -- connection ---------------------------------------------------------
		containerEl.createEl("h3", { text: t("settings.sec.connection") });

		let hostInputEl: HTMLInputElement | null = null;
		new Setting(containerEl)
			.setName(t("settings.host.name"))
			.setDesc(t("settings.host.desc"))
			.addText((text) => {
				hostInputEl = text.inputEl;
				text
					.setPlaceholder("192.168.1.50")
					.setValue(plugin.settings.penHost)
					.onChange(async (value) => {
						await plugin.updateSettings({ penHost: value.trim() });
					});
			});

		let portInputEl: HTMLInputElement | null = null;
		new Setting(containerEl)
			.setName(t("settings.port.name"))
			.setDesc(t("settings.port.desc"))
			.addText((text) => {
				portInputEl = text.inputEl;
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

		let discoverResultEl: HTMLElement | null = null;
		let discovering = false;
		new Setting(containerEl)
			.setName(t("settings.discover.name"))
			.setDesc(t("settings.discover.desc"))
			.addButton((button) => {
				button.setButtonText(t("settings.discover.btn")).onClick(async () => {
					if (discovering) return;
					discovering = true;
					button.setDisabled(true);
					button.setButtonText(t("settings.discover.searching"));
					discoverResultEl?.removeClass("wescan-result-ok", "wescan-result-error");
					discoverResultEl?.setText("");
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
						if (hostInputEl) hostInputEl.value = plugin.settings.penHost;
						if (portInputEl) portInputEl.value = String(plugin.settings.penPort);
						const message = t("settings.discover.found", {
							host: pen.host,
							port: String(pen.port),
							model: pen.info?.device_model ?? "?",
						});
						discoverResultEl?.addClass("wescan-result-ok");
						discoverResultEl?.setText(message);
						new Notice(message, 6000);
					} catch {
						const message = t("notice.penNotFound");
						discoverResultEl?.addClass("wescan-result-error");
						discoverResultEl?.setText(message);
						new Notice(message, 8000);
					} finally {
						discovering = false;
						button.setDisabled(false);
						button.setButtonText(t("settings.discover.btn"));
					}
				});
			});
		discoverResultEl = containerEl.createDiv({ cls: "wescan-test-result" });

		const resultEl = containerEl.createDiv({ cls: "wescan-test-result" });
		new Setting(containerEl)
			.setName(t("settings.test.name"))
			.setDesc(t("settings.test.desc"))
			.addButton((button) => {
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

		// -- import -------------------------------------------------------------
		containerEl.createEl("h3", { text: t("settings.sec.import") });

		new Setting(containerEl)
			.setName(t("settings.importDir.name"))
			.setDesc(t("settings.importDir.desc"))
			.addText((text) => {
				text
					.setPlaceholder("WeScan")
					.setValue(plugin.settings.importDir)
					.onChange(async (value) => {
						await plugin.updateSettings({ importDir: value });
					});
			});

		// -- live note ----------------------------------------------------------
		containerEl.createEl("h3", { text: t("settings.sec.realtime") });

		new Setting(containerEl)
			.setName(t("settings.dedupe.name"))
			.setDesc(t("settings.dedupe.desc"))
			.addToggle((toggle) => {
				toggle.setValue(plugin.settings.realtimeDedupe).onChange(async (value) => {
					await plugin.updateSettings({ realtimeDedupe: value });
				});
			});

		new Setting(containerEl)
			.setName(t("settings.lineBreak.name"))
			.setDesc(t("settings.lineBreak.desc"))
			.addToggle((toggle) => {
				toggle.setValue(plugin.settings.realtimeLineBreak).onChange(async (value) => {
					await plugin.updateSettings({ realtimeLineBreak: value });
				});
			});

		containerEl.createEl("p", {
			cls: "wescan-about",
			text: t("settings.about", { version: plugin.manifest.version }),
		});
	}
}
