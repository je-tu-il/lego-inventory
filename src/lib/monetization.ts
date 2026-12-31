"use client";

import { useEffect, useState } from "react";

export type PlanKey = "monthly" | "yearly" | "lifetime";

export interface PlanInfo {
  key: PlanKey;
  productId: string;
  priceEur: number;
  kind: "subscription" | "one_time";
  period?: "month" | "year";
}

export interface MonetizationState {
  pro: boolean;
  planId: string | null;
  planKind: "subscription" | "one_time" | null;
  purchasedAt: number | null;
  aiOptIn: boolean;
  aiScansByMonth: Record<string, number>;
}

export const PLANS: Record<PlanKey, PlanInfo> = {
  monthly: {
    key: "monthly",
    productId: "fr.jules.studshelf.pro.monthly",
    priceEur: 2.99,
    kind: "subscription",
    period: "month",
  },
  yearly: {
    key: "yearly",
    productId: "fr.jules.studshelf.pro.yearly",
    priceEur: 24.99,
    kind: "subscription",
    period: "year",
  },
  lifetime: {
    key: "lifetime",
    productId: "fr.jules.studshelf.pro.lifetime",
    priceEur: 19.99,
    kind: "one_time",
  },
};

export const FREE_AI_SCANS_PER_MONTH = 5;
export const PRO_AI_SCANS_PER_MONTH = 100;

const STORE_KEY = "studshelf_monetization_v1";
const CHANGE_EVENT = "studshelf-monetization-change";

function monthKey(now = Date.now()): string {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function defaultState(): MonetizationState {
  return {
    pro: false,
    planId: null,
    planKind: null,
    purchasedAt: null,
    aiOptIn: false,
    aiScansByMonth: {},
  };
}

export function loadMonetization(): MonetizationState {
  if (typeof window === "undefined") return defaultState();
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw) as Partial<MonetizationState>;
    return {
      ...defaultState(),
      ...parsed,
      aiScansByMonth: parsed.aiScansByMonth && typeof parsed.aiScansByMonth === "object" ? parsed.aiScansByMonth : {},
    };
  } catch {
    return defaultState();
  }
}

function saveMonetization(state: MonetizationState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORE_KEY, JSON.stringify(state));
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: state }));
  } catch {
    // ignore storage errors
  }
}

interface NativePurchasesPlugin {
  purchasePackage?: (opts: { identifier: string }) => Promise<{ customerInfo?: { entitlements?: { active?: { pro?: unknown } } } }>;
  restorePurchases?: () => Promise<{ customerInfo?: { entitlements?: { active?: { pro?: unknown } } } }>;
}

function getNativePurchases(): NativePurchasesPlugin | null {
  if (typeof window === "undefined") return null;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean; Plugins?: { Purchases?: NativePurchasesPlugin } } }).Capacitor;
  return cap?.isNativePlatform?.() ? cap.Plugins?.Purchases ?? null : null;
}

export function getAiQuota(state = loadMonetization(), now = Date.now()) {
  const mKey = monthKey(now);
  const used = state.aiScansByMonth[mKey] || 0;
  const limit = state.pro ? PRO_AI_SCANS_PER_MONTH : FREE_AI_SCANS_PER_MONTH;
  return {
    used,
    limit,
    remaining: Math.max(0, limit - used),
    month: mKey,
  };
}

export function setAiOptIn(enabled: boolean): MonetizationState {
  const next = { ...loadMonetization(), aiOptIn: enabled };
  saveMonetization(next);
  return next;
}

export function consumeAiScan(now = Date.now()): { ok: boolean; remaining: number } {
  const st = loadMonetization();
  const q = getAiQuota(st, now);
  if (q.remaining <= 0) return { ok: false, remaining: 0 };
  const next: MonetizationState = {
    ...st,
    aiScansByMonth: { ...st.aiScansByMonth, [q.month]: q.used + 1 },
  };
  saveMonetization(next);
  return { ok: true, remaining: Math.max(0, q.limit - (q.used + 1)) };
}

export async function purchasePlan(planKey: PlanKey, now = Date.now()): Promise<{ ok: boolean; plan?: PlanInfo; reason?: string }> {
  const plan = PLANS[planKey];
  const native = getNativePurchases();
  if (native?.purchasePackage) {
    try {
      const res = await native.purchasePackage({ identifier: plan.productId });
      if (!res?.customerInfo?.entitlements?.active?.pro) {
        return { ok: false, reason: "cancelled" };
      }
    } catch (e) {
      return { ok: false, reason: (e as Error).message || "store_error" };
    }
  }
  const next: MonetizationState = {
    ...loadMonetization(),
    pro: true,
    planId: plan.productId,
    planKind: plan.kind,
    purchasedAt: now,
  };
  saveMonetization(next);
  return { ok: true, plan };
}

export async function restorePurchases(): Promise<{ ok: boolean; restored: boolean; reason?: string }> {
  const native = getNativePurchases();
  if (native?.restorePurchases) {
    try {
      const res = await native.restorePurchases();
      const active = Boolean(res?.customerInfo?.entitlements?.active?.pro);
      const next = { ...loadMonetization(), pro: active };
      saveMonetization(next);
      return { ok: true, restored: active };
    } catch (e) {
      return { ok: false, restored: false, reason: (e as Error).message || "restore_failed" };
    }
  }
  const st = loadMonetization();
  return { ok: true, restored: st.pro };
}

export function useMonetization(): MonetizationState {
  const [state, setState] = useState<MonetizationState>(defaultState);

  useEffect(() => {
    setState(loadMonetization());
    const onChange = () => setState(loadMonetization());
    window.addEventListener(CHANGE_EVENT, onChange);
    return () => window.removeEventListener(CHANGE_EVENT, onChange);
  }, []);

  return state;
}
