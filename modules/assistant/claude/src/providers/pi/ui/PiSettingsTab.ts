import * as fs from 'node:fs';

import { Notice, Setting } from 'obsidian';

import { probeCliInstallation } from '@/core/providers/cli/CliInstallationProbe';
import { getRuntimeEnvironmentVariables } from '@/core/providers/providerEnvironment';
import type { ProviderCliResolver } from '@/core/providers/types';
import { settingsText } from '@/i18n/settingsText';
import { PI_PROVIDER_ICON } from '@/shared/icons';
import { renderCliInstallationSetting } from '@/shared/settings/CliInstallationSetting';

import { ProviderSettingsCoordinator } from '../../../core/providers/ProviderSettingsCoordinator';
import type {
  ProviderSettingsTabRenderer,
  ProviderSettingsTabRendererContext,
} from '../../../core/providers/types';
import { t } from '../../../i18n/i18n';
import { renderEnvironmentSettingsSection } from '../../../shared/settings/EnvironmentSettingsSection';
import type { ProviderEnablementSettingOptions } from '../../../shared/settings/ProviderEnablementSetting';
import {
  renderLastEnabledProviderWarning,
  renderProviderModelEnablementWarning,
} from '../../../shared/settings/ProviderModelEnablementWarning';
import {
  type ProviderModelPickerModel,
  type ProviderModelPickerState,
  renderProviderModelPicker,
} from '../../../shared/settings/ProviderModelPicker';
import { getHostnameKey } from '../../../utils/env';
import { normalizeConfiguredCliPath } from '../../../utils/path';
import { sameDiscoveredModels, sameStringList } from '../internal/compareCollections';
import { decodePiModelId, type PiDiscoveredModel } from '../models';
import { PiModelDiscoveryService } from '../runtime/PiModelDiscoveryService';
import { resolvePiProcessSpec } from '../runtime/PiSubprocess';
import {
  getPiProviderSettings,
  normalizePiVisibleModels,
  updatePiProviderSettings,
} from '../settings';

export function createPiSettingsTabRenderer(
  workspace: { cliResolver: Pick<ProviderCliResolver, 'reset'>; },
): ProviderSettingsTabRenderer {
  return {
    render(container, context) {
      const settingsBag = context.plugin.settings as unknown as Record<string, unknown>;
      const hostnameKey = getHostnameKey();

      const enablement: Omit<ProviderEnablementSettingOptions, 'container' | 'description'> = {
        getValue: () => getPiProviderSettings(settingsBag).enabled,
        name: t('settings.providerEnablement.name', { provider: 'Pi' }),
        onChange: async (value) => {
          if (!ProviderSettingsCoordinator.canApplyProviderEnablement(
            settingsBag,
            'pi',
            value,
          )) {
            lastProviderWarning.showFor();
            return;
          }

          let accepted = true;
          await context.plugin.runProviderExecutionTransition(['pi'], async () => {
            await context.plugin.mutateSettings((settings) => {
              accepted = ProviderSettingsCoordinator.applyProviderEnablement(
                settings,
                'pi',
                value,
              );
            });
          });
          if (accepted) {
            lastProviderWarning.hide();
          } else {
            lastProviderWarning.showFor();
          }
          modelWarning.context.notifyProviderModelOptionsChanged('pi');
        },
      };

      const installationContainer = container.createDiv();
      const lastProviderWarning = renderLastEnabledProviderWarning(container);

      const modelWarning = renderProviderModelEnablementWarning(container, context, {
        getHasEnabledModels: () => getPiProviderSettings(settingsBag).visibleModels.length > 0,
        getIsEnabled: () => getPiProviderSettings(settingsBag).enabled,
        providerId: 'pi',
        providerName: 'Pi',
      });

      renderCliInstallationSetting({
        cliName: 'Pi CLI',
        icon: PI_PROVIDER_ICON,
        inspect: async () => {
          const settings = context.plugin.settings as unknown as Record<string, unknown>;
          const config = getPiProviderSettings(settings);
          return probeCliInstallation({
            path: await context.plugin.getResolvedProviderCliPath('pi'),
            configuredPath: config.cliPathsByHost[hostnameKey] || config.cliPath,
            args: ['--version'],
            env: { ...process.env, ...getRuntimeEnvironmentVariables(settings, 'pi') },
            prepareLaunch: (spec) => ({ ...spec, ...resolvePiProcessSpec(spec, spec.env.PATH ?? '') }),
          });
        },
        container: installationContainer,
        enablement,
        getValue: () => {
          const config = getPiProviderSettings(settingsBag);
          return config.cliPathsByHost[hostnameKey] || config.cliPath;
        },
        name: settingsText('CLI path'),
        onChange: async (value) => {
          const cliPathsByHost = {
            ...getPiProviderSettings(settingsBag).cliPathsByHost,
          };
          if (value) {
            cliPathsByHost[hostnameKey] = value;
          } else {
            delete cliPathsByHost[hostnameKey];
          }

          await context.plugin.applyProviderRuntimeSettings(
            ['pi'],
            (settings) => {
              updatePiProviderSettings(settings, {
                cliPathsByHost,
                discoveredModels: [],
              });
            },
            () => workspace?.cliResolver?.reset(),
          );
          context.notifyProviderModelOptionsChanged('pi');
        },
        placeholder: process.platform === 'win32'
          ? 'C:\\Users\\you\\AppData\\Roaming\\npm\\pi.cmd'
          : '/usr/local/bin/pi',
        validate: validateCliPath,
      });

      new Setting(container).setName(settingsText('Models')).setHeading();
      renderPiModelPicker(container, modelWarning.context, settingsBag);

      new Setting(container).setName(t('settings.agentSkills.sectionTitle')).setHeading();
      context.renderAgentSkillSettings(container, 'pi');

      new Setting(container).setName(settingsText('Commands')).setHeading();
      context.renderHiddenProviderCommandSetting(container, 'pi', {
        name: settingsText('Hidden Pi commands and skills'),
        desc: settingsText('Hide runtime commands and skills advertised by Pi from the command dropdown. Enter exact names without the leading slash, one per line.'),
        placeholder: 'skill:review\ncompact',
      });

      renderEnvironmentSettingsSection({
        container,
        desc: settingsText('Environment variables passed only to Pi.'),
        heading: settingsText('Environment'),
        name: settingsText('Pi environment variables'),
        placeholder: 'PI_CODING_AGENT_SESSION_DIR=/path/to/sessions',
        plugin: context.plugin,
        scope: 'provider:pi',
      });
    },
  };
}

function renderPiModelPicker(
  container: HTMLElement,
  context: ProviderSettingsTabRendererContext,
  settingsBag: Record<string, unknown>,
): void {
  const getState = (): ProviderModelPickerState => {
    const current = getPiProviderSettings(settingsBag);
    return {
      aliases: current.modelAliases,
      discoveredCount: current.discoveredModels.length,
      models: buildPiPickerModels(current.discoveredModels, current.visibleModels),
      selectedIds: current.visibleModels,
    };
  };

  renderProviderModelPicker({
    container,
    emptyCatalogText: settingsText('No Pi models discovered yet. Click Discover to load models from Pi.'),
    failedCatalogText: settingsText('Could not load the Pi model catalog. Check the CLI path and login state, then try again.'),
    getState,
    async loadCatalog() {
      const result = await new PiModelDiscoveryService(context.plugin).discoverModels();
      if (result.kind === 'skipped') {
        return getPiProviderSettings(settingsBag).discoveredModels.length > 0 ? 'loaded' : 'empty';
      }
      if (result.diagnostics) {
        new Notice(settingsText("Pi discovery failed: {0}", [result.diagnostics]));
        return 'failed';
      }

      const current = getPiProviderSettings(settingsBag);
      const normalizedVisibleModels = normalizePiVisibleModels(current.visibleModels, result.models);
      const catalogChanged = !sameDiscoveredModels(current.discoveredModels, result.models);
      const visibilityChanged = !sameStringList(current.visibleModels, normalizedVisibleModels);
      if (catalogChanged || visibilityChanged) {
        await context.plugin.mutateSettings((settings) => {
          updatePiProviderSettings(settings, {
            discoveredModels: result.models,
            visibleModels: normalizedVisibleModels,
          });
        });
        context.notifyProviderModelOptionsChanged('pi');
      }
      return result.models.length > 0 ? 'loaded' : 'empty';
    },
    loadingCatalogText: settingsText('Loading Pi model catalog...'),
    modifier: 'pi',
    async onAliasesChange(modelAliases) {
      await context.plugin.mutateSettings((settings) => {
        updatePiProviderSettings(settings, { modelAliases });
      });
      context.notifyProviderModelOptionsChanged('pi');
    },
    async onSelectedIdsChange(visibleModels) {
      const current = getPiProviderSettings(settingsBag);
      const normalized = normalizePiVisibleModels(visibleModels, current.discoveredModels);
      if (sameStringList(current.visibleModels, normalized)) {
        return;
      }

      await context.plugin.mutateSettings((settings) => {
        updatePiProviderSettings(settings, { visibleModels: normalized });
      });
      context.notifyProviderModelOptionsChanged('pi');
    },
    providerName: 'Pi',
  });
}

function validateCliPath(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  const expandedPath = normalizeConfiguredCliPath(trimmed);
  if (!fs.existsSync(expandedPath)) {
    return settingsText('Path does not exist');
  }

  if (!fs.statSync(expandedPath).isFile()) {
    return settingsText('Path must point to a file');
  }

  return null;
}

function buildPiPickerModels(
  discoveredModels: PiDiscoveredModel[],
  visibleModels: string[],
): ProviderModelPickerModel[] {
  const models: ProviderModelPickerModel[] = [];
  const discoveredIds = new Set<string>();

  for (const model of discoveredModels) {
    discoveredIds.add(model.encodedId);
    models.push({
      description: buildPiModelDescription(model),
      id: model.encodedId,
      isAvailable: true,
      name: model.label || model.id,
      providerKey: model.provider.toLowerCase(),
      providerLabel: formatProviderLabel(model.provider),
    });
  }

  for (const encodedId of visibleModels) {
    if (discoveredIds.has(encodedId)) {
      continue;
    }

    const decoded = decodePiModelId(encodedId);
    const provider = decoded?.provider ?? 'pi';
    models.push({
      description: settingsText('Configured model'),
      id: encodedId,
      isAvailable: false,
      name: decoded?.modelId ?? encodedId,
      providerKey: provider.toLowerCase(),
      providerLabel: formatProviderLabel(provider),
      unavailableMessage: settingsText('Not currently reported by Pi'),
    });
  }

  return models.sort((left, right) => {
    const providerCmp = (left.providerLabel ?? '').localeCompare(right.providerLabel ?? '');
    if (providerCmp !== 0) {
      return providerCmp;
    }
    return left.name.localeCompare(right.name);
  });
}

function buildPiModelDescription(model: PiDiscoveredModel): string {
  const details: string[] = [];
  if (model.api) {
    details.push(`API: ${model.api}`);
  }
  if (model.contextWindow) {
    details.push(settingsText("{0} context", [model.contextWindow.toLocaleString()]));
  }
  if (model.maxTokens) {
    details.push(settingsText("{0} output", [model.maxTokens.toLocaleString()]));
  }
  if (model.input.includes('image')) {
    details.push(settingsText('image input'));
  }
  details.push(model.reasoning
    ? settingsText("thinking: {0}", [model.thinkingLevels.join(', ')])
    : settingsText('thinking: off'));

  return details.join(' | ');
}

function formatProviderLabel(provider: string): string {
  const normalized = provider.trim();
  const knownProviders: Record<string, string> = {
    anthropic: 'Anthropic',
    deepseek: 'DeepSeek',
    google: 'Google',
    openai: 'OpenAI',
    xai: 'xAI',
  };
  const known = knownProviders[normalized.toLowerCase()];
  if (known) {
    return known;
  }

  return normalized
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ') || 'Pi';
}
