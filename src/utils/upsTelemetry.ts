import { Device, Language, MapLink, MapNode } from '../types';

export interface UpsSpecLike {
  upsType?: string;
  upsVoltage?: string;
  upsCapacityValue?: number;
  upsCapacityUnit?: 'Ah' | 'Wh';
  upsCapacityAh?: string;
  upsCapacityWh?: string;
  upsHasInverter?: boolean;
  upsInverterInputVoltage?: string;
  upsHasCharger?: boolean;
  upsChargerValue?: number;
  upsChargerUnit?: 'A' | 'W' | 'Ah' | 'Wh';
}

export interface ConnectedUpsHost {
  node: MapNode;
  device?: Device;
  watts: number;
  state: 'up' | 'down' | 'unmanaged';
}

export interface UpsTelemetryMetrics {
  nominalVoltageV: number;
  batteryVoltageV: number;
  chargingVoltageV: number;
  totalWh: number;
  totalAh: number;
  efficiencyFactor: number;
  usableWh: number;
  totalLoadW: number;
  runtimeHours: number | null;
  chargerWatts: number | null;
  netChargeWatts: number | null;
  cannotChargeUnderLoad: boolean;
  chargeTimeHours: number | null;
}

function parseNum(val?: string | number): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (!val) return 0;
  const parsed = parseFloat(String(val).replace(/[^\d.]/g, ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Returns real-world charging voltage based on battery chemistry and nominal bank voltage
 * (14.4V for 12V LiFePO4, 12.6V for 12V Li-Ion, 14.2V for 12V AGM/Gel/Lead-Acid, scaled 2x for 24V, 4x for 48V).
 */
export function getChargingVoltage(upsType?: string, bankVoltageV: number = 12): number {
  const chem = (upsType || '').trim().toLowerCase();
  let base12V = 14.2;
  if (chem.includes('lifepo4')) {
    base12V = 14.4;
  } else if (chem.includes('li-ion') || chem.includes('lithium')) {
    base12V = 12.6;
  } else if (chem.includes('agm') || chem.includes('gel') || chem.includes('lead')) {
    base12V = 14.2;
  }
  if (bankVoltageV >= 200) return bankVoltageV;
  const multiplier = Math.max(1, Math.round(bankVoltageV / 12));
  return Math.round(base12V * multiplier * 10) / 10;
}

export function getUpsEfficiencyFactor(upsType?: string, hasInverter?: boolean): number {
  const chem = (upsType || '').trim().toLowerCase();
  const isLithium = chem.includes('lifepo4') || chem.includes('li-ion') || chem.includes('lithium');
  if (isLithium) {
    return hasInverter ? 0.75 : 0.85;
  }
  const isLeadAcid = chem.includes('agm') || chem.includes('gel') || chem.includes('lead');
  if (isLeadAcid) {
    return hasInverter ? 0.48 : 0.55;
  }
  if (chem.includes('online')) {
    return 0.80;
  }
  return hasInverter ? 0.75 : 0.85;
}

export function calculateUpsMetrics(
  spec: UpsSpecLike,
  connectedHosts: ConnectedUpsHost[] = []
): UpsTelemetryMetrics {
  const nominalVoltageV = parseNum(spec.upsVoltage) || 12;
  const batteryVoltageV =
    spec.upsHasInverter && parseNum(spec.upsInverterInputVoltage) > 0
      ? parseNum(spec.upsInverterInputVoltage)
      : nominalVoltageV;

  let totalWh = 0;
  let totalAh = 0;

  if (spec.upsCapacityUnit === 'Wh' && (spec.upsCapacityValue || 0) > 0) {
    totalWh = spec.upsCapacityValue || 0;
    totalAh = batteryVoltageV > 0 ? totalWh / batteryVoltageV : 0;
  } else if (spec.upsCapacityUnit === 'Ah' && (spec.upsCapacityValue || 0) > 0) {
    totalAh = spec.upsCapacityValue || 0;
    totalWh = totalAh * batteryVoltageV;
  } else {
    const rawWh = parseNum(spec.upsCapacityWh);
    const rawAh = parseNum(spec.upsCapacityAh);
    if (rawWh > 0) {
      totalWh = rawWh;
      totalAh = rawAh > 0 ? rawAh : batteryVoltageV > 0 ? rawWh / batteryVoltageV : 0;
    } else if (rawAh > 0) {
      totalAh = rawAh;
      totalWh = rawAh * batteryVoltageV;
    }
  }

  const efficiencyFactor = getUpsEfficiencyFactor(spec.upsType, spec.upsHasInverter);
  const usableWh = totalWh * efficiencyFactor;

  const totalLoadW = connectedHosts.reduce((sum, h) => sum + (h.watts > 0 ? h.watts : 0), 0);
  const runtimeHours = totalLoadW > 0 && usableWh > 0 ? usableWh / totalLoadW : null;

  const chargingVoltageV = getChargingVoltage(spec.upsType, batteryVoltageV);
  let chargerWatts: number | null = null;
  let netChargeWatts: number | null = null;
  let cannotChargeUnderLoad = false;
  let chargeTimeHours: number | null = null;

  if (spec.upsHasCharger && (spec.upsChargerValue || 0) > 0) {
    const cVal = spec.upsChargerValue || 0;
    const rawUnit = spec.upsChargerUnit || 'A';
    const isWatt = rawUnit === 'W' || rawUnit === 'Wh';
    chargerWatts = isWatt ? cVal : cVal * chargingVoltageV;
    netChargeWatts = chargerWatts - totalLoadW;

    if (chargerWatts > 0 && totalLoadW >= chargerWatts) {
      cannotChargeUnderLoad = true;
    } else if (netChargeWatts > 0 && totalWh > 0) {
      chargeTimeHours = totalWh / netChargeWatts;
    }
  }

  return {
    nominalVoltageV,
    batteryVoltageV,
    chargingVoltageV,
    totalWh: Math.round(totalWh * 10) / 10,
    totalAh: Math.round(totalAh * 10) / 10,
    efficiencyFactor,
    usableWh: Math.round(usableWh * 10) / 10,
    totalLoadW: Math.round(totalLoadW * 10) / 10,
    runtimeHours,
    chargerWatts: chargerWatts ? Math.round(chargerWatts * 10) / 10 : null,
    netChargeWatts: netChargeWatts !== null ? Math.round(netChargeWatts * 10) / 10 : null,
    cannotChargeUnderLoad,
    chargeTimeHours,
  };
}

export interface EffectiveUpsCharger {
  label: string | null;
  isOverridden: boolean;
  isNone: boolean;
  defaultLabel: string | null;
  parsedValue: number | null;
  parsedUnit: 'A' | 'W' | null;
}

/**
 * Parses charger strings such as "5A", "2×5A", "4A + 3A", "120W", or "2×5A (external)"
 * into a total numeric value and unit for telemetry calculations.
 */
export function parseChargerString(raw?: string): { value: number; unit: 'A' | 'W' } | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || /^none$/i.test(trimmed)) return null;

  // Match compound terms like "2×5A", "2x5A", "4A + 3A", "10A", "120W"
  const termRegex = /(\d+(?:[.,]\d+)?)\s*(?:[×x*]\s*(\d+(?:[.,]\d+)?))?\s*(A|W)\b/gi;
  let totalA = 0;
  let totalW = 0;
  let hasA = false;
  let hasW = false;
  let match: RegExpExecArray | null;

  while ((match = termRegex.exec(trimmed)) !== null) {
    const first = parseFloat(match[1].replace(',', '.'));
    const second = match[2] ? parseFloat(match[2].replace(',', '.')) : null;
    const unit = match[3].toUpperCase();
    const val = second !== null ? first * second : first;
    if (!Number.isFinite(val) || val <= 0) continue;
    if (unit === 'W') {
      totalW += val;
      hasW = true;
    } else {
      totalA += val;
      hasA = true;
    }
  }

  if (hasW && !hasA) return { value: Math.round(totalW * 10) / 10, unit: 'W' };
  if (hasA && !hasW) return { value: Math.round(totalA * 10) / 10, unit: 'A' };
  return null;
}

/**
 * Resolves the effective UPS charger configuration for a map node,
 * preferring node.upsChargerOverride over the global device template (or node defaults).
 */
export function resolveEffectiveUpsCharger(
  node: Pick<MapNode, 'upsChargerOverride' | 'upsHasCharger' | 'upsChargerValue' | 'upsChargerUnit'>,
  device?: Pick<Device, 'upsHasCharger' | 'upsChargerValue' | 'upsChargerUnit'> | null
): EffectiveUpsCharger {
  const source = device && (device.upsHasCharger !== undefined || device.upsChargerValue !== undefined)
    ? device
    : node;

  let defaultLabel: string | null = null;
  let defaultVal: number | null = null;
  let defaultUnit: 'A' | 'W' | null = null;

  if (source.upsHasCharger && (source.upsChargerValue || 0) > 0) {
    defaultVal = source.upsChargerValue || 0;
    const rawUnit = source.upsChargerUnit as string | undefined;
    defaultUnit = rawUnit === 'W' || rawUnit === 'Wh' ? 'W' : 'A';
    defaultLabel = `${defaultVal}${defaultUnit}`;
  }

  const override = (node.upsChargerOverride || '').trim();
  if (override) {
    if (/^none$/i.test(override)) {
      return {
        label: null,
        isOverridden: true,
        isNone: true,
        defaultLabel,
        parsedValue: null,
        parsedUnit: null,
      };
    }
    const parsed = parseChargerString(override);
    return {
      label: override,
      isOverridden: true,
      isNone: false,
      defaultLabel,
      parsedValue: parsed?.value ?? null,
      parsedUnit: parsed?.unit ?? null,
    };
  }

  return {
    label: defaultLabel,
    isOverridden: false,
    isNone: false,
    defaultLabel,
    parsedValue: defaultVal,
    parsedUnit: defaultUnit,
  };
}

export function formatDurationHm(hours: number | null, language: Language): string {
  if (hours === null || !Number.isFinite(hours) || hours <= 0) return '—';
  const totalMinutes = Math.round(hours * 60);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  const hUnit = language === 'UA' ? 'г' : language === 'RU' ? 'ч' : 'h';
  const mUnit = language === 'UA' ? 'хв' : language === 'RU' ? 'м' : 'm';
  if (h === 0) return `${m}${mUnit}`;
  if (m === 0) return `${h}${hUnit}`;
  return `${h}${hUnit} ${m}${mUnit}`;
}

export function getUpsConnectedHosts(
  upsNodeId: string,
  nodes: MapNode[],
  links: MapLink[],
  devices: Device[],
  resolveNodeState: (node: MapNode) => 'up' | 'down' | 'unmanaged'
): { hosts: ConnectedUpsHost[]; isOutage: boolean } {
  const seenNodeIds = new Set<string>();
  const hosts: ConnectedUpsHost[] = [];

  for (const link of links) {
    let otherId: string | null = null;
    if (link.fromNodeId === upsNodeId && link.toNodeId) otherId = link.toNodeId;
    else if (link.toNodeId === upsNodeId && link.fromNodeId) otherId = link.fromNodeId;

    if (!otherId || otherId === upsNodeId || seenNodeIds.has(otherId)) continue;
    const otherNode = nodes.find((n) => n.id === otherId);
    if (!otherNode || otherNode.type === 'ups') continue;

    seenNodeIds.add(otherId);
    const dev = otherNode.deviceId
      ? devices.find((d) => d.id === otherNode.deviceId)
      : devices.find((d) => d.name.trim().toLowerCase() === otherNode.label.trim().toLowerCase());

    const watts = otherNode.powerConsumptionW ?? dev?.powerConsumptionW ?? 15;
    const state = resolveNodeState(otherNode);
    hosts.push({ node: otherNode, device: dev, watts, state });
  }

  const monitoredHosts = hosts.filter((h) => h.state === 'up' || h.state === 'down');
  const isOutage = monitoredHosts.length > 0 && monitoredHosts.every((h) => h.state === 'down');

  return { hosts, isOutage };
}

