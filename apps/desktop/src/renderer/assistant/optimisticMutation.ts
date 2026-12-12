import { showToast } from './toasts'
import { t } from '../i18n'

type MutationResult = { ok: true } | { ok: false; error: string }

type OptimisticMutation<TSnapshot> = {
  apply(): TSnapshot
  rollback(snapshot: TSnapshot): void
  commit(): Promise<MutationResult>
  failureLabel: string
  retry?: () => void
}

export async function runOptimisticMutation<TSnapshot>(
  mutation: OptimisticMutation<TSnapshot>,
): Promise<boolean> {
  const snapshot = mutation.apply()
  let result: MutationResult
  try {
    result = await mutation.commit()
  } catch (error) {
    result = {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    }
  }
  if (result.ok) return true
  mutation.rollback(snapshot)
  const retry =
    mutation.retry ??
    (() => {
      void runOptimisticMutation(mutation)
    })
  showToast(`${mutation.failureLabel}: ${result.error}`, {
    label: t('common.retry'),
    run: retry,
  })
  return false
}
