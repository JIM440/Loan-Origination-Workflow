import { createContext, useContext } from "react";
import type { LoanService, Staff } from "./domain";
export const AppContext = createContext<{
  staff: Staff;
  service: LoanService;
  revision: number;
  refresh: () => void;
} | null>(null);
export function useApp() {
  const context = useContext(AppContext);
  if (!context) throw new Error("Application context is unavailable.");
  return context;
}
