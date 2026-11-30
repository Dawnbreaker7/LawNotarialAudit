"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { BranchCode, SessionRole } from "@/types/database";

export interface OwnerSessionInfo {
  role: SessionRole;
  branch_id: string;
  branch_code: BranchCode;
  branch_name: string;
  staff_name: string | null;
  is_dev: boolean;
}

const DEFAULT_OWNER_SESSION: OwnerSessionInfo = {
  role: "owner",
  branch_id: "",
  branch_code: "OWNER",
  branch_name: "Owner",
  staff_name: null,
  is_dev: false,
};

const OwnerSessionContext = createContext<OwnerSessionInfo>(
  DEFAULT_OWNER_SESSION
);

export function OwnerSessionProvider({
  value,
  children,
}: {
  value: OwnerSessionInfo;
  children: ReactNode;
}) {
  return (
    <OwnerSessionContext.Provider value={value}>
      {children}
    </OwnerSessionContext.Provider>
  );
}

export function useOwnerSession(): OwnerSessionInfo {
  return useContext(OwnerSessionContext);
}
