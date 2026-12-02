import React from 'react';

export const ERROR_INPUT_CLASSES = 'border-red-500 ring-2 ring-red-500/30 bg-red-500/5';

export function isValidIpClient(ip: string): boolean {
  const clean = ip.trim();
  if (!clean) return false;
  const ipv4Regex = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
  if (ipv4Regex.test(clean)) return true;
  // Basic IPv6 validation
  if (clean.includes(':') && /^[0-9a-fA-F:]+$/.test(clean) && clean.length <= 45) return true;
  return false;
}

export function isValidMacClient(mac: string): boolean {
  const clean = mac.trim();
  if (!clean) return true;
  return /^([0-9A-Fa-f]{2}[:-]){5}([0-9A-Fa-f]{2})$|^([0-9A-Fa-f]{4}\.){2}([0-9A-Fa-f]{4})$|^[0-9A-Fa-f]{12}$/.test(clean);
}

export function isValidUsernameClient(username: string): boolean {
  const clean = username.trim();
  if (!clean) return false;
  return /^[a-zA-Z0-9._-]+$/.test(clean);
}

const REGEX_FIELD_ALIAS: Record<string, string> = {
  managementSwitches: 'mgmtRegex',
  semiManagementSwitches: 'semiMgmtRegex',
  gpon: 'gponRegex',
  radioBases: 'radioBasesRegex',
  radioCustomers: 'radioCustomersRegex',
  hotspots: 'hotspotRegex',
  accessServers: 'accessServerRegex',
  accessServerIps: 'accessServerIpRegex',
  ignoreDevices: 'ignoreDevicesRegex',
};

export function mapApiErrorToFieldErrors(errData: any): Record<string, boolean> {
  const code = errData?.code || errData?.error || '';
  switch (code) {
    case 'ERR_CURRENT_PASSWORD_REQUIRED':
    case 'ERR_INVALID_CURRENT_PASSWORD':
      return { currentPassword: true };
    case 'ERR_INVALID_IP':
    case 'ERR_IP_CANNOT_BLOCK_WHITELISTED':
      return { ip: true };
    case 'ERR_INVALID_MAC':
      return { mac: true };
    case 'ERR_DEVICE_DUPLICATE':
      return { name: true, ip: true };
    case 'ERR_SYNC_DEVICE_NAME_LOCKED':
      return { name: true };
    case 'ERR_SYNC_DEVICE_IP_LOCKED':
      return { ip: true };
    case 'ERR_USERNAME_REQUIRED':
    case 'ERR_USERNAME_EXISTS':
    case 'ERR_USERNAME_TAKEN':
    case 'ERR_INVALID_USERNAME_FORMAT':
    case 'INVALID_USERNAME_FORMAT':
      return { username: true };
    case 'ERR_PASSWORD_REQUIRED':
    case 'ERR_PASSWORD_TOO_SHORT':
      return { password: true };
    case 'ERR_INVALID_SESSION_LIFETIME':
    case 'ERR_MIN_SESSION_LIFETIME':
      return { sessionLifetime: true };
    case 'ERR_FORBIDDEN_HIGHER_ROLE':
    case 'ERR_FORBIDDEN_GROUP_OUT_OF_SCOPE':
      return { groups: true };
    case 'ERR_DEVICE_NAME_REQUIRED':
    case 'ERR_CATEGORY_NAME_REQUIRED':
    case 'ERR_MAP_NAME_REQUIRED':
    case 'GROUP_NAME_REQUIRED':
    case 'ERR_GROUP_NAME_REQUIRED':
      return { name: true };
    case 'ERR_CATEGORY_SELF_PARENT':
    case 'ERR_PARENT_CATEGORY_NOT_FOUND':
    case 'ERR_CATEGORY_CIRCULAR_PARENT':
    case 'PARENT_GROUP_NOT_FOUND':
    case 'CIRCULAR_PARENT_REFERENCE':
    case 'SUPER_ADMIN_GROUP_CANNOT_HAVE_PARENT':
      return { parentId: true };
    case 'ADMIN_CANNOT_ASSIGN_SUPER_ADMIN':
    case 'CANNOT_CHANGE_SUPER_ADMIN_GROUP_ROLE':
      return { role: true };
    case 'ERR_MAP_CREATE_FORBIDDEN':
    case 'ERR_MAP_MOVE_FORBIDDEN':
    case 'ERR_FORBIDDEN_MAP_CATEGORY':
      return { categoryId: true };
    case 'ERR_INVALID_SYNC_HOST':
      return { host: true };
    case 'ERR_INVALID_SYNC_PORT':
      return { port: true };
    case 'ERR_INVALID_SYNC_PATH':
      return { localFilePath: true };
    case 'ERR_REGEX_TOO_LONG':
    case 'ERR_REGEX_REDOS':
    case 'ERR_INVALID_REGEX': {
      const f = errData?.field ? String(errData.field) : '';
      if (!f) return {};
      if (REGEX_FIELD_ALIAS[f]) {
        return { [REGEX_FIELD_ALIAS[f]]: true };
      }
      return { [f]: true, [`customCat_${f}`]: true };
    }
    default:
      return {};
  }
}

export function scrollModalToError(
  modalBodyRef: React.RefObject<HTMLElement | null>,
  errorBannerRef?: React.RefObject<HTMLElement | null>,
  focusRef?: React.RefObject<HTMLElement | null>
) {
  requestAnimationFrame(() => {
    if (modalBodyRef.current) {
      modalBodyRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
    if (errorBannerRef?.current) {
      errorBannerRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    if (focusRef?.current && typeof focusRef.current.focus === 'function') {
      focusRef.current.focus();
    }
  });
}

