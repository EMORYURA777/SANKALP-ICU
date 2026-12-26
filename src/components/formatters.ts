import type { OxygenStatus, RiskTier, Trajectory } from '../engine/types';

export function riskTierTextClass(tier: RiskTier): string {
  switch (tier) {
    case 'CRITICAL':
      return 'text-[#B91C1C] font-semibold';
    case 'HIGH':
      return 'text-[#B45309] font-semibold';
    case 'MODERATE':
      return 'text-[#0369A1] font-semibold';
    case 'LOW':
      return 'text-[#15803D] font-medium';
  }
}

export function riskTierBarClass(tier: RiskTier): string {
  switch (tier) {
    case 'CRITICAL':
      return 'bg-[#B91C1C]';
    case 'HIGH':
      return 'bg-[#B45309]';
    case 'MODERATE':
      return 'bg-[#0369A1]';
    case 'LOW':
      return 'bg-[#15803D]';
  }
}

export function riskTierSurfaceClass(tier: RiskTier): string {
  switch (tier) {
    case 'CRITICAL':
      return 'bg-[#FEF2F2] text-[#991B1B]';
    case 'HIGH':
      return 'bg-[#FFFBEB] text-[#92400E]';
    case 'MODERATE':
      return 'bg-[#F0F9FF] text-[#075985]';
    case 'LOW':
      return 'bg-[#F0FDF4] text-[#166534]';
  }
}

export function trajectoryLabel(t: Trajectory): string {
  switch (t) {
    case 'RAPID_DETERIORATION':
      return 'Rapid Deterioration';
    case 'DRIFTING':
      return 'Drifting';
    case 'STABLE':
      return 'Stable';
    case 'IMPROVING':
      return 'Improving';
  }
}

export function trajectoryTextClass(t: Trajectory): string {
  switch (t) {
    case 'RAPID_DETERIORATION':
      return 'text-[#B91C1C] font-semibold';
    case 'DRIFTING':
      return 'text-[#B45309] font-medium';
    case 'IMPROVING':
      return 'text-[#15803D] font-medium';
    case 'STABLE':
      return 'text-[#475569]';
  }
}

export function oxygenStatusLabel(s: OxygenStatus): string {
  switch (s) {
    case 'NORMAL':
      return 'Normal';
    case 'PRESSURE_LOW':
      return 'Low Pressure';
    case 'RESERVE_ONLY':
      return 'Reserve Only';
    case 'CRITICAL':
      return 'Critical';
  }
}

export function oxygenTextClass(s: OxygenStatus): string {
  switch (s) {
    case 'CRITICAL':
    case 'RESERVE_ONLY':
      return 'text-[#B91C1C] font-semibold';
    case 'PRESSURE_LOW':
      return 'text-[#B45309] font-semibold';
    default:
      return 'text-[#15803D]';
  }
}

export function formatReportAge(mins: number): string {
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem === 0 ? `${hrs}h ago` : `${hrs}h ${rem}m ago`;
}

export function drugAuditCategoryLabel(category: string): string {
  switch (category) {
    case 'DRUG_RENAL':
      return 'Drug-Renal';
    case 'NEPHROTOXIC_PAIR':
      return 'Nephrotoxic Pair';
    case 'BLEEDING_INTERACTION':
      return 'Bleeding / Platelets';
    case 'HEPATIC_CLEARANCE':
      return 'Hepatic Clearance';
    case 'CARBAPENEM_VALPROATE':
      return 'Carbapenem–Valproate';
    case 'QTC_RISK':
      return 'QTc Prolongation';
    case 'HIGH_ALERT_INFUSION':
      return 'High-Alert Infusion';
    case 'ANTIMICROBIAL_STEWARDSHIP':
      return 'AMS Stewardship';
    default:
      return category.replace(/_/g, ' ');
  }
}

