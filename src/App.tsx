import { useEffect, useMemo, useState } from 'react';
import {
  LayoutGrid,
  ListOrdered,
  Network,
  GitCompareArrows,
  FileInput,
  FileText,
  Pill,
  Cloud,
  Menu,
  X,
  Download,
  Moon,
  Sun,
} from 'lucide-react';
import { parseTelemetryInput } from './engine/parser';
import { generateMachineReadablePayload } from './engine/report';
import { SCENARIO_PRESETS } from './engine/scenarios';
import { makeBedKey, runCommandSynthesis } from './engine/synthesis';
import type {
  BedLiveOverride,
  FacilityRecord,
  FacilityStockState,
  FacilityStockStatus,
  InputFormat,
  ParseResult,
  PatientAssessment,
  PatientRecord,
  PiiRedactionEntry,
  RiskTier,
  TransferStatus,
  UserRoleView,
} from './engine/types';
import { CommandOverview } from './components/CommandOverview';
import { EscalationQueue } from './components/EscalationQueue';
import { HubAndSpokeView } from './components/HubAndSpokeView';
import { TelemetryIntakeView } from './components/TelemetryIntakeView';
import { CommandReportView } from './components/CommandReportView';
import { PatientAuditDrawer } from './components/PatientAuditDrawer';
import { FacilityResourceDrawer } from './components/FacilityResourceDrawer';
import { PharmacistAuditView } from './components/PharmacistAuditView';
import { ShiftComparisonView } from './components/ShiftComparisonView';
import { BedSbarPrintView } from './components/BedSbarPrintView';
import { HandoverRosterPrintView } from './components/HandoverRosterPrintView';
import { SavedShiftsModal } from './components/SavedShiftsModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FirebaseProvider, useFirebaseAuth } from './components/FirebaseProvider';
import {
  loadBedAudits,
  loadShiftById,
  saveShiftSnapshot,
  updateShiftTransferStatuses,
  upsertBedAudit,
} from './lib/firestoreShifts';

type ViewId = 'overview' | 'queue' | 'pharmacist' | 'hub' | 'analytics' | 'intake' | 'report';

const STORAGE_KEY = 'sankalp_icu_state_v2';
const ROLE_STORAGE_KEY = 'sankalp_icu_role_v1';
const NIGHT_STORAGE_KEY = 'sankalp_icu_night_v1';

const ROLE_OPTIONS: { id: UserRoleView; label: string; defaultView: ViewId; priorityViews: ViewId[] }[] = [
  { id: 'NODAL_OFFICER', label: 'Nodal Officer', defaultView: 'overview', priorityViews: ['overview', 'hub', 'analytics'] },
  { id: 'INTENSIVIST', label: 'Intensivist', defaultView: 'queue', priorityViews: ['queue', 'overview', 'hub'] },
  { id: 'PHARMACIST', label: 'Pharmacist', defaultView: 'pharmacist', priorityViews: ['pharmacist', 'queue', 'report'] },
];

function loadSavedRole(): UserRoleView {
  try {
    const val = window.localStorage.getItem(ROLE_STORAGE_KEY);
    if (val === 'NODAL_OFFICER' || val === 'INTENSIVIST' || val === 'PHARMACIST') return val;
  } catch {
    // ignore storage errors
  }
  return 'NODAL_OFFICER';
}

function loadSavedNightMode(): boolean {
  try {
    return window.localStorage.getItem(NIGHT_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

interface ShiftRawState {
  datasetLabel: string;
  facilities: FacilityRecord[];
  patients: PatientRecord[];
  piiRedactions: PiiRedactionEntry[];
  detectedFormats: InputFormat[];
  parseWarnings: string[];
  bedOverrides: Record<string, BedLiveOverride>;
  checkedActionsByBed: Record<string, string[]>;
  reviewedAuditIds: Record<string, boolean>;
  pharmacistNotesByBed: Record<string, string>;
  transferStatuses: Record<string, TransferStatus>;
  stockByFacility: Record<string, FacilityStockState>;
}

function buildDefaultState(): ShiftRawState {
  const preset = SCENARIO_PRESETS[0];
  const parsed = parseTelemetryInput(preset.payload);
  return {
    datasetLabel: preset.title,
    facilities: parsed.facilities,
    patients: parsed.patients,
    piiRedactions: parsed.pii_redactions,
    detectedFormats: parsed.detected_formats,
    parseWarnings: parsed.warnings,
    bedOverrides: {},
    checkedActionsByBed: {},
    reviewedAuditIds: {},
    pharmacistNotesByBed: {},
    transferStatuses: {},
    stockByFacility: {},
  };
}

function loadInitialState(): ShiftRawState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return buildDefaultState();
    const parsed = JSON.parse(raw) as Partial<ShiftRawState>;
    if (
      Array.isArray(parsed.facilities) &&
      Array.isArray(parsed.patients) &&
      parsed.patients.length > 0
    ) {
      return {
        datasetLabel: parsed.datasetLabel || 'Saved Local Shift',
        facilities: parsed.facilities,
        patients: parsed.patients,
        piiRedactions: Array.isArray(parsed.piiRedactions) ? parsed.piiRedactions : [],
        detectedFormats: Array.isArray(parsed.detectedFormats) ? parsed.detectedFormats : ['JSON'],
        parseWarnings: Array.isArray(parsed.parseWarnings) ? parsed.parseWarnings : [],
        bedOverrides: parsed.bedOverrides ?? {},
        checkedActionsByBed: parsed.checkedActionsByBed ?? {},
        reviewedAuditIds: parsed.reviewedAuditIds ?? {},
        pharmacistNotesByBed: parsed.pharmacistNotesByBed ?? {},
        transferStatuses: parsed.transferStatuses ?? {},
        stockByFacility: parsed.stockByFacility ?? {},
      };
    }
  } catch {
    // Fall back to default scenario cleanly
  }
  return buildDefaultState();
}

function persistLocalState(state: ShiftRawState) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Non-fatal if storage quota is full
  }
}

const NAV_ITEMS: { id: ViewId; label: string; icon: typeof LayoutGrid }[] = [
  { id: 'overview', label: 'Command Overview', icon: LayoutGrid },
  { id: 'queue', label: 'Escalation Queue', icon: ListOrdered },
  { id: 'pharmacist', label: 'Pharmacist Audit', icon: Pill },
  { id: 'hub', label: 'Hub-and-Spoke', icon: Network },
  { id: 'analytics', label: 'Shift Analytics', icon: GitCompareArrows },
  { id: 'intake', label: 'Telemetry Intake', icon: FileInput },
  { id: 'report', label: 'Command Report', icon: FileText },
];

function ConsoleShell() {
  const { user } = useFirebaseAuth();
  const [shiftState, setShiftState] = useState<ShiftRawState>(() => loadInitialState());
  const [roleView, setRoleView] = useState<UserRoleView>(() => loadSavedRole());
  const [nightMode, setNightMode] = useState<boolean>(() => loadSavedNightMode());
  const [activeShiftId, setActiveShiftId] = useState<string | null>(null);
  const [activeView, setActiveView] = useState<ViewId>(() => {
    const r = loadSavedRole();
    return ROLE_OPTIONS.find((opt) => opt.id === r)?.defaultView ?? 'overview';
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [shiftsModalOpen, setShiftsModalOpen] = useState(false);
  const [selectedBedKey, setSelectedBedKey] = useState<string | null>(null);
  const [sbarBedKey, setSbarBedKey] = useState<string | null>(null);
  const [rosterState, setRosterState] = useState<{
    patients: PatientAssessment[];
    scopeLabel: string;
  } | null>(null);
  const [selectedFacilityId, setSelectedFacilityId] = useState<string | null>(null);
  const [queueFilterState, setQueueFilterState] = useState<{
    key: number;
    facility: string;
    tier: RiskTier | 'ALL';
  }>({ key: 0, facility: 'ALL', tier: 'ALL' });

  useEffect(() => {
    document.documentElement.classList.toggle('night-shift', nightMode);
    try {
      window.localStorage.setItem(NIGHT_STORAGE_KEY, nightMode ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, [nightMode]);

  const handleChangeRole = (nextRole: UserRoleView) => {
    setRoleView(nextRole);
    try {
      window.localStorage.setItem(ROLE_STORAGE_KEY, nextRole);
    } catch {
      // ignore storage errors
    }
    const target = ROLE_OPTIONS.find((r) => r.id === nextRole);
    if (target) {
      setActiveView(target.defaultView);
      window.scrollTo(0, 0);
    }
  };

  const synthesis = useMemo(
    () =>
      runCommandSynthesis({
        datasetLabel: shiftState.datasetLabel,
        facilities: shiftState.facilities,
        patients: shiftState.patients,
        piiRedactions: shiftState.piiRedactions,
        detectedFormats: shiftState.detectedFormats,
        parseWarnings: shiftState.parseWarnings,
        bedOverrides: shiftState.bedOverrides,
      }),
    [shiftState]
  );

  const selectedPatient = useMemo(() => {
    if (!selectedBedKey) return null;
    return (
      synthesis.patient_assessments.find(
        (p) => makeBedKey(p.facility_id, p.bed_token) === selectedBedKey
      ) ?? null
    );
  }, [selectedBedKey, synthesis.patient_assessments]);

  const sbarPatient = useMemo(() => {
    if (!sbarBedKey) return null;
    return (
      synthesis.patient_assessments.find(
        (p) => makeBedKey(p.facility_id, p.bed_token) === sbarBedKey
      ) ?? null
    );
  }, [sbarBedKey, synthesis.patient_assessments]);

  const sbarTransfer = useMemo(() => {
    if (!sbarPatient) return null;
    return (
      synthesis.transfer_recommendations.find(
        (t) =>
          t.source_facility_id === sbarPatient.facility_id &&
          t.bed_token === sbarPatient.bed_token
      ) ?? null
    );
  }, [sbarPatient, synthesis.transfer_recommendations]);

  const selectedFacility = useMemo(() => {
    if (!selectedFacilityId) return null;
    return (
      synthesis.facility_summaries.find((f) => f.facility_id === selectedFacilityId) ?? null
    );
  }, [selectedFacilityId, synthesis.facility_summaries]);

  const activeNav = useMemo(
    () => NAV_ITEMS.find((n) => n.id === activeView) ?? NAV_ITEMS[0],
    [activeView]
  );

  const updateShiftState = (updater: (prev: ShiftRawState) => ShiftRawState) => {
    setShiftState((prev) => {
      const next = updater(prev);
      persistLocalState(next);
      return next;
    });
  };

  const syncBedAuditIfCloud = (
    bedKey: string,
    nextState: ShiftRawState,
    facilityId: string,
    bedToken: string
  ) => {
    if (!user || !activeShiftId) return;
    const ov = nextState.bedOverrides[bedKey];
    const basePt = nextState.patients.find(
      (p) => makeBedKey(p.facility_id, p.bed_token) === bedKey
    );
    const spo2Scale2 = ov?.spo2_scale_2 ?? basePt?.spo2_scale_2 ?? false;
    const checkedActionIds = nextState.checkedActionsByBed[bedKey] ?? [];
    const pharmacistNote = nextState.pharmacistNotesByBed[bedKey] ?? '';
    const assessment = synthesis.patient_assessments.find(
      (p) => makeBedKey(p.facility_id, p.bed_token) === bedKey
    );
    const pharmacistReviewed = Boolean(
      assessment &&
        assessment.drug_audits.length > 0 &&
        assessment.drug_audits.every((d) => nextState.reviewedAuditIds[d.id])
    );

    const liveOverride = ov ?? null;

    void upsertBedAudit(activeShiftId, {
      facilityId,
      bedToken,
      spo2Scale2,
      pharmacistReviewed,
      pharmacistNote,
      checkedActionIds,
      liveOverride,
    }).catch((err) => {
      console.error('Failed to sync bed audit:', err);
    });
  };

  const handleToggleSpo2Scale2 = (bedKey: string, enabled: boolean) => {
    const [facilityId, bedToken] = bedKey.split('::');
    const next: ShiftRawState = {
      ...shiftState,
      bedOverrides: {
        ...shiftState.bedOverrides,
        [bedKey]: {
          ...(shiftState.bedOverrides[bedKey] ?? {}),
          spo2_scale_2: enabled,
        },
      },
    };
    setShiftState(next);
    persistLocalState(next);
    syncBedAuditIfCloud(bedKey, next, facilityId, bedToken);
  };

  const handleApplyBedOverride = (bedKey: string, override: BedLiveOverride) => {
    const [facilityId, bedToken] = bedKey.split('::');
    const next: ShiftRawState = {
      ...shiftState,
      bedOverrides: {
        ...shiftState.bedOverrides,
        [bedKey]: override,
      },
    };
    setShiftState(next);
    persistLocalState(next);
    syncBedAuditIfCloud(bedKey, next, facilityId, bedToken);
  };

  const handleResetBedOverride = (bedKey: string) => {
    const [facilityId, bedToken] = bedKey.split('::');
    const nextOv = { ...shiftState.bedOverrides };
    delete nextOv[bedKey];
    const next: ShiftRawState = { ...shiftState, bedOverrides: nextOv };
    setShiftState(next);
    persistLocalState(next);
    syncBedAuditIfCloud(bedKey, next, facilityId, bedToken);
  };

  const handleToggleChecklistAction = (bedKey: string, actionId: string) => {
    const [facilityId, bedToken] = bedKey.split('::');
    const existing = shiftState.checkedActionsByBed[bedKey] ?? [];
    const nextIds = existing.includes(actionId)
      ? existing.filter((id) => id !== actionId)
      : [...existing, actionId];
    const next: ShiftRawState = {
      ...shiftState,
      checkedActionsByBed: {
        ...shiftState.checkedActionsByBed,
        [bedKey]: nextIds,
      },
    };
    setShiftState(next);
    persistLocalState(next);
    syncBedAuditIfCloud(bedKey, next, facilityId, bedToken);
  };

  const handleToggleAuditReviewed = (bedKey: string, auditId: string) => {
    const [facilityId, bedToken] = bedKey.split('::');
    const next: ShiftRawState = {
      ...shiftState,
      reviewedAuditIds: {
        ...shiftState.reviewedAuditIds,
        [auditId]: !shiftState.reviewedAuditIds[auditId],
      },
    };
    setShiftState(next);
    persistLocalState(next);
    syncBedAuditIfCloud(bedKey, next, facilityId, bedToken);
  };

  const handleSavePharmacistNote = (bedKey: string, note: string) => {
    const [facilityId, bedToken] = bedKey.split('::');
    const next: ShiftRawState = {
      ...shiftState,
      pharmacistNotesByBed: {
        ...shiftState.pharmacistNotesByBed,
        [bedKey]: note,
      },
    };
    setShiftState(next);
    persistLocalState(next);
    syncBedAuditIfCloud(bedKey, next, facilityId, bedToken);
  };

  const handleUpdateTransferStatus = (transferId: string, status: TransferStatus) => {
    const nextStatuses: Record<string, TransferStatus> = {
      ...shiftState.transferStatuses,
      [transferId]: status,
    };
    const next: ShiftRawState = {
      ...shiftState,
      transferStatuses: nextStatuses,
    };
    setShiftState(next);
    persistLocalState(next);
    if (user && activeShiftId) {
      void updateShiftTransferStatuses(activeShiftId, nextStatuses).catch((err) => {
        console.error('Failed to sync transfer statuses:', err);
      });
    }
  };

  const handleUpdateStockItem = (
    facilityId: string,
    itemId: string,
    status: FacilityStockStatus
  ) => {
    updateShiftState((prev) => {
      const existing = prev.stockByFacility[facilityId] ?? { items: {}, o2_reserve_hours: '' };
      return {
        ...prev,
        stockByFacility: {
          ...prev.stockByFacility,
          [facilityId]: {
            ...existing,
            items: { ...existing.items, [itemId]: status },
          },
        },
      };
    });
  };

  const handleUpdateO2Hours = (facilityId: string, hours: string) => {
    updateShiftState((prev) => {
      const existing = prev.stockByFacility[facilityId] ?? { items: {}, o2_reserve_hours: '' };
      return {
        ...prev,
        stockByFacility: {
          ...prev.stockByFacility,
          [facilityId]: { ...existing, o2_reserve_hours: hours },
        },
      };
    });
  };

  const handleNavigateQueue = (facilityId?: string, tier?: RiskTier) => {
    setQueueFilterState((prev) => ({
      key: prev.key + 1,
      facility: facilityId ?? 'ALL',
      tier: tier ?? 'ALL',
    }));
    setActiveView('queue');
    setMobileMenuOpen(false);
  };

  const handleIngestSuccess = (datasetLabel: string, parsed: ParseResult) => {
    const next: ShiftRawState = {
      datasetLabel,
      facilities: parsed.facilities,
      patients: parsed.patients,
      piiRedactions: parsed.pii_redactions,
      detectedFormats: parsed.detected_formats,
      parseWarnings: parsed.warnings,
      bedOverrides: {},
      checkedActionsByBed: {},
      reviewedAuditIds: {},
      pharmacistNotesByBed: {},
      transferStatuses: {},
      stockByFacility: shiftState.stockByFacility,
    };
    setShiftState(next);
    persistLocalState(next);
    setActiveShiftId(null);
    setSelectedBedKey(null);
    setSelectedFacilityId(null);
    setQueueFilterState((prev) => ({ key: prev.key + 1, facility: 'ALL', tier: 'ALL' }));
  };

  const handleSaveCurrentToCloud = async (shiftLabel: string) => {
    const savedId = await saveShiftSnapshot({
      shiftId: activeShiftId ?? undefined,
      shiftLabel,
      sourceFormats: shiftState.detectedFormats,
      facilities: shiftState.facilities,
      patients: shiftState.patients,
      transferStatuses: shiftState.transferStatuses,
      criticalCount: synthesis.equity_quality_kpis.critical_patients,
      highCount: synthesis.equity_quality_kpis.high_patients,
      redactionCount: synthesis.governance_audit.total_redactions,
    });
    setActiveShiftId(savedId);
    updateShiftState((prev) => ({ ...prev, datasetLabel: shiftLabel }));
  };

  const handleLoadCloudShift = async (shiftId: string) => {
    const doc = await loadShiftById(shiftId);
    if (!doc) throw new Error('Saved shift could not be found.');
    const audits = await loadBedAudits(shiftId);

    const overrides: Record<string, BedLiveOverride> = {};
    const checkedByBed: Record<string, string[]> = {};
    const notesByBed: Record<string, string> = {};
    for (const [bedKey, a] of Object.entries(audits)) {
      if (a.liveOverride) {
        overrides[bedKey] = {
          ...a.liveOverride,
          spo2_scale_2: a.liveOverride.spo2_scale_2 ?? a.spo2Scale2,
        };
      } else if (a.spo2Scale2) {
        overrides[bedKey] = { spo2_scale_2: true };
      }
      checkedByBed[bedKey] = a.checkedActionIds;
      if (a.pharmacistNote) notesByBed[bedKey] = a.pharmacistNote;
    }

    const next: ShiftRawState = {
      datasetLabel: doc.shiftLabel,
      facilities: doc.facilities,
      patients: doc.patients,
      piiRedactions: [],
      detectedFormats: doc.sourceFormats,
      parseWarnings: [],
      bedOverrides: overrides,
      checkedActionsByBed: checkedByBed,
      reviewedAuditIds: {},
      pharmacistNotesByBed: notesByBed,
      transferStatuses: doc.transferStatuses ?? {},
      stockByFacility: shiftState.stockByFacility,
    };
    setShiftState(next);
    persistLocalState(next);
    setActiveShiftId(doc.id);
    setSelectedBedKey(null);
    setSelectedFacilityId(null);
  };

  const handleExportJson = () => {
    const content = JSON.stringify(generateMachineReadablePayload(synthesis), null, 2);
    const blob = new Blob([content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sankalp-icu-payload.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const sidebarContent = (
    <div className="flex flex-col h-full">
      <div className="px-5 h-14 flex items-center border-b border-[#E2E8F0]">
        <span className="font-display text-base font-bold tracking-tight text-[#0F172A] whitespace-nowrap">
          SANKALP-ICU
        </span>
      </div>

      <nav aria-label="Primary navigation" className="flex-1 px-3 py-4 space-y-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeView === item.id;
          const isRolePriority =
            ROLE_OPTIONS.find((r) => r.id === roleView)?.priorityViews.includes(item.id) ?? false;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveView(item.id);
                setMobileMenuOpen(false);
                window.scrollTo(0, 0);
              }}
              aria-current={active ? 'page' : undefined}
              className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-[#EAF1F6] text-[#0F3D5E] font-semibold'
                  : isRolePriority
                    ? 'text-[#0F172A] font-medium hover:bg-[#F0F3F6]'
                    : 'text-[#475569] font-normal hover:bg-[#F0F3F6] hover:text-[#0F172A]'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{item.label}</span>
              {item.id === 'queue' && synthesis.equity_quality_kpis.critical_patients > 0 && (
                <span className="ml-auto font-mono text-[11px] font-semibold text-[#B91C1C] tabular-nums">
                  {synthesis.equity_quality_kpis.critical_patients}
                </span>
              )}
              {item.id === 'pharmacist' && synthesis.equity_quality_kpis.high_severity_drug_audits > 0 && (
                <span className="ml-auto font-mono text-[11px] font-semibold text-[#B45309] tabular-nums">
                  {synthesis.equity_quality_kpis.high_severity_drug_audits}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="px-5 py-4 border-t border-[#E2E8F0] text-[11px] leading-relaxed text-[#5B6B7F]">
        <p className="font-medium text-[#334155]">Clinical Governance</p>
        <p className="mt-1">
          Decision support only. Licensed intensivist confirmation required for clinical orders and transfers.
        </p>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F5F7F9] text-[#0F172A]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[248px] shrink-0 bg-white border-r border-[#DDE3EA] sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 lg:hidden flex bg-[#0F172A]/40"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <aside className="w-[260px] max-w-[82vw] bg-white h-full border-r border-[#DDE3EA] relative">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close navigation menu"
              className="absolute right-3 top-3 p-2 text-[#475569] hover:text-[#0F172A] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-14 bg-white border-b border-[#DDE3EA] px-4 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 text-[#334155] hover:bg-[#F0F3F6] rounded-md cursor-pointer shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline font-display font-semibold text-[#5B6B7F] whitespace-nowrap">
                SANKALP-ICU
              </span>
              <span className="hidden sm:inline text-[#CBD5E1]" aria-hidden="true">/</span>
              <h1 className="font-display font-semibold text-[#0F172A] truncate">
                {activeNav.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <label className="sr-only" htmlFor="role-view-select">
              Active role view
            </label>
            <select
              id="role-view-select"
              value={roleView}
              onChange={(e) => handleChangeRole(e.target.value as UserRoleView)}
              className="px-2.5 py-1.5 text-xs font-medium text-[#0F3D5E] border border-[#CBD5E1] rounded-md bg-white hover:bg-[#F8FAFC] cursor-pointer whitespace-nowrap shrink-0"
            >
              {ROLE_OPTIONS.map((r) => (
                <option key={r.id} value={r.id}>
                  Role: {r.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setNightMode((prev) => !prev)}
              aria-label={nightMode ? 'Switch to light console mode' : 'Switch to night-shift dim mode'}
              aria-pressed={nightMode}
              title={nightMode ? 'Light Console Mode' : 'Night-Shift Dim Mode'}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#334155] border border-[#CBD5E1] rounded-md hover:bg-[#F8FAFC] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {nightMode ? (
                <Sun className="w-3.5 h-3.5 text-[#B45309]" aria-hidden="true" />
              ) : (
                <Moon className="w-3.5 h-3.5 text-[#0F3D5E]" aria-hidden="true" />
              )}
              <span className="hidden md:inline">{nightMode ? 'Light' : 'Night'}</span>
            </button>
            <button
              type="button"
              onClick={() => setShiftsModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F3D5E] border border-[#CBD5E1] rounded-md hover:bg-[#F8FAFC] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Cloud className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">{user ? 'Saved Shifts' : 'Cloud Sync'}</span>
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#0F3D5E] rounded-md hover:bg-[#0B2E47] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Export JSON</span>
              <span className="sm:hidden">JSON</span>
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 w-full max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-6">
          {activeView === 'overview' && (
            <CommandOverview
              synthesis={synthesis}
              roleView={roleView}
              onNavigateQueue={handleNavigateQueue}
              onNavigateHub={() => setActiveView('hub')}
              onSelectPatient={(pt) => setSelectedBedKey(makeBedKey(pt.facility_id, pt.bed_token))}
            />
          )}

          {activeView === 'queue' && (
            <EscalationQueue
              key={queueFilterState.key}
              patients={synthesis.patient_assessments}
              facilities={synthesis.facility_summaries}
              initialFacility={queueFilterState.facility}
              initialTier={queueFilterState.tier}
              onSelectPatient={(pt) => setSelectedBedKey(makeBedKey(pt.facility_id, pt.bed_token))}
              onOpenRoster={(patients, scopeLabel) => setRosterState({ patients, scopeLabel })}
            />
          )}

          {activeView === 'pharmacist' && (
            <PharmacistAuditView
              synthesis={synthesis}
              reviewedAuditIds={shiftState.reviewedAuditIds}
              onToggleAuditReviewed={handleToggleAuditReviewed}
              onSelectPatient={(pt) => setSelectedBedKey(makeBedKey(pt.facility_id, pt.bed_token))}
            />
          )}

          {activeView === 'hub' && (
            <HubAndSpokeView
              synthesis={synthesis}
              transferStatuses={shiftState.transferStatuses}
              onUpdateTransferStatus={handleUpdateTransferStatus}
              onSelectPatient={(pt) => setSelectedBedKey(makeBedKey(pt.facility_id, pt.bed_token))}
              onSelectFacility={(fac) => setSelectedFacilityId(fac.facility_id)}
            />
          )}

          {activeView === 'analytics' && (
            <ShiftComparisonView
              currentSynthesis={synthesis}
              onSelectPatient={(facilityId, bedToken) =>
                setSelectedBedKey(makeBedKey(facilityId, bedToken))
              }
            />
          )}

          {activeView === 'intake' && (
            <TelemetryIntakeView onIngestSuccess={handleIngestSuccess} />
          )}

          {activeView === 'report' && <CommandReportView synthesis={synthesis} />}
        </main>

        {/* Quiet Footer */}
        <footer className="border-t border-[#E2E8F0] bg-white px-4 lg:px-8 py-3.5 text-xs text-[#5B6B7F] flex flex-wrap items-center justify-between gap-2">
          <span>
            SANKALP-ICU · Multi-Facility Clinical Decision Support &amp; Resource Command
          </span>
          <span>
            Active batch: {synthesis.dataset_label}
            {activeShiftId ? ' (Cloud synced)' : ''} · {synthesis.governance_audit.total_redactions} PII redacted
          </span>
        </footer>
      </div>

      {/* Patient Clinical Audit Slide-Over Drawer */}
      <PatientAuditDrawer
        patient={selectedPatient}
        checkedActionIds={selectedBedKey ? shiftState.checkedActionsByBed[selectedBedKey] ?? [] : []}
        reviewedAuditIds={shiftState.reviewedAuditIds}
        pharmacistNote={selectedBedKey ? shiftState.pharmacistNotesByBed[selectedBedKey] ?? '' : ''}
        onClose={() => setSelectedBedKey(null)}
        onToggleSpo2Scale2={handleToggleSpo2Scale2}
        onApplyBedOverride={handleApplyBedOverride}
        onResetBedOverride={handleResetBedOverride}
        onToggleChecklistAction={handleToggleChecklistAction}
        onToggleAuditReviewed={handleToggleAuditReviewed}
        onSavePharmacistNote={handleSavePharmacistNote}
        onOpenSbar={(pt) => setSbarBedKey(makeBedKey(pt.facility_id, pt.bed_token))}
      />

      {sbarPatient && (
        <BedSbarPrintView
          patient={sbarPatient}
          transfer={sbarTransfer}
          pharmacistNote={
            sbarBedKey ? shiftState.pharmacistNotesByBed[sbarBedKey] ?? '' : ''
          }
          onClose={() => setSbarBedKey(null)}
        />
      )}

      {rosterState && (
        <HandoverRosterPrintView
          datasetLabel={synthesis.dataset_label}
          facilityFilterLabel={rosterState.scopeLabel}
          patients={rosterState.patients}
          onClose={() => setRosterState(null)}
        />
      )}

      {/* Facility Capacity & Resource Drawer */}
      <FacilityResourceDrawer
        facility={selectedFacility}
        patients={synthesis.patient_assessments}
        transfers={synthesis.transfer_recommendations}
        stockState={
          selectedFacility ? shiftState.stockByFacility[selectedFacility.facility_id] : undefined
        }
        onUpdateStockItem={handleUpdateStockItem}
        onUpdateO2Hours={handleUpdateO2Hours}
        onClose={() => setSelectedFacilityId(null)}
        onSelectPatient={(pt) => setSelectedBedKey(makeBedKey(pt.facility_id, pt.bed_token))}
        onOpenFacilityInQueue={(facId) => handleNavigateQueue(facId)}
      />

      {/* Firebase Auth & Saved Shifts Modal */}
      <SavedShiftsModal
        open={shiftsModalOpen}
        activeShiftId={activeShiftId}
        currentDatasetLabel={shiftState.datasetLabel}
        onClose={() => setShiftsModalOpen(false)}
        onSaveCurrent={handleSaveCurrentToCloud}
        onLoadShift={handleLoadCloudShift}
        onShiftDeletedOrArchived={(shiftId) => {
          if (shiftId === activeShiftId) setActiveShiftId(null);
        }}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <FirebaseProvider>
        <ConsoleShell />
      </FirebaseProvider>
    </ErrorBoundary>
  );
}
