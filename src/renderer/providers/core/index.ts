// WP1 renderer provider core: public entry point. Provider-neutral only.
export type {
  RendererProviderDescriptor, SetupStepDescriptor, SetupStepKind, AuthMethodDescriptor, RendererAuthMethod,
  ProviderCopy, ProviderActionContext, ProviderActionKind, ProviderActionRequest, RendererModelControl, RendererModeControl, ProviderRightPress, ProviderWheelScroll, ProviderScreenRow, ConversationRights,
  AssistantTerminalSetting, AssistantEnablement, CardModelReading, PaletteAccent,
} from './descriptor'
export { defaultProviderActions, ASSISTANT_TERMINAL_SETTINGS, EVERY_TERMINAL_SETTINGS, terminalSettingReach, PALETTE_ACCENTS } from './descriptor'
export type { ArgWarning, ConfigForm, FormHostInput, FormValues, PermissionChoice, RendererConfigForm, RowWhere } from './config-form'
export {
  registerRendererProvider, getRendererProvider, tryGetRendererProvider, listRendererProviders,
  _resetRendererProviderRegistryForTest,
} from './registry'
