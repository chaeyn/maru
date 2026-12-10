import { ChatModelSettings } from './ChatModelSettings'
import { useT } from '../i18n'
import { ModelCatalog } from './ModelCatalog'
import { ModelFallbackSettings } from './ModelFallbackSettings'
import { ModelsProviders } from './ModelsProviders'
import { TaskModelsSettings } from './TaskModelsSettings'

export function AccountSettings({ onOpenConnection }: { onOpenConnection?(): void } = {}) {
  const t = useT()
  return (
    <>
      <p className="settings-lede">{t('models.lede')}</p>
      <ModelsProviders onOpenConnection={onOpenConnection} />
      <ModelCatalog />
      <ChatModelSettings />
      <ModelFallbackSettings />
      <TaskModelsSettings />
    </>
  )
}
