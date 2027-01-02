// WP1 renderer provider core: public entry point. Provider-neutral only.
export type {
  RendererProviderDescriptor, SetupStepDescriptor, SetupStepKind, AuthMethodDescriptor, RendererAuthMethod,
  ProviderCopy, ProviderActionContext, ProviderActionKind, ProviderActionRequest, RendererModelControl, RendererModeControl, ProviderRightPress, ProviderWheelScroll, ProviderScreenRow, ConversationRights,
  AssistantTerminalSetting, AssistantEnablement, CardModelReading, PaletteAccent,
} from './descriptor'
export { defaultProviderActions, ASSISTANT_TERMINAL_SETTINGS, EVERY_TERMINAL_SETTINGS, terminalSettingReach, PALETTE_ACCENTS } from './descriptor'
export type { ArgWarning, ConfigForm, FieldRow, FormGroup, FormHarness, FormHostInput, FormValues, OptionRow, PermissionChoice, RendererConfigForm, RowWhere } from './config-form'
export { formValuesOfRecord, newConfigModel, optionPlacesOf, permissionRow, readFormValues, rowsOfFields, takesAccount, writtenOptions } from './config-form'
export type { OptionsPart } from './options'
export { carriedOptions, loggingOption, optionFields, recordOptions, savedOptions, sentOptions } from './options'
export {
  registerRendererProvider, getRendererProvider, tryGetRendererProvider, listRendererProviders,
  _resetRendererProviderRegistryForTest,
} from './registry'
