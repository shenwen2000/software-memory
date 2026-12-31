# Settings migration screening log

[Study and limitations](README.md) · [中文](../../docs/migration-study.zh-CN.md)

Snapshot taken 2026-12-31. This is a development set chosen after looking at titles and public discussions. It includes preventive changes, uncertain diagnoses and issues reported in review. The links in the second column point to related evidence, which can include an unmerged proposal. A row does not imply a shipped defect, a successful reproduction or an upstream CI miss.

## How to retrace the screen

Start each GitHub issue search with `is:public is:issue is:closed reason:completed linked:pr created:2021-01-01..2026-11-30 in:title`. Sort by most recently created. We used the following title terms with up to 25 results per query.

- `settings "after update" lost`
- `settings "after update" reset`
- `settings "after updating" lost`
- `settings "after updating" reset`
- `settings "after upgrade" lost`
- `settings "after upgrade" reset`
- `settings "after upgrading" lost`
- `settings "after upgrading" reset`
- `settings upgrade migration`
- `settings lost migration`
- `settings "on update" reset`
- `settings "on upgrade" reset`

Three exploratory title searches also contributed results, up to 16 each. They used `settings lost upgrade`, `settings reset upgrade` and `migration reset settings`. The 15 lists held 68 entries before deduplication by issue URL. The fixed list below is the reference. GitHub search and linked-PR status can change. English keywords, closed issues, search caps and availability of related changes bias the sample.

## 30 cases selected for closer reading

One issue per repository. The boundary describes what a useful reproduction would need. Only **Old writer** and **Constructed input** rows have local execution evidence in this study. All 30 have unknown historical CI coverage in this screen.

| Issue | Evidence | Boundary | Assessment |
| --- | --- | --- | --- |
| [vitoplantamura/MagicTrackpad2ForWindows#79](https://github.com/vitoplantamura/MagicTrackpad2ForWindows/issues/79) | [Details](https://github.com/vitoplantamura/MagicTrackpad2ForWindows/pull/80) | System | A driver update clears USB preferences. Verify device and registry handoff. |
| [davidmasek/amperfy#8](https://github.com/davidmasek/amperfy/issues/8) | [Details](https://github.com/davidmasek/amperfy/pull/15) | Reader | A new required Swift field can invalidate stored preferences. The linked proposal was closed unmerged. |
| [athrvk/vayu#3021](https://github.com/athrvk/vayu/issues/3021) | [Details](https://github.com/athrvk/vayu/pull/3023) | System | Moving the Electron storage origin hides the old settings. Exercise the application handoff. |
| [skspade/whatchu-say#20](https://github.com/skspade/whatchu-say/issues/20) | [Details](https://github.com/skspade/whatchu-say/pull/30) | Reader | A failed schema migration can save defaults over data. The report includes a downgrade path. |
| [NousResearch/hermes-agent#130635](https://github.com/NousResearch/hermes-agent/issues/130635) | [Details](https://github.com/NousResearch/hermes-agent/pull/130852) | System | A desktop renderer origin change separates browser storage. The linked change was reverted. |
| [tornis-tecnologia/veloxsearch-oss#128](https://github.com/tornis-tecnologia/veloxsearch-oss/issues/128) | [Details](https://github.com/tornis-tecnologia/veloxsearch-oss/pull/130) | Deployment | The upgrade manifest replaces an operator ConfigMap. Check the deployment before and after. |
| [nrosier/balancr#756](https://github.com/nrosier/balancr/issues/756) | [Details](https://github.com/nrosier/balancr/pull/793) | Database | An old JSON value aborts the migration transaction. An abort alone does not show lost preferences. |
| [itsyuimorii/obsidian-gemma4-litert-wiki#121](https://github.com/itsyuimorii/obsidian-gemma4-litert-wiki/issues/121) | [Details](https://github.com/itsyuimorii/obsidian-gemma4-litert-wiki/pull/124) | Reader | A renamed key needs a mapping. Preventive work with no demonstrated shipped loss here. |
| [iracedeck/iracedeck#1041](https://github.com/iracedeck/iracedeck/issues/1041) | [Details](https://github.com/iracedeck/iracedeck/pull/1048) | System | The device host receives a read in the wrong scope. An isolated file reader cannot exercise the request. |
| [omnibus-library/omnibus#2117](https://github.com/omnibus-library/omnibus/issues/2117) | [Details](https://github.com/omnibus-library/omnibus/pull/2118) | Reader | A required reader field in a Swift settings blob makes an older encoding hard to load. |
| [openwong2kim/wmux#981](https://github.com/openwong2kim/wmux/issues/981) | [Details](https://github.com/openwong2kim/wmux/pull/982) | Constructed input | Reloading a custom theme drops terminal overrides. We ran the two TypeScript revisions on a constructed theme. |
| [baijum/ukulele-companion#556](https://github.com/baijum/ukulele-companion/issues/556) | [Details](https://github.com/baijum/ukulele-companion/pull/563) | Reader | Probing for a sound preference can skip legacy theme-only settings. Android preferences need their own fixture. |
| [openziti/desktop-edge-win#1050](https://github.com/openziti/desktop-edge-win/issues/1050) | [Details](https://github.com/openziti/desktop-edge-win/pull/1051) | System | Restoring a nested backup needs the right Windows upgrade location. |
| [multitheftauto/mtasa-blue#5087](https://github.com/multitheftauto/mtasa-blue/issues/5087) | [Details](https://github.com/multitheftauto/mtasa-blue/pull/5194) | Startup | Audio defaults can be applied before old settings arrive. Verify initialization order. |
| [CanastaWiki/Canasta-CLI#938](https://github.com/CanastaWiki/Canasta-CLI/issues/938) | [Details](https://github.com/CanastaWiki/Canasta-CLI/pull/939) | Constructed input | A directory classifier selects an unrelated folder. We ran the Python probe on a synthetic directory tree. |
| [niklas-joh/plume-ai#738](https://github.com/niklas-joh/plume-ai/issues/738) | [Details](https://github.com/niklas-joh/plume-ai/pull/736) | Database | Option prefixes change on a WordPress rename. Review caught the problem before demonstrated release impact. |
| [momhq/mom#58](https://github.com/momhq/mom/issues/58) | [Details](https://github.com/momhq/mom/commit/574f5ea134d01509d383aef0e3c69a9edb1bd8da) | Old writer | The owner mapping disappeared. We ran four pinned Go configurations on both hosts, including a resave. |
| [Ctrlpanel-gg/panel#1324](https://github.com/Ctrlpanel-gg/panel/issues/1324) | [Details](https://github.com/Ctrlpanel-gg/panel/pull/1378) | Deployment | A tracked asset can replace a locally chosen logo. Test the update process itself. |
| [chadbyte/clay#259](https://github.com/chadbyte/clay/issues/259) | [Details](https://github.com/chadbyte/clay/pull/261) | Writer | A daemon configuration rewrite omits preferences. The restart and save steps matter. |
| [btcpayserver/btcpayserver#7038](https://github.com/btcpayserver/btcpayserver/issues/7038) | [Details](https://github.com/btcpayserver/btcpayserver/pull/7047) | Database | A changed email settings namespace calls for a database migration. |
| [lay295/TwitchDownloader#1440](https://github.com/lay295/TwitchDownloader/issues/1440) | [Details](https://github.com/lay295/TwitchDownloader/pull/1451) | Startup | Settings depend on initialization and load order. See also the second report below from this repository. |
| [obsproject/obs-studio#12050](https://github.com/obsproject/obs-studio/issues/12050) | [Details](https://github.com/obsproject/obs-studio/pull/13903) | System | Device identifiers may change with Windows updates. The linked change concerns stable IDs. The exact cause is uncertain. |
| [diyPresso/diyPresso-One#23](https://github.com/diyPresso/diyPresso-One/issues/23) | [Details](https://github.com/diyPresso/diyPresso-One/pull/27) | System | Preferences must survive firmware flashing. This requires the update environment. |
| [kantorei/cantata#30](https://github.com/kantorei/cantata/issues/30) | [Details](https://github.com/kantorei/cantata/pull/32) | Deployment | A change in folder locations requires migration of the previous installation. |
| [batocera-linux/batocera.linux#11235](https://github.com/batocera-linux/batocera.linux/issues/11235) | [Details](https://github.com/batocera-linux/batocera.linux/pull/11304) | Deployment | The updater can replace the Kodi settings file during boot. |
| [10up/classifai#670](https://github.com/10up/classifai/issues/670) | [Details](https://github.com/10up/classifai/pull/711) | Database | WordPress option layout migration. Preventive changes alone cannot demonstrate a missed release defect. |
| [backdrop/backdrop-issues#6204](https://github.com/backdrop/backdrop-issues/issues/6204) | [Details](https://github.com/backdrop/backdrop/pull/4504) | Database | An upgrade hook omits older date view values. Reproduce with the previous database layout. |
| [dbeaver/dbeaver#16215](https://github.com/dbeaver/dbeaver/issues/16215) | [Details](https://github.com/dbeaver/dbeaver/issues/16215#issuecomment-1306886901) | Deployment | The installation path holds configuration. Updates can replace the directory. |
| [SimpleMachines/SMF#6956](https://github.com/SimpleMachines/SMF/issues/6956) | [Details](https://github.com/SimpleMachines/SMF/pull/6967) | Database | The SQL upgrade misses an older notification preference. |
| [tabfloater/tabfloater#240](https://github.com/tabfloater/tabfloater/issues/240) | [Details](https://github.com/tabfloater/tabfloater/pull/243) | Startup | Handling an update like a first install reapplies defaults. Reproduce via the update event. |

## 21 other search results

| Issue | Reason left out |
| --- | --- |
| [londonaicentre/FLIP#1817](https://github.com/londonaicentre/FLIP/issues/1817) | Maintenance precaution without a demonstrated reader defect. |
| [smykla-skalski/sail#732](https://github.com/smykla-skalski/sail/issues/732) | Migration performance. |
| [RubenOussoren/roms-finance#137](https://github.com/RubenOussoren/roms-finance/issues/137) | Session UI state. |
| [albertoirurueta/docs#237](https://github.com/albertoirurueta/docs/issues/237) | Unrelated documentation. |
| [hivecommons/hive#9828](https://github.com/hivecommons/hive/issues/9828) | Layout problem. |
| [OpenIPC/majestic-webui#154](https://github.com/OpenIPC/majestic-webui/issues/154) | Reset control flow in the UI. |
| [NousResearch/hermes-agent#86656](https://github.com/NousResearch/hermes-agent/issues/86656) | Notification of changed defaults and a second issue from the same repository. |
| [NeuroAIHub/BrainPilot#202](https://github.com/NeuroAIHub/BrainPilot/issues/202) | Credential conversion outside this experiment. |
| [SystemSculpt/obsidian-systemsculpt-ai#212](https://github.com/SystemSculpt/obsidian-systemsculpt-ai/issues/212) | Broad update redesign with no isolated comparison. |
| [ParadevAI/Paradev#5132](https://github.com/ParadevAI/Paradev/issues/5132) | Insufficient cause evidence in this pass. |
| [elastic/kibana#255276](https://github.com/elastic/kibana/issues/255276) | Live UI update. |
| [openscad/openscad#6503](https://github.com/openscad/openscad/issues/6503) | Intentional reset. |
| [cbepx-me/Anbernic-H700-RG-xx-StockOS-Modification#194](https://github.com/cbepx-me/Anbernic-H700-RG-xx-StockOS-Modification/issues/194) | Insufficient cause evidence in this pass. |
| [lay295/TwitchDownloader#1388](https://github.com/lay295/TwitchDownloader/issues/1388) | Second TwitchDownloader report. See [PR 1417](https://github.com/lay295/TwitchDownloader/pull/1417). |
| [williamcpierce/Overview#248](https://github.com/williamcpierce/Overview/issues/248) | Insufficient cause evidence in this pass. |
| [Pedrokostam/OkapiLauncher#93](https://github.com/Pedrokostam/OkapiLauncher/issues/93) | Recurring check behavior. |
| [Koniverse/SubWallet-Extension#2977](https://github.com/Koniverse/SubWallet-Extension/issues/2977) | Insufficient cause evidence in this pass. |
| [Neriderc/GVExport#104](https://github.com/Neriderc/GVExport/issues/104) | URL state on page reload. |
| [PrintMakerLab/mks-wifi-plugin#271](https://github.com/PrintMakerLab/mks-wifi-plugin/issues/271) | Explicit reset behavior. |
| [dotnet/ResXResourceManager#441](https://github.com/dotnet/ResXResourceManager/issues/441) | Private settings storage outside this experiment. |
| [tsunamods-codes/7th-Heaven#8](https://github.com/tsunamods-codes/7th-Heaven/issues/8) | Intentional reset. |
