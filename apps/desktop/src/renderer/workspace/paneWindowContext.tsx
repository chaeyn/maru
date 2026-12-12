import { createContext, useContext, type ReactNode } from 'react'
import { closeWorkspacePane, requestClosePopoutPane, requestDockBack } from './workspaceStore'

type PaneWindowMode = {
  readonly poppedOut: boolean
  readonly windowId: string | null
}

const PaneWindowContext = createContext<PaneWindowMode>({ poppedOut: false, windowId: null })

export function PaneWindowProvider({
  windowId,
  children,
}: {
  windowId: string
  children: ReactNode
}) {
  return (
    <PaneWindowContext.Provider value={{ poppedOut: true, windowId }}>
      {children}
    </PaneWindowContext.Provider>
  )
}

export function usePaneWindowMode(): PaneWindowMode {
  return useContext(PaneWindowContext)
}

export function useClosePane(paneId: string): () => void {
  const { poppedOut, windowId } = usePaneWindowMode()
  return () => {
    if (poppedOut && windowId) {
      requestClosePopoutPane(windowId)
      return
    }
    closeWorkspacePane(paneId)
  }
}

export function useDockBack(): (() => void) | undefined {
  const { poppedOut, windowId } = usePaneWindowMode()
  if (!poppedOut || !windowId) return undefined
  return () => requestDockBack(windowId)
}
