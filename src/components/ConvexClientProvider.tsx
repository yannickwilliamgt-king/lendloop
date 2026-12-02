"use client";

import { useAuth } from "@clerk/nextjs";
import { ConvexReactClient, useConvexAuth, useMutation } from "convex/react";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import { useEffect, type ReactNode } from "react";
import { api } from "../../convex/_generated/api";
import { useI18n } from "@/i18n/I18nProvider";

const convex = new ConvexReactClient(process.env.NEXT_PUBLIC_CONVEX_URL!);

/**
 * Creates/refreshes the user's row in Convex once Clerk has signed them in, and keeps
 * their preferred language there so n8n can notify them in that language.
 */
function StoreUser() {
  const { isAuthenticated } = useConvexAuth();
  const { locale } = useI18n();
  const store = useMutation(api.users.store);
  useEffect(() => {
    if (isAuthenticated) void store({ locale });
  }, [isAuthenticated, store, locale]);
  return null;
}

export function ConvexClientProvider({ children }: { children: ReactNode }) {
  return (
    <ConvexProviderWithClerk client={convex} useAuth={useAuth}>
      <StoreUser />
      {children}
    </ConvexProviderWithClerk>
  );
}
