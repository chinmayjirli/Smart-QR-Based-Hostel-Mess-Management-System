"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PlanType } from "@prisma/client";
import { AdminShell } from "@/components/layout/admin-shell";
import { InstallAppCard } from "@/components/pwa/install-app-card";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { paiseToRupeesString } from "@/lib/money/paise";
import { addIstDays, toIstDateString } from "@/lib/time/ist";

interface PlanDto {
  id: string;
  type: PlanType;
  name: string;
  durationDays: number;
  feePaise: number;
  graceDays: number;
  isActive: boolean;
}

interface MealSettingDto {
  effectiveFrom: string;
  breakfastStartMin: number;
  breakfastEndMin: number;
  lunchStartMin: number;
  lunchEndMin: number;
  dinnerStartMin: number;
  dinnerEndMin: number;
  cutoffMinutesBefore: number;
  guestCutoffMinutesBefore: number;
  maxGuestsPerHostPerMeal: number;
  refundValuePaise: number;
  guestMealFeePaise: number;
  defaultPlanType: PlanType;
  emailAdminOnNewReg: boolean;
}

interface TermDto {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  isActive: boolean;
}

export default function AdminSettingsPage() {
  const router = useRouter();
  const [plans, setPlans] = useState<PlanDto[]>([]);
  const [terms, setTerms] = useState<TermDto[]>([]);
  const [settings, setSettings] = useState<MealSettingDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [termName, setTermName] = useState("");
  const [termStart, setTermStart] = useState(() => toIstDateString());
  const [termEnd, setTermEnd] = useState(() => addIstDays(toIstDateString(), 150));

  const loadAll = useCallback(async () => {
    const [plansRes, settingsRes, termsRes] = await Promise.all([
      fetch("/api/admin/plans"),
      fetch("/api/admin/settings"),
      fetch("/api/admin/terms"),
    ]);
    if (plansRes.status === 401 || plansRes.status === 403) {
      router.push("/admin/login");
      return;
    }
    const pJson = (await plansRes.json()) as { plans?: PlanDto[] };
    const sJson = (await settingsRes.json()) as { active?: MealSettingDto };
    const tJson = (await termsRes.json()) as { terms?: TermDto[] };

    setPlans(pJson.plans ?? []);
    if (sJson.active) {
      setSettings({
        ...sJson.active,
        effectiveFrom: addIstDays(toIstDateString(), 1),
      });
    }
    setTerms(tJson.terms ?? []);
  }, [router]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSavePlan = async (plan: PlanDto, feeRupees: string) => {
    setError(null);
    setMessage(null);
    const res = await fetch("/api/admin/plans", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: plan.type,
        name: plan.name,
        durationDays: plan.durationDays,
        feeRupees,
        graceDays: plan.graceDays,
        isActive: plan.isActive,
      }),
    });
    const json = (await res.json()) as { error?: { message: string } };
    if (!res.ok) return setError(json.error?.message ?? "Failed to update plan.");
    setMessage(`Updated ${plan.type} plan.`);
    await loadAll();
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setError(null);
    setMessage(null);
    const res = await fetch("/api/admin/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        effectiveFrom: settings.effectiveFrom,
        breakfastStartMin: settings.breakfastStartMin,
        breakfastEndMin: settings.breakfastEndMin,
        lunchStartMin: settings.lunchStartMin,
        lunchEndMin: settings.lunchEndMin,
        dinnerStartMin: settings.dinnerStartMin,
        dinnerEndMin: settings.dinnerEndMin,
        cutoffMinutesBefore: settings.cutoffMinutesBefore,
        guestCutoffMinutesBefore: settings.guestCutoffMinutesBefore,
        maxGuestsPerHostPerMeal: settings.maxGuestsPerHostPerMeal,
        refundValueRupees: paiseToRupeesString(settings.refundValuePaise),
        guestMealFeeRupees: paiseToRupeesString(settings.guestMealFeePaise),
        defaultPlanType: settings.defaultPlanType,
        emailAdminOnNewReg: settings.emailAdminOnNewReg,
      }),
    });
    const json = (await res.json()) as { error?: { message: string } };
    if (!res.ok) return setError(json.error?.message ?? "Failed to save settings.");
    setMessage(`Meal settings scheduled effective from ${settings.effectiveFrom} (IST).`);
    await loadAll();
  };

  const handleCreateTerm = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    const res = await fetch("/api/admin/terms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: termName,
        startDate: termStart,
        endDate: termEnd,
        isActive: true,
      }),
    });
    const json = (await res.json()) as { error?: { message: string } };
    if (!res.ok) return setError(json.error?.message ?? "Failed to save term.");
    setMessage("Term saved.");
    setTermName("");
    await loadAll();
  };

  return (
    <AdminShell>
      <div className="space-y-6">
        <h1 className="text-2xl font-bold tracking-tight">Plans, Timings &amp; Term Settings</h1>
        {error && <Alert variant="destructive">{error}</Alert>}
        {message && <Alert variant="success">{message}</Alert>}

        <InstallAppCard portalLabel="Admin Command" />

        <Card>
          <CardHeader>
            <CardTitle>Mess Plans (Integer Paise &amp; Grace Days)</CardTitle>
            <CardDescription>
              Monthly plan is fixed at 30 days. Default grace period is 5 days.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {plans.map((p) => (
              <PlanEditorRow key={p.id} plan={p} onSave={handleSavePlan} />
            ))}
          </CardContent>
        </Card>

        {settings && (
          <Card>
            <CardHeader>
              <CardTitle>Meal Timings, Refund Value &amp; Guest Rules</CardTitle>
              <CardDescription>
                Changes take effect from the next IST day (stored as minutes from midnight IST).
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSaveSettings} className="grid gap-4 sm:grid-cols-3">
                <div>
                  <Label>Effective From (IST)</Label>
                  <Input
                    type="date"
                    value={settings.effectiveFrom}
                    onChange={(e) => setSettings({ ...settings, effectiveFrom: e.target.value })}
                  />
                </div>
                <div>
                  <Label>Refund Value per Meal (₹)</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={paiseToRupeesString(settings.refundValuePaise)}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        refundValuePaise: Math.round(Number(e.target.value || 0) * 100),
                      })
                    }
                  />
                </div>
                <div>
                  <Label>Guest Meal Fee (₹)</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={paiseToRupeesString(settings.guestMealFeePaise)}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        guestMealFeePaise: Math.round(Number(e.target.value || 0) * 100),
                      })
                    }
                  />
                </div>
                <div>
                  <Label>Student Cut-off (mins before)</Label>
                  <Input
                    type="number"
                    value={settings.cutoffMinutesBefore}
                    onChange={(e) =>
                      setSettings({ ...settings, cutoffMinutesBefore: Number(e.target.value) })
                    }
                  />
                </div>
                <div>
                  <Label>Guest Cut-off (mins before)</Label>
                  <Input
                    type="number"
                    value={settings.guestCutoffMinutesBefore}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        guestCutoffMinutesBefore: Number(e.target.value),
                      })
                    }
                  />
                </div>
                <div>
                  <Label>Max Guests / Host / Meal</Label>
                  <Input
                    type="number"
                    value={settings.maxGuestsPerHostPerMeal}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        maxGuestsPerHostPerMeal: Number(e.target.value),
                      })
                    }
                  />
                </div>
                <div>
                  <Label htmlFor="defaultPlanType">Default Approval Plan</Label>
                  <select
                    id="defaultPlanType"
                    value={settings.defaultPlanType}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        defaultPlanType: e.target.value as PlanType,
                      })
                    }
                    className="mt-1 flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                  >
                    <option value={PlanType.MONTHLY}>MONTHLY</option>
                    <option value={PlanType.SEMESTER}>SEMESTER</option>
                    <option value={PlanType.YEAR}>YEAR</option>
                  </select>
                </div>
                <div className="flex items-end pb-2 sm:col-span-2">
                  <label className="flex items-center gap-2 text-sm font-medium text-light-on-surface cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.emailAdminOnNewReg}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          emailAdminOnNewReg: e.target.checked,
                        })
                      }
                      className="h-4 w-4 rounded border-light-outline text-light-primary focus:ring-light-primary"
                    />
                    <span>Email me on new registrations</span>
                  </label>
                </div>
                <div className="sm:col-span-3">
                  <Button type="submit">Save Meal Settings</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle>Academic Term Dates</CardTitle>
            <CardDescription>End-of-term refunds are settled once per term.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form onSubmit={handleCreateTerm} className="grid gap-3 sm:grid-cols-4">
              <Input
                placeholder="Term name (e.g. Spring 2027)"
                value={termName}
                onChange={(e) => setTermName(e.target.value)}
                required
              />
              <Input type="date" value={termStart} onChange={(e) => setTermStart(e.target.value)} />
              <Input type="date" value={termEnd} onChange={(e) => setTermEnd(e.target.value)} />
              <Button type="submit">Add Active Term</Button>
            </form>
            <div className="space-y-2 text-sm">
              {terms.map((t) => (
                <div
                  key={t.id}
                  className="flex items-center justify-between rounded border px-3 py-2"
                >
                  <span>
                    <strong>{t.name}</strong> ({t.startDate} to {t.endDate})
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {t.isActive ? "Active" : "Inactive"}
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    </AdminShell>
  );
}

function PlanEditorRow({
  plan,
  onSave,
}: {
  plan: PlanDto;
  onSave: (plan: PlanDto, feeRupees: string) => Promise<void>;
}) {
  const [name, setName] = useState(plan.name);
  const [duration, setDuration] = useState(plan.durationDays);
  const [fee, setFee] = useState(paiseToRupeesString(plan.feePaise));
  const [grace, setGrace] = useState(plan.graceDays);

  return (
    <div className="grid gap-3 rounded-lg border p-3 sm:grid-cols-5">
      <div>
        <Label>{plan.type} Name</Label>
        <Input value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div>
        <Label>Duration (days)</Label>
        <Input
          type="number"
          value={duration}
          disabled={plan.type === PlanType.MONTHLY}
          onChange={(e) => setDuration(Number(e.target.value))}
        />
      </div>
      <div>
        <Label>Flat Fee (₹)</Label>
        <Input value={fee} onChange={(e) => setFee(e.target.value)} />
      </div>
      <div>
        <Label>Grace Days</Label>
        <Input type="number" value={grace} onChange={(e) => setGrace(Number(e.target.value))} />
      </div>
      <div className="flex items-end">
        <Button
          type="button"
          size="sm"
          onClick={() => onSave({ ...plan, name, durationDays: duration, graceDays: grace }, fee)}
        >
          Update Plan
        </Button>
      </div>
    </div>
  );
}
