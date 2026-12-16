import type { ReactNode } from 'react'
import { VaultContext, useStateMachine } from './useVault'
export function VaultProvider({ children }: { children: ReactNode }) {
  const model = useStateMachine()
  return <VaultContext.Provider value={model}>{children}</VaultContext.Provider>
}
