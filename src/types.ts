export type UserRole = 
  | 'SUPER_ADMIN' 
  | 'ADMIN' 
  | 'MAPS_ADMIN' 
  | 'MAPS_OPERATOR' 
  | 'GROUP_MANAGER' 
  | 'GROUP_VIEWER'
  | 'NO_ACCESS';

export const ROLE_PRIORITY: Record<UserRole, number> = {
  SUPER_ADMIN: 6,
  ADMIN: 5,
  MAPS_ADMIN: 4,
  MAPS_OPERATOR: 3,
  GROUP_MANAGER: 2,
  GROUP_VIEWER: 1,
  NO_ACCESS: 0,
};

export type Language = 'UA' | 'EN' | 'RU' | 'PL' | 'ES' | 'DE';
export const SUPPORTED_LANGUAGES: readonly Language[] = ['EN', 'UA', 'RU', 'PL', 'ES', 'DE'] as const;
export const LANGUAGE_LABELS: Record<Language, string> = {
  UA: 'UA (Українська)',
  EN: 'EN (English)',
  RU: 'RU (Русский)',
  PL: 'PL (Polski)',
  ES: 'ES (Español)',
  DE: 'DE (Deutsch)',
};
export type ThemeMode = 'light' | 'dark' | 'system';
export type ThemeStorageMode = 'user' | 'browser';

export interface BrandingConfig {
  appName: string;
  appShortName: string;
  appSubtitle: string;
  demoMode?: boolean;
  demoIdleTimeoutMinutes?: number;
  demoTabCloseTimeoutMinutes?: number;
  githubUrl?: string | null;
  zabbixEnabled?: boolean;
  enabledLanguages?: Language[];
  defaultLanguage?: Language;
}

export interface UserSessionInfo {
  tokenPrefix: string;
  ip: string;
  loginAt: string;
  userAgent?: string;
}

export interface User {
  id: string;
  username: string;
  name: string;
  role: UserRole;
  groupId: string | null;
  groupIds?: string[];
  language: Language;
  theme: ThemeMode;
  passwordChangeForbidden: boolean;
  passwordForbiddenSetBy?: UserRole;
  isBlocked?: boolean;
  initialPassword?: string;
  sessionLifetime?: string | null;
  failedLoginAttempts?: number;
  lockoutUntil?: string | null;
  lastFailedLoginAttempt?: string | null;
  isLockedOut?: boolean;
  lockoutRemainingMin?: number;
  disableAccountLockout?: boolean;
  hideSelectionHint?: boolean;
  showGreenStatusIndicator?: boolean;
  highlightOverlaps?: boolean;
  isOnline?: boolean;
  activeSessionsCount?: number;
  sessions?: UserSessionInfo[];
  createdBy?: string;
  createdByRole?: UserRole;
  isRoot?: boolean;
  canManageSuperAdmins?: boolean;
}

export type CategoryAccess = 'RW' | 'RO' | 'NO_ACCESS';

export interface MapCategory {
  id: string;
  name: string;
  parentId?: string | null;
  description?: string;
  order?: number;
  createdAt: string;
}

export interface Group {
  id: string;
  name: string;
  parentId: string | null;
  description?: string;
  role: UserRole;
  categoryPermissions?: Record<string, CategoryAccess>;
  createdAt: string;
  userIds?: string[];
  users?: string[];
}

export type EquipmentShape = 'oval' | 'rectangle' | 'cloud' | 'cloud-x2' | 'cloud-x3' | 'rhombus' | 'trapezoid' | 'parallelogram' | 'hexagon';

export type EquipmentType = 
  | 'switch' 
  | 'router' 
  | 'antenna' 
  | 'wifi_router' 
  | 'server' 
  | 'unmanaged_switch' 
  | 'client'
  | 'ups'
  | 'gpon_optic'
  | 'generic';

export type PonElementType = 'splitter' | 'pon_box' | 'fob';
export type PonSplitRatio = 'none' | '1:2' | '1:4' | '1:8' | '1:16' | '1:32' | '1:64';
export type PonPortSide = 'top' | 'bottom' | 'left' | 'right';

export type CustomerSubcategory =
  | 'residential'
  | 'campus'
  | 'leased_line'
  | 'wireless'
  | 'other';

export type PingStatus = 'up' | 'down' | 'disabled' | 'unknown';

export type MediumType = 'twisted_pair' | 'optics' | 'epon' | 'gpon' | 'wireless' | 'power';

export type LinkSpeed = '10M' | '100M' | '1G' | '2.5G' | '10G' | '40G' | '100G';

export interface Device {
  id: string;
  name: string;
  ip: string;
  type: EquipmentType;
  shape: EquipmentShape;
  model?: string;
  groupId: string;
  groupIds?: string[];
  pingEnabled: boolean;
  status: PingStatus;
  lastPingMs?: number;
  lastSeen?: string;
  source: 'manual' | 'sync';
  notes?: string;
  shortName?: string;
  mac?: string;
  deviceType?: string;
  contract?: string;
  phone?: string;
  vlan?: string;
  isHiddenFromOthers?: boolean;
  disablePortMonitoring?: boolean;
  isUnmanaged?: boolean;
  manualCategory?: string;
  customerSubcategory?: CustomerSubcategory;
  powerConsumptionW?: number;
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
  upsChargerUnit?: 'A' | 'W';
  ponElementType?: PonElementType;
  ponSplitRatio?: PonSplitRatio;
  ponInSide?: PonPortSide;
  ponOutSide?: PonPortSide;
  createdBy?: string;
  createdByRole?: UserRole;
}

export interface PortStatus {
  num: string;
  rawIface: string;
  description: string;
  status: 'UP' | 'DOWN' | 'ADM.DOWN';
  adminStatus?: 'UP' | 'DOWN';
  speedDuplex: string;
  speedBps?: number;
  duplex?: string;
  inSpeed: string;
  inSpeedBps?: number;
  outSpeed: string;
  outSpeedBps?: number;
  crcErrors: number;
  crcGrowth?: boolean;
}

export interface MapNode {
  id: string;
  mapId: string;
  deviceId?: string | null;
  isDetached?: boolean;
  label: string;
  shortName?: string;
  x: number;
  y: number;
  shape: EquipmentShape;
  type: EquipmentType;
  customColor?: string;
  icon?: string;
  disablePing?: boolean;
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
  upsChargerUnit?: 'A' | 'W';
  upsChargerOverride?: string;
  powerConsumptionW?: number;
  ponElementType?: PonElementType;
  ponSplitRatio?: PonSplitRatio;
  ponInSide?: PonPortSide;
  ponOutSide?: PonPortSide;
  notes?: string;
  mac?: string;
  deviceType?: string;
  contract?: string;
  phone?: string;
  vlan?: string;
}

export interface WayPoint {
  x: number;
  y: number;
}

export interface WaypointRef {
  linkId: string;
  index: number;
}

export interface MapLink {
  id: string;
  mapId: string;
  fromNodeId: string;
  toNodeId: string;
  fromWaypoint?: WaypointRef;
  toWaypoint?: WaypointRef;
  fromPoint?: { x: number; y: number };
  toPoint?: { x: number; y: number };
  fromPort?: string;
  toPort?: string;
  fromTransceiver?: 'none' | 'sfp' | 'mc';
  toTransceiver?: 'none' | 'sfp' | 'mc';
  wirelessFrequency?: '2.4GHz' | '5GHz';
  wirelessProtocol?: string;
  wirelessChannel?: string;
  speed: LinkSpeed;
  lacpCount: number;
  medium: MediumType;
  customStyle?: 'solid' | 'dashed' | 'dotted' | 'auto';
  customColor?: string;
  label?: string;
  waypoints?: WayPoint[];
}

export interface VisualNote {
  id: string;
  mapId: string;
  text: string;
  x: number;
  y: number;
  width?: number | null;
  height?: number | null;
  customSize?: boolean;
  sizeLocked?: boolean;
  bgColor: string;
  textColor: string;
  fontSize: number;
  isDynamicSize?: boolean;
  textAlign?: 'left' | 'center' | 'right';
}

export interface MapZone {
  id: string;
  mapId?: string;
  title: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
  borderStyle: 'dashed' | 'solid';
  locked: boolean;
}

export type BottomRowAlign = 'left' | 'center' | 'right' | 'custom';

export interface MapBackgroundRepeatConfig {
  repeatRight: number;
  gapX: number;
  repeatDown: number;
  bottomRowCount: number;
  bottomRowAlign: BottomRowAlign;
  bottomRowOffsetX: number;
  gapY: number;
  fillMode: 'auto' | 'custom';
  fillColor: string;
}

export interface NetworkMap {
  id: string;
  name: string;
  categoryId: string;
  parentId?: string | null;
  groupId?: string;
  createdBy?: string;
  bgType?: 'auto' | 'color' | 'image' | 'leaflet';
  bgColor?: string;
  bgImageUrl?: string;
  bgAspectRatio?: string;
  bgCropScale?: number;
  bgCropPosition?: { x: number; y: number };
  bgEnableCropAndZoom?: boolean;
  bgImageWidth?: number;
  bgImageHeight?: number;
  bgMarginLeft?: number;
  bgMarginRight?: number;
  bgMarginTop?: number;
  bgMarginBottom?: number;
  bgMarginColorType?: 'theme' | 'custom';
  bgMarginColor?: string;
  bgImageScale?: number;
  bgOpacity?: number;
  bgDimming?: number;
  bgForceLightElements?: boolean;
  bgRepeat?: MapBackgroundRepeatConfig;
  leafletCenter?: [number, number];
  leafletZoom?: number;
  leafletUseRadius?: boolean;
  leafletRadiusH?: number;
  leafletUnitH?: 'm' | 'km';
  leafletRadiusV?: number;
  leafletUnitV?: 'm' | 'km';
  leafletSnapshot?: string;
  slug?: string;
  fileName?: string;
  nodes: MapNode[];
  links: MapLink[];
  notes: VisualNote[];
  zones?: MapZone[];
  revision?: number;
  createdAt: string;
  updatedAt: string;
}

export interface PingSettings {
  intervalSec: number;
  timeoutMs: number;
  retries: number;
  mode: 'icmp' | 'tcp';
}

export interface SyncSettings {
  protocol: 'telnet' | 'nc';
  host: string;
  port: number;
  syncSource?: 'remote' | 'file';
  localFilePath?: string;
  cronIntervalMinutes: number;
  autoSyncEnabled: boolean;
  lastSyncTime?: string;
  lastSyncStatus?: 'success' | 'failed' | 'idle';
  lastSyncMessage?: string;
}

export interface CustomCategoryRule {
  id: string;
  labelUA: string;
  labelEN: string;
  labelRU: string;
  regex: string;
}

export interface DeviceCategoryRegexes {
  managementSwitches: string;
  semiManagementSwitches?: string;
  gpon?: string;
  radioBases?: string;
  radioCustomers?: string;
  hotspots: string;
  accessServers: string;
  accessServerIps: string;
  ignoreDevices?: string;
  customers?: string;
  customCategories?: CustomCategoryRule[];
}

export interface GlobalSettings {
  themeStorageMode: ThemeStorageMode;
  forbidUserPasswordChangeDefault: boolean;
  globalShowGreenIndicator?: boolean;
  logRetentionDays?: number;
  logRetentionMonths?: number;
  appName: string;
  version: string;
  pingSettings: PingSettings;
  syncSettings: SyncSettings;
  categoryRegexes?: DeviceCategoryRegexes;
  deviceCategoryOrder?: string[];
  lockoutTimeMinutes?: number;
  attemptResetMinutes?: number;
  attemptsResetTime?: string;
  userMaxFailedAttempts?: number;
  ipMaxFailedAttempts?: number;
  userNotifyAfterAttempt?: number;
  ipNotifyAfterAttempt?: number;
  notifyEmail?: string;
  emailSender?: string;
  emailNotificationsEnabled?: boolean;
  telegramBotToken?: string;
  telegramChatId?: string;
  telegramNotificationsEnabled?: boolean;
  portPollingIntervalMinutes?: number;
}

export type LogType = 'action' | 'ping' | 'sync' | 'audit' | 'auth' | 'ip' | (string & {});

export interface LogEntry {
  id: string;
  type: LogType;
  timestamp: string;
  user?: string;
  message: string;
  level: 'info' | 'warn' | 'error' | 'success';
  deviceId?: string;
  deviceName?: string;
  ip?: string;
  details?: Record<string, any>;
}
